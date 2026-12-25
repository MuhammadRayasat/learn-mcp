import { env } from "cloudflare:workers";
import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth } from "./auth.ts";
import { withPgClient } from "./db.ts";
import { renderConsentPage, renderLoginPage } from "./pages.ts";
import {
	BusinessQuestionEnum,
	CompareQuestionEnum,
	compareDesigns,
	describeSchema,
	runBusinessQuestion,
} from "./sales.ts";

export interface TenantContext {
	orgId: string;
	userId: string;
	role: string;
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
	databaseUrl: string,
) {
	return createMcpHandler(() => {
		const server = new McpServer({
			name: "learn-mcp-step-05",
			version: "0.5.0",
		});

		server.registerTool(
			"describe_schema",
			{
				title: "Describe Sales Database Schema",
				description:
					"Inspect the tables, columns, primary keys, and foreign keys of Stockroom's Neon Postgres sales database (both the raw staging.flat_sales table and the normalized 3NF tables). Use this when the user asks how the database is structured or normalized.",
				inputSchema: z.object({}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				const schema = await withPgClient(databaseUrl, (client) =>
					describeSchema(client),
				);
				const tables = new Map<string, string[]>();
				for (const col of schema.columns) {
					const key = `${col.table_schema}.${col.table_name}`;
					const list = tables.get(key) ?? [];
					list.push(`${col.column_name} (${col.data_type})`);
					tables.set(key, list);
				}
				const summary = Array.from(tables.entries())
					.map(([table, cols]) => `- ${table}: ${cols.join(", ")}`)
					.join("\n");

				return {
					content: [{ type: "text", text: summary || "No tables found." }],
					structuredContent: schema,
				};
			},
		);

		server.registerTool(
			"answer_business_question",
			{
				title: "Answer Sales Business Question",
				description:
					"Answer one of ten pre-defined sales analytics questions for your company using fixed, parameterized SQL on the normalized 3NF tables in Neon.",
				inputSchema: z.object({
					question: BusinessQuestionEnum.describe(
						"Which fixed business question to run (e.g. monthly_revenue, top_products, best_customers).",
					),
				}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ question }) => {
				const result = await withPgClient(databaseUrl, (client) =>
					runBusinessQuestion(client, tenant.orgId, question),
				);
				const text =
					result.rowCount === 0
						? `${result.title}: No sales rows found for your company (${tenant.orgId}) yet. Seed demo data into your company if needed.`
						: `${result.title} (${result.rowCount} rows):\n${JSON.stringify(result.rows, null, 2)}`;

				return {
					content: [{ type: "text", text }],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"compare_designs",
			{
				title: "Compare Flat Spreadsheet vs. 3NF Design",
				description:
					"Compare the unnormalized staging.flat_sales spreadsheet against the 3NF tables to demonstrate update, 1NF, or aggregation anomalies.",
				inputSchema: z.object({
					comparison: CompareQuestionEnum.describe(
						"Which anomaly comparison to run: customer_cities, product_counts, or total_revenue.",
					),
				}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ comparison }) => {
				const result = await withPgClient(databaseUrl, (client) =>
					compareDesigns(client, tenant.orgId, comparison),
				);
				return {
					content: [
						{
							type: "text",
							text: `${result.anomalyExplanation}\n\nFlat anomalies: ${JSON.stringify(result.flatAnomalies)}\nNormalized: ${JSON.stringify(result.normalizedRows)}`,
						},
					],
					structuredContent: result,
				};
			},
		);

		return server;
	});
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
					const mcpHandler = createScopedMcpHandler(tenant, env.DATABASE_URL);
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
