USE menu_saas;

ALTER TABLE company_profiles
  ADD COLUMN accepts_cash BOOLEAN NOT NULL DEFAULT FALSE AFTER offers_delivery;

ALTER TABLE orders
  ADD COLUMN payment_type ENUM('TRANSFER', 'CASH') NOT NULL DEFAULT 'TRANSFER' AFTER currency,
  MODIFY COLUMN proof_path VARCHAR(255) NULL;