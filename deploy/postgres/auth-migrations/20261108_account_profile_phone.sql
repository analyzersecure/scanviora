ALTER TABLE auth."user"
  ADD COLUMN IF NOT EXISTS phone text;
