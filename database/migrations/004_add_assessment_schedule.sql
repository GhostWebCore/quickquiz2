ALTER TABLE tbl_assessments
  ADD COLUMN assessment_time_start TIME NULL AFTER assessment_date,
  ADD COLUMN assessment_timer SMALLINT UNSIGNED NULL AFTER assessment_time_start,
  ADD COLUMN assessment_time_end DATETIME NULL AFTER assessment_timer;
