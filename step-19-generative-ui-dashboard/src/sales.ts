import type { Client } from "pg";
import { z } from "zod";

export const BusinessQuestionEnum = z.enum([
	"monthly_revenue",
	"top_products",
	"best_customers",
	"revenue_by_category",
	"revenue_by_city",
	"average_order_value",
	"recent_orders",
	"repeat_customers",
	"largest_orders",
	"product_sales_summary",
]);

export type BusinessQuestion = z.infer<typeof BusinessQuestionEnum>;

export const CompareQuestionEnum = z.enum([
	"customer_cities",
	"product_counts",
	"total_revenue",
]);

export type CompareQuestion = z.infer<typeof CompareQuestionEnum>;

export const SummaryGroupByEnum = z.enum(["month", "product", "customer"]);
export type SummaryGroupBy = z.infer<typeof SummaryGroupByEnum>;

export const OrderStatusEnum = z.enum(["pending", "completed", "cancelled"]);

export const ListOrdersInputSchema = z.object({
	customer: z
		.string()
		.trim()
		.min(1)
		.max(100)
		.optional()
		.describe("Filter by customer name (case-insensitive substring)."),
	product: z
		.string()
		.trim()
		.min(1)
		.max(100)
		.optional()
		.describe("Filter orders containing a matching product name."),
	fromDate: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format")
		.optional()
		.describe("Inclusive start date (YYYY-MM-DD)."),
	toDate: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format")
		.optional()
		.describe("Inclusive end date (YYYY-MM-DD)."),
	status: OrderStatusEnum.optional().describe("Optional order status filter."),
	limit: z
		.number()
		.int()
		.min(1)
		.max(25)
		.default(10)
		.describe("Page size (1–25 orders)."),
	cursor: z
		.string()
		.min(1)
		.optional()
		.describe("Opaque cursor returned by a previous list_orders call."),
});

export const CreateOrderInputSchema = z.object({
	customerId: z
		.string()
		.trim()
		.min(1)
		.max(64)
		.describe("Customer ID (e.g. 'CUST-1')."),
	orderDate: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format")
		.optional()
		.describe("Optional order date (YYYY-MM-DD, defaults to today UTC)."),
	items: z
		.array(
			z.object({
				productId: z
					.string()
					.trim()
					.min(1)
					.max(64)
					.describe("Product ID (e.g. 'PROD-BASMATI-RICE-5KG')."),
				quantity: z
					.number()
					.int()
					.min(1)
					.max(10000)
					.describe("Positive whole quantity."),
			}),
		)
		.min(1)
		.max(50)
		.describe("One or more line items to include in the order."),
});

export const QUESTION_SQL: Record<
	BusinessQuestion,
	{ title: string; sql: string }
