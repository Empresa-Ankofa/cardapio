USE menu_saas;

CREATE TABLE company_payment_methods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  company_owner_id BIGINT UNSIGNED NOT NULL,
  method_type ENUM('IBAN', 'EXPRESS', 'OTHER') NOT NULL,
  label VARCHAR(120) NOT NULL,
  value VARCHAR(500) NOT NULL,
  account_holder VARCHAR(120) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_payment_methods_owner_order (company_owner_id, sort_order, id),
  CONSTRAINT fk_payment_methods_owner FOREIGN KEY (company_owner_id)
    REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO company_payment_methods (company_owner_id, method_type, label, value, sort_order)
SELECT user_id, 'OTHER', 'Dados de transferência', payment_instructions, 0
FROM company_profiles
WHERE payment_instructions IS NOT NULL AND CHAR_LENGTH(TRIM(payment_instructions)) > 0;

ALTER TABLE orders
  ADD COLUMN payment_method_id BIGINT UNSIGNED NULL AFTER currency,
  ADD COLUMN payment_method_label VARCHAR(120) NULL AFTER payment_method_id,
  ADD KEY idx_orders_payment_method (payment_method_id),
  ADD CONSTRAINT fk_orders_payment_method FOREIGN KEY (payment_method_id)
    REFERENCES company_payment_methods (id) ON DELETE SET NULL;