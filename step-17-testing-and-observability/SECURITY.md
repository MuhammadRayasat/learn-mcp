# Security Threat Model — Stockroom MCP Server (`learn-mcp-step-16`)

## 1. Assets to protect
- Company sales data (`customers`, `products`, `orders`, `order_items`, `sales_reports`) isolated per `org_id`.
- Authentication & authorization state (`AUTH_DB`, `BETTER_AUTH_SECRET`, `DATABASE_URL`).
- Background job integrity (Cloudflare Queues, Workflows, MCP Tasks, event outbox).
- Per-user rate-limit and draft state (`UserState` Durable Object).

## 2. Attackers & entry points
- **Unauthenticated caller** hitting `/mcp` directly.
- **Malicious member / revoked user** replaying an old token, task ID, or confirmation token.
- **Cross-tenant attacker** guessing another company's `reportId`, `taskId`, or `importId`.
- **Indirect prompt injection** via CSV imports, customer/product names, notes, or event payloads.
- **SSRF attacker** supplying `http://localhost` or private IP webhook URLs.

## 3. Top risks, mitigations & proving tests

| Risk | Severity | Mitigation | Proving test |
| --- | --- | --- | --- |
| Token for another server (audience confusion) or expired token | High | `verifyTokenClaims` checks `iss`, `aud` (this server only), `exp`, `sub`; `requireMcpAuth` enforces 401 on `/mcp` | `test/security.test.ts` + `test/index.test.ts` |
| Cross-tenant data leak via guessed ID | Critical | PostgreSQL RLS (`org_id`) + tenant envelope in queues/workflows/events + identical `notFound` responses | `test/tenancy/isolation.test.ts` + `test/tasks.test.ts` + `test/events.test.ts` |
| Destructive action replayed or run without confirmation | High | HMAC-SHA256 sealed confirmation tokens (`createConfirmationToken` / `verifyConfirmationToken`) bound to `orgId`, `userId`, `toolName`, `targetId`, `exp` with constant-time compare | `test/security.test.ts` |
| Authority revoked while background job runs | High | Queue consumer, workflow publish step, and `tasks_update` re-check live D1 membership/role before acting | `test/queues.test.ts` + `test/workflows.test.ts` + `test/tasks.test.ts` |
| Prompt injection in imported/outsider text | High | `wrapUntrustedData` labels outsider text as `[UNTRUSTED_DATA]` and strips control chars; server checks never rely on model intent | `test/security.test.ts` |
| Secrets leaked in logs or tool outputs | High | `redactSecrets` scrubs connection strings, bearer tokens, and secret assignments in audit entries | `test/security.test.ts` |
| Webhook SSRF | Medium | `isSafeWebhookUrl` requires `https://` and blocks `localhost`, `.local`, loopback, and private IP ranges | `test/events.test.ts` |
| Abuse / burst writes | Medium | `UserState` Durable Object enforces 20 write calls/min per `(orgId, userId)` | `test/durable-objects.test.ts` |

