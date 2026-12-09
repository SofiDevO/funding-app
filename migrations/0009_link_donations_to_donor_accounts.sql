-- Link authenticated donations to a stable account id. NULL means anonymous.
ALTER TABLE donations ADD COLUMN donor_id TEXT REFERENCES users(id);

-- Preserve ownership for historical donations that match an existing account.
UPDATE donations
SET donor_id = (
  SELECT users.id
  FROM users
  WHERE LOWER(TRIM(users.email)) = LOWER(TRIM(donations.user_email))
  LIMIT 1
)
WHERE donor_id IS NULL
  AND EXISTS (
    SELECT 1
    FROM users
    WHERE LOWER(TRIM(users.email)) = LOWER(TRIM(donations.user_email))
  );

CREATE INDEX idx_donations_donor_id ON donations(donor_id);
