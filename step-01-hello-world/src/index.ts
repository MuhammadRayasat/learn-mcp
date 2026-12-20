import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "0.1.0",
	});

	server.registerTool(
		"greet",
		{
			title: "Greet",
			description: "Return a friendly greeting for the given name.",
			inputSchema: z.object({
				name: z.string().min(1).describe("The name of the person to greet."),
			}),
		},
		async ({ name }) => ({
			content: [
				{
					type: "text",
					text: `Hello, ${name.trim()}! Welcome to Stockroom's MCP server.`,
				},
			],
		}),
	);

	server.registerTool(
		"get_time",
		{
			title: "Get Time",
			description:
				"Return the current date and time, optionally formatted for an IANA timezone (for example, 'Asia/Karachi' or 'UTC').",
			inputSchema: z.object({
				timezone: z
					.string()
					.min(1)
					.optional()
					.describe("Optional IANA timezone identifier (defaults to UTC)."),
			}),
		},
		async ({ timezone }) => {
			const tz = timezone?.trim() || "UTC";
			try {
				const formatted = new Intl.DateTimeFormat("en-US", {
					timeZone: tz,
					dateStyle: "full",
					timeStyle: "long",
				}).format(new Date());

				return {
					content: [
						{
							type: "text",
							text: `Current time in ${tz}: ${formatted}`,
						},
					],
				};
			} catch {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Unknown IANA timezone "${tz}". Try a valid identifier like "UTC" or "Asia/Karachi".`,
						},
					],
				};
			}
		},
	);

	return server;
}

const mcpHandler = createMcpHandler(createServer);

export default {
	fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response> {
		return mcpHandler(request, env, ctx);
	},
} satisfies ExportedHandler;
