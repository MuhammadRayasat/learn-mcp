# Step 12 Notes — Background Work with Queues

Live MCP URL: `https://learn-mcp-step-12.mcpserver01.workers.dev/mcp`

## What I built
- Added `db/migrations/0008_imports.sql` with `imports` and `import_rows` tables protected by PostgreSQL row-level security (`org_id`).
- Created Cloudflare Queues `learn-mcp-step-12-order-imports` and `learn-mcp-step-12-order-imports-dlq` and wired `ORDER_IMPORTS` + queue triggers (`maxBatchSize: 10`, `maxRetries: 3`, `deadLetterQueue`) in `cloudflare.config.ts`.
- Added `bulk_import_orders` (validates CSV, creates an `imports` job, enqueues 50-row batches with `TenantEnvelope`, returns `importId` immediately) and `get_import_status` in `src/imports.ts` and `src/index.ts`.
- Added a `queue()` consumer that re-checks D1 membership before writing, validates each row, creates orders idempotently keyed by `importId` + `rowNumber`, records per-row errors, and handles dead-letter messages.

## Note on MCP File Uploads (Experimental)
- The MCP specification's File Uploads extension lets clients send large files directly rather than pasting CSV text into a tool argument.
- In production, the cleaner pattern is uploading the CSV to **Cloudflare R2** and putting only the R2 object key inside the Queue message (instead of embedding full CSV rows in the queue payload).

## Deployed URL & Screenshots
- Worker URL: `https://learn-mcp-step-12.mcpserver01.workers.dev/mcp`
- Screenshots in `step-12-queues/`:
  - `claude.png`
  - `chatgpt.png`

## Reflection
- What I learned: I learned about queues of the orders for error handling and optimization of requests.
- What was hard and how I got past it: Nothing was hard, but I'm still not sure how things are working behind the scenes.
- What I will learn next on my own: I will learn about how queues work in detail.

