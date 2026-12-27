# Production Deployment Plan — Stockroom MCP Server (`learn-mcp-step-18`)

## Environments
- **Local (`dev`)**: `http://localhost:5173`, `.dev.vars`, local D1 simulation.
- **Staging (`--mode staging`)**: isolated Worker URL, staging secrets, Neon `staging` branch (optional).
- **Production (`default` / `production`)**: `https://learn-mcp-step-18.mcpserver01.workers.dev/mcp` (custom domain ready once DNS is configured).

## Release gate
1. `npm run check:arch` must pass (0 boundary violations).
2. `npm run typecheck` must pass (strict TypeScript 7).
3. `npm test` must pass (12 test files, 34+ tests).
4. `npx cf build` produces the verified bundle; production deploy requires explicit human approval.

## Rollback plan
If production shows errors in `npx cf workers tail learn-mcp-step-18`:
```powershell
npx cf workers deployments list learn-mcp-step-18
npx cf workers rollback learn-mcp-step-18
```

