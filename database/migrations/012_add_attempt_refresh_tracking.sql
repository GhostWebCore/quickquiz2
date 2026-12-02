ALTER TABLE tbl_student_assessment_attempts
  ADD COLUMN attempt_token CHAR(64) NULL AFTER deadline_at;

CREATE TABLE IF NOT EXISTS tbl_student_attempt_events (
  event_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  attempt_id BIGINT UNSIGNED NOT NULL,
  event_type ENUM('WINDOW_BLUR', 'DOCUMENT_HIDDEN') NOT NULL,
  observed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id),
  KEY idx_student_attempt_events_attempt_time (attempt_id, observed_at),
  CONSTRAINT fk_student_attempt_events_attempt FOREIGN KEY (attempt_id)
    REFERENCES tbl_student_assessment_attempts (attempt_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
