import { env } from "cloudflare:workers";
import { requireMcpAuth } from "@better-auth/mcp";
import {
	McpServer,
	ResourceNotFoundError,
	ResourceTemplate,
} from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth } from "./auth.ts";
import { renderConsentPage, renderLoginPage } from "./pages.ts";

export interface TenantContext {
	orgId: string;
	userId: string;
	role: string;
}

const NoteCategory = z.enum([
	"call",
	"follow-up",
	"pricing",
	"issue",
	"general",
]);

const NoteSchema = z.object({
	id: z.string(),
	account: z.string(),
	category: NoteCategory,
	content: z.string(),
	createdAt: z.string(),
});

type Note = z.infer<typeof NoteSchema>;

const NoteSummarySchema = z.object({
	id: z.string(),
	account: z.string(),
	category: NoteCategory,
	preview: z.string(),
	createdAt: z.string(),
});

function userNotesPrefix(orgId: string, userId: string): string {
	return `org:${orgId}:user:${userId}:note:`;
}

function noteKey(orgId: string, userId: string, id: string): string {
	return `${userNotesPrefix(orgId, userId)}${id}`;
}

function noteUri(id: string): string {
	return `note://${id}`;
}

function summarize(text: string, maxLength = 80): string {
	const singleLine = text.replace(/\s+/g, " ").trim();
	return singleLine.length <= maxLength
		? singleLine
		: `${singleLine.slice(0, maxLength - 1)}…`;
}

async function listUserNotes(
	orgId: string,
	userId: string,
	limit = 50,
	cursor?: string,
) {
	const listResult = await env.NOTES.list({
		prefix: userNotesPrefix(orgId, userId),
		limit,
		cursor,
	});
	const rawNotes = await Promise.all(
		listResult.keys.map((entry) => env.NOTES.get<Note>(entry.name, "json")),
	);
	return {
		notes: rawNotes.filter((note): note is Note => note !== null),
		nextCursor: listResult.list_complete ? null : listResult.cursor,
	};
}

export async function resolveTenantContext(
	db: D1Database,
	userId: string,
	tokenOrgId?: string,
): Promise<TenantContext | null> {
	const row = tokenOrgId
		? await db
				.prepare(
					"SELECT organizationId, role FROM member WHERE userId = ? AND organizationId = ? LIMIT 1",
				)
				.bind(userId, tokenOrgId)
				.first<{ organizationId: string; role: string }>()
		: await db
				.prepare(
					"SELECT organizationId, role FROM member WHERE userId = ? ORDER BY createdAt ASC LIMIT 1",
				)
				.bind(userId)
				.first<{ organizationId: string; role: string }>();

	if (!row) {
		return null;
	}

	return {
		orgId: row.organizationId,
		userId,
		role: row.role,
	};
}

