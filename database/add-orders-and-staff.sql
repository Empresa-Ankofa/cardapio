USE menu_saas;

ALTER TABLE users
  MODIFY COLUMN role ENUM('OWNER', 'STAFF', 'ADMIN') NOT NULL DEFAULT 'OWNER',
  ADD COLUMN company_owner_id BIGINT UNSIGNED NULL AFTER role,
  ADD KEY idx_users_company_owner (company_owner_id),
  ADD CONSTRAINT fk_users_company_owner FOREIGN KEY (company_owner_id)
    REFERENCES users (id) ON DELETE CASCADE;

ALTER TABLE company_profiles
  ADD COLUMN offers_delivery BOOLEAN NOT NULL DEFAULT FALSE AFTER profile_image_url,
  ADD COLUMN payment_instructions VARCHAR(500) NULL AFTER offers_delivery;

CREATE TABLE staff_invitations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_owner_id BIGINT UNSIGNED NOT NULL,
  email VARCHAR(190) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_staff_invitation_email (company_owner_id, email),
  UNIQUE KEY uq_staff_invitation_token (token_hash),
  KEY idx_staff_invitation_expires (expires_at),
  CONSTRAINT fk_staff_invitation_owner FOREIGN KEY (company_owner_id)
    REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  menu_id BIGINT UNSIGNED NULL,
  menu_name VARCHAR(160) NOT NULL,
  company_owner_id BIGINT UNSIGNED NOT NULL,
  order_code CHAR(8) NOT NULL,
  tracking_token_hash CHAR(64) NOT NULL,
  customer_name VARCHAR(120) NOT NULL,
  customer_phone VARCHAR(40) NOT NULL,
  fulfillment ENUM('PICKUP', 'DELIVERY') NOT NULL,
  delivery_address VARCHAR(500) NULL,
  total DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'AOA',
  proof_path VARCHAR(255) NOT NULL,
  status ENUM('PENDING', 'APPROVED', 'REJECTED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
  rejection_reason VARCHAR(500) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_orders_code (order_code),
  UNIQUE KEY uq_orders_tracking_token (tracking_token_hash),
  KEY idx_orders_owner_status_created (company_owner_id, status, created_at),
  KEY idx_orders_menu (menu_id),
  CONSTRAINT chk_orders_total CHECK (total >= 0),
  CONSTRAINT fk_orders_menu FOREIGN KEY (menu_id) REFERENCES menus (id) ON DELETE SET NULL,
  CONSTRAINT fk_orders_owner FOREIGN KEY (company_owner_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_orders_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE order_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  item_name VARCHAR(160) NOT NULL,
  unit_price DECIMAL(12,2) NOT NULL,
  quantity SMALLINT UNSIGNED NOT NULL,
  line_total DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_order_items_order (order_id),
  CONSTRAINT chk_order_item_price CHECK (unit_price >= 0),
  CONSTRAINT chk_order_item_quantity CHECK (quantity > 0),
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;