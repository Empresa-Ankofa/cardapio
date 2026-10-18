ALTER TABLE pending_registrations
  CHANGE COLUMN code_hash token_hash CHAR(64) NOT NULL;