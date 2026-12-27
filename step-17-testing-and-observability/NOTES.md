# Step 17 Notes — Testing, Evals and Observability

Live MCP URL: `https://learn-mcp-step-17.mcpserver01.workers.dev/mcp`

## What I built
- Added `ARCHITECTURE.md` and `scripts/check-architecture.ts` (`npm run check:arch`) blocking direct `pg` imports in `src/index.ts` and server imports in `widgets/**`.
- Added `OBSERVABILITY.md` documenting Workers Logs, Traces, Metrics, and `cf workers tail`.
- Added 30 realistic eval prompts in `evals/prompts.json` + `evals/README.md` results table.
- Added `verification/oracle.md` and `VERIFICATION.md` four-level evidence package.
- Added `test/observability.test.ts` validating the 30-prompt eval set and structured secret-safe audit logs.

## Deployed URL & Screenshots
- Worker URL: `https://learn-mcp-step-17.mcpserver01.workers.dev/mcp`
- Screenshots in `step-17-testing-and-observability/`:
  - `claude.png`
  - `chatgpt.png`

## Reflection
- What I learned: I learned about testing MCP regularly in case some modifications are unknown.
- What was hard and how I got past it: Nothing was hard, though understanding the concept was a bit tricky.
- What I will learn next on my own: I will explore it further.

