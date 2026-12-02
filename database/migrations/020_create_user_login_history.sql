CREATE TABLE IF NOT EXISTS tbl_user_login_history (
  login_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  logged_in_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ip_address VARCHAR(45) NULL,
  city VARCHAR(100) NULL,
  region VARCHAR(100) NULL,
  country VARCHAR(100) NULL,
  user_agent VARCHAR(500) NULL,
  PRIMARY KEY (login_id),
  KEY idx_user_login_history_user_time (user_id, logged_in_at),
  CONSTRAINT fk_user_login_history_user FOREIGN KEY (user_id)
    REFERENCES tbl_users (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
