import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import {
	CreateOrderInputSchema,
	ListOrdersInputSchema,
	QUESTION_SQL,
} from "../src/sales.ts";

describe("learn-mcp-step-06 production data tools", () => {
	it("rejects unauthenticated /mcp requests with 401 and WWW-Authenticate", async () => {
		const response = await exports.default.fetch("https://example.com/mcp", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/list",
			}),
		});

		expect(response.status).toBe(401);
		expect(response.headers.get("www-authenticate")).toBeTruthy();
	}, 30000);

	it("requires org_id filter in every fixed business query (static query guard)", () => {
		for (const [name, entry] of Object.entries(QUESTION_SQL)) {
			expect(
				entry.sql,
				`Query "${name}" must explicitly filter by org_id`,
			).toMatch(/org_id\s*=\s*\$1/);
		}
	});

	it("validates create_order and list_orders inputs strictly", () => {
		expect(
			CreateOrderInputSchema.safeParse({
				customerId: "CUST-1",
				items: [{ productId: "PROD-1", quantity: 0 }],
			}).success,
		).toBe(false);

		expect(
			CreateOrderInputSchema.safeParse({
				customerId: "CUST-1",
				items: [{ productId: "PROD-1", quantity: 3 }],
			}).success,
		).toBe(true);

		expect(
			ListOrdersInputSchema.safeParse({ limit: 100 }).success,
		).toBe(false);
	});
});
