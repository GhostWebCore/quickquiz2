ALTER TABLE tbl_assessments
  DROP FOREIGN KEY fk_tbl_assessments_creator,
  DROP INDEX idx_tbl_assessments_created_by,
  ADD CONSTRAINT fk_tbl_assessments_creator_restrict FOREIGN KEY (assessment_created_by)
    REFERENCES tbl_users (user_id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE tbl_assessment_sections
  DROP FOREIGN KEY fk_assessment_sections_assessment,
  ADD CONSTRAINT fk_assessment_sections_assessment_restrict FOREIGN KEY (assessment_id)
    REFERENCES tbl_assessments (assessment_id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE tbl_assessment_questions
  DROP FOREIGN KEY fk_assessment_questions_section,
  ADD CONSTRAINT fk_assessment_questions_section_restrict FOREIGN KEY (section_id)
    REFERENCES tbl_assessment_sections (section_id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE tbl_student_assessment_enrollments
  DROP FOREIGN KEY fk_student_assessment_enrollments_assessment,
  DROP FOREIGN KEY fk_student_assessment_enrollments_student,
  ADD CONSTRAINT fk_student_assessment_enrollments_assessment_restrict FOREIGN KEY (assessment_id)
    REFERENCES tbl_assessments (assessment_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT fk_student_assessment_enrollments_student_restrict FOREIGN KEY (student_id)
    REFERENCES tbl_users (user_id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE tbl_student_assessment_attempts
  DROP FOREIGN KEY fk_student_assessment_attempt_enrollment,
  ADD CONSTRAINT fk_student_assessment_attempt_enrollment_restrict FOREIGN KEY (enrollment_id)
    REFERENCES tbl_student_assessment_enrollments (enrollment_id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE tbl_student_attempt_questions
  DROP FOREIGN KEY fk_student_attempt_questions_attempt,
  DROP FOREIGN KEY fk_student_attempt_questions_question,
  ADD CONSTRAINT fk_student_attempt_questions_attempt_restrict FOREIGN KEY (attempt_id)
    REFERENCES tbl_student_assessment_attempts (attempt_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT fk_student_attempt_questions_question_restrict FOREIGN KEY (question_id)
    REFERENCES tbl_assessment_questions (question_id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE tbl_student_attempt_answers
  DROP FOREIGN KEY fk_student_attempt_answers_question_order,
  ADD CONSTRAINT fk_student_attempt_answers_question_order_restrict FOREIGN KEY (attempt_id, question_id)
    REFERENCES tbl_student_attempt_questions (attempt_id, question_id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE tbl_student_attempt_events
  DROP FOREIGN KEY fk_student_attempt_events_attempt,
  ADD CONSTRAINT fk_student_attempt_events_attempt_restrict FOREIGN KEY (attempt_id)
    REFERENCES tbl_student_assessment_attempts (attempt_id) ON DELETE RESTRICT ON UPDATE CASCADE;
