'use strict';

async function updateScheduledAssessments(pool, logger) {
  try {
    const [published] = await pool.execute(
      `UPDATE tbl_assessments
       SET assessment_status = 'PUBLISHED', assessment_published_at = CURRENT_TIMESTAMP
       WHERE assessment_status = 'PENDING'
         AND TIMESTAMP(assessment_date, COALESCE(assessment_time_start, '00:00:00')) <= CURRENT_TIMESTAMP
         AND assessment_end_date >= CURRENT_DATE`
    );
    const [done] = await pool.execute(
      `UPDATE tbl_assessments
       SET assessment_status = 'DONE', assessment_time_end = CURRENT_TIMESTAMP
       WHERE assessment_status IN ('PENDING', 'PUBLISHED')
         AND assessment_end_date < CURRENT_DATE`
    );
    const [timedOut] = await pool.execute(
      `UPDATE tbl_student_assessment_attempts a
       LEFT JOIN (
         SELECT aq.attempt_id, COALESCE(SUM(q.question_points), 0) AS score_possible
         FROM tbl_student_attempt_questions aq
         JOIN tbl_assessment_questions q ON q.question_id = aq.question_id
         GROUP BY aq.attempt_id
       ) totals ON totals.attempt_id = a.attempt_id
       SET a.attempt_status = 'TIMED_OUT',
           a.submitted_at = COALESCE(a.submitted_at, CURRENT_TIMESTAMP),
           a.score_earned = COALESCE(a.score_earned, 0),
           a.score_possible = COALESCE(a.score_possible, totals.score_possible, 0)
       WHERE a.attempt_status = 'IN_PROGRESS'
         AND a.deadline_at IS NOT NULL
         AND a.deadline_at <= CURRENT_TIMESTAMP`
    );
    const [completedEnrollments] = await pool.execute(
      `UPDATE tbl_student_assessment_enrollments e
       JOIN tbl_student_assessment_attempts a ON a.enrollment_id = e.enrollment_id
       SET e.enrollment_status = 'COMPLETED'
       WHERE a.attempt_status = 'TIMED_OUT' AND e.enrollment_status <> 'COMPLETED'`
    );
    if (published.affectedRows || done.affectedRows || timedOut.affectedRows || completedEnrollments.affectedRows) {
      logger.info({ published: published.affectedRows, done: done.affectedRows, timedOut: timedOut.affectedRows, completedEnrollments: completedEnrollments.affectedRows }, 'Scheduled assessment updates processed');
    }
  } catch (error) {
    logger.error({ err: error }, 'Could not update scheduled assessments');
  }
}

async function startAssessmentScheduler(pool, logger) {
  let currentRun = updateScheduledAssessments(pool, logger);
  await currentRun;
  currentRun = null;
  const interval = setInterval(() => {
    if (currentRun) return;
    currentRun = updateScheduledAssessments(pool, logger).finally(() => { currentRun = null; });
  }, 5 * 1000);
  interval.unref();
  return async () => {
    clearInterval(interval);
    if (currentRun) await currentRun;
  };
}

module.exports = { startAssessmentScheduler };