export function createScopedMcpHandler(
	tenant: TenantContext,
	db: D1Database,
) {
	const handler = createMcpHandler(() => {
		const server = new McpServer(
			{
				name: "learn-mcp-step-04",
				version: "0.4.0",
			},
			{
				capabilities: {
					resources: { listChanged: true },
					prompts: {},
				},
			},
		);

		server.registerTool(
			"list_notes",
			{
				title: "List Account Notes",
				description:
					"List your saved sales account notes with short previews and IDs. Use this when the user asks to see, search, or browse their notes, or before calling get_note or delete_note when you do not yet know the note ID.",
				inputSchema: z.object({
					account: z
						.string()
						.trim()
						.min(1)
						.max(100)
						.optional()
						.describe(
							"Optional customer account name filter (case-insensitive substring match).",
						),
					limit: z
						.number()
						.int()
						.min(1)
						.max(50)
						.default(20)
						.describe("Maximum number of notes to return per page (1–50)."),
					cursor: z
						.string()
						.min(1)
						.optional()
						.describe(
							"Pagination cursor returned by a previous list_notes call.",
						),
				}),
				outputSchema: z.object({
					notes: z.array(NoteSummarySchema),
					count: z.number().int(),
					nextCursor: z.string().nullable(),
				}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ account, limit, cursor }) => {
				const { notes, nextCursor } = await listUserNotes(
					tenant.orgId,
					tenant.userId,
					limit,
					cursor,
				);
				const filter = account?.toLowerCase();
				const summaries = notes
					.filter((note) =>
						filter ? note.account.toLowerCase().includes(filter) : true,
					)
					.map((note) => ({
						id: note.id,
						account: note.account,
						category: note.category,
						preview: summarize(note.content),
						createdAt: note.createdAt,
					}));

				const lines =
					summaries.length === 0
						? ["No matching account notes found."]
						: summaries.map(
								(n) => `- [${n.id}] ${n.account} (${n.category}): ${n.preview}`,
							);

				return {
					content: [{ type: "text", text: lines.join("\n") }],
					structuredContent: {
						notes: summaries,
						count: summaries.length,
						nextCursor,
					},
				};
			},
		);

		server.registerTool(
			"get_note",
			{
				title: "Get Account Note",
				description:
					"Read the full text of one of your account notes by its ID. Call list_notes first if you do not have the note ID.",
				inputSchema: z.object({
					id: z
						.string()
						.trim()
						.min(1)
						.max(100)
						.describe("The unique ID of the note to read."),
				}),
				outputSchema: z.object({
					note: NoteSchema,
				}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ id }) => {
				const note = await env.NOTES.get<Note>(
					noteKey(tenant.orgId, tenant.userId, id),
					"json",
				);
				if (!note) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: `Note "${id}" was not found. Call list_notes to see your available note IDs.`,
							},
						],
					};
				}

				return {
					content: [
						{
							type: "text",
							text: `[${note.id}] ${note.account} (${note.category}, ${note.createdAt}):\n${note.content}`,
						},
					],
					structuredContent: { note },
				};
			},
		);

		server.registerTool(
			"create_note",
			{
				title: "Create Account Note",
				description:
					"Save a new sales rep note for a customer account under your signed-in user and company.",
				inputSchema: z.object({
					account: z
						.string()
						.trim()
						.min(1)
						.max(100)
						.describe("Customer or company name, e.g. 'Karachi Foods'."),
					category: NoteCategory.default("general").describe(
						"Note category: call, follow-up, pricing, issue, or general.",
					),
					content: z
						.string()
						.trim()
						.min(1)
						.max(2000)
						.describe("Full note text (1–2000 characters)."),
				}),
				outputSchema: z.object({
					note: NoteSchema,
				}),
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async ({ account, category, content }) => {
				const note: Note = {
					id: crypto.randomUUID(),
					account,
					category,
					content,
					createdAt: new Date().toISOString(),
				};

				await env.NOTES.put(
					noteKey(tenant.orgId, tenant.userId, note.id),
					JSON.stringify(note),
				);
				handler.notify.resourcesChanged();

				return {
					content: [
						{
							type: "text",
							text: `Saved note ${note.id} for ${note.account} (${note.category}).`,
						},
					],
					structuredContent: { note },
				};
			},
		);

		server.registerTool(
			"delete_note",
			{
				title: "Delete Account Note",
				description:
					"Permanently delete one of your account notes by its ID. Use this only when the user explicitly asks to remove a note.",
				inputSchema: z.object({
					id: z
						.string()
						.trim()
						.min(1)
						.max(100)
						.describe("The unique ID of the note to delete."),
				}),
				outputSchema: z.object({
					deletedId: z.string(),
					account: z.string(),
				}),
				annotations: {
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ id }) => {
				const key = noteKey(tenant.orgId, tenant.userId, id);
				const existing = await env.NOTES.get<Note>(key, "json");
				if (!existing) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: `Cannot delete note "${id}" because it was not found. Call list_notes to check your existing note IDs.`,
							},
						],
					};
				}

				await env.NOTES.delete(key);
				handler.notify.resourcesChanged();

				return {
					content: [
						{
							type: "text",
							text: `Deleted note ${existing.id} for ${existing.account}.`,
						},
					],
					structuredContent: {
						deletedId: existing.id,
						account: existing.account,
					},
				};
			},
		);

		server.registerTool(
			"list_company_members",
			{
				title: "List Company Members",
				description:
					"Admin-only tool to list all members and roles in your company.",
				inputSchema: z.object({}),
				outputSchema: z.object({
					members: z.array(
						z.object({
							userId: z.string(),
							name: z.string(),
							email: z.string(),
							role: z.string(),
						}),
					),
				}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				if (tenant.role !== "admin" && tenant.role !== "owner") {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: `403 Forbidden: Only company admins can list company members (your role is "${tenant.role}").`,
							},
						],
					};
				}

				const { results } = await db
					.prepare(
						'SELECT m.userId, u.name, u.email, m.role FROM member m JOIN "user" u ON u.id = m.userId WHERE m.organizationId = ? ORDER BY m.createdAt ASC',
					)
					.bind(tenant.orgId)
					.all<{
						userId: string;
						name: string;
						email: string;
						role: string;
					}>();

				const lines = results.map(
					(m) => `- ${m.name} (${m.email}) — ${m.role}`,
				);

				return {
					content: [{ type: "text", text: lines.join("\n") || "No members." }],
					structuredContent: { members: results },
				};
			},
		);

		const noteTemplate = new ResourceTemplate("note://{id}", {
			list: async () => {
				const { notes } = await listUserNotes(tenant.orgId, tenant.userId, 50);
				return {
					resources: notes.map((note) => ({
						uri: noteUri(note.id),
						name: `${note.account} (${note.category})`,
						description: summarize(note.content),
						mimeType: "text/plain",
					})),
				};
			},
		});

		server.registerResource(
			"account-note",
			noteTemplate,
			{
				title: "Account Note",
				description: "Read-only sales account note owned by the signed-in user.",
				mimeType: "text/plain",
			},
			async (uri, variables) => {
				const id = Array.isArray(variables.id) ? variables.id[0] : variables.id;
				if (!id) {
					throw new ResourceNotFoundError(
						`Missing note ID in URI: ${uri.href}`,
					);
				}
				const note = await env.NOTES.get<Note>(
					noteKey(tenant.orgId, tenant.userId, id),
					"json",
				);
				if (!note) {
					throw new ResourceNotFoundError(`Note "${id}" was not found.`);
				}
				return {
					contents: [
						{
							uri: uri.href,
							mimeType: "text/plain",
							text: `${note.account} [${note.category}] (${note.createdAt})\n\n${note.content}`,
						},
					],
				};
			},
		);

		server.registerPrompt(
			"summarize_notes",
			{
				title: "Summarize Account Notes",
				description:
					"Prepare a weekly summary of your Stockroom sales account notes, optionally filtered by a tag/category.",
				argsSchema: z.object({
					tag: NoteCategory.optional().describe(
						"Optional note category to focus on: call, follow-up, pricing, issue, or general.",
					),
				}),
			},
			({ tag }) => {
				const focus = tag
					? `Focus specifically on notes tagged "${tag}".`
					: "Include all note categories.";
				return {
					messages: [
						{
							role: "user" as const,
							content: {
								type: "text" as const,
								text: [
									"Please prepare a concise weekly summary of my Stockroom sales account notes.",
									focus,
									"First call list_notes to see all available notes, then call get_note for any note whose full text you need.",
									"Group the summary by customer account and highlight any open follow-ups or pricing requests.",
								].join(" "),
							},
						},
					],
				};
			},
		);

		return server;
	});

	return handler;
}

