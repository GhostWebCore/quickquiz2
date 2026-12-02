CREATE TABLE IF NOT EXISTS tbl_student_assessment_attempts (
  attempt_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  attempt_status ENUM('IN_PROGRESS', 'COMPLETED', 'TIMED_OUT') NOT NULL DEFAULT 'IN_PROGRESS',
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deadline_at DATETIME NULL,
  submitted_at DATETIME NULL,
  PRIMARY KEY (attempt_id),
  UNIQUE KEY uq_student_assessment_attempt_enrollment (enrollment_id),
  CONSTRAINT fk_student_assessment_attempt_enrollment FOREIGN KEY (enrollment_id)
    REFERENCES tbl_student_assessment_enrollments (enrollment_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tbl_student_attempt_questions (
  attempt_id BIGINT UNSIGNED NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  display_order INT UNSIGNED NOT NULL,
  PRIMARY KEY (attempt_id, question_id),
  UNIQUE KEY uq_student_attempt_question_order (attempt_id, display_order),
  CONSTRAINT fk_student_attempt_questions_attempt FOREIGN KEY (attempt_id)
    REFERENCES tbl_student_assessment_attempts (attempt_id) ON DELETE CASCADE,
  CONSTRAINT fk_student_attempt_questions_question FOREIGN KEY (question_id)
    REFERENCES tbl_assessment_questions (question_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tbl_student_attempt_answers (
  attempt_id BIGINT UNSIGNED NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  answer_text TEXT NOT NULL,
  last_saved_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (attempt_id, question_id),
  CONSTRAINT fk_student_attempt_answers_question_order FOREIGN KEY (attempt_id, question_id)
    REFERENCES tbl_student_attempt_questions (attempt_id, question_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
