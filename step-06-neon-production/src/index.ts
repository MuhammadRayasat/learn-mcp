import { env } from "cloudflare:workers";
import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth } from "./auth.ts";
import { forTenant } from "./db.ts";
import { renderConsentPage, renderLoginPage } from "./pages.ts";
import {
	BusinessQuestionEnum,
	CompareQuestionEnum,
	CreateOrderInputSchema,
	ListOrdersInputSchema,
	SummaryGroupByEnum,
	compareDesigns,
	createOrder,
	describeSchema,
	getSalesSummary,
	listOrders,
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
	connectionString: string,
) {
	return createMcpHandler(() => {
		const server = new McpServer({
			name: "learn-mcp-step-06",
			version: "0.6.0",
		});

		server.registerTool(
			"list_orders",
			{
				title: "List Sales Orders",
				description:
					"List sales orders for your company with optional filters (customer, product, date range, status) and cursor pagination.",
				inputSchema: ListOrdersInputSchema.shape,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async (input) => {
				const result = await forTenant(
					connectionString,
					tenant.orgId,
					(client) => listOrders(client, tenant.orgId, input),
				);
				if (!("orders" in result) || !result.orders) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text:
									("error" in result && result.error) ||
									"Invalid list_orders request.",
							},
						],
					};
				}
				const lines =
					result.orders.length === 0
						? ["No matching orders found."]
						: result.orders.map(
								(o) =>
									`- ${o.order_id} (${o.order_date}) — ${o.customer_name}: $${o.total} [${o.status}]`,
							);
				return {
					content: [{ type: "text", text: lines.join("\n") }],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"get_sales_summary",
			{
				title: "Get Sales Summary",
				description:
					"Get aggregated sales totals grouped by month, product, or customer for your company.",
				inputSchema: z.object({
					groupBy: SummaryGroupByEnum.describe(
						"How to group totals: month, product, or customer.",
					),
				}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ groupBy }) => {
				const result = await forTenant(
					connectionString,
					tenant.orgId,
					(client) => getSalesSummary(client, tenant.orgId, groupBy),
				);
				return {
					content: [
						{
							type: "text",
							text: `${result.title} (${result.rowCount} rows):\n${JSON.stringify(result.rows, null, 2)}`,
						},
					],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"create_order",
			{
				title: "Create Sales Order",
				description:
					"Record a new sales order and its line items in a single database transaction, using current catalog prices.",
				inputSchema: CreateOrderInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async (input) => {
				const result = await forTenant(
					connectionString,
					tenant.orgId,
					(client) => createOrder(client, tenant.orgId, input),
				);
				if (!("order" in result) || !result.order) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text:
									("notFoundError" in result && result.notFoundError) ||
									"Customer or product was not found.",
							},
						],
					};
				}
				return {
					content: [
						{
							type: "text",
							text: `Created order ${result.order.orderId} for ${result.order.customerName} totaling $${result.order.total}.`,
						},
					],
					structuredContent: result.order,
				};
			},
		);

		server.registerTool(
			"describe_schema",
			{
				title: "Describe Sales Database Schema",
				description:
					"Inspect the tables, columns, primary keys, and foreign keys of Stockroom's Neon Postgres sales database.",
				inputSchema: z.object({}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				const schema = await forTenant(
					connectionString,
					tenant.orgId,
					(client) => describeSchema(client),
				);
				return {
					content: [
						{
							type: "text",
							text: `Found ${schema.columns.length} columns and ${schema.keys.length} key constraints.`,
						},
					],
					structuredContent: schema,
				};
			},
		);

		server.registerTool(
			"answer_business_question",
			{
				title: "Answer Sales Business Question",
				description:
					"Answer one of ten pre-defined sales analytics questions for your company using fixed, parameterized SQL.",
				inputSchema: z.object({
					question: BusinessQuestionEnum.describe(
						"Which fixed business question to run.",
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
				const result = await forTenant(
					connectionString,
					tenant.orgId,
					(client) => runBusinessQuestion(client, tenant.orgId, question),
				);
				return {
					content: [
						{
							type: "text",
							text: `${result.title} (${result.rowCount} rows):\n${JSON.stringify(result.rows, null, 2)}`,
						},
					],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"compare_designs",
			{
				title: "Compare Flat Spreadsheet vs. 3NF Design",
				description:
					"Compare staging.flat_sales against the normalized 3NF tables to show update, 1NF, or aggregation anomalies.",
				inputSchema: z.object({
					comparison: CompareQuestionEnum.describe(
						"Which anomaly comparison to run.",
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
				const result = await forTenant(
					connectionString,
					tenant.orgId,
					(client) => compareDesigns(client, tenant.orgId, comparison),
				);
				return {
					content: [
						{
							type: "text",
							text: result.anomalyExplanation,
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
					const connectionString =
						(env as { HYPERDRIVE?: { connectionString: string } }).HYPERDRIVE
							?.connectionString || env.DATABASE_URL;
					const mcpHandler = createScopedMcpHandler(tenant, connectionString);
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
