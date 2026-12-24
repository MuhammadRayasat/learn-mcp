import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";

interface JsonRpcResponse {
	jsonrpc: string;
	id: number | string;
	result?: Record<string, unknown>;
	error?: { code: number; message: string };
}

async function callMcp(
	id: number,
	method: string,
	params?: Record<string, unknown>,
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
			method,
			params: params ?? {},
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

describe("learn-mcp-step-03 resources and prompts", () => {
	it("exposes created notes as note://{id} resources", async () => {
		const created = await callMcp(1, "tools/call", {
			name: "create_note",
			arguments: {
				account: "Karachi Foods",
				category: "pricing",
				content: "Called Ali; send updated Friday price list.",
			},
		});

		expect(created.error).toBeUndefined();
		const note = (
			created.result?.structuredContent as { note: { id: string } }
		).note;

		const listed = await callMcp(2, "resources/list");
		const resources = listed.result?.resources as Array<{
			uri: string;
			name: string;
		}>;
		expect(resources.some((r) => r.uri === `note://${note.id}`)).toBe(true);

		const read = await callMcp(3, "resources/read", {
			uri: `note://${note.id}`,
		});
		const contents = read.result?.contents as Array<{ text: string }>;
		expect(contents[0]?.text).toContain("Karachi Foods");
		expect(contents[0]?.text).toContain("Friday price list");

		const deleted = await callMcp(4, "tools/call", {
			name: "delete_note",
			arguments: { id: note.id },
		});
		expect(deleted.error).toBeUndefined();
	});

	it("exposes the summarize_notes prompt with optional tag", async () => {
		const listed = await callMcp(5, "prompts/list");
		const prompts = listed.result?.prompts as Array<{ name: string }>;
		expect(prompts.some((p) => p.name === "summarize_notes")).toBe(true);

		const prompt = await callMcp(6, "prompts/get", {
			name: "summarize_notes",
			arguments: { tag: "pricing" },
		});
		const messages = prompt.result?.messages as Array<{
			role: string;
			content: { text: string };
		}>;
		expect(messages[0]?.role).toBe("user");
		expect(messages[0]?.content.text).toContain("pricing");
	});
});