export default {
	async fetch(
		request: Request,
		_envArg: unknown,
		ctx: ExecutionContext,
	): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === "/login") {
			return renderLoginPage(url.search);
		}
		if (url.pathname === "/consent") {
			return renderConsentPage(url.search);
		}

		const auth = createAuth({
			AUTH_DB: env.AUTH_DB,
			BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
			BETTER_AUTH_URL: env.BETTER_AUTH_URL,
		});

		if (url.pathname.startsWith("/mcp")) {
			const resourceUrl = `${env.BETTER_AUTH_URL.replace(/\/+$/, "")}/mcp`;
			const protectedHandler = requireMcpAuth(
				auth,
				async (req, claims) => {
					const userId = claims.sub;
					if (!userId) {
						return new Response("Missing token subject", { status: 401 });
					}
					const tokenOrgId =
						typeof claims.organizationId === "string"
							? claims.organizationId
							: typeof claims.org_id === "string"
								? claims.org_id
								: undefined;
					const tenant = await resolveTenantContext(
						env.AUTH_DB,
						userId,
						tokenOrgId,
					);
					if (!tenant) {
						return new Response("Forbidden: no active company membership", {
							status: 403,
						});
					}
					const mcpHandler = createScopedMcpHandler(tenant, env.AUTH_DB);
					return mcpHandler(req, env, ctx);
				},
				{ resource: resourceUrl },
			);
			return protectedHandler(request);
		}

		if (
			url.pathname.startsWith("/api/auth") ||
			url.pathname.startsWith("/.well-known/")
		) {
			return auth.handler(request);
		}

		return new Response("Not found", { status: 404 });
	},
} satisfies ExportedHandler;
