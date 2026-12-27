# Step 14 Notes — Long-Running Work with Tasks

Live MCP URL: `https://learn-mcp-step-14.mcpserver01.workers.dev/mcp`

## What I built
- Added `db/migrations/0010_tasks.sql` allowing MCP Task statuses (`input_required`, `cancelled`) and `span_months` on `sales_reports`.
- Built `src/tasks.ts` exposing the Step 13 `SalesReportWorkflow` through MCP task handles (`working`, `input_required`, `completed`, `failed`, `cancelled`).
- Added 4 task tools in `src/index.ts`:
  - `generate_sales_report`: starts a task-backed report (or moves ranges `> 12` months to `input_required`).
  - `tasks_get`: checks status and summary with strict company ownership (same `notFound` response for another company's ID).
  - `tasks_update`: confirms or cancels `input_required` tasks, verifying same company + starter user + live D1 membership.
  - `tasks_cancel`: terminates the backing Workflow instance and marks the task cancelled.
- Kept Step 13's `start_sales_report`, `get_report_status`, and `approve_report` tools as fallbacks for clients without Beta Tasks support.
- Added the `TaskStatus` MCP Apps widget (`ui://stockroom/task-status`).

## Deployed URL & Screenshots
- Worker URL: `https://learn-mcp-step-14.mcpserver01.workers.dev/mcp`
- Screenshots in `step-14-tasks/`:
  - `claude.png`
  - `chatgpt.png`

## Reflection
- What I learned: I learned about human approval in widgets.
- What was hard and how I got past it: I didn't understand everything that's happening behind the scenes.
- What I will learn next on my own: I will try to revise it in a logical way at the end.

