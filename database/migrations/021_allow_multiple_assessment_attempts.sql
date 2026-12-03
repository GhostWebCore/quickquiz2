ALTER TABLE tbl_student_assessment_attempts
  ADD INDEX idx_student_assessment_attempt_enrollment (enrollment_id);

ALTER TABLE tbl_student_assessment_attempts
  DROP INDEX uq_student_assessment_attempt_enrollment;
