# Step 07: Multi-Tenant MCP Servers and Databases — Notes

## Deployed Server & Resources

- **Worker name:** `learn-mcp-step-07`
- **MCP URL:** `https://learn-mcp-step-07.mcpserver01.workers.dev/mcp`
- **D1 Auth Database:** `learn-mcp-step-07-auth` (`02214139-d9fc-4616-8bc6-d7f748de2697`, bound as `AUTH_DB`)
- **KV Settings Cache:** `learn-mcp-step-07-settings` (`3114fd08af6b4735abbb21efa75cb2b7`, bound as `SETTINGS_KV`)
- **Decision Record:** [TENANCY.md](./TENANCY.md)

## What Was Built

- **Tenant Module (`src/tenant.ts`):** Resolves `{ orgId, userId, role, tier }` from the verified token and re-checks `member` in D1 on every request; exports `tenantKey()`, `tenantObjectName()`, and `createTenantEnvelope()`.
- **Tenant Router (`src/db.ts`):** Routes `shared` vs. `dedicated` tenants transparently and sets transaction-local `app.tenant_id`.
- **Company Tools (`src/company.ts` & `src/index.ts`):** `list_my_companies`, `get_company_settings`, `update_company_settings` (admin-only, KV-cached), `invite_member`, and `remove_member` (admin-only).
- **Cross-Tenant Suite (`test/tenancy/isolation.test.ts`):** 8/8 tests passing (`npm test`).

## Reflection

- **Learned:** I learned how to add multi-tenancy so small organizations share the same database while large enterprise organizations can be routed to their own dedicated database.
- **Hard:** Understanding the full scenario—how it works end-to-end and which actions solve each part of the problem—was hard.
- **Next on my own:** I will read more about multi-tenancy concepts (Book lessons 18.9, 18.10, and 19.7).