> = {
	monthly_revenue: {
		title: "Monthly Revenue",
		sql: `
			SELECT TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM') AS month,
			       COUNT(DISTINCT o.order_id)::int AS order_count,
			       ROUND(SUM(oi.quantity * oi.unit_price), 2)::float8 AS revenue
			FROM orders o
			JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
			WHERE o.org_id = $1
			GROUP BY 1
			ORDER BY 1
		`,
	},
	top_products: {
		title: "Top Products by Revenue",
		sql: `
			SELECT p.name AS product,
			       SUM(oi.quantity)::int AS units_sold,
			       ROUND(SUM(oi.quantity * oi.unit_price), 2)::float8 AS revenue
			FROM order_items oi
			JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
			WHERE oi.org_id = $1
			GROUP BY p.name
			ORDER BY revenue DESC
			LIMIT 10
		`,
	},
	best_customers: {
		title: "Best Customers by Spend",
		sql: `
			SELECT c.name AS customer,
			       c.city,
			       COUNT(DISTINCT o.order_id)::int AS orders,
			       ROUND(SUM(oi.quantity * oi.unit_price), 2)::float8 AS total_spend
			FROM customers c
			JOIN orders o ON o.org_id = c.org_id AND o.customer_id = c.customer_id
			JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
			WHERE c.org_id = $1
			GROUP BY c.customer_id, c.name, c.city
			ORDER BY total_spend DESC
			LIMIT 10
		`,
	},
	revenue_by_category: {
		title: "Revenue by Category",
		sql: `
			SELECT cat.name AS category,
			       SUM(oi.quantity)::int AS units_sold,
			       ROUND(SUM(oi.quantity * oi.unit_price), 2)::float8 AS revenue
			FROM order_items oi
			JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
			JOIN categories cat ON cat.org_id = p.org_id AND cat.category_id = p.category_id
			WHERE oi.org_id = $1
			GROUP BY cat.name
			ORDER BY revenue DESC
		`,
	},
	revenue_by_city: {
		title: "Revenue by Customer City",
		sql: `
			SELECT c.city,
			       COUNT(DISTINCT o.order_id)::int AS orders,
			       ROUND(SUM(oi.quantity * oi.unit_price), 2)::float8 AS revenue
			FROM customers c
			JOIN orders o ON o.org_id = c.org_id AND o.customer_id = c.customer_id
			JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
			WHERE c.org_id = $1
			GROUP BY c.city
			ORDER BY revenue DESC
		`,
	},
	average_order_value: {
		title: "Average Order Value",
		sql: `
			SELECT COUNT(*)::int AS total_orders,
			       ROUND(AVG(order_total), 2)::float8 AS avg_order_value
			FROM (
				SELECT o.order_id, SUM(oi.quantity * oi.unit_price) AS order_total
				FROM orders o
				JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
				WHERE o.org_id = $1
				GROUP BY o.order_id
			) t
		`,
	},
	recent_orders: {
		title: "Most Recent Orders",
		sql: `
			SELECT o.order_id,
			       o.order_date::text AS order_date,
			       c.name AS customer,
			       ROUND(SUM(oi.quantity * oi.unit_price), 2)::float8 AS total
			FROM orders o
			JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
			JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
			WHERE o.org_id = $1
			GROUP BY o.order_id, o.order_date, c.name
			ORDER BY o.order_date DESC
			LIMIT 10
		`,
	},
	repeat_customers: {
		title: "Repeat Customers (2+ Orders)",
		sql: `
			SELECT c.name AS customer,
			       COUNT(DISTINCT o.order_id)::int AS order_count
			FROM customers c
			JOIN orders o ON o.org_id = c.org_id AND o.customer_id = c.customer_id
			WHERE c.org_id = $1
			GROUP BY c.customer_id, c.name
			HAVING COUNT(DISTINCT o.order_id) >= 2
			ORDER BY order_count DESC
		`,
	},
	largest_orders: {
		title: "Largest Orders by Value",
		sql: `
			SELECT o.order_id,
			       c.name AS customer,
			       o.order_date::text AS order_date,
			       ROUND(SUM(oi.quantity * oi.unit_price), 2)::float8 AS total
			FROM orders o
			JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
			JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
			WHERE o.org_id = $1
			GROUP BY o.order_id, c.name, o.order_date
			ORDER BY total DESC
			LIMIT 5
		`,
	},
	product_sales_summary: {
		title: "Product Catalog vs. Historical Sale Price",
		sql: `
			SELECT p.name AS product,
			       p.current_price::float8 AS catalog_price,
			       ROUND(AVG(oi.unit_price), 2)::float8 AS avg_sold_price,
			       SUM(oi.quantity)::int AS total_units
			FROM products p
			LEFT JOIN order_items oi ON oi.org_id = p.org_id AND oi.product_id = p.product_id
			WHERE p.org_id = $1
			GROUP BY p.product_id, p.name, p.current_price
			ORDER BY total_units DESC NULLS LAST
		`,
	},
};

function encodeCursor(orderDate: string, orderId: string): string {
	return btoa(JSON.stringify({ orderDate, orderId }));
}

function decodeCursor(
	cursor: string,
): { orderDate: string; orderId: string } | null {
	try {
		const parsed = JSON.parse(atob(cursor)) as {
			orderDate?: unknown;
			orderId?: unknown;
		};
		if (
			typeof parsed.orderDate === "string" &&
			typeof parsed.orderId === "string"
		) {
			return { orderDate: parsed.orderDate, orderId: parsed.orderId };
		}
		return null;
	} catch {
		return null;
	}
}

