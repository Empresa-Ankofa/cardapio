USE menu_saas;

ALTER TABLE users
  MODIFY COLUMN role ENUM('OWNER', 'STAFF', 'ADMIN', 'PLATFORM_STAFF') NOT NULL DEFAULT 'OWNER',
  ADD COLUMN admin_permissions JSON NULL AFTER can_view_reports;

CREATE TABLE platform_staff_invitations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email VARCHAR(190) NOT NULL,
  permissions JSON NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_platform_invitation_email (email),
  UNIQUE KEY uq_platform_invitation_token (token_hash),
  KEY idx_platform_invitation_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE platform_payment_methods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  method_type ENUM('IBAN', 'EXPRESS', 'OTHER') NOT NULL,
  label VARCHAR(120) NOT NULL,
  value VARCHAR(500) NOT NULL,
  account_holder VARCHAR(120) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_platform_payment_order (sort_order, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE upgrade_requests
  ADD COLUMN payment_method_id BIGINT UNSIGNED NULL AFTER requested_plan_id,
  ADD COLUMN payment_method_label VARCHAR(120) NULL AFTER payment_method_id,
  ADD COLUMN amount DECIMAL(12,2) NULL AFTER payment_method_label,
  ADD COLUMN currency CHAR(3) NULL AFTER amount,
  ADD COLUMN proof_path VARCHAR(255) NULL AFTER currency,
  ADD KEY idx_upgrade_payment_method (payment_method_id),
  ADD CONSTRAINT fk_upgrade_payment_method FOREIGN KEY (payment_method_id)
    REFERENCES platform_payment_methods (id) ON DELETE SET NULL;