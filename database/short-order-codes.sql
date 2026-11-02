USE menu_saas;

ALTER TABLE orders
  MODIFY COLUMN order_code VARCHAR(8) NOT NULL;