# Step 09: Generative UI with MCP Apps — Notes

## Deployed Server & Resources

- **Worker name:** `learn-mcp-step-09`
- **MCP URL:** `https://learn-mcp-step-09.mcpserver01.workers.dev/mcp`
- **D1 Auth Database:** `learn-mcp-step-09-auth` (`dc762741-0373-44ff-a7ea-549e3452d5a6`, bound as `AUTH_DB`)
- **KV Settings Cache:** `learn-mcp-step-09-settings` (`f45f2b8aef824a0686d09dc001d594d1`, bound as `SETTINGS_KV`)

## React MCP Apps Widgets (`@modelcontextprotocol/ext-apps`)

- **`ui://stockroom/orders-table.html` (`OrdersTable.tsx`):** Linked to `list_orders` via `registerAppTool`.
- **`ui://stockroom/sales-chart.html` (`SalesChart.tsx`):** Linked to `get_sales_summary`.
- **`ui://stockroom/order-form.html` (`OrderForm.tsx`):** Linked to `open_order_form`; calls `create_order` back through the host via `app.callServerTool`.
- **Portability:** Uses only standard `@modelcontextprotocol/ext-apps/react` (`useApp`, `useHostStyleVariables`, `useDocumentTheme`)—no client-specific `window.openai` calls—and every tool still returns a plain-text summary + `structuredContent` for clients without widget rendering.
- **Fixed vs. Approved-Parts vs. Open (Lesson 20.10):** Here the model picks one of three fixed screens per request; Step 19 composes a dashboard from approved parts.

## How to Build, Test, and Deploy

- **Build widgets:** `npm run build:widgets` (bundles `widgets/*.html` into self-contained `dist-widgets/*.html`)
- **Typecheck & Tests:** `npm run typecheck && npm test` (`4/4` suites, `12/12` tests passing)

## Reflection

- **Learned:** I learned about building interactive UI (React MCP Apps widgets) inside the chat.
- **Hard:** Nothing was hard in this step.
- **Next on my own:** I will explore different UI patterns and frameworks for MCP Apps.

