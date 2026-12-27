-- Step 13: Durable sales reports table with row-level security.
CREATE TABLE IF NOT EXISTS sales_reports (
    org_id TEXT NOT NULL,
    report_id TEXT NOT NULL,
    workflow_instance_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    report_year INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'awaiting_approval', 'published', 'refused', 'failed')),
    current_step TEXT NOT NULL DEFAULT 'queued',
    summary_json JSONB,
    approved_by TEXT,
    refused_reason TEXT,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, report_id)
);

CREATE INDEX IF NOT EXISTS sales_reports_org_created_idx
    ON sales_reports (org_id, created_at DESC);

ALTER TABLE sales_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_reports FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sales_reports_tenant_isolation ON sales_reports;
CREATE POLICY sales_reports_tenant_isolation ON sales_reports
    USING (org_id = current_setting('app.org_id', true))
    WITH CHECK (org_id = current_setting('app.org_id', true));

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stockroom_connector') THEN
        GRANT SELECT, INSERT, UPDATE ON sales_reports TO stockroom_connector;
    END IF;
END $$;

