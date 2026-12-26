# Step 10: Skills over MCP — Notes

## Deployed Server & Resources

- **Worker name:** `learn-mcp-step-10`
- **MCP URL:** `https://learn-mcp-step-10.mcpserver01.workers.dev/mcp`
- **D1 Auth Database:** `learn-mcp-step-10-auth` (`58fee8dc-0f96-4178-a759-f11d88b314a0`, bound as `AUTH_DB`)
- **KV Settings Cache:** `learn-mcp-step-10-settings` (`9160e765325a48409cc0795aa86d3961`, bound as `SETTINGS_KV`)

## Skills over MCP (`@modelcontextprotocol/server/ext/skills`)

- **`monthly-sales-review` (`skill://stockroom/monthly-sales-review/SKILL.md`):** Shared playbook guiding the model through `get_sales_summary` (SalesChart), `list_orders` (OrdersTable), and `company-playbook`.
- **`company-playbook` (`skill://stockroom/<orgId>/company-playbook/SKILL.md`):** Built per company from Neon `company_playbooks` (`0007_company_playbook.sql` with `FORCE ROW LEVEL SECURITY`).
  - **Cache scope:** Served with `cacheScope: "private"` (`ttlMs: 0`) so no shared cache leaks one company's playbook to another.
  - **Untrusted admin text:** `update_company_playbook` is admin-only with tight length limits, and values are rendered as quoted JSON data under `## Company Data (Read-Only Reference)` rather than model instructions.
  - **Digest changes:** `skillEntry()` recomputes SHA-256 digests whenever playbook settings change, so clients detect updates and re-prompt for approval.
- **What `SkillsExtension` handles vs. what we control:** `SkillsExtension` wires `skills/list`, `skills/get`, and `resources/read` with digest validation; our `SkillSource` controls per-company visibility and `cacheScope: "private"`.

## How to Run, Migrate, and Test

- **Apply Neon migrations:** `npm run db:migrate`
- **Typecheck & Tests:** `npm run typecheck && npm test`

## Reflection

- **Learned:** Skills are used for guiding the model on how to combine tools for a task.
- **Hard:** Nothing was hard in this step.
- **Next on my own:** I will explore how MCP servers expose and convert playbooks into skills.

