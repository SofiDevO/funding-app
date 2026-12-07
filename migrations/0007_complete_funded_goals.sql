-- ============================================
-- Backfill: metas que ya alcanzaron su objetivo
-- ============================================
-- `DonationRepository.settle()` ahora marca la meta como `completed` en el
-- mismo batch que acredita la donacion. Esta migracion corrige las metas que
-- llegaron al objetivo antes de ese cambio y quedaron `active`.

UPDATE goals
SET status = 'completed',
    updated_at = datetime('now')
WHERE status = 'active'
  AND current_amount >= target_amount;