export async function listOrders(
	client: Client,
	orgId: string,
	input: z.infer<typeof ListOrdersInputSchema>,
) {
	const decoded = input.cursor ? decodeCursor(input.cursor) : null;
	if (input.cursor && !decoded) {
		return {
			error:
				"Invalid pagination cursor. Omit cursor to start from the newest orders.",
		};
	}

	const params: unknown[] = [orgId];
	const where: string[] = ["o.org_id = $1"];

	if (input.customer) {
		params.push(`%${input.customer}%`);
		where.push(`c.name ILIKE $${params.length}`);
	}
	if (input.fromDate) {
		params.push(input.fromDate);
		where.push(`o.order_date >= $${params.length}::date`);
	}
	if (input.toDate) {
		params.push(input.toDate);
		where.push(`o.order_date <= $${params.length}::date`);
	}
	if (input.status) {
		params.push(input.status);
		where.push(`o.status = $${params.length}`);
	}
	if (input.product) {
		params.push(`%${input.product}%`);
		where.push(
			`EXISTS (SELECT 1 FROM order_items oi2 JOIN products p2 ON p2.org_id = oi2.org_id AND p2.product_id = oi2.product_id WHERE oi2.org_id = o.org_id AND oi2.order_id = o.order_id AND p2.name ILIKE $${params.length})`,
		);
	}
	if (decoded) {
		params.push(decoded.orderDate, decoded.orderId);
		const dIdx = params.length - 1;
		const idIdx = params.length;
		where.push(
			`(o.order_date < $${dIdx}::date OR (o.order_date = $${dIdx}::date AND o.order_id < $${idIdx}))`,
		);
	}

	params.push(input.limit + 1);
	const limitIdx = params.length;

	const sql = `
		SELECT o.order_id,
		       o.order_date::text AS order_date,
		       o.status,
		       c.customer_id,
		       c.name AS customer_name,
		       COUNT(oi.line_no)::int AS line_count,
		       COALESCE(ROUND(SUM(oi.quantity * oi.unit_price), 2), 0)::float8 AS total
		FROM orders o
		JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
		LEFT JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
		WHERE ${where.join(" AND ")}
		GROUP BY o.order_id, o.order_date, o.status, c.customer_id, c.name
		ORDER BY o.order_date DESC, o.order_id DESC
		LIMIT $${limitIdx}
	`;

	const res = await client.query<{
		order_id: string;
		order_date: string;
		status: string;
		customer_id: string;
		customer_name: string;
		line_count: number;
		total: number;
	}>(sql, params);

	const hasMore = res.rows.length > input.limit;
	const orders = hasMore ? res.rows.slice(0, input.limit) : res.rows;
	const last = orders[orders.length - 1];
	const nextCursor =
		hasMore && last ? encodeCursor(last.order_date, last.order_id) : null;

	return {
		orders,
		count: orders.length,
		nextCursor,
	};
}

export async function getSalesSummary(
	client: Client,
	orgId: string,
	groupBy: SummaryGroupBy,
) {
	const questionMap: Record<SummaryGroupBy, BusinessQuestion> = {
		month: "monthly_revenue",
		product: "top_products",
		customer: "best_customers",
	};
	return runBusinessQuestion(client, orgId, questionMap[groupBy]);
}

export async function createOrder(
	client: Client,
	orgId: string,
	input: z.infer<typeof CreateOrderInputSchema>,
) {
	// Identical not-found error whether customer is missing or belongs to another company.
	const customerRes = await client.query<{ customer_id: string; name: string }>(
		`SELECT customer_id, name
		 FROM customers
		 WHERE org_id = $1 AND customer_id = $2`,
		[orgId, input.customerId],
	);
	const customer = customerRes.rows[0];
	if (!customer) {
		return {
			notFoundError: `Customer "${input.customerId}" was not found.`,
		};
	}

	const uniqueProductIds = Array.from(
		new Set(input.items.map((item) => item.productId)),
	);
	const productsRes = await client.query<{
		product_id: string;
		name: string;
		current_price: string;
	}>(
		`SELECT product_id, name, current_price::text
		 FROM products
		 WHERE org_id = $1 AND product_id = ANY($2::text[])`,
		[orgId, uniqueProductIds],
	);
	const productMap = new Map(
		productsRes.rows.map((p) => [p.product_id, p]),
	);

	for (const item of input.items) {
		if (!productMap.has(item.productId)) {
			return {
				notFoundError: `Product "${item.productId}" was not found.`,
			};
		}
	}

	const orderId = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
	const orderDate = input.orderDate ?? new Date().toISOString().slice(0, 10);

	await client.query(
		`INSERT INTO orders (org_id, order_id, customer_id, order_date, status)
		 VALUES ($1, $2, $3, $4::date, 'completed')`,
		[orgId, orderId, customer.customer_id, orderDate],
	);

	let total = 0;
	const createdItems: Array<{
		lineNo: number;
		productId: string;
		productName: string;
		quantity: number;
		unitPrice: number;
	}> = [];

	for (let i = 0; i < input.items.length; i++) {
		const item = input.items[i]!;
		const product = productMap.get(item.productId)!;
		const unitPrice = Number(product.current_price);
		const lineNo = i + 1;

		await client.query(
			`INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
			 VALUES ($1, $2, $3, $4, $5, $6)`,
			[orgId, orderId, lineNo, product.product_id, item.quantity, unitPrice],
		);

		total += unitPrice * item.quantity;
		createdItems.push({
			lineNo,
			productId: product.product_id,
			productName: product.name,
			quantity: item.quantity,
			unitPrice,
		});
	}

	return {
		order: {
			orderId,
			customerId: customer.customer_id,
			customerName: customer.name,
			orderDate,
			status: "completed",
			total: Math.round(total * 100) / 100,
			items: createdItems,
		},
	};
}

