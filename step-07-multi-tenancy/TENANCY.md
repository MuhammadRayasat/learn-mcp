# Multi-Tenancy Decision Record (Step 07)

## Isolation Model Comparison

| Dimension | Shared Schema + RLS (Pool) | Schema per Tenant (Bridge) | Database / Project per Tenant (Silo) |
| --- | --- | --- | --- |
| **Isolation** | Strong logical isolation enforced by `org_id` + `FORCE ROW LEVEL SECURITY` | Separate Postgres schemas per company | Physical database / Neon project separation |
| **Cost** | Lowest (one database, one Hyperdrive config) | Low-medium (one database, many schemas) | Higher (one Hyperdrive config & Neon DB per dedicated tenant) |
| **Migrations** | Run once across all shared tenants | Must loop over every schema | Must loop over every tenant database |
| **Noisy Neighbours** | Shared compute & IOPS (mitigated by limits) | Shared compute & IOPS | Isolated compute & storage |
| **Backups & Compliance** | Whole-database point-in-time restore | Harder per-tenant restore | Independent backups & regional compliance |

## Decision

- **Default (`shared` tier):** Shared schema with `org_id` in every key and `ENABLE` + `FORCE ROW LEVEL SECURITY` via transaction-local `set_config('app.tenant_id', $1, true)`.
- **Enterprise (`dedicated` tier):** Dedicated Neon database behind its own Hyperdrive config, using the exact same migrations and schema, routed transparently by `forTenant()` in [src/db.ts](./src/db.ts).

## Where Tenant Context Flows

1. **Auth & Membership (`AUTH_DB`):** `resolveTenantContext` reads `userId` and `orgId` from the verified token (never from tool input) and re-checks `member` on **every** request so removed members and demoted admins lose access immediately.
2. **Tools (`src/index.ts`):** Every tool receives `TenantContext` (`{ orgId, userId, role, tier }`); no tool accepts `org_id` or `user_id` as input.
3. **Business DB (`src/db.ts`):** `forTenant(ctx, ...)` routes to the shared or dedicated connection and sets `app.tenant_id` for the transaction only.
4. **KV Cache (`SETTINGS_KV`):** Every key is built with `tenantKey(ctx, ...)` (`org:<orgId>:settings`).
5. **Future Async Work:** `TenantEnvelope` (`{ orgId, userId, requestId }`) and `tenantObjectName(ctx)` standardize Durable Objects, Queues, Workflows, Tasks, and Events in later steps.

## Invitation Limit

Because this server sends no email, `invite_member` writes a `pending` invitation record in D1 (`invitation`), and an invitee accepts it on a signed-in server page (`/accept-invite`) only when their verified email matches the invitation's email.

## Cross-Tenant Test Results

See [test/tenancy/isolation.test.ts](./test/tenancy/isolation.test.ts): verifies removed-member rejection, demoted-admin `403`, KV key isolation, shared vs. dedicated routing, and that no tool schema accepts `org_id` or `user_id`.

