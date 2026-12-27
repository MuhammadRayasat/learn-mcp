---
name: monthly-sales-review
description: Prepare a monthly sales review using Stockroom's summary charts, orders table, and policy checks.
---

# Monthly Sales Review Playbook

Follow this sequence whenever a user asks for a monthly sales review or business performance checkup:

1. **Pull aggregated totals:** Call `get_sales_summary` with `groupBy: "month"` (and optionally `"product"` or `"customer"`) to render the `SalesChart` widget.
2. **Inspect recent orders:** Call `list_orders` with `limit: 10` to render the `OrdersTable` widget and verify recent order activity.
3. **Check company playbook:** Load the `company-playbook` skill if you need the company's specific sales targets, payment terms, or sign-off rules.
4. **Write a concise summary:** Highlight top-performing products, revenue trend, and 2–3 concrete next actions for the sales rep.

