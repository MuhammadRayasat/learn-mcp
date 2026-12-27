# Observability Guide — Stockroom MCP Server (`learn-mcp-step-17`)

## What is enabled in `cloudflare.config.ts`
- **Workers Logs:** `observability.logs.enabled = true` (structured JSON entries from `createAuditEntry`).
- **Workers Traces:** `observability.traces.enabled = true` (`headSamplingRate: 0.05`).
- **Issues:** `observability.issues.enabled = true`.

## Where to look when something breaks
1. **Live logs:** `npx cf workers tail learn-mcp-step-17`
2. **Workflow runs:** `npx cf workflows instances list learn-mcp-step-17-sales-report`
3. **Cloudflare Dashboard:** Workers & Pages → `learn-mcp-step-17` → **Observability** → Logs / Traces / Metrics.
4. **Secret hygiene:** Never log `BETTER_AUTH_SECRET`, `DATABASE_URL`, or raw Bearer tokens — always pass log details through `redactSecrets()` in `src/security.ts`.

