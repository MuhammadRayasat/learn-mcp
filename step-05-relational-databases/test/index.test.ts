import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import { BusinessQuestionEnum, CompareQuestionEnum } from "../src/sales.ts";

describe("learn-mcp-step-05 sales server", () => {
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
	}, 15000);

	it("defines all ten named business questions and three design comparisons", () => {
		expect(BusinessQuestionEnum.options).toHaveLength(10);
		expect(CompareQuestionEnum.options).toEqual([
			"customer_cities",
			"product_counts",
			"total_revenue",
		]);
	});
});
