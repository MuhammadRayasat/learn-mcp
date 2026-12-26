# Step 08: Search by Meaning with pgvector — Notes

## Deployed Server & Resources

- **Worker name:** `learn-mcp-step-08`
- **MCP URL:** `https://learn-mcp-step-08.mcpserver01.workers.dev/mcp`
- **D1 Auth Database:** `learn-mcp-step-08-auth` (`1a14f884-7601-497a-b0d3-7bcd46aaddd4`, bound as `AUTH_DB`)
- **KV Settings Cache:** `learn-mcp-step-08-settings` (`247d47002ca04f9db2117b48da7d96d3`, bound as `SETTINGS_KV`)
- **Workers AI Binding:** `AI` (`@cf/baai/bge-m3`, 1,024 dimensions)

## Why Same Model & Threshold Matter

- **Same embedding model (`@cf/baai/bge-m3`):** Passages and questions must be embedded by the exact same model so their 1,024-dimensional vectors live in the same semantic space.
- **Similarity threshold (`0.45`) & abstaining:** Without a threshold, cosine search always returns the nearest passage—even for unrelated questions like dress code or annual leave. Below `0.45`, `search_sales_policy` returns `abstained: true` and instructs the model to say the policies do not cover the question.
- **Tenant isolation:** `policy_documents` and `policy_passages` carry `org_id` in every key and enforce `ENABLE` + `FORCE ROW LEVEL SECURITY` inside `forTenant()`.
- **HNSW index & cost:** `policy_passages_embedding_hnsw_idx` (`vector_cosine_ops`) is created in `0006_pgvector_policies.sql`; at small sizes (<1,000 passages) Postgres may choose a sequential scan, and HNSW speeds up search as tables grow. At 1,024 `float4` dims (~4 KB/vector), 1,000 passages use ~4 MB of vector storage and fit easily within Workers AI's daily free allowance.

## How to Run, Embed, Eval, and Test

- **Apply Neon migrations:** `npm run db:migrate`
- **Embed sample policies & products:** `npm run embed` (or `npm run embed -- <your-org-id>`)
- **Run retrieval eval:** `npm run eval:retrieval` (`10/10` top-3 + `2/2` abstentions)
- **Typecheck & Tests:** `npm run typecheck && npm test`

## Reflection

- **Learned:** I learned about semantic searching by meaning with pgvector and embeddings.
- **Hard:** Understanding accurately how and why everything fits together in code is still hard.
- **Next on my own:** I will revise Steps 01–08 and review the book lessons.

