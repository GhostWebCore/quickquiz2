ALTER TABLE tbl_users
  MODIFY COLUMN user_role ENUM('student', 'parent', 'faculty', 'admin') NOT NULL;
