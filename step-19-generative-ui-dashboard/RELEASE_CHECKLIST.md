# Release Checklist & Cross-Client Test Plan — Step 18

## Pre-release gates
- [ ] `npm run check:arch` passes
- [ ] `npm run typecheck` passes
- [ ] `npm test` passes
- [ ] `npx cf deploy --secrets-file .dev.vars.prod` completes (and `.dev.vars.prod` is deleted)

## Cross-client test matrix
| Check | claude.ai / Claude Desktop | ChatGPT (Custom MCP) |
| --- | --- | --- |
| OAuth sign-in & consent | [ ] | [ ] |
| `list_my_companies` | [ ] | [ ] |
| `generate_sales_report` (`spanMonths: 18` → `input_required`) | [ ] | [ ] |
| `request_cancel_confirmation` (token visible in text + JSON) | [ ] | [ ] |
| `emit_test_event` + `list_recent_events` | [ ] | [ ] |

## Rollback steps
```powershell
npx cf workers deployments list learn-mcp-step-18
npx cf workers rollback learn-mcp-step-18
```

