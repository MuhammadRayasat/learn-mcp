# Step 03: Resources and Prompts — Notes

## Deployed Server

- **Worker name:** `learn-mcp-step-03`
- **MCP URL:** `https://learn-mcp-step-03.mcpserver01.workers.dev/mcp`
- **KV Namespace:** `learn-mcp-step-03-notes` (`f3ef3138cba84a1588185fbccfb9dcc0`, bound as `NOTES`)

## How to Run, Test, and Deploy

- **Typecheck:** `npm run typecheck`
- **Tests:** `npm test`
- **Local dev:** `npx cf dev`
- **Deploy:** `npx cf deploy`

## Three MCP Primitives in This Server

| Feature | Primitive | Who Controls It | Why It Fits Here |
| --- | --- | --- | --- |
| `list_notes`, `get_note`, `create_note`, `delete_note` | **Tools** | **The model** | Actions that search, create, delete, or fetch notes dynamically during a conversation. |
| `note://{id}` (`account-note`) | **Resource** | **The user or host app** | Read-only data at a fixed URI that a rep can intentionally attach to a chat. |
| `summarize_notes` | **Prompt** | **The user** | A ready-made weekly summary template a manager picks from a menu/slash command. |

## Why `resourcesChanged()` Only Reaches the Same Handler

`mcpHandler.notify.resourcesChanged()` publishes `notifications/resources/list_changed` on the in-process event bus of that Worker isolate, so it only reaches clients holding an open `subscriptions/listen` SSE stream on the **same** handler instance. On a stateless edge Worker, another request may hit a different isolate; that is fine for Step 03 because clients can still call `resources/list` anytime, and cross-isolate events are covered later (Steps 11–15).

## Why Prompts Are Rarely Used Today (vs. Skills over MCP in Step 10)

- **MCP Prompts:** The **user** has to manually pick a prompt from a menu, and client support across hosts varies.
- **Skills over MCP (Step 10):** Shipped as `skill://` resources, **the model** discovers and loads the skill automatically when the task needs it—no manual menu pick needed, and the procedure works consistently across clients.

## Reflection

- **Learned:** I learned how we can build MCP commands (prompts/resources) instead of typing the same prompt again and again.
- **Hard:** Understanding the `tag` input was a bit difficult at first.
- **Next on my own:** I will learn more details about MCP commands (prompts, resources, and later Skills over MCP).

