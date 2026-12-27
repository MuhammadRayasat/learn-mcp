# Step 13 Notes — Durable Jobs with Cloudflare Workflows

Live MCP URL: `https://learn-mcp-step-13.mcpserver01.workers.dev/mcp`

## What I built
- Added `db/migrations/0009_reports.sql` (`sales_reports` table with row-level security for `org_id`).
- Built `SalesReportWorkflow` in `src/workflows.ts` with named durable steps (`mark-running`, `load-orders-page-N`, `compute-summaries`, `save-draft-report`, `step.waitForEvent("wait-for-approval")`, and `publish-or-refuse`).
- Exported `SalesReportWorkflow` via `exports.workflow` in `cloudflare.config.ts` and accessed it via `ctx.exports.SalesReportWorkflow`.
- Added 3 MCP tools:
  - `start_sales_report`: starts a workflow instance with `TenantEnvelope` params and returns `reportId` + `instanceId` immediately.
  - `get_report_status`: returns current step, workflow status, summary, or refusal/error message.
  - `approve_report`: admin-only tool that sends the `report-approval` event; the workflow re-checks both approver admin role and starter membership in D1 before publishing.

## Deployed URL & Screenshots
- Worker URL: `https://learn-mcp-step-13.mcpserver01.workers.dev/mcp`
- Screenshots in `step-13-cloudflare-workflows/`:
  - `claude.png`
  - `chatgpt.png`

## Reflection
- What I learned: I learned about approval.
- What was hard and how I got past it: Understanding the context about Stockroom is hard.
- What I will learn next on my own: I will review it.

