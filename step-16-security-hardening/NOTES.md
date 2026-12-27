# Step 16 Notes — Security Hardening

Live MCP URL: `https://learn-mcp-step-16.mcpserver01.workers.dev/mcp`

## What I built
- Wrote a full threat model in `SECURITY.md` covering assets, attackers, entry points, ranked risks, mitigations, and proving tests.
- Added `src/security.ts` with:
  - `verifyTokenClaims`: checks `sub`, `iss`, `aud` (this server only), and `exp`.
  - `createConfirmationToken` / `verifyConfirmationToken`: HMAC-SHA256 sealed confirmation tokens bound to `orgId`, `userId`, `toolName`, `targetId`, and `exp` with constant-time signature verification.
  - `wrapUntrustedData`: strips control characters and wraps outsider-written text as `[UNTRUSTED_DATA]`.
  - `redactSecrets` / `createAuditEntry`: structured audit logs with automatic secret redaction.
- Wired `tasks_cancel` with optional sealed two-step confirmation (`request_cancel_confirmation`) and `security_audit_log` inspection.
- Added `test/security.test.ts` verifying audience/expiry rejection, confirmation token replay protection, prompt-injection wrapping, and secret redaction.

## Deployed URL & Screenshots
- Worker URL: `https://learn-mcp-step-16.mcpserver01.workers.dev/mcp`
- Screenshots in `step-16-security-hardening/`:
  - `claude.png`
  - `chatgpt.png`

## Reflection
- What I learned: I learned about security threats and how we protect an MCP server.
- What was hard and how I got past it: Nothing was hard to understand, though some parts still need clarification.
- What I will learn next on my own: I will revise it.

