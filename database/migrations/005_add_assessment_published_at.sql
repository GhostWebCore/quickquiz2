ALTER TABLE tbl_assessments
  ADD COLUMN assessment_published_at DATETIME NULL AFTER assessment_time_end;
