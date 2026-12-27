# Step 21 Notes — Capstone: Stockroom Inventory

Live MCP URL: `https://learn-mcp-step-21.mcpserver01.workers.dev/mcp`

## What I built
A new client-ready product, **Stockroom Inventory**, meeting every Core requirement plus 2 justified Extras (see `CLIENT.md` for architecture, pricing, and handover details).

### Why I included these Extras
1. **Events / Low-stock alerts:** Managers need immediate visibility when SKUs drop to or below reorder level without polling every hour.
2. **Self-serve Plans & Billing (`get_my_plan`):** Protects Worker/Neon costs across multi-tenant distributors with monthly tool limits and external Stripe test-mode Checkout links.

### Why I left out the other Extras
- **Company SSO:** Target SMB distributors use standard email/password via Better Auth.
- **Dedicated DB per enterprise customer:** Shared Neon tables with RLS cleanly serve early customers at lower cost.
- **pgvector search:** Inventory SKUs and PO statuses are structured relational queries, not unstructured docs.

## Deployed URL & Screenshots
- Worker URL: `https://learn-mcp-step-21.mcpserver01.workers.dev/mcp`
- Screenshots in `step-21-capstone-mcp-app/`:
  - `claude.png`
  - `chatgpt.png`

## Reflection
- What I learned: I learned to build an MCP app.
- What was hard and how I got past it: Understanding each concept.
- What I will learn next on my own: I will explore the whole step-by-step execution.

