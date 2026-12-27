# Step 15 Notes — Events

Live MCP URL: `https://learn-mcp-step-15.mcpserver01.workers.dev/mcp`

## What I built
- Added `db/migrations/0011_event_outbox.sql` (`event_outbox` table with RLS for `org_id`) implementing the transactional outbox pattern.
- Defined two compact, non-PII events in `src/events.ts`:
  - `order.created`: `{ orderId, total, customerName }`
  - `sales.threshold_reached`: `{ month, total, threshold }`
- Added queue-backed outbox publishing (`learn-mcp-step-15-events`), unique `eventId` deduplication (`deliverEventOnce`), strict company scoping, and SSRF protection for webhook URLs (`isSafeWebhookUrl`).
- Added `list_recent_events` as the fallback tool for clients that do not yet support Beta MCP Events, plus `emit_test_event` for easy manual testing.

## Design trade-off: Where subscriptions live
- **Per-user `UserState` Durable Object (Step 11):** Simple and naturally scoped to one user, but a company-wide event like `sales.threshold_reached` must look up every subscribed user in the company to fan out.
- **Per-company Durable Object:** Single place to fan out company-wide events, but holds all members' subscriptions together and requires careful per-member revocation checks.

## Deployed URL & Screenshots
- Worker URL: `https://learn-mcp-step-15.mcpserver01.workers.dev/mcp`
- Screenshots in `step-15-events/`:
  - `claude.png`
  - `chatgpt.png`

## Reflection
- What I learned: I learned about adding the concept of alerts with proper error handling.
- What was hard and how I got past it: Nothing was hard.
- What I will learn next on my own: I will revise it.

