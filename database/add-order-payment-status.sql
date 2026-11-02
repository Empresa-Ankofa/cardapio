USE menu_saas;

ALTER TABLE company_profiles
  ADD COLUMN accepts_postpaid BOOLEAN NOT NULL DEFAULT FALSE AFTER accepts_cash;

ALTER TABLE orders
  MODIFY COLUMN fulfillment ENUM('PICKUP', 'DELIVERY', 'DINE_IN') NOT NULL,
  MODIFY COLUMN payment_type ENUM('TRANSFER', 'CASH', 'POSTPAID') NOT NULL,
  ADD COLUMN table_reference VARCHAR(30) NULL AFTER delivery_address,
  ADD COLUMN payment_status ENUM('UNPAID', 'PAID') NOT NULL DEFAULT 'UNPAID' AFTER payment_type,
  ADD COLUMN paid_method ENUM('CASH', 'CARD', 'TRANSFER', 'OTHER') NULL AFTER payment_status,
  ADD COLUMN paid_by BIGINT UNSIGNED NULL AFTER paid_method,
  ADD COLUMN paid_at TIMESTAMP NULL AFTER paid_by,
  ADD KEY idx_orders_paid_by (paid_by),
  ADD CONSTRAINT fk_orders_paid_by FOREIGN KEY (paid_by) REFERENCES users (id) ON DELETE SET NULL;

UPDATE orders
SET payment_status = 'PAID', paid_method = 'TRANSFER', paid_by = reviewed_by, paid_at = COALESCE(updated_at, created_at)
WHERE payment_type = 'TRANSFER' AND status IN ('APPROVED', 'PREPARING', 'READY', 'COMPLETED');

