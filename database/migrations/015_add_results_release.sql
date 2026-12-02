ALTER TABLE tbl_student_assessment_attempts
  ADD COLUMN results_released_at DATETIME NULL AFTER score_possible;
