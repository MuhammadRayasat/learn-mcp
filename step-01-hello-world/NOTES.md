# Step 01: Hello World — Notes

## Deployed Server

- **Worker name:** `learn-mcp-step-01`
- **MCP URL:** `https://learn-mcp-step-01.mcpserver01.workers.dev/mcp`
- **Tools:** `greet`, `get_time`

## How to Run, Test, and Deploy

- **Typecheck:** `npm run typecheck` (runs `cf workers types && tsc`)
- **Tests:** `npm test` (runs Vitest with `@cloudflare/vitest-plugin`, including 20 concurrent `greet` calls)
- **Local dev:** `npx cf dev` (serves `/mcp` at `http://localhost:5173/mcp`; inspect with `npx @modelcontextprotocol/inspector`)
- **Deploy:** `npx cf deploy`

## Reflection

- **Learned:** I learned to make and deploy an MCP server on Cloudflare.
- **Hard:** It was hard to solve the MCP deployment issue; I redeployed it and changed the subdomain, and then I was able to connect it with Claude and ChatGPT.
- **Next on my own:** I will try to understand how MCP calling works and what Cloudflare is.

