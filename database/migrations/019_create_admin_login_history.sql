CREATE TABLE IF NOT EXISTS tbl_admin_login_history (
  login_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id BIGINT UNSIGNED NOT NULL,
  logged_in_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(500) NULL,
  PRIMARY KEY (login_id),
  KEY idx_admin_login_history_admin_time (admin_id, logged_in_at),
  CONSTRAINT fk_admin_login_history_admin FOREIGN KEY (admin_id)
    REFERENCES tbl_admins (admin_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
