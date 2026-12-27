-- Step 15: Transactional event outbox table with row-level security.
CREATE TABLE IF NOT EXISTS event_outbox (
    org_id TEXT NOT NULL,
    event_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('order.created', 'sales.threshold_reached')),
    payload_json JSONB NOT NULL,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, event_id)
);

CREATE INDEX IF NOT EXISTS event_outbox_org_created_idx
    ON event_outbox (org_id, created_at DESC);

ALTER TABLE event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_outbox FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS event_outbox_tenant_isolation ON event_outbox;
CREATE POLICY event_outbox_tenant_isolation ON event_outbox
    USING (org_id = current_setting('app.org_id', true))
    WITH CHECK (org_id = current_setting('app.org_id', true));

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stockroom_connector') THEN
        GRANT SELECT, INSERT, UPDATE ON event_outbox TO stockroom_connector;
    END IF;
END $$;

