-- Step 07: Tenants registry + per-company settings with FORCE ROW LEVEL SECURITY.

CREATE TABLE IF NOT EXISTS tenants (
	org_id TEXT PRIMARY KEY,
	tier TEXT NOT NULL DEFAULT 'shared' CHECK (tier IN ('shared', 'dedicated')),
	binding_name TEXT NOT NULL DEFAULT 'HYPERDRIVE',
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS company_settings (
	org_id TEXT PRIMARY KEY,
	currency TEXT NOT NULL DEFAULT 'PKR' CHECK (char_length(currency) = 3),
	fiscal_year_start_month INTEGER NOT NULL DEFAULT 7 CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
	sales_threshold NUMERIC(12, 2) NOT NULL DEFAULT 10000 CHECK (sales_threshold >= 0),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON tenants, company_settings TO stockroom_connector;
REVOKE TRUNCATE ON tenants, company_settings FROM PUBLIC;

ALTER TABLE company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_company_settings ON company_settings;
CREATE POLICY tenant_isolation_company_settings ON company_settings
	FOR ALL
	USING (org_id = current_setting('app.tenant_id', true))
	WITH CHECK (org_id = current_setting('app.tenant_id', true));

