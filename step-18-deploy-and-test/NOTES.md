# Step 18 Notes — Deploying and Cross-Client Testing

Live MCP URL: `https://learn-mcp-step-18.mcpserver01.workers.dev/mcp`

## What I built
- Production release plan (`plan.md`), review rules (`REVIEW.md`), and cross-client checklist with rollback steps (`RELEASE_CHECKLIST.md`).
- CI verification workflow (`.github/workflows/deploy-step-18.yml`) gating every release on `build:widgets`, `check:arch`, `typecheck`, and `npm test`.
- Confirmed cross-client compatibility fix from Step 16 (`confirmationToken` in both `content[0].text` for Claude and `structuredContent` for ChatGPT).

## Deployed URL & Screenshots
- Worker URL: `https://learn-mcp-step-18.mcpserver01.workers.dev/mcp`
- Screenshots in `step-18-deploy-and-test/`:
  - `claude.png`
  - `chatgpt.png`

## Reflection
- What I learned: I learned about version controlling and staging before proceeding to production.
- What was hard and how I got past it: I didn't understand the whole concept yet.
- What I will learn next on my own: I will try to understand the concept better.

