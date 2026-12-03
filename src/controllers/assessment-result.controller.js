'use strict';

function parseId(value) {
  if (typeof value !== 'string' || !/^\d{1,18}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function normalizeAnswer(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function createAssessmentResultController(pool) {
  async function getAssessment(assessmentId, facultyId) {
    const [rows] = await pool.execute(
      `SELECT assessment_id, assessment_name, assessment_type, assessment_status,
         DATE_FORMAT(assessment_date, '%Y-%m-%d') AS assessment_date,
         assessment_end_date, assessment_time_start, assessment_timer
       FROM tbl_assessments WHERE assessment_id = ? AND assessment_created_by = ?`,
      [assessmentId, facultyId]
    );
    return rows[0] || null;
  }

  async function getRows(assessmentId) {
    const [rows] = await pool.execute(
      `SELECT e.enrollment_id, e.enrolled_at, e.enrollment_status,
         u.user_id, u.user_firstname, u.user_middlename, u.user_lastname, u.user_email,
         a.attempt_id, a.attempt_status, a.started_at, a.submitted_at,
         a.score_earned, a.score_possible, a.results_released_at,
         COALESCE(ev.blur_count, 0) AS blur_count,
         CASE
           WHEN a.attempt_status IN ('COMPLETED', 'TIMED_OUT') OR e.enrollment_status = 'COMPLETED' THEN 'COMPLETED'
           WHEN a.attempt_status = 'IN_PROGRESS' OR e.enrollment_status = 'IN_PROGRESS' THEN 'ONGOING'
           ELSE 'NOT_STARTED'
         END AS result_status
       FROM tbl_student_assessment_enrollments e
       JOIN tbl_users u ON u.user_id = e.student_id
       LEFT JOIN tbl_student_assessment_attempts a ON a.attempt_id = (
         SELECT latest.attempt_id FROM tbl_student_assessment_attempts latest
         WHERE latest.enrollment_id = e.enrollment_id ORDER BY latest.attempt_id DESC LIMIT 1
       )
       LEFT JOIN (
         SELECT attempt_id, COUNT(*) AS blur_count
         FROM tbl_student_attempt_events
         GROUP BY attempt_id
       ) ev ON ev.attempt_id = a.attempt_id
       WHERE e.assessment_id = ?
       ORDER BY u.user_lastname, u.user_firstname, u.user_middlename, e.enrolled_at`,
      [assessmentId]
    );

    // Compute results for completed attempts from their submitted answers and the answer keys.
    const completedAttempts = rows.filter((row) => row.attempt_id && row.result_status === 'COMPLETED');
    const legacyAttempts = completedAttempts.filter((row) => row.score_earned === null || row.score_possible === null);
    if (legacyAttempts.length) {
      const ids = legacyAttempts.map((row) => row.attempt_id);
      const placeholders = ids.map(() => '?').join(', ');
      const [answers] = await pool.execute(
        `SELECT aq.attempt_id, q.question_type, q.question_points, q.answer_key, ans.answer_text
         FROM tbl_student_attempt_questions aq
         JOIN tbl_assessment_questions q ON q.question_id = aq.question_id
         LEFT JOIN tbl_student_attempt_answers ans
           ON ans.attempt_id = aq.attempt_id AND ans.question_id = aq.question_id
         WHERE aq.attempt_id IN (${placeholders})`,
        ids
      );
      const scores = new Map();
      for (const row of answers) {
        const score = scores.get(String(row.attempt_id)) || { earned: 0, possible: 0 };
        const points = Number(row.question_points) || 0;
        score.possible += points;
        const answer = String(row.answer_text ?? '').trim();
        const key = String(row.answer_key ?? '').trim();
        const correct = row.question_type === 'IDENTIFICATION'
          ? normalizeAnswer(answer) === normalizeAnswer(key)
          : answer === key;
        if (answer && correct) score.earned += points;
        scores.set(String(row.attempt_id), score);
      }
      for (const row of legacyAttempts) {
        const score = scores.get(String(row.attempt_id)) || { earned: 0, possible: 0 };
        row.score_earned = score.earned;
        row.score_possible = score.possible;
      }
    }

    return rows.map((row) => ({
      student_id: row.user_id,
      student_name: `${row.user_lastname}, ${row.user_firstname}${row.user_middlename ? ` ${Array.from(row.user_middlename)[0]}.` : ''}`,
      student_full_name: `${row.user_lastname}, ${row.user_firstname}${row.user_middlename ? `, ${Array.from(row.user_middlename)[0]}.` : ''}`,
      student_email: row.user_email,
      enrolled_at: row.enrolled_at,
      started_at: row.started_at,
      submitted_at: row.submitted_at,
      attempt_id: row.attempt_id,
      status: row.result_status,
      score_earned: row.result_status === 'COMPLETED' ? Number(row.score_earned || 0) : null,
      score_possible: row.result_status === 'COMPLETED' ? Number(row.score_possible || 0) : null,
      results_released: Boolean(row.results_released_at),
      blur_count: Number(row.blur_count) || 0,
      retake_allowed: row.result_status !== 'ONGOING' && row.enrollment_status === 'ENROLLED'
    }));
  }

  return {
    show: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        if (!assessmentId) return res.status(404).type('text/plain').send('Assessment not found.');
        const assessment = await getAssessment(assessmentId, req.session.user.id);
        if (!assessment) return res.status(404).type('text/plain').send('Assessment not found.');
        res.set('Cache-Control', 'no-store').render('pages/assessment-results', {
          title: `Results: ${assessment.assessment_name} | Quick Quiz`, assessment,
          user: req.session.user, csrfToken: req.session.csrfToken
        });
      } catch (error) { next(error); }
    },
    list: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        if (!assessmentId) return res.status(400).json({ error: 'Invalid assessment ID.' });
        const assessment = await getAssessment(assessmentId, req.session.user.id);
        if (!assessment) return res.status(404).json({ error: 'Assessment not found.' });
        const students = await getRows(assessmentId);
        res.set('Cache-Control', 'no-store').json({ assessment, students });
      } catch (error) { next(error); }
    },
    returnToStudent: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const attemptId = parseId(req.params.attemptId);
        if (!assessmentId || !attemptId) return res.status(400).json({ error: 'Invalid assessment or attempt.' });
        const [result] = await pool.execute(
          `UPDATE tbl_student_assessment_attempts a
           JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = a.enrollment_id
           JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
           SET a.results_released_at = COALESCE(a.results_released_at, CURRENT_TIMESTAMP)
           WHERE a.attempt_id = ? AND x.assessment_id = ? AND x.assessment_created_by = ?
             AND a.attempt_status IN ('COMPLETED', 'TIMED_OUT')`,
          [attemptId, assessmentId, req.session.user.id]
        );
        if (!result.affectedRows) {
          const [rows] = await pool.execute(
            `SELECT a.attempt_status, a.results_released_at
             FROM tbl_student_assessment_attempts a
             JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = a.enrollment_id
             JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
             WHERE a.attempt_id = ? AND x.assessment_id = ? AND x.assessment_created_by = ?`,
            [attemptId, assessmentId, req.session.user.id]
          );
          if (!rows.length) return res.status(404).json({ error: 'Student attempt not found.' });
          if (rows[0].results_released_at) return res.json({ released: true });
          return res.status(409).json({ error: 'Only submitted assessments can be returned to students.' });
        }
        res.json({ released: true });
      } catch (error) { next(error); }
    },
    allowRetake: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        const attemptId = parseId(req.params.attemptId);
        if (!assessmentId || !attemptId) return res.status(400).json({ error: 'Invalid assessment or attempt.' });
        const [result] = await pool.execute(
          `UPDATE tbl_student_assessment_enrollments e
           JOIN tbl_student_assessment_attempts a ON a.enrollment_id = e.enrollment_id
           JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
           SET e.enrollment_status = 'ENROLLED'
           WHERE a.attempt_id = ? AND x.assessment_id = ? AND x.assessment_created_by = ?
             AND a.attempt_status IN ('COMPLETED', 'TIMED_OUT')
             AND a.attempt_id = (SELECT MAX(latest.attempt_id) FROM tbl_student_assessment_attempts latest WHERE latest.enrollment_id = e.enrollment_id)
             AND e.enrollment_status = 'COMPLETED'`,
          [attemptId, assessmentId, req.session.user.id]
        );
        if (!result.affectedRows) return res.status(409).json({ error: 'Only the latest completed attempt can be returned for a retake.' });
        res.json({ retake_allowed: true });
      } catch (error) { next(error); }
    }
  };
}

module.exports = { createAssessmentResultController };
