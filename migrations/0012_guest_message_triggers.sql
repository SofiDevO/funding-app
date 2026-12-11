-- Anonymous (guest) payments also grant message triggers, so a guest donor
-- can publish to the stream from the thank-you page. donor_id becomes
-- nullable; ON DELETE SET NULL keeps triggers whose account was removed.

CREATE TABLE message_triggers_new (
  id TEXT PRIMARY KEY,
  donor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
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

INSERT INTO message_triggers_new
  (id, donor_id, donation_id, tip_order_id, message, status, created_at, used_at)
SELECT id, donor_id, donation_id, tip_order_id, message, status, created_at, used_at
FROM message_triggers;

DROP TABLE message_triggers;
ALTER TABLE message_triggers_new RENAME TO message_triggers;

CREATE UNIQUE INDEX idx_message_triggers_donation
  ON message_triggers(donation_id) WHERE donation_id IS NOT NULL;
CREATE UNIQUE INDEX idx_message_triggers_tip_order
  ON message_triggers(tip_order_id) WHERE tip_order_id IS NOT NULL;
CREATE INDEX idx_message_triggers_donor_status
  ON message_triggers(donor_id, status, created_at DESC);

-- Backfill still-unused guest entitlements (consumed ones already carry a
-- message on the source row and stay out).
INSERT OR IGNORE INTO message_triggers
  (id, donor_id, donation_id, message, status, created_at)
SELECT 'guest-donation-' || d.id, NULL, d.id, NULL, 'available', d.created_at
FROM donations d
WHERE d.donor_id IS NULL
  AND d.status = 'completed'
  AND (d.message IS NULL OR TRIM(d.message) = '');

INSERT OR IGNORE INTO message_triggers
  (id, donor_id, tip_order_id, message, status, created_at)
SELECT 'guest-tip-' || o.id, NULL, o.id, NULL, 'available', o.created_at
FROM tip_orders o
WHERE o.donor_id IS NULL
  AND o.status = 'completed'
  AND (o.message IS NULL OR TRIM(o.message) = '');
