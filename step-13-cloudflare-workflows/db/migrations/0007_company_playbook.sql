-- Step 10: Per-company playbook data for Skills over MCP with FORCE ROW LEVEL SECURITY.

CREATE TABLE IF NOT EXISTS company_playbooks (
	org_id TEXT PRIMARY KEY,
	sales_target TEXT NOT NULL DEFAULT '100,000 PKR monthly wholesale revenue',
	payment_terms TEXT NOT NULL DEFAULT 'Net 15 after 3 completed prepaid orders',
	signoff_rules TEXT NOT NULL DEFAULT 'Manager approval required for discounts above 10%',
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON company_playbooks TO stockroom_connector;
REVOKE TRUNCATE ON company_playbooks FROM PUBLIC;

ALTER TABLE company_playbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_playbooks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_company_playbooks ON company_playbooks;
CREATE POLICY tenant_isolation_company_playbooks ON company_playbooks
	FOR ALL
	USING (org_id = current_setting('app.tenant_id', true))
	WITH CHECK (org_id = current_setting('app.tenant_id', true));

