'use strict';

const PAGE_SIZE = 10;

function parseId(value) {
  if (typeof value !== 'string' || !/^\d{1,18}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validCode(value) {
  return typeof value === 'string' && /^[A-Z0-9]{8}$/.test(value.trim().toUpperCase());
}

const AVAILABILITY_SQL = `CASE WHEN a.assessment_status = 'PUBLISHED'
  AND TIMESTAMP(a.assessment_date, COALESCE(a.assessment_time_start, '00:00:00')) <= CURRENT_TIMESTAMP
  AND CURRENT_DATE <= a.assessment_end_date
  AND a.assessment_time_end IS NULL
  THEN 1 ELSE 0 END`;

function createStudentAssessmentController(pool) {
  async function assessmentByCode(code, executor = pool, lock = false) {
    const [rows] = await executor.execute(
      `SELECT a.assessment_id, a.assessment_code, a.assessment_name, a.assessment_type,
        DATE_FORMAT(a.assessment_date, '%Y-%m-%d') AS assessment_date,
        DATE_FORMAT(a.assessment_end_date, '%Y-%m-%d') AS assessment_end_date,
        DATE_FORMAT(a.assessment_time_start, '%H:%i') AS assessment_time_start,
        a.assessment_timer, a.assessment_status, ${AVAILABILITY_SQL} AS is_available,
        CONCAT_WS(' ', f.user_firstname, NULLIF(f.user_middlename, ''), f.user_lastname) AS faculty_name
       FROM tbl_assessments a LEFT JOIN tbl_users f ON f.user_id = a.assessment_created_by
       WHERE a.assessment_code = ?${lock ? ' FOR UPDATE' : ''}`,
      [code]
    );
    return rows[0] || null;
  }

  return {
    show: (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.render('pages/student', {
        title: 'Student Assessments | Quick Quiz', user: req.session.user, csrfToken: req.session.csrfToken
      });
    },
    list: async (req, res, next) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        const offsetValue = typeof req.query.offset === 'string' ? req.query.offset : '0';
        if (search.length > 200 || !/^\d{1,8}$/.test(offsetValue)) return res.status(400).json({ error: 'Invalid search or page offset.' });
        const offset = Number(offsetValue);
        if (!Number.isSafeInteger(offset)) return res.status(400).json({ error: 'Invalid page offset.' });
        let query = `SELECT a.assessment_id, a.assessment_code, a.assessment_name, a.assessment_type,
          DATE_FORMAT(a.assessment_date, '%Y-%m-%d') AS assessment_date,
          DATE_FORMAT(a.assessment_end_date, '%Y-%m-%d') AS assessment_end_date,
          DATE_FORMAT(a.assessment_time_start, '%H:%i') AS assessment_time_start,
          a.assessment_timer, a.assessment_status, e.enrollment_status,
          CASE WHEN at.attempt_status IN ('COMPLETED', 'TIMED_OUT') AND at.results_released_at IS NOT NULL THEN 1 ELSE 0 END AS results_available,
          DATE_FORMAT(e.enrolled_at, '%Y-%m-%d') AS enrolled_date,
          ${AVAILABILITY_SQL} AS is_available,
          CONCAT_WS(' ', f.user_firstname, NULLIF(f.user_middlename, ''), f.user_lastname) AS faculty_name
          FROM tbl_student_assessment_enrollments e
          JOIN tbl_assessments a ON a.assessment_id = e.assessment_id
          LEFT JOIN tbl_student_assessment_attempts at ON at.attempt_id = (
            SELECT latest.attempt_id FROM tbl_student_assessment_attempts latest
            WHERE latest.enrollment_id = e.enrollment_id ORDER BY latest.attempt_id DESC LIMIT 1
          )
          LEFT JOIN tbl_users f ON f.user_id = a.assessment_created_by
          WHERE e.student_id = ?`;
        const params = [req.session.user.id];
        if (search) {
          query += ' AND (a.assessment_name LIKE ? OR f.user_firstname LIKE ? OR f.user_lastname LIKE ?)';
          params.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }
        query += ` ORDER BY CASE a.assessment_status WHEN 'PUBLISHED' THEN 0 WHEN 'PENDING' THEN 1 ELSE 2 END,
          a.assessment_date ASC, a.assessment_time_start ASC, a.assessment_id DESC LIMIT ? OFFSET ?`;
        params.push(PAGE_SIZE, offset);
        const [rows] = await pool.execute(query, params);
        res.set('Cache-Control', 'no-store').json({ items: rows, nextOffset: rows.length === PAGE_SIZE ? offset + rows.length : null });
      } catch (error) { next(error); }
    },
    preview: async (req, res, next) => {
      try {
        const rawCode = req.body?.assessment_code;
        if (!validCode(rawCode)) return res.status(400).json({ error: 'Enter a valid 8-character assessment code.' });
        const assessment = await assessmentByCode(rawCode.trim().toUpperCase());
        if (!assessment) {
          return res.status(404).json({ error: 'No assessment was found with that code.' });
        }
        res.set('Cache-Control', 'no-store').json({ assessment });
      } catch (error) { next(error); }
    },
    enroll: async (req, res, next) => {
      let connection;
      try {
        const rawCode = req.body?.assessment_code;
        if (!validCode(rawCode)) return res.status(400).json({ error: 'Enter a valid 8-character assessment code.' });
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const assessment = await assessmentByCode(rawCode.trim().toUpperCase(), connection, true);
        if (!assessment) {
          await connection.rollback();
          return res.status(404).json({ error: 'No assessment was found with that code.' });
        }
        if (assessment.assessment_status === 'CLOSED' || assessment.assessment_status === 'DONE') {
          await connection.rollback();
          return res.status(409).json({ error: 'This assessment is closed and cannot be joined.' });
        }
        if (assessment.assessment_status === 'PUBLISHED' && !assessment.is_available) {
          await connection.rollback();
          return res.status(409).json({ error: 'This assessment is not open for taking right now.' });
        }
        await connection.execute(
          `INSERT INTO tbl_student_assessment_enrollments (assessment_id, student_id)
           VALUES (?, ?) ON DUPLICATE KEY UPDATE enrollment_id = LAST_INSERT_ID(enrollment_id)`,
          [assessment.assessment_id, req.session.user.id]
        );
        await connection.commit();
        if (assessment.assessment_status === 'PUBLISHED') {
          return res.json({ enrolled: true, redirect: `/take_assessment/${assessment.assessment_id}` });
        }
        res.json({ enrolled: true, assessment_status: assessment.assessment_status });
      } catch (error) {
        if (connection) await connection.rollback();
        next(error);
      } finally {
        if (connection) connection.release();
      }
    },
    take: async (req, res, next) => {
      let connection;
      try {
        const rawCode = req.body?.assessment_code;
        if (!validCode(rawCode)) return res.status(400).json({ error: 'Enter a valid 8-character assessment code.' });
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT a.assessment_id, ${AVAILABILITY_SQL} AS is_available
           FROM tbl_assessments a WHERE a.assessment_code = ? FOR UPDATE`,
          [rawCode.trim().toUpperCase()]
        );
        if (!rows.length) {
          await connection.rollback();
          return res.status(404).json({ error: 'No assessment was found with that code.' });
        }
        if (!rows[0].is_available) {
          await connection.rollback();
          return res.status(409).json({ error: 'This assessment is not open for taking right now.' });
        }
        await connection.execute(
          `INSERT INTO tbl_student_assessment_enrollments (assessment_id, student_id)
           VALUES (?, ?) ON DUPLICATE KEY UPDATE enrollment_id = LAST_INSERT_ID(enrollment_id)`,
          [rows[0].assessment_id, req.session.user.id]
        );
        await connection.commit();
        res.json({ redirect: `/take_assessment/${rows[0].assessment_id}` });
      } catch (error) {
        if (connection) await connection.rollback();
        next(error);
      } finally {
        if (connection) connection.release();
      }
    },
    showTakePage: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        if (!assessmentId) return res.status(404).type('text/plain').send('Assessment not found.');
        const [rows] = await pool.execute(
          'SELECT enrollment_id FROM tbl_student_assessment_enrollments WHERE student_id = ? AND assessment_id = ?',
          [req.session.user.id, assessmentId]
        );
        if (!rows.length) return res.status(404).type('text/plain').send('Assessment not found.');
        res.set('Cache-Control', 'no-store').render('pages/take-assessment', { title: 'Take Assessment | Quick Quiz' });
      } catch (error) { next(error); }
    }
  };
}

module.exports = { createStudentAssessmentController };
