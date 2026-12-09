-- A Tip order needs a stable owner so its message trigger can only appear in
-- the matching donor dashboard. Older orders are linked by normalized email.
ALTER TABLE tip_orders ADD COLUMN donor_id TEXT REFERENCES users(id);

UPDATE tip_orders
SET donor_id = (
  SELECT users.id
  FROM users
  WHERE LOWER(TRIM(users.email)) = LOWER(TRIM(tip_orders.user_email))
  LIMIT 1
)
WHERE donor_id IS NULL
  AND EXISTS (
    SELECT 1
    FROM users
    WHERE LOWER(TRIM(users.email)) = LOWER(TRIM(tip_orders.user_email))
  );

CREATE INDEX idx_tip_orders_donor_id ON tip_orders(donor_id);

-- One paid transaction grants at most one message trigger. A NULL message is
-- an unused trigger; used messages are copied to donations/tip_orders so the
-- existing public recognition wall remains the source for published text.
CREATE TABLE message_triggers (
  id TEXT PRIMARY KEY,
  donor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  donation_id TEXT REFERENCES donations(id) ON DELETE CASCADE,
  tip_order_id TEXT REFERENCES tip_orders(id) ON DELETE CASCADE,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'available'
    CHECK(status IN ('available', 'queued', 'wall_only', 'sent')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  used_at TEXT,
  CHECK (
    (donation_id IS NOT NULL AND tip_order_id IS NULL)
    OR (donation_id IS NULL AND tip_order_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX idx_message_triggers_donation
  ON message_triggers(donation_id) WHERE donation_id IS NOT NULL;
CREATE UNIQUE INDEX idx_message_triggers_tip_order
  ON message_triggers(tip_order_id) WHERE tip_order_id IS NOT NULL;
CREATE INDEX idx_message_triggers_donor_status
  ON message_triggers(donor_id, status, created_at DESC);

-- Backfill one entitlement for each completed contribution owned by an
-- existing account. Messages already published stay consumed; blank messages
-- become available. Anonymous contributions cannot be placed in a dashboard.
INSERT OR IGNORE INTO message_triggers
  (id, donor_id, donation_id, message, status, used_at)
SELECT
  'legacy-donation-' || d.id,
  d.donor_id,
  d.id,
  NULLIF(TRIM(d.message), ''),
  CASE WHEN NULLIF(TRIM(d.message), '') IS NULL THEN 'available' ELSE 'wall_only' END,
  CASE WHEN NULLIF(TRIM(d.message), '') IS NULL THEN NULL ELSE d.created_at END
FROM donations d
WHERE d.status = 'completed' AND d.donor_id IS NOT NULL;

INSERT OR IGNORE INTO message_triggers
  (id, donor_id, tip_order_id, message, status, used_at)
SELECT
  'legacy-tip-' || o.id,
  o.donor_id,
  o.id,
  NULLIF(TRIM(o.message), ''),
  CASE WHEN NULLIF(TRIM(o.message), '') IS NULL THEN 'available' ELSE 'wall_only' END,
  CASE WHEN NULLIF(TRIM(o.message), '') IS NULL THEN NULL ELSE o.created_at END
FROM tip_orders o
WHERE o.status = 'completed' AND o.donor_id IS NOT NULL;
