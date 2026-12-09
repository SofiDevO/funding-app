-- Persist the amount credited to the goal. The Stripe webhook computes
-- `intendedAmount ?? amount_total`; the gross amount stays in `donations.amount`.
-- Historical rows fall back to the gross amount because the intended amount was
-- never stored.
ALTER TABLE donations ADD COLUMN credited REAL;

UPDATE donations
SET credited = amount
WHERE credited IS NULL;
