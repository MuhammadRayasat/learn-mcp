import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";

interface JsonRpcResponse {
	jsonrpc: string;
	id: number | string;
	result?: {
		content?: Array<{ type: string; text?: string }>;
		structuredContent?: Record<string, unknown>;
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
			params: { name, arguments: args },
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

describe("learn-mcp-step-02 notes toolset", () => {
	it("creates, lists, gets, and deletes an account note in KV", async () => {
		const created = await callTool(1, "create_note", {
			account: "Karachi Foods",
			category: "pricing",
			content: "Called Ali; wants updated price list on Friday.",
		});

		expect(created.error).toBeUndefined();
		expect(created.result?.isError).not.toBe(true);
		const createdNote = created.result?.structuredContent?.note as {
			id: string;
			account: string;
			category: string;
			content: string;
		};
		expect(createdNote.id).toBeTruthy();
		expect(createdNote.account).toBe("Karachi Foods");

		const listed = await callTool(2, "list_notes", {
			account: "karachi",
		});
		const notes = listed.result?.structuredContent?.notes as Array<{
			id: string;
			account: string;
		}>;
		expect(notes.some((n) => n.id === createdNote.id)).toBe(true);

		const fetched = await callTool(3, "get_note", { id: createdNote.id });
		const fetchedNote = fetched.result?.structuredContent?.note as {
			content: string;
		};
		expect(fetchedNote.content).toContain("price list on Friday");

		const deleted = await callTool(4, "delete_note", { id: createdNote.id });
		expect(deleted.result?.structuredContent?.deletedId).toBe(createdNote.id);

		const afterDelete = await callTool(5, "get_note", { id: createdNote.id });
		expect(afterDelete.result?.isError).toBe(true);
		expect(afterDelete.result?.content?.[0]?.text).toContain("list_notes");
	});

	it("returns a recoverable error when deleting a missing note", async () => {
		const missing = await callTool(6, "delete_note", {
			id: "does-not-exist",
		});
		expect(missing.result?.isError).toBe(true);
		expect(missing.result?.content?.[0]?.text).toContain("list_notes");
	});
});
