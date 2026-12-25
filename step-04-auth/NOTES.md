# Step 04: Adding Authorization with Better Auth and D1 — Notes

## Deployed Server

- **Worker name:** `learn-mcp-step-04`
- **MCP URL:** `https://learn-mcp-step-04.mcpserver01.workers.dev/mcp`
- **KV Namespace:** `learn-mcp-step-04-notes` (`5f69aeaf0ba44de58d2e3faddd080d9c`, bound as `NOTES`)
- **D1 Auth Database:** `learn-mcp-step-04-auth` (`0deb264a-837e-45e3-b498-e3d4b08e59fa`, bound as `AUTH_DB`)

## How Auth & Isolation Work

- **OAuth 2.1 + CIMD:** `better-auth` with `jwt()`, `organization()`, `mcp()` (bound to `resource: "<baseURL>/mcp"`), and `cimd()` (`mcp-2026-07-28` profile, DCR kept as fallback).
- **Token Verification:** `requireMcpAuth` validates the JWT signature, issuer, expiry, and audience (`.../mcp`), returning `401` with `WWW-Authenticate` when missing.
- **Tenant & Role Resolution:** `resolveTenantContext` reads `userId` from the verified token (`claims.sub`) and looks up the user's company and role in D1 `member` on every request—never from tool arguments.
- **Per-User KV Scoping:** Every note key is prefixed with `org:<orgId>:user:<userId>:note:<noteId>`.
- **Admin Role Check:** `list_company_members` checks `tenant.role` and returns a `403 Forbidden` error for `member` users.
- **CIMD Security:** `createSafeMetadataFetch` enforces HTTPS, blocks private/special-use hosts, refuses redirects (`301`, `302`, `303`, `307`, `308`), and allows `304 Not Modified` for conditional revalidation.

## How to Run, Test, and Deploy

- **Typecheck:** `npm run typecheck`
- **Tests:** `npm test` (tests 401 `WWW-Authenticate`, per-user isolation, 403 admin check, and CIMD redirect/304 rules)
- **Local dev:** `npx cf dev`
- **Deploy:** `npx cf deploy`

## Reflection

- **Learned:** I learned how to protect an MCP server from unauthorized access and protect admin tools from regular members.
- **Hard:** Understanding the OAuth and role concepts took some time.
- **Next on my own:** I will explore more about Cloudflare Workers, D1, and secrets.

