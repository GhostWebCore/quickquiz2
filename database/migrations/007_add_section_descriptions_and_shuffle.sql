ALTER TABLE tbl_assessment_sections
  ADD COLUMN section_description TEXT NULL AFTER section_title;

ALTER TABLE tbl_assessments
  ADD COLUMN assessment_shuffle_questions BOOLEAN NOT NULL DEFAULT FALSE AFTER assessment_status;
