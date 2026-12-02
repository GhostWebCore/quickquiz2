ALTER TABLE tbl_users
  ADD COLUMN user_student_id CHAR(11) NULL AFTER user_id,
  ADD KEY idx_tbl_users_student_id (user_student_id);

UPDATE tbl_users
SET user_student_id = NULL
WHERE user_role <> 'student';
