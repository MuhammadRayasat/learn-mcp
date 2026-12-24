# Step 02: Designing Good Tools — Notes

## Deployed Server

- **Worker name:** `learn-mcp-step-02`
- **MCP URL:** `https://learn-mcp-step-02.mcpserver01.workers.dev/mcp`
- **KV Namespace:** `learn-mcp-step-02-notes` (`4b61df604cae432880317026bdf974b9`, bound as `NOTES`)
- **Tools:** `list_notes`, `get_note`, `create_note`, `delete_note`
- **Comparison:** [tool-design-comparison.md](./tool-design-comparison.md) & [src/bad-tool-example.ts](./src/bad-tool-example.ts)

## How to Run, Test, and Deploy

- **Typecheck:** `npm run typecheck` (runs `cf workers types && tsc`)
- **Tests:** `npm test` (runs Vitest with `@cloudflare/vitest-plugin`)
- **Local dev:** `npx cf dev`
- **Deploy:** `npx cf deploy`

## Reflection

- **Learned:** I learned that an MCP server can be upgraded and I understood the business scenario.
- **Hard:** Understanding it for the first time seemed a bit tricky.
- **Next on my own:** I will try to understand how MCP calling works.

