CREATE TABLE IF NOT EXISTS tbl_admins (
  admin_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_firstname VARCHAR(100) NOT NULL,
  admin_middlename VARCHAR(100) NULL,
  admin_lastname VARCHAR(100) NOT NULL,
  admin_birthday DATE NULL,
  admin_contact VARCHAR(30) NULL,
  admin_email VARCHAR(254) NOT NULL,
  admin_password VARCHAR(255) NOT NULL,
  admin_datecreated TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  admin_date_password_change DATETIME NULL DEFAULT NULL,
  admin_last_updated TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (admin_id),
  UNIQUE KEY uq_tbl_admins_email (admin_email)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT IGNORE INTO tbl_admins
  (admin_firstname, admin_middlename, admin_lastname, admin_birthday,
   admin_contact, admin_email, admin_password, admin_datecreated,
   admin_date_password_change, admin_last_updated)
SELECT user_firstname, user_middlename, user_lastname, user_birthday,
  user_contact, user_email, user_password, user_datecreated,
  user_date_password_change, user_last_updated
FROM tbl_users
WHERE user_role = 'admin';

UPDATE tbl_users SET user_password = '' WHERE user_role = 'admin';

DELETE FROM tbl_users
WHERE user_role = 'admin'
  AND NOT EXISTS (
    SELECT 1 FROM tbl_assessments WHERE assessment_created_by = tbl_users.user_id
  )
  AND NOT EXISTS (
    SELECT 1 FROM tbl_student_assessment_enrollments WHERE student_id = tbl_users.user_id
  );
