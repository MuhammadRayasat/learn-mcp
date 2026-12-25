import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import { createScopedMcpHandler } from "../src/index.ts";
import { createSafeMetadataFetch } from "../src/oauth-network.ts";

interface JsonRpcResponse {
	jsonrpc: string;
	id: number | string;
	result?: Record<string, unknown>;
	error?: { code: number; message: string };
}

async function callScoped(
	handler: ReturnType<typeof createScopedMcpHandler>,
	id: number,
	method: string,
	params?: Record<string, unknown>,
): Promise<JsonRpcResponse> {
	const req = new Request("https://example.com/mcp", {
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

	const response = await handler(req, env, {} as ExecutionContext);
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

describe("learn-mcp-step-04 auth & isolation", () => {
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
	});

	it("isolates notes per user and restricts list_company_members to admins", async () => {
		const adminHandler = createScopedMcpHandler(
			{ orgId: "org-1", userId: "user-admin", role: "admin" },
			env.AUTH_DB,
		);
		const memberHandler = createScopedMcpHandler(
			{ orgId: "org-1", userId: "user-member", role: "member" },
			env.AUTH_DB,
		);

		const created = await callScoped(adminHandler, 1, "tools/call", {
			name: "create_note",
			arguments: {
				account: "Karachi Foods",
				category: "pricing",
				content: "Private admin note",
			},
		});
		const noteId = (
			created.result?.structuredContent as { note: { id: string } }
		).note.id;

		// Another user in the same org cannot read the admin's note
		const memberGet = await callScoped(memberHandler, 2, "tools/call", {
			name: "get_note",
			arguments: { id: noteId },
		});
		expect(memberGet.result?.isError).toBe(true);

		// A member cannot call admin-only list_company_members
		const memberList = await callScoped(memberHandler, 3, "tools/call", {
			name: "list_company_members",
			arguments: {},
		});
		expect(memberList.result?.isError).toBe(true);
		expect(
			(memberList.result?.content as Array<{ text: string }>)[0]?.text,
		).toContain("403 Forbidden");
	});

	it("refuses redirects (301/302/303/307/308) but allows 304 Not Modified in CIMD fetch", async () => {
		for (const status of [301, 302, 303, 307, 308]) {
			const safeFetch = createSafeMetadataFetch(
				async () =>
					new Response(null, {
						status,
						headers: { location: "https://evil.example/client.json" },
					}),
			);
			await expect(
				safeFetch("https://chatgpt.com/oauth/client.json"),
			).rejects.toThrow(`refused redirect (${status})`);
		}

		const notModifiedFetch = createSafeMetadataFetch(
			async () => new Response(null, { status: 304 }),
		);
		const res = await notModifiedFetch(
			"https://chatgpt.com/oauth/client.json",
		);
		expect(res.status).toBe(304);
	});
});
