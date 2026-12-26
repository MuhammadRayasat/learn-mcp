# Step 06: Production Data Tools on Neon — Notes

## Deployed Server & Resources

- **Worker name:** `learn-mcp-step-06`
- **MCP URL:** `https://learn-mcp-step-06.mcpserver01.workers.dev/mcp`
- **D1 Auth Database:** `learn-mcp-step-06-auth` (`d906d44b-0779-40a3-a755-8556486ab458`, bound as `AUTH_DB`)
- **Business Database:** Neon Postgres (`step-06` branch, `stockroom_connector` least-privilege role with `NOBYPASSRLS`, Hyperdrive with query caching off)

## Production Controls & Security Design

- **Hyperdrive Pooling & Caching Off:** Hyperdrive pools short-lived Worker connections to Neon. Query caching is **disabled** (`"caching": { "disabled": true }` in `hyperdrive.json`) because a cache that does not see `app.tenant_id` could serve one company's cached rows to another company.
- **Least-Privilege Role (`stockroom_connector`):** Created in `db/migrations/0004_connector_role_and_rls.sql` with `NOBYPASSRLS` and `SELECT, INSERT, UPDATE, DELETE` only (no DDL, no `TRUNCATE`).
- **Transaction-Local Tenant Context (`forTenant`):** Every tool runs inside `BEGIN ... SELECT set_config('app.tenant_id', $1, true) ... COMMIT` in [src/db.ts](./src/db.ts) using the `orgId` from the verified token so pooled connections never leak tenant context across requests.
- **Forced Row-Level Security (`ENABLE` + `FORCE`):** Applied to `customers`, `categories`, `products`, `orders`, and `order_items`, failing closed when `app.tenant_id` is unset.
- **Which Check Catches Which Bug:**
  - A missing `set_config` / query outside `forTenant` or a broken `WITH CHECK (true)` policy is caught by a **cross-tenant data matrix test**.
  - A query missing `WHERE org_id = $1` is hidden by RLS at runtime, so it is caught by the **static query guard** in [test/index.test.ts](./test/index.test.ts).

## How to Run, Migrate, Seed, and Test

- **Apply Neon migrations (including RLS + `stockroom_connector`):** `npm run db:migrate`
- **Seed demo data into your org:** `npm run db:seed -- <your-org-id>`
- **Typecheck:** `npm run typecheck`
- **Tests:** `npm test`

## Reflection

- **Learned:** I learned to represent data in chunks (pagination and summaries) from an MCP server instead of sending a whole list in one chat.
- **Hard:** Still understanding the full production database and RLS concept is hard.
- **Next on my own:** I will try to learn how MCP tool calling works in depth in today's session.

