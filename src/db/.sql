-- migrations/001_create_payments.sql

CREATE TYPE payment_status AS ENUM (
    'pending',
    'processing',
    'success',
    'failed'
);

CREATE TABLE payments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key VARCHAR(255) UNIQUE NOT NULL,
    amount          DECIMAL(15, 2) NOT NULL CHECK (amount > 0),
    currency        VARCHAR(3) NOT NULL,
    status          payment_status NOT NULL DEFAULT 'pending',
    gateway_ref     VARCHAR(255),
    retry_count     INT NOT NULL DEFAULT 0,
    max_retries     INT NOT NULL DEFAULT 3,
    next_retry_at   TIMESTAMPTZ,
    locked_until    TIMESTAMPTZ,
    locked_by       VARCHAR(255),
    metadata        JSONB DEFAULT '{}',
    error_message   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at    TIMESTAMPTZ
);

CREATE INDEX idx_payments_status ON payments(status);
CREATE INDEX idx_payments_next_retry ON payments(next_retry_at) 
    WHERE status = 'pending' AND next_retry_at IS NOT NULL;
CREATE INDEX idx_payments_idempotency ON payments(idempotency_key);

-- Idempotency keys table (stores response for replay)
CREATE TABLE idempotency_keys (
    key             VARCHAR(255) PRIMARY KEY,
    payment_id      UUID REFERENCES payments(id),
    request_hash    VARCHAR(64) NOT NULL,
    response        JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at      TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours'
);

CREATE INDEX idx_idempotency_expires ON idempotency_keys(expires_at);

-- Payment events log (audit trail)
CREATE TABLE payment_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id      UUID NOT NULL REFERENCES payments(id),
    event_type      VARCHAR(50) NOT NULL,
    from_status     payment_status,
    to_status       payment_status,
    details         JSONB DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_events_payment ON payment_events(payment_id);
