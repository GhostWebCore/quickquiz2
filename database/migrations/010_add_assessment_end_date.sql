ALTER TABLE tbl_assessments
  ADD COLUMN assessment_end_date DATE NULL AFTER assessment_date;

UPDATE tbl_assessments
SET assessment_end_date = assessment_date
WHERE assessment_end_date IS NULL;

ALTER TABLE tbl_assessments
  MODIFY COLUMN assessment_end_date DATE NOT NULL,
  MODIFY COLUMN assessment_status ENUM('PENDING', 'PUBLISHED', 'CLOSED', 'DONE') NOT NULL DEFAULT 'PENDING';
