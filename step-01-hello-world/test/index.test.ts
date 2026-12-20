import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";

interface JsonRpcResponse {
	jsonrpc: string;
	id: number | string;
	result?: {
		content?: Array<{ type: string; text?: string }>;
		isError?: boolean;
	};
	error?: { code: number; message: string };
}

async function callTool(
	id: number,
	name: string,
	args: Record<string, unknown>,
): Promise<JsonRpcResponse> {
	const response = await exports.default.fetch("https://example.com/mcp", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method: "tools/call",
			params: {
				name,
				arguments: args,
			},
		}),
	});

	expect(response.status).toBe(200);
	const contentType = response.headers.get("content-type") ?? "";
	const bodyText = await response.text();

	if (contentType.includes("text/event-stream")) {
		const dataLine = bodyText
			.split("\n")
			.find((line) => line.startsWith("data: "));
		if (!dataLine) {
			throw new Error(`No data line in SSE response: ${bodyText}`);
		}
		return JSON.parse(dataLine.slice("data: ".length)) as JsonRpcResponse;
	}

	return JSON.parse(bodyText) as JsonRpcResponse;
}

describe("learn-mcp-step-01", () => {
	it("handles 20 concurrent greet calls without mixing up names", async () => {
		const requests = Array.from({ length: 20 }, (_, index) => {
			const label = `User-${String(index + 1).padStart(2, "0")}`;
			return callTool(index + 1, "greet", { name: label }).then((rpc) => ({
				label,
				rpc,
			}));
		});

		const results = await Promise.all(requests);

		for (const { label, rpc } of results) {
			expect(rpc.error).toBeUndefined();
			const text = rpc.result?.content?.[0]?.text ?? "";
			expect(text).toContain(label);
		}
	});

	it("returns current time for UTC and rejects invalid timezones cleanly", async () => {
		const okRpc = await callTool(100, "get_time", { timezone: "Asia/Karachi" });
		expect(okRpc.result?.isError).not.toBe(true);
		expect(okRpc.result?.content?.[0]?.text).toContain("Asia/Karachi");

		const badRpc = await callTool(101, "get_time", {
			timezone: "Mars/Olympus_Mons",
		});
		expect(badRpc.result?.isError).toBe(true);
		expect(badRpc.result?.content?.[0]?.text).toContain("Unknown IANA timezone");
	});
});
