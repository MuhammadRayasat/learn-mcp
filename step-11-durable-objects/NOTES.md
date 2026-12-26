# Step 11: Per-User State with Durable Objects — Notes

## Deployed Server & Resources

- **Worker name:** `learn-mcp-step-11`
- **MCP URL:** `https://learn-mcp-step-11.mcpserver01.workers.dev/mcp`
- **D1 Auth Database:** `learn-mcp-step-11-auth` (`07f28bd4-90b6-40d4-b7ba-d639ae396484`, bound as `AUTH_DB`)
- **KV Settings Cache:** `learn-mcp-step-11-settings` (`b4e6793df62b43c79398ded2ed5468d2`, bound as `SETTINGS_KV`)
- **Durable Object:** `UserState` (SQLite storage, exported via `exports.UserState` and accessed via `ctx.exports.UserState`)

## How `UserState` Works

- **Stateless MCP + Stateful Object:** The `/mcp` handler stays stateless (`createMcpHandler`), while per-user application state lives in `UserState` named by `tenantObjectName(ctx, "user:" + ctx.userId)` (`org:<orgId>:user:<userId>`), derived only from the verified token.
- **Draft Order Flow:** `add_to_draft`, `view_draft`, `clear_draft`, and `submit_draft` store the draft in `UserState`; `submit_draft` creates the real order in Neon and clears the draft only after Neon succeeds.
- **Exact Rate Limit (20 write calls/min):** Every write tool calls `checkAndConsumeWriteLimit(20, 60_000)` inside `UserState`, returning a recoverable error with `retryAfterSeconds` when exceeded.
- **24-Hour Alarm:** `addToDraft` schedules `setAlarm(Date.now() + 24h)` so untouched drafts clean up automatically even when no requests arrive.

## How to Run, Check Namespace, and Test

- **Typecheck & Tests:** `npm run typecheck && npm test`
- **List Durable Object namespaces:** `npx cf durable-objects namespaces list`

## Reflection

- **Learned:** I learned about traffic controlling (per-user rate limiting) and per-user draft state with Durable Objects.
- **Hard:** Nothing was hard in this step.
- **Next on my own:** I will explore other optimizing and rate-limiting techniques on Cloudflare.

