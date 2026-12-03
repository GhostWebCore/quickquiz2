'use strict';

function parseId(value) {
  if (typeof value !== 'string' || !/^\d{1,18}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function normalized(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function createStudentResponseController(pool) {
  return {
    showScore: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        if (!assessmentId) return res.status(404).type('text/plain').send('Score not found.');
        const [attemptRows] = await pool.execute(
          `SELECT a.attempt_id, a.attempt_status, a.submitted_at, a.score_earned, a.score_possible,
             a.results_released_at, x.assessment_id, x.assessment_name, x.assessment_type
           FROM tbl_student_assessment_attempts a
           JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = a.enrollment_id
           JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
           WHERE x.assessment_id = ? AND e.student_id = ?
             AND a.attempt_status IN ('COMPLETED', 'TIMED_OUT')
             AND a.attempt_id = (SELECT MAX(latest.attempt_id) FROM tbl_student_assessment_attempts latest WHERE latest.enrollment_id = e.enrollment_id)
           ORDER BY a.attempt_id DESC LIMIT 1`,
          [assessmentId, req.session.user.id]
        );
        const attempt = attemptRows[0];
        if (!attempt) return res.status(404).type('text/plain').send('Submitted score not found.');
        let earned = Number(attempt.score_earned);
        let possible = Number(attempt.score_possible);
        if (attempt.score_earned === null || attempt.score_possible === null) {
          const [answers] = await pool.execute(
            `SELECT q.question_type, q.question_points, q.answer_key, ans.answer_text
             FROM tbl_student_attempt_questions aq
             JOIN tbl_assessment_questions q ON q.question_id = aq.question_id
             LEFT JOIN tbl_student_attempt_answers ans
               ON ans.attempt_id = aq.attempt_id AND ans.question_id = aq.question_id
             WHERE aq.attempt_id = ?`,
            [attempt.attempt_id]
          );
          earned = 0;
          possible = 0;
          for (const item of answers) {
            const points = Number(item.question_points) || 0;
            possible += points;
            const response = String(item.answer_text ?? '');
            const key = String(item.answer_key ?? '');
            const correct = item.question_type === 'IDENTIFICATION'
              ? normalized(response) === normalized(key)
              : response.trim() === key.trim();
            if (response.trim() && correct) earned += points;
          }
        }
        res.set('Cache-Control', 'no-store').render('pages/view-score', {
          title: `Score: ${attempt.assessment_name} | Quick Quiz`, assessment: attempt,
          score: { earned, possible }, user: req.session.user, csrfToken: req.session.csrfToken
        });
      } catch (error) { next(error); }
    },
    show: async (req, res, next) => {
      try {
        const assessmentId = parseId(req.params.id);
        if (!assessmentId) return res.status(404).type('text/plain').send('Results not found.');
        const [attemptRows] = await pool.execute(
          `SELECT a.attempt_id, a.attempt_status, a.submitted_at, a.score_earned, a.score_possible,
             x.assessment_id, x.assessment_name, x.assessment_type
           FROM tbl_student_assessment_attempts a
           JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = a.enrollment_id
           JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
           WHERE x.assessment_id = ? AND e.student_id = ?
             AND a.attempt_status IN ('COMPLETED', 'TIMED_OUT')
             AND a.attempt_id = (SELECT MAX(latest.attempt_id) FROM tbl_student_assessment_attempts latest WHERE latest.enrollment_id = e.enrollment_id)
             AND a.results_released_at IS NOT NULL
           ORDER BY a.attempt_id DESC LIMIT 1`,
          [assessmentId, req.session.user.id]
        );
        const attempt = attemptRows[0];
        if (!attempt) return res.status(404).type('text/plain').send('Results are not available yet.');
        const [rows] = await pool.execute(
          `SELECT q.question_text, q.question_type, q.question_points, q.answer_key,
             ans.answer_text, s.section_title, aq.display_order
           FROM tbl_student_attempt_questions aq
           JOIN tbl_assessment_questions q ON q.question_id = aq.question_id
           JOIN tbl_assessment_sections s ON s.section_id = q.section_id
           LEFT JOIN tbl_student_attempt_answers ans
             ON ans.attempt_id = aq.attempt_id AND ans.question_id = aq.question_id
           WHERE aq.attempt_id = ? ORDER BY aq.display_order`,
          [attempt.attempt_id]
        );
        let earned = Number(attempt.score_earned);
        let possible = Number(attempt.score_possible);
        const questions = rows.map((row) => {
          const answer = String(row.answer_text ?? '');
          const correctAnswer = String(row.answer_key ?? '');
          const isCorrect = answer !== '' && (row.question_type === 'IDENTIFICATION'
            ? normalized(answer) === normalized(correctAnswer)
            : answer === correctAnswer);
          return {
            question_text: row.question_text,
            question_type: row.question_type,
            question_points: Number(row.question_points) || 0,
            section_title: row.section_title,
            answer,
            correct_answer: correctAnswer,
            is_correct: isCorrect
          };
        });
        if (attempt.score_earned === null || attempt.score_possible === null) {
          earned = questions.reduce((total, question) => total + (question.is_correct ? question.question_points : 0), 0);
          possible = questions.reduce((total, question) => total + question.question_points, 0);
        }
        res.set('Cache-Control', 'no-store').render('pages/view-response', {
          title: `Your response: ${attempt.assessment_name} | Quick Quiz`,
          assessment: attempt, questions, score: { earned, possible }, user: req.session.user, csrfToken: req.session.csrfToken
        });
      } catch (error) { next(error); }
    }
  };
}

module.exports = { createStudentResponseController };
