# Intent-Driven Sales Dashboard Guide — Step 19

No menus or navigation: the user asks in plain language, and the model picks the right tool + widget from the Stockroom library.

| User intent (plain language) | Tool | Widget |
| --- | --- | --- |
| "Give me an overview of our sales." | `open_sales_dashboard` | `sales-dashboard` |
| "Show me our recent orders in a table." | `open_orders_table` | `orders-table` |
| "Chart sales by product." | `open_sales_chart` | `sales-chart` |
| "Let me enter a new order using a form." | `open_order_form` | `order-form` |
| "Generate an 18-month sales report." | `generate_sales_report` | `task-status` |
| "Check if my draft order is ready." | `get_draft` | text |
| "Import these 50 CSV orders." | `bulk_import_orders` | text |
| "Any new order or threshold alerts?" | `list_recent_events` | text |
| "What's our return policy?" | `search_sales_policy` | text |
| "Approve the 2026 annual report." | `approve_report` | text |

## Retrospective: Generative UI vs Fixed UI
- **Where Generative UI wins:** Exploratory questions (*"how did we do last quarter?"*), combining multiple views (KPIs + events + products), and zero onboarding.
- **Where Fixed UI wins:** High-frequency repetitive data entry with strict layouts, and regulated screens where every field must always appear in the same place.

