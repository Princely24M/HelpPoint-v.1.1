CREATE TABLE IF NOT EXISTS email_poll_state (
    mailbox_key VARCHAR(255) NOT NULL,
    last_checked_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL
        DEFAULT CURRENT_TIMESTAMP(3)
        ON UPDATE CURRENT_TIMESTAMP(3),

    PRIMARY KEY (mailbox_key)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

  SHOW TABLES LIKE 'email_poll_state';

