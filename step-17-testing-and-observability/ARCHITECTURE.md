# Architecture Boundaries — Stockroom MCP Server (`learn-mcp-step-17`)

As coding agents make more changes over time, these boundaries keep the server safe and maintainable. `npm run check:arch` enforces them automatically.

## Allowed dependencies

1. **Database driver (`pg`)**: Only `src/db.ts` may open connections or import `pg` runtime classes (`Client`, `Pool`). Tools in `src/index.ts` and domain helpers must receive a tenant-scoped `runDb` callback created by `forTenant(...)`.
2. **Widgets (`widgets/**`)**: Browser code must never import server-only modules (`cloudflare:workers`, `pg`, `src/db.ts`, `src/auth.ts`, `src/security.ts`).
3. **Auth database (`AUTH_DB`)**: Used strictly for Better Auth, companies, roles, and live membership re-checks — never for business orders/products.
4. **Background work (Queues, Workflows, Tasks, Events)**: Every message/param carries a `TenantEnvelope` created from the verified request, and re-checks live D1 membership/role before any consequential write.
5. **Untrusted text**: Outsider-written text (CSV imports, names, notes) is always wrapped as data (`wrapUntrustedData`) and never treated as instructions.

