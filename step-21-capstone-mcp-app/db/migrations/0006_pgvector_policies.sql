-- Step 08: pgvector extension, policy_documents, policy_passages (1024-dim), and product descriptions.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS policy_documents (
	org_id TEXT NOT NULL,
	document_id TEXT NOT NULL,
	title TEXT NOT NULL,
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	PRIMARY KEY (org_id, document_id)
);

CREATE TABLE IF NOT EXISTS policy_passages (
	org_id TEXT NOT NULL,
	document_id TEXT NOT NULL,
	line INTEGER NOT NULL CHECK (line > 0),
	content TEXT NOT NULL,
	embedding vector(1024) NOT NULL,
	PRIMARY KEY (org_id, document_id, line),
	FOREIGN KEY (org_id, document_id)
		REFERENCES policy_documents (org_id, document_id)
		ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS policy_passages_embedding_hnsw_idx
	ON policy_passages
	USING hnsw (embedding vector_cosine_ops);

ALTER TABLE products ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS description_embedding vector(1024);

GRANT SELECT, INSERT, UPDATE, DELETE ON policy_documents, policy_passages TO stockroom_connector;
REVOKE TRUNCATE ON policy_documents, policy_passages FROM PUBLIC;

ALTER TABLE policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_documents FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy_documents ON policy_documents;
CREATE POLICY tenant_isolation_policy_documents ON policy_documents
	FOR ALL
	USING (org_id = current_setting('app.tenant_id', true))
	WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE policy_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE policy_passages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_policy_passages ON policy_passages;
CREATE POLICY tenant_isolation_policy_passages ON policy_passages
	FOR ALL
	USING (org_id = current_setting('app.tenant_id', true))
	WITH CHECK (org_id = current_setting('app.tenant_id', true));

