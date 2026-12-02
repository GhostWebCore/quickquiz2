ALTER TABLE tbl_student_assessment_attempts
  ADD COLUMN score_earned DECIMAL(10,2) NULL AFTER submitted_at,
  ADD COLUMN score_possible DECIMAL(10,2) NULL AFTER score_earned;
