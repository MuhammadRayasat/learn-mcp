# Stockroom Inventory — Client Handover (`CLIENT.md`)

## Product Summary
**Stockroom Inventory** is an AI-native inventory & purchasing MCP App built for small distributors and retailers. Staff run stock checks, movements, purchase orders, and manager approvals directly inside **Claude** and **ChatGPT**.

## Core Capabilities
- **Multi-tenant Auth:** Better Auth + D1 with company roles (`admin` / manager, `member` / staff).
- **3NF Business Database:** `suppliers`, `inventory_items`, `stock_movements`, `purchase_orders` on Neon Postgres with PostgreSQL row-level security (`org_id`).
- **Tools:** `list_stock`, `record_stock_movement`, `create_purchase_order`, `approve_purchase_order`, `open_inventory_dashboard`.
- **Intent-Driven UI:** `inventory-dashboard` MCP Apps widget (`ui://stockroom/inventory-dashboard.html`).
- **Security:** Token audience/issuer/expiry checks, prompt-injection wrapping (`wrapUntrustedData`), secret redaction, audit logs.

## Justified Extras
1. **Events & Outbox (`order.created` / `stock.low` pattern):** Alerts managers when items drop to or below reorder level without slowing down stock movements.
2. **Self-serve Plans & Billing (`get_my_plan`):** Free/Pro/Team limits with external Stripe Checkout links outside the chat.

## Pricing & Unit Economics
- **Recommended price:** **\$49/company/month** (or outcome pricing: **\$0.25 per approved purchase order** for high-volume distributors).
- **Estimated running cost (Free/Starter tiers):** Cloudflare Workers + Queues + D1 + Neon Free/Launch ≈ **\$0–\$25/month** at early scale (~80%+ gross margin above 2–3 paying companies).

## Deployment & Rollback
- Live endpoint: `https://learn-mcp-step-21.mcpserver01.workers.dev/mcp`
- Rollback: `npx cf workers rollback learn-mcp-step-21`

