import { env } from "cloudflare:workers";
import {
	McpServer,
	ResourceNotFoundError,
	ResourceTemplate,
} from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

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

const NOTE_PREFIX = "note:";

function noteKey(id: string): string {
	return `${NOTE_PREFIX}${id}`;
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

async function listAllNotes(limit = 50, cursor?: string) {
	const listResult = await env.NOTES.list({
		prefix: NOTE_PREFIX,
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

function createServer(): McpServer {
	const server = new McpServer(
		{
			name: "learn-mcp-step-03",
			version: "0.3.0",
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
				"List saved sales account notes with short previews and IDs. Use this when the user asks to see, search, or browse notes, or before calling get_note or delete_note when you do not yet know the note ID.",
			inputSchema: z.object({
				account: z
					.string()
					.trim()
					.min(1)
					.max(100)
					.optional()
					.describe(
						"Optional customer account name filter (case-insensitive substring match, e.g. 'Karachi Foods').",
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
					.describe("Pagination cursor returned by a previous list_notes call."),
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
			const { notes, nextCursor } = await listAllNotes(limit, cursor);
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
				"Read the full text of a single account note by its ID. Call list_notes first if you do not have the note ID.",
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
			const note = await env.NOTES.get<Note>(noteKey(id), "json");
			if (!note) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Note "${id}" was not found. Call list_notes to see available note IDs.`,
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
				"Save a new sales rep note for a customer account (for example, call logs, follow-ups, or pricing requests).",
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

			await env.NOTES.put(noteKey(note.id), JSON.stringify(note));
			mcpHandler.notify.resourcesChanged();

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
				"Permanently delete an account note by its ID. Use this only when the user explicitly asks to remove a note; call list_notes first if you need the ID.",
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
			const key = noteKey(id);
			const existing = await env.NOTES.get<Note>(key, "json");
			if (!existing) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Cannot delete note "${id}" because it does not exist. Call list_notes to check existing note IDs.`,
						},
					],
				};
			}

			await env.NOTES.delete(key);
			mcpHandler.notify.resourcesChanged();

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

	const noteTemplate = new ResourceTemplate("note://{id}", {
		list: async () => {
			const { notes } = await listAllNotes(50);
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
			description: "Read-only sales account note stored in Workers KV.",
			mimeType: "text/plain",
		},
		async (uri, variables) => {
			const id = Array.isArray(variables.id) ? variables.id[0] : variables.id;
			if (!id) {
				throw new ResourceNotFoundError(`Missing note ID in URI: ${uri.href}`);
			}
			const note = await env.NOTES.get<Note>(noteKey(id), "json");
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
				"Prepare a weekly summary of Stockroom sales account notes, optionally filtered by a tag/category.",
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
								"Please prepare a concise weekly summary of our Stockroom sales account notes.",
								focus,
								"First call list_notes to see all available notes (or inspect any attached note:// resources), then call get_note for any note whose full text you need.",
								"Group the summary by customer account and highlight any open follow-ups or pricing requests.",
							].join(" "),
						},
					},
				],
			};
		},
	);

	return server;
}

const mcpHandler = createMcpHandler(createServer);

export default {
	fetch(request: Request, envArg: unknown, ctx: ExecutionContext): Promise<Response> {
		return mcpHandler(request, envArg, ctx);
	},
} satisfies ExportedHandler;
