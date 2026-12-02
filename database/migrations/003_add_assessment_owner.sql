ALTER TABLE tbl_assessments
  ADD COLUMN assessment_created_by BIGINT UNSIGNED NULL AFTER assessment_id,
  ADD KEY idx_tbl_assessments_created_by (assessment_created_by),
  ADD UNIQUE KEY uq_assessments_creator_name (assessment_created_by, assessment_name),
  ADD CONSTRAINT fk_tbl_assessments_creator
    FOREIGN KEY (assessment_created_by) REFERENCES tbl_users (user_id)
    ON DELETE SET NULL;
