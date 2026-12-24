import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * Deliberately poorly designed tool for Step 02 comparison.
 * Do NOT register this in production.
 */
export function registerBadTool(server: McpServer): void {
	server.registerTool(
		"do_note",
		{
			description: "Work with notes.",
			inputSchema: z.object({
				action: z.string().optional(),
				data: z.any().optional(),
			}),
		},
		async ({ action, data }) => {
			if (!action) {
				throw new Error("missing action");
			}
			return {
				content: [{ type: "text", text: JSON.stringify({ ok: true, data }) }],
			};
		},
	);
}

