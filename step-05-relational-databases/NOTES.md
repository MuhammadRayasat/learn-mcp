# Step 05: Relational Databases and Normal Forms with Neon — Notes

## Deployed Server & Resources

- **Worker name:** `learn-mcp-step-05`
- **MCP URL:** `https://learn-mcp-step-05.mcpserver01.workers.dev/mcp`
- **D1 Auth Database:** `learn-mcp-step-05-auth` (`540e27ea-77de-4466-920c-6d67eced2a88`, bound as `AUTH_DB`)
- **Business Database:** Neon Postgres (`DATABASE_URL` secret, branch `step-05`)

## Normalization Walkthrough (1NF → 2NF → 3NF)

1. **Staging (`staging.flat_sales`):** One flat table per order line, repeating `customer_name`, `customer_email`, `customer_city`, `product_names`, `category_name`, and `unit_price`. It has:
   - **Update anomaly:** Karachi Foods appears with `'Karachi'` on some rows and `'Clifton, Karachi'` on row 4.
   - **Insert anomaly:** You cannot add a new customer or product until they appear on an order.
   - **Delete anomaly:** Deleting the only order for a customer (like Quetta Wholesale) loses the customer record.
2. **1NF (`staging.sales_1nf` — `db/migrations/0002_normalize_1nf.sql`):**
   - **Rule:** One atomic value per cell, no repeating groups.
   - **Broken column:** `product_names` had comma-separated lists like `'Green Tea Box, Black Tea Box'`.
   - **Fix:** Split each list into one row per product.
3. **2NF & 3NF (`customers`, `categories`, `products`, `orders`, `order_items` — `db/migrations/0003_normalize_2nf_3nf.sql`):**
   - **2NF rule:** In a composite key, every non-key column depends on the **whole** key (`product_name` and `category_name` depended only on product, not `(order_id, line_no)`).
   - **3NF rule:** No non-key column depends on another non-key column (`customer_city` depended on `customer_id`, `category_name` depended on `product_id`).
   - **Copy on purpose:** `order_items.unit_price` is kept intentionally so past order totals do not change when `products.current_price` is updated.
   - **Tenant keys:** Every table carries `org_id` in its primary key and foreign keys so no company can reference another company's rows.

```mermaid
erDiagram
    CUSTOMERS ||--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    CATEGORIES ||--o{ PRODUCTS : groups
    PRODUCTS ||--o{ ORDER_ITEMS : appears_in

    CUSTOMERS {
        text org_id PK
        text customer_id PK
        text name
        text email
        text city
    }
    CATEGORIES {
        text org_id PK
        text category_id PK
        text name
    }
    PRODUCTS {
        text org_id PK
        text product_id PK
        text category_id FK
        text name
        numeric current_price
    }
    ORDERS {
        text org_id PK
        text order_id PK
        text customer_id FK
        date order_date
        text status
    }
    ORDER_ITEMS {
        text org_id PK
        text order_id PK,FK
        int line_no PK
        text product_id FK
        int quantity
        numeric unit_price
    }
```

## How to Run, Migrate, Seed, and Test

- **Apply Neon migrations:** `npm run db:migrate`
- **Seed demo data into your org:** `npm run db:seed -- <your-org-id>`
- **Typecheck:** `npm run typecheck`
- **Tests:** `npm test`
- **Deploy:** `npx cf deploy --secrets-file .dev.vars.prod` (first deploy), then `npx cf deploy`

## Reflection

- **Learned:** I learned how to connect a Neon Postgres database to our MCP server.
- **Hard:** Understanding how the database and normalization work internally was hard.
- **Next on my own:** I will study how relational databases and SQL queries work (Book lessons 19.2 and 19.3).

