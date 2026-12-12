ALTER TABLE companies ADD COLUMN return_due_hours INTEGER CHECK (return_due_hours BETWEEN 1 AND 8760);

CREATE TABLE telegram_link_codes (
    owner_id UUID PRIMARY KEY REFERENCES users(id),
    code_hash BYTEA NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE telegram_bindings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL UNIQUE REFERENCES users(id),
    chat_id BIGINT NOT NULL CHECK (chat_id > 0),
    linked_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    linked_after_notification_id BIGINT NOT NULL
);

CREATE TABLE telegram_deliveries (
    binding_id UUID NOT NULL REFERENCES telegram_bindings(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('session', 'overdue')),
    source_id BIGINT NOT NULL,
    retry_at TIMESTAMPTZ NOT NULL,
    finished BOOLEAN NOT NULL,
    PRIMARY KEY (binding_id, kind, source_id)
);

CREATE INDEX idx_notifications_session_time ON notifications (company_id, occurred_at, id)
WHERE type = 'SessionReuseDetected';

CREATE OR REPLACE VIEW tool_current_holders AS
SELECT DISTINCT ON (tool_id)
    tool_id, worker_id, action, qr_timestamp, created_at, id AS rental_id
FROM rental_logs
WHERE validation_flag = 'VALID' AND tool_id IS NOT NULL
ORDER BY tool_id, qr_timestamp DESC, id DESC;
