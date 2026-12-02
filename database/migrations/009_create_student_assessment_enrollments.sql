CREATE TABLE IF NOT EXISTS tbl_student_assessment_enrollments (
  enrollment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  enrollment_status ENUM('ENROLLED', 'IN_PROGRESS', 'COMPLETED') NOT NULL DEFAULT 'ENROLLED',
  enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_updated TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (enrollment_id),
  UNIQUE KEY uq_student_assessment_enrollment (student_id, assessment_id),
  KEY idx_student_assessment_enrollments_date (student_id, enrolled_at),
  CONSTRAINT fk_student_assessment_enrollments_assessment FOREIGN KEY (assessment_id)
    REFERENCES tbl_assessments (assessment_id) ON DELETE CASCADE,
  CONSTRAINT fk_student_assessment_enrollments_student FOREIGN KEY (student_id)
    REFERENCES tbl_users (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
