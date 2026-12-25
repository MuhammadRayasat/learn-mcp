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
		await client.query("BEGIN");
		await client.query(
			`INSERT INTO customers (org_id, customer_id, name, email, city)
			 SELECT $1, customer_id, name, email, city FROM customers WHERE org_id = 'demo-org'
			 ON CONFLICT (org_id, customer_id) DO NOTHING`,
			[targetOrgId],
		);
		await client.query(
			`INSERT INTO categories (org_id, category_id, name)
			 SELECT $1, category_id, name FROM categories WHERE org_id = 'demo-org'
			 ON CONFLICT (org_id, category_id) DO NOTHING`,
			[targetOrgId],
		);
		await client.query(
			`INSERT INTO products (org_id, product_id, category_id, name, current_price)
			 SELECT $1, product_id, category_id, name, current_price FROM products WHERE org_id = 'demo-org'
			 ON CONFLICT (org_id, product_id) DO NOTHING`,
			[targetOrgId],
		);
		await client.query(
			`INSERT INTO orders (org_id, order_id, customer_id, order_date, status)
			 SELECT $1, order_id, customer_id, order_date, status FROM orders WHERE org_id = 'demo-org'
			 ON CONFLICT (org_id, order_id) DO NOTHING`,
			[targetOrgId],
		);
		await client.query(
			`INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
			 SELECT $1, order_id, line_no, product_id, quantity, unit_price FROM order_items WHERE org_id = 'demo-org'
			 ON CONFLICT (org_id, order_id, line_no) DO NOTHING`,
			[targetOrgId],
		);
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

