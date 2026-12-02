'use strict';

function createFacultyController(pool) {
  return {
    dashboard: async (req, res, next) => {
      try {
        const facultyId = req.session.user.id;
        const [[stats]] = await pool.execute(
          `SELECT COUNT(DISTINCT x.assessment_id) AS totalAssessments,
             COUNT(DISTINCT CASE WHEN x.assessment_status = 'PUBLISHED' THEN x.assessment_id END) AS publishedAssessments,
             COUNT(DISTINCT CASE WHEN x.assessment_status = 'PENDING' THEN x.assessment_id END) AS pendingAssessments,
             COUNT(DISTINCT e.enrollment_id) AS totalEnrollments,
             COUNT(DISTINCT e.student_id) AS totalStudents,
             COUNT(DISTINCT CASE WHEN att.attempt_status IN ('COMPLETED', 'TIMED_OUT') THEN att.attempt_id END) AS submittedAttempts,
             ROUND(AVG(CASE WHEN att.attempt_status IN ('COMPLETED', 'TIMED_OUT') AND att.score_possible > 0
               THEN 100 * att.score_earned / att.score_possible END), 1) AS averageScore,
             ROUND(100 * COUNT(DISTINCT CASE WHEN att.attempt_status IN ('COMPLETED', 'TIMED_OUT') THEN att.attempt_id END)
               / NULLIF(COUNT(DISTINCT e.enrollment_id), 0), 1) AS completionRate
           FROM tbl_assessments x
           LEFT JOIN tbl_student_assessment_enrollments e ON e.assessment_id = x.assessment_id
           LEFT JOIN tbl_student_assessment_attempts att ON att.enrollment_id = e.enrollment_id
           WHERE x.assessment_created_by = ?`, [facultyId]
        );
        const [assessments] = await pool.execute(
          `SELECT x.assessment_id AS assessmentId, x.assessment_name AS name,
             x.assessment_type AS type, x.assessment_status AS status,
             COUNT(DISTINCT e.enrollment_id) AS enrolledStudents,
             COUNT(DISTINCT CASE WHEN att.attempt_status IN ('COMPLETED', 'TIMED_OUT') THEN att.attempt_id END) AS submittedAttempts,
             ROUND(AVG(CASE WHEN att.attempt_status IN ('COMPLETED', 'TIMED_OUT') AND att.score_possible > 0
               THEN 100 * att.score_earned / att.score_possible END), 1) AS averageScore
           FROM tbl_assessments x
           LEFT JOIN tbl_student_assessment_enrollments e ON e.assessment_id = x.assessment_id
           LEFT JOIN tbl_student_assessment_attempts att ON att.enrollment_id = e.enrollment_id
           WHERE x.assessment_created_by = ?
           GROUP BY x.assessment_id, x.assessment_name, x.assessment_type, x.assessment_status
           ORDER BY x.date_created DESC, x.assessment_id DESC LIMIT 8`, [facultyId]
        );
        const [monthlySubmissions] = await pool.execute(
          `SELECT DATE_FORMAT(att.submitted_at, '%Y-%m') AS monthKey, COUNT(*) AS total
           FROM tbl_student_assessment_attempts att
           JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = att.enrollment_id
           JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
           WHERE x.assessment_created_by = ? AND att.submitted_at >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)
           GROUP BY DATE_FORMAT(att.submitted_at, '%Y-%m') ORDER BY monthKey`, [facultyId]
        );
        const submissionCounts = new Map(monthlySubmissions.map((item) => [item.monthKey, Number(item.total)]));
        const now = new Date();
        const submissionTrend = Array.from({ length: 6 }, (_, index) => {
          const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
          const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
          return { monthKey, label: new Intl.DateTimeFormat('en', { month: 'short' }).format(date), total: submissionCounts.get(monthKey) || 0 };
        });
        const maxSubmissions = Math.max(1, ...submissionTrend.map((item) => item.total));
        const [activities] = await pool.execute(
          `SELECT activityAt, activityType, actor, assessmentName FROM (
             SELECT x.date_created AS activityAt, 'Assessment created' AS activityType,
               'You' AS actor, x.assessment_name AS assessmentName
             FROM tbl_assessments x WHERE x.assessment_created_by = ?
             UNION ALL
             SELECT e.enrolled_at, 'Student enrolled',
               CONCAT_WS(' ', u.user_firstname, u.user_lastname), x.assessment_name
             FROM tbl_student_assessment_enrollments e
             JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
             JOIN tbl_users u ON u.user_id = e.student_id
             WHERE x.assessment_created_by = ?
             UNION ALL
             SELECT att.started_at, 'Student started',
               CONCAT_WS(' ', u.user_firstname, u.user_lastname), x.assessment_name
             FROM tbl_student_assessment_attempts att
             JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = att.enrollment_id
             JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
             JOIN tbl_users u ON u.user_id = e.student_id
             WHERE x.assessment_created_by = ?
             UNION ALL
             SELECT att.submitted_at, 'Student submitted',
               CONCAT_WS(' ', u.user_firstname, u.user_lastname), x.assessment_name
             FROM tbl_student_assessment_attempts att
             JOIN tbl_student_assessment_enrollments e ON e.enrollment_id = att.enrollment_id
             JOIN tbl_assessments x ON x.assessment_id = e.assessment_id
             JOIN tbl_users u ON u.user_id = e.student_id
             WHERE x.assessment_created_by = ? AND att.submitted_at IS NOT NULL
           ) AS recent_activity ORDER BY activityAt DESC LIMIT 12`,
          [facultyId, facultyId, facultyId, facultyId]
        );
        res.set('Cache-Control', 'no-store');
        res.render('pages/faculty-dashboard', {
          title: 'Faculty dashboard | Quick Quiz', user: req.session.user,
          csrfToken: req.session.csrfToken, stats, assessments, submissionTrend, maxSubmissions, activities
        });
      } catch (error) { next(error); }
    }
  };
}

module.exports = { createFacultyController };
