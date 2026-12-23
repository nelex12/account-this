ALTER TABLE telegram_deliveries DROP CONSTRAINT telegram_deliveries_kind_check;
ALTER TABLE telegram_deliveries ADD CONSTRAINT telegram_deliveries_kind_check
    CHECK (kind IN ('session', 'overdue', 'suspicious_sync'));

DROP INDEX idx_notifications_session_time;
CREATE INDEX idx_notifications_telegram_time ON notifications (company_id, occurred_at, id)
WHERE type IN ('SessionReuseDetected', 'SuspiciousSync');
