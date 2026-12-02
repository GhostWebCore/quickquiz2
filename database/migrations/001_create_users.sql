CREATE TABLE IF NOT EXISTS tbl_users (
  user_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_student_id CHAR(11) NULL,
  user_firstname VARCHAR(100) NOT NULL,
  user_middlename VARCHAR(100) NULL,
  user_lastname VARCHAR(100) NOT NULL,
  user_birthday DATE NULL,
  user_contact VARCHAR(30) NULL,
  user_role ENUM('student', 'parent', 'faculty') NOT NULL,
  user_email VARCHAR(254) NOT NULL,
  user_password VARCHAR(255) NOT NULL,
  user_datecreated TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  user_date_password_change DATETIME NULL DEFAULT NULL,
  user_last_updated TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_tbl_users_email (user_email),
  KEY idx_tbl_users_student_id (user_student_id),
  KEY idx_tbl_users_role (user_role)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
