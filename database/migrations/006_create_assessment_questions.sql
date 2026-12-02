CREATE TABLE IF NOT EXISTS tbl_assessment_sections (
  section_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id BIGINT UNSIGNED NOT NULL,
  section_title VARCHAR(120) NOT NULL,
  section_order INT UNSIGNED NOT NULL DEFAULT 0,
  date_created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (section_id),
  UNIQUE KEY uq_assessment_section_title (assessment_id, section_title),
  KEY idx_assessment_sections_order (assessment_id, section_order),
  CONSTRAINT fk_assessment_sections_assessment FOREIGN KEY (assessment_id)
    REFERENCES tbl_assessments (assessment_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tbl_assessment_questions (
  question_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  section_id BIGINT UNSIGNED NOT NULL,
  question_text TEXT NOT NULL,
  question_type ENUM('MULTIPLE_CHOICE', 'TRUE_FALSE', 'IDENTIFICATION') NOT NULL,
  question_points DECIMAL(7,2) NOT NULL DEFAULT 1.00,
  question_options JSON NULL,
  answer_key TEXT NOT NULL,
  question_order INT UNSIGNED NOT NULL DEFAULT 0,
  date_created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_updated TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (question_id),
  KEY idx_assessment_questions_section_order (section_id, question_order),
  CONSTRAINT fk_assessment_questions_section FOREIGN KEY (section_id)
    REFERENCES tbl_assessment_sections (section_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
