'use strict';

const { randomBytes, randomInt, timingSafeEqual } = require('node:crypto');

function parseId(value) {
  if (typeof value !== 'string' || !/^\d{1,18}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function shuffle(items) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [items[index], items[other]] = [items[other], items[index]];
  }
  return items;
}

function parseOptions(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return []; }
  }
  return [];
}

function validAttemptToken(candidate, expected) {
  if (typeof candidate !== 'string' || !/^[a-f0-9]{64}$/.test(candidate) || typeof expected !== 'string') return false;
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(expected));
}

function createStudentAttemptController(pool) {
  return {
    showTakePage: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        if (!assessmentId) return res.status(404).type('text/plain').send('Assessment not found.');
        const [rows] = await pool.execute(
          `SELECT a.assessment_id, a.assessment_name, a.assessment_type
           FROM tbl_assessments a
           JOIN tbl_student_assessment_enrollments e ON e.assessment_id = a.assessment_id
           WHERE a.assessment_id = ? AND e.student_id = ?`,
          [assessmentId, req.session.user.id]
        );
        if (!rows.length) return res.status(404).type('text/plain').send('Assessment not found.');
        res.set('Cache-Control', 'no-store').render('pages/take-assessment', {
          title: `${rows[0].assessment_name} | Quick Quiz`, assessment: rows[0],
          user: req.session.user, csrfToken: req.session.csrfToken
        });
      } catch (error) { next(error); }
    },

    startOrResume: async (req, res, next) => {
      let connection;
      try {
        const assessmentId = parseId(req.params.id);
        if (!assessmentId) return res.status(400).json({ error: 'Invalid assessment.' });
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT a.assessment_id, a.assessment_name, a.assessment_type,
             a.assessment_status, a.assessment_shuffle_questions, a.assessment_timer,
             e.enrollment_id, e.enrollment_status,
             CASE WHEN a.assessment_status = 'PUBLISHED'
               AND TIMESTAMP(a.assessment_date, COALESCE(a.assessment_time_start, '00:00:00')) <= CURRENT_TIMESTAMP
               AND CURRENT_DATE <= a.assessment_end_date
               AND a.assessment_time_end IS NULL
               THEN 1 ELSE 0 END AS is_available
           FROM tbl_assessments a
           JOIN tbl_student_assessment_enrollments e ON e.assessment_id = a.assessment_id
           WHERE a.assessment_id = ? AND e.student_id = ?
           FOR UPDATE`,
          [assessmentId, req.session.user.id]
        );
        const enrollment = rows[0];
        if (!enrollment) {
          await connection.rollback();
          return res.status(404).json({ error: 'Assessment not found in your enrollments.' });
        }
        let [attemptRows] = await connection.execute(
          `SELECT attempt_id, attempt_status,
             CASE WHEN deadline_at IS NULL THEN NULL ELSE GREATEST(0, TIMESTAMPDIFF(SECOND, CURRENT_TIMESTAMP, deadline_at)) END AS remaining_seconds
           FROM tbl_student_assessment_attempts WHERE enrollment_id = ? ORDER BY attempt_id DESC LIMIT 1 FOR UPDATE`,
          [enrollment.enrollment_id]
        );
        let attempt = attemptRows[0];
        if (attempt && attempt.attempt_status !== 'IN_PROGRESS' && enrollment.enrollment_status !== 'ENROLLED') {
          await connection.commit();
          return res.json({ submitted: true, attempt_status: attempt.attempt_status });
        }
        if (attempt && attempt.attempt_status !== 'IN_PROGRESS') attempt = null;
        if (attempt && ((attempt.remaining_seconds !== null && attempt.remaining_seconds <= 0) || !enrollment.is_available)) {
          const [totals] = await connection.execute(
            `SELECT COALESCE(SUM(q.question_points), 0) AS score_possible
             FROM tbl_student_attempt_questions aq
             JOIN tbl_assessment_questions q ON q.question_id = aq.question_id
             WHERE aq.attempt_id = ?`,
            [attempt.attempt_id]
          );
          await connection.execute(
            `UPDATE tbl_student_assessment_attempts SET attempt_status = 'TIMED_OUT', submitted_at = CURRENT_TIMESTAMP,
               score_earned = COALESCE(score_earned, 0), score_possible = COALESCE(score_possible, ?)
             WHERE attempt_id = ?`,
            [totals[0].score_possible, attempt.attempt_id]
          );
          await connection.execute(
            `UPDATE tbl_student_assessment_enrollments SET enrollment_status = 'COMPLETED' WHERE enrollment_id = ?`,
            [enrollment.enrollment_id]
          );
          await connection.commit();
          return res.json({ submitted: true, attempt_status: 'TIMED_OUT' });
        }

        if (!attempt && !enrollment.is_available) {
          await connection.rollback();
          return res.status(409).json({ error: 'This assessment is not open for taking right now.' });
        }
        const [orderedRows] = await connection.execute(
          `SELECT q.question_id FROM tbl_assessment_questions q
           JOIN tbl_assessment_sections s ON s.section_id = q.section_id
           WHERE s.assessment_id = ? ORDER BY s.section_order, s.section_id, q.question_order, q.question_id`,
          [assessmentId]
        );
        if (!orderedRows.length) {
          await connection.rollback();
          return res.status(409).json({ error: 'This assessment does not have any questions yet.' });
        }
        let questionIds = orderedRows.map((row) => row.question_id);
        if (enrollment.assessment_shuffle_questions) questionIds = shuffle(questionIds);
        const attemptToken = randomBytes(32).toString('hex');
        if (!attempt) {
          const [insert] = await connection.execute(
            `INSERT INTO tbl_student_assessment_attempts (enrollment_id, deadline_at, attempt_token)
             SELECT ?, LEAST(
               DATE_ADD(CURRENT_TIMESTAMP, INTERVAL COALESCE(?, 52560000) MINUTE),
               DATE_ADD(a.assessment_end_date, INTERVAL 1 DAY)
             ), ? FROM tbl_assessments a WHERE a.assessment_id = ?`,
            [enrollment.enrollment_id, enrollment.assessment_timer, attemptToken, assessmentId]
          );
          attempt = { attempt_id: insert.insertId, attempt_status: 'IN_PROGRESS' };
        }
        await connection.execute('DELETE FROM tbl_student_attempt_questions WHERE attempt_id = ?', [attempt.attempt_id]);
        for (const [index, questionId] of questionIds.entries()) {
          await connection.execute(
            'INSERT INTO tbl_student_attempt_questions (attempt_id, question_id, display_order) VALUES (?, ?, ?)',
            [attempt.attempt_id, questionId, index + 1]
          );
        }
        await connection.execute('UPDATE tbl_student_assessment_attempts SET attempt_token = ? WHERE attempt_id = ?', [attemptToken, attempt.attempt_id]);
        await connection.execute(
          `UPDATE tbl_student_assessment_enrollments SET enrollment_status = 'IN_PROGRESS' WHERE enrollment_id = ?`,
          [enrollment.enrollment_id]
        );

        const [questionRows] = await connection.execute(
          `SELECT q.question_id, q.question_text, q.question_type, q.question_points,
             q.question_options, s.section_title, s.section_description,
             aq.display_order
           FROM tbl_student_attempt_questions aq
           JOIN tbl_assessment_questions q ON q.question_id = aq.question_id
           JOIN tbl_assessment_sections s ON s.section_id = q.section_id
           WHERE aq.attempt_id = ? ORDER BY aq.display_order`,
          [attempt.attempt_id]
        );
        const [timeRows] = await connection.execute(
          `SELECT CASE WHEN deadline_at IS NULL THEN NULL ELSE GREATEST(0, TIMESTAMPDIFF(SECOND, CURRENT_TIMESTAMP, deadline_at)) END AS remaining_seconds
           FROM tbl_student_assessment_attempts WHERE attempt_id = ?`,
          [attempt.attempt_id]
        );
        await connection.commit();
        res.set('Cache-Control', 'no-store').json({
          attempt_id: attempt.attempt_id,
          attempt_token: attemptToken,
          attempt_status: attempt.attempt_status,
          assessment: { assessment_name: enrollment.assessment_name, assessment_type: enrollment.assessment_type, assessment_timer: enrollment.assessment_timer },
          remaining_seconds: timeRows[0].remaining_seconds,
          questions: questionRows.map((question) => ({
            question_id: question.question_id,
            question_text: question.question_text,
            question_type: question.question_type,
            question_points: Number(question.question_points),
            question_options: parseOptions(question.question_options),
            section_title: question.section_title,
            section_description: question.section_description,
            answer: ''
          }))
        });
      } catch (error) {
        if (connection) await connection.rollback();
        next(error);
      } finally {
        if (connection) connection.release();
      }
    },

    recordBlur: async (req, res, next) => {
      try {
        const attemptId = parseId(req.params.attemptId);
        const eventType = req.body?.event_type;
        if (!attemptId || !['WINDOW_BLUR', 'DOCUMENT_HIDDEN'].includes(eventType)) {
          return res.status(400).json({ error: 'Invalid focus event.' });
        }
        const [owned] = await pool.execute(
          `SELECT a.attempt_id FROM tbl_student_assessment_attempts a
           JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = a.enrollment_id
           WHERE a.attempt_id = ? AND e.student_id = ?`,
          [attemptId, req.session.user.id]
        );
        if (!owned.length) return res.status(404).json({ error: 'Attempt not found.' });
        await pool.execute('INSERT INTO tbl_student_attempt_events (attempt_id, event_type) VALUES (?, ?)', [attemptId, eventType]);
        res.set('Cache-Control', 'no-store').json({ recorded: true });
      } catch (error) { next(error); }
    },

    submit: async (req, res, next) => {
      let connection;
      try {
        const attemptId = parseId(req.params.attemptId);
        if (!attemptId) return res.status(400).json({ error: 'Invalid attempt.' });
        const rawToken = req.body?.attempt_token;
        const answers = req.body?.answers;
        if (typeof rawToken !== 'string' || !/^[a-f0-9]{64}$/.test(rawToken) || !Array.isArray(answers) || answers.length > 1000) {
          return res.status(400).json({ error: 'The submission data is invalid. Reload the assessment and try again.' });
        }
        connection = await pool.getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT a.attempt_status,
             CASE WHEN a.deadline_at IS NOT NULL AND a.deadline_at <= CURRENT_TIMESTAMP THEN 1 ELSE 0 END AS expired,
             e.enrollment_id, a.attempt_token
           FROM tbl_student_assessment_attempts a
           JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = a.enrollment_id
           WHERE a.attempt_id = ? AND e.student_id = ? FOR UPDATE`,
          [attemptId, req.session.user.id]
        );
        const attempt = rows[0];
        if (!attempt) {
          await connection.rollback();
          return res.status(404).json({ error: 'Attempt not found.' });
        }
        if (!validAttemptToken(rawToken, attempt.attempt_token)) {
          await connection.rollback();
          return res.status(409).json({ error: 'This assessment was refreshed in another tab. Reload this page to continue.' });
        }
        if (attempt.attempt_status !== 'IN_PROGRESS') {
          await connection.commit();
          return res.json({ submitted: true, attempt_status: attempt.attempt_status });
        }
        const [questionRows] = await connection.execute(
          `SELECT q.question_id, q.question_type, q.question_options, q.question_points, q.answer_key
           FROM tbl_student_attempt_questions aq
           JOIN tbl_assessment_questions q ON q.question_id = aq.question_id
           WHERE aq.attempt_id = ?`,
          [attemptId]
        );
        const answerMap = new Map();
        let answerBytes = 0;
        for (const item of answers) {
          if (!item || !/^\d{1,18}$/.test(String(item.question_id)) || typeof item.answer !== 'string' || item.answer.length > 2000) {
            await connection.rollback();
            return res.status(400).json({ error: 'One or more answers are invalid.' });
          }
          answerBytes += Buffer.byteLength(item.answer, 'utf8');
          if (answerBytes > 1_500_000) {
            await connection.rollback();
            return res.status(413).json({ error: 'The total answer text is too large to submit.' });
          }
          const questionId = String(item.question_id);
          if (answerMap.has(questionId)) {
            await connection.rollback();
            return res.status(400).json({ error: 'A question has more than one submitted answer.' });
          }
          answerMap.set(questionId, item.answer);
        }
        if (answerMap.size !== questionRows.length || questionRows.some((question) => !answerMap.has(String(question.question_id)))) {
          await connection.rollback();
          return res.status(400).json({ error: 'The submitted answers do not match this assessment.' });
        }
        const savedAnswers = [];
        let scoreEarned = 0;
        let scorePossible = 0;
        for (const question of questionRows) {
          const answer = answerMap.get(String(question.question_id));
          const points = Number(question.question_points) || 0;
          scorePossible += points;
          const normalizedAnswer = String(answer).trim().replace(/\s+/g, ' ').toLocaleLowerCase();
          const normalizedKey = String(question.answer_key ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
          const correct = question.question_type === 'IDENTIFICATION'
            ? normalizedAnswer === normalizedKey
            : answer === question.answer_key;
          if (answer && correct) scoreEarned += points;
          if (question.question_type === 'TRUE_FALSE' && answer && !['True', 'False'].includes(answer)) {
            await connection.rollback();
            return res.status(400).json({ error: 'A True or False answer is invalid.' });
          }
          if (question.question_type === 'MULTIPLE_CHOICE' && answer && !parseOptions(question.question_options).includes(answer)) {
            await connection.rollback();
            return res.status(400).json({ error: 'A multiple choice answer is invalid.' });
          }
          if (answer) {
            savedAnswers.push([attemptId, question.question_id, answer]);
          }
        }
        if (savedAnswers.length) {
          const placeholders = savedAnswers.map(() => '(?, ?, ?)').join(', ');
          await connection.execute(
            `INSERT INTO tbl_student_attempt_answers (attempt_id, question_id, answer_text) VALUES ${placeholders}`,
            savedAnswers.flat()
          );
        }
        {
          const status = attempt.expired ? 'TIMED_OUT' : 'COMPLETED';
          await connection.execute(
            'UPDATE tbl_student_assessment_attempts SET attempt_status = ?, submitted_at = CURRENT_TIMESTAMP, score_earned = ?, score_possible = ? WHERE attempt_id = ?',
            [status, scoreEarned, scorePossible, attemptId]
          );
          await connection.execute(
            `UPDATE tbl_student_assessment_enrollments SET enrollment_status = 'COMPLETED' WHERE enrollment_id = ?`,
            [attempt.enrollment_id]
          );
          attempt.attempt_status = status;
        }
        await connection.commit();
        res.set('Cache-Control', 'no-store').json({ submitted: true, attempt_status: attempt.attempt_status });
      } catch (error) {
        if (connection) await connection.rollback();
        next(error);
      } finally {
        if (connection) connection.release();
      }
    }
  };
}

module.exports = { createStudentAttemptController };
