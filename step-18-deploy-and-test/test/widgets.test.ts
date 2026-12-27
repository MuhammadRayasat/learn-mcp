import { env } from "cloudflare:workers";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { describe, expect, it } from "vite-plus/test";
import { createScopedMcpHandler } from "../src/index.ts";

interface JsonRpcResponse {
	jsonrpc: string;
	id: number | string;
	result?: Record<string, unknown>;
	error?: { code: number; message: string };
}

async function callScoped(
	id: number,
	method: string,
	params?: Record<string, unknown>,
): Promise<JsonRpcResponse> {
	const handler = createScopedMcpHandler(
		{ orgId: "org-1", userId: "user-1", role: "admin", tier: "shared" },
		{ shared: "postgres://unused" },
		env.AUTH_DB,
	);
	const req = new Request("https://example.com/mcp", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({ jsonrpc: "2.0", id, method, params: params ?? {} }),
	});
	const res = await handler(req, env, {} as ExecutionContext);
	expect(res.status).toBe(200);
	const ct = res.headers.get("content-type") ?? "";
	const text = await res.text();
	if (ct.includes("text/event-stream")) {
		const line = text.split("\n").find((l) => l.startsWith("data: "));
		return JSON.parse(line!.slice(6)) as JsonRpcResponse;
	}
	return JSON.parse(text) as JsonRpcResponse;
}

describe("step-09 MCP Apps widgets", () => {
	it("serves all three ui:// resources and links them to tools", async () => {
		const resourcesRes = await callScoped(1, "resources/list");
		const resources = resourcesRes.result?.resources as Array<{
			uri: string;
			mimeType?: string;
		}>;
		expect(resources.map((r) => r.uri)).toEqual(
			expect.arrayContaining([
				"ui://stockroom/orders-table.html",
				"ui://stockroom/sales-chart.html",
				"ui://stockroom/order-form.html",
			]),
		);

		const readRes = await callScoped(2, "resources/read", {
			uri: "ui://stockroom/orders-table.html",
		});
		const contents = readRes.result?.contents as Array<{
			mimeType: string;
			text: string;
		}>;
		expect(contents[0]?.mimeType).toBe(RESOURCE_MIME_TYPE);
		expect(contents[0]?.text).toContain("<!doctype html>");

		const toolsRes = await callScoped(3, "tools/list");
		const tools = toolsRes.result?.tools as Array<{
			name: string;
			_meta?: { ui?: { resourceUri?: string } };
		}>;
		const byName = new Map(tools.map((t) => [t.name, t]));
		expect(byName.get("list_orders")?._meta?.ui?.resourceUri).toBe(
			"ui://stockroom/orders-table.html",
		);
		expect(byName.get("get_sales_summary")?._meta?.ui?.resourceUri).toBe(
			"ui://stockroom/sales-chart.html",
		);
		expect(byName.get("open_order_form")?._meta?.ui?.resourceUri).toBe(
			"ui://stockroom/order-form.html",
		);
	});
});