export async function describeSchema(client: Client) {
	const columnsRes = await client.query<{
		table_schema: string;
		table_name: string;
		column_name: string;
		data_type: string;
		is_nullable: string;
	}>(`
		SELECT table_schema, table_name, column_name, data_type, is_nullable
		FROM information_schema.columns
		WHERE table_schema IN ('public', 'staging')
		  AND table_name IN (
		    'customers', 'categories', 'products', 'orders', 'order_items',
		    'flat_sales', 'sales_1nf'
		  )
		ORDER BY table_schema, table_name, ordinal_position
	`);

	const keysRes = await client.query<{
		table_name: string;
		constraint_type: string;
		constraint_name: string;
		column_name: string;
	}>(`
		SELECT tc.table_name, tc.constraint_type, tc.constraint_name, kcu.column_name
		FROM information_schema.table_constraints tc
		JOIN information_schema.key_column_usage kcu
		  ON tc.constraint_name = kcu.constraint_name
		 AND tc.table_schema = kcu.table_schema
		WHERE tc.table_schema = 'public'
		  AND tc.table_name IN ('customers', 'categories', 'products', 'orders', 'order_items')
		  AND tc.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE')
		ORDER BY tc.table_name, tc.constraint_type, kcu.ordinal_position
	`);

	return {
		columns: columnsRes.rows,
		keys: keysRes.rows,
	};
}

export async function runBusinessQuestion(
	client: Client,
	orgId: string,
	question: BusinessQuestion,
) {
	const entry = QUESTION_SQL[question];
	const res = await client.query(entry.sql, [orgId]);
	return {
		question,
		title: entry.title,
		rowCount: res.rows.length,
		rows: res.rows,
	};
}

export async function compareDesigns(
	client: Client,
	orgId: string,
	comparison: CompareQuestion,
) {
	if (comparison === "customer_cities") {
		const flatRes = await client.query(
			`SELECT customer_name, ARRAY_AGG(DISTINCT customer_city) AS cities
			 FROM staging.flat_sales
			 GROUP BY customer_name
			 HAVING COUNT(DISTINCT customer_city) > 1`,
		);
		const normRes = await client.query(
			`SELECT name AS customer_name, city
			 FROM customers
			 WHERE org_id = $1
			 ORDER BY name`,
			[orgId],
		);
		return {
			comparison,
			anomalyExplanation:
				"In staging.flat_sales, repeating customer_city on every row allowed one customer ('Karachi Foods') to end up with two conflicting cities ('Karachi' and 'Clifton, Karachi'). In the 3NF customers table, each customer has a single authoritative city.",
			flatAnomalies: flatRes.rows,
			normalizedRows: normRes.rows,
		};
	}

	if (comparison === "product_counts") {
		const flatRes = await client.query(
			`SELECT row_id, order_ref, product_names
			 FROM staging.flat_sales
			 WHERE product_names LIKE '%,%'`,
		);
		const normRes = await client.query(
			`SELECT p.name AS product, COUNT(*)::int AS line_count
			 FROM order_items oi
			 JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
			 WHERE oi.org_id = $1
			 GROUP BY p.name
			 ORDER BY line_count DESC`,
			[orgId],
		);
		return {
			comparison,
			anomalyExplanation:
				"staging.flat_sales violates 1NF by packing multiple products into one comma-separated cell, making per-product counts inaccurate. In 3NF order_items, every item is one atomic row linked to products.",
			flatAnomalies: flatRes.rows,
			normalizedRows: normRes.rows,
		};
	}

	const flatRev = await client.query(
		`SELECT ROUND(SUM(unit_price * quantity), 2)::float8 AS flat_revenue FROM staging.flat_sales`,
	);
	const normRev = await client.query(
		`SELECT ROUND(SUM(unit_price * quantity), 2)::float8 AS normalized_revenue
		 FROM order_items
		 WHERE org_id = $1`,
		[orgId],
	);
	return {
		comparison,
		anomalyExplanation:
			"In staging.flat_sales, rows with multiple products in one cell still only carry a single unit_price and quantity, distorting totals. Normalized order_items stores exact quantity and unit_price per line item.",
		flatAnomalies: flatRev.rows,
		normalizedRows: normRev.rows,
	};
}
