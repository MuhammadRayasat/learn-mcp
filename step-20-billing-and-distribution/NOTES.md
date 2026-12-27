# Step 20 Notes — Billing and Distribution

Live MCP URL: `https://learn-mcp-step-20.mcpserver01.workers.dev/mcp`

## What I built
- Added `src/billing.ts` with 3 plans (`free`: 100 calls/mo, `pro`: 2,000 calls/mo, `team`: 10,000 calls/mo), outside-the-chat Stripe test Checkout URLs, HMAC-SHA256 webhook signature verification (`verifyStripeWebhookSignature`), and idempotent webhook processing (`applyStripePlanEvent`).
- Added `get_my_plan` tool in `src/index.ts` showing plan tier, usage, remaining calls, and external Stripe upgrade link.
- Added `DISTRIBUTION.md` covering Claude Connectors Directory and ChatGPT Plugin Directory checklists, pricing model notes, and the no-checkout-in-chat rule.
- Added `test/billing.test.ts` testing limits, webhook signatures, idempotent replay handling, and cross-company refusal.

## Deployed URL & Screenshots
- Worker URL: `https://learn-mcp-step-20.mcpserver01.workers.dev/mcp`
- Screenshots in `step-20-billing-and-distribution/`:
  - `claude.png`
  - `chatgpt.png`

## Reflection
- What I learned: I learned about earning via subscriptions through MCP.
- What was hard and how I got past it: Nothing.
- What I will learn next on my own: I will explore more suitable approaches for payments with a user-friendly environment.

