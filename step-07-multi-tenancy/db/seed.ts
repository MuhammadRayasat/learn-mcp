import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

function loadDatabaseUrl(): string {
	if (process.env.DATABASE_URL) {
		return process.env.DATABASE_URL;
	}
	const devVarsPath = join(process.cwd(), ".dev.vars");
	if (existsSync(devVarsPath)) {
		const lines = readFileSync(devVarsPath, "utf8").split(/\r?\n/);
		for (const line of lines) {
			const match = /^DATABASE_URL=(.+)$/.exec(line.trim());
			if (match?.[1]) {
				return match[1].trim();
			}
		}
	}
	throw new Error("DATABASE_URL is not set in environment or .dev.vars");
}

async function main() {
	const targetOrgId = process.argv[2] || process.env.SEED_ORG_ID;
	if (!targetOrgId) {
		throw new Error("Usage: npm run db:seed -- <your-org-id>");
	}

	const client = new Client({ connectionString: loadDatabaseUrl() });
	client.on("error", (err) => {
		console.error("Postgres client error:", err.message);
	});

	await client.connect();
	try {
		// Read demo-org rows under demo-org tenant context (FORCE RLS applies to owner too).
		await client.query("BEGIN");
		await client.query("SELECT set_config('app.tenant_id', $1, true)", [
			"demo-org",
		]);
		const customers = await client.query(
			"SELECT customer_id, name, email, city FROM customers WHERE org_id = 'demo-org'",
		);
		const categories = await client.query(
			"SELECT category_id, name FROM categories WHERE org_id = 'demo-org'",
		);
		const products = await client.query(
			"SELECT product_id, category_id, name, current_price FROM products WHERE org_id = 'demo-org'",
		);
		const orders = await client.query(
			"SELECT order_id, customer_id, order_date, status FROM orders WHERE org_id = 'demo-org'",
		);
		const items = await client.query(
			"SELECT order_id, line_no, product_id, quantity, unit_price FROM order_items WHERE org_id = 'demo-org'",
		);
		await client.query("COMMIT");

		// Insert into targetOrgId under targetOrgId tenant context.
		await client.query("BEGIN");
		await client.query("SELECT set_config('app.tenant_id', $1, true)", [
			targetOrgId,
		]);

		for (const c of customers.rows) {
			await client.query(
				`INSERT INTO customers (org_id, customer_id, name, email, city)
				 VALUES ($1, $2, $3, $4, $5) ON CONFLICT (org_id, customer_id) DO NOTHING`,
				[targetOrgId, c.customer_id, c.name, c.email, c.city],
			);
		}
		for (const cat of categories.rows) {
			await client.query(
				`INSERT INTO categories (org_id, category_id, name)
				 VALUES ($1, $2, $3) ON CONFLICT (org_id, category_id) DO NOTHING`,
				[targetOrgId, cat.category_id, cat.name],
			);
		}
		for (const p of products.rows) {
			await client.query(
				`INSERT INTO products (org_id, product_id, category_id, name, current_price)
				 VALUES ($1, $2, $3, $4, $5) ON CONFLICT (org_id, product_id) DO NOTHING`,
				[targetOrgId, p.product_id, p.category_id, p.name, p.current_price],
			);
		}
		for (const o of orders.rows) {
			await client.query(
				`INSERT INTO orders (org_id, order_id, customer_id, order_date, status)
				 VALUES ($1, $2, $3, $4, $5) ON CONFLICT (org_id, order_id) DO NOTHING`,
				[targetOrgId, o.order_id, o.customer_id, o.order_date, o.status],
			);
		}
		for (const item of items.rows) {
			await client.query(
				`INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
				 VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (org_id, order_id, line_no) DO NOTHING`,
				[
					targetOrgId,
					item.order_id,
					item.line_no,
					item.product_id,
					item.quantity,
					item.unit_price,
				],
			);
		}
		await client.query("COMMIT");
		console.log(`Seeded demo sales data for org_id="${targetOrgId}"`);
	} catch (err) {
		await client.query("ROLLBACK");
		throw err;
	} finally {
		await client.end();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
