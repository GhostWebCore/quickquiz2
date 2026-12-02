CREATE TABLE IF NOT EXISTS tbl_assessments (
  assessment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_name VARCHAR(150) NOT NULL,
  assessment_type ENUM('QUIZ', 'EXAM') NOT NULL,
  assessment_date DATE NOT NULL,
  assessment_status ENUM('PENDING', 'PUBLISHED', 'CLOSED') NOT NULL DEFAULT 'PENDING',
  date_created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (assessment_id),
  KEY idx_tbl_assessments_date_created (date_created),
  KEY idx_tbl_assessments_status (assessment_status)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
