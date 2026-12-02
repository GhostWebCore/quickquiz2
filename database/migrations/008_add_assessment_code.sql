ALTER TABLE tbl_assessments
  ADD COLUMN assessment_code CHAR(8) NULL AFTER assessment_id;

UPDATE tbl_assessments
SET assessment_code = UPPER(SUBSTRING(REPLACE(UUID(), '-', ''), 1, 8))
WHERE assessment_code IS NULL;

ALTER TABLE tbl_assessments
  MODIFY COLUMN assessment_code CHAR(8) NOT NULL,
  ADD UNIQUE KEY uq_assessments_assessment_code (assessment_code);
