import { env } from "cloudflare:workers";
import { requireMcpAuth } from "@better-auth/mcp";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { createAuth } from "./auth.ts";
import {
	CompanySettingsSchema,
	getCompanySettings,
	inviteMember,
	listMyCompanies,
	removeMember,
	updateCompanySettings,
} from "./company.ts";
import { type TenantConnections, forTenant } from "./db.ts";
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
import { type TenantContext, resolveTenantContext } from "./tenant.ts";

export function createScopedMcpHandler(
	tenant: TenantContext,
	connections: TenantConnections,
	authDb: D1Database,
	settingsKv?: KVNamespace,
) {
	const runDb = <T>(fn: Parameters<typeof forTenant<T>>[2]) =>
		forTenant(tenant, connections, fn);

	return createMcpHandler(() => {
		const server = new McpServer({
			name: "learn-mcp-step-07",
			version: "0.7.0",
		});

		server.registerTool(
			"list_my_companies",
			{
				title: "List My Companies",
				description:
					"List the companies you belong to and your role in each. To switch companies, reconnect the connector.",
				inputSchema: z.object({}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				const result = await listMyCompanies(authDb, tenant.userId);
				return {
					content: [
						{
							type: "text",
							text: `${result.companies.map((c) => `- ${c.name} (${c.role})`).join("\n")}\n\n${result.note}`,
						},
					],
					structuredContent: {
						activeOrgId: tenant.orgId,
						activeTier: tenant.tier,
						...result,
					},
				};
			},
		);

		server.registerTool(
			"get_company_settings",
			{
				title: "Get Company Settings",
				description:
					"Read your active company's currency, fiscal year start month, and sales alert threshold.",
				inputSchema: z.object({}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				const settings = await getCompanySettings(tenant, settingsKv, runDb);
				return {
					content: [
						{
							type: "text",
							text: `Currency: ${settings.currency}, Fiscal year starts: month ${settings.fiscalYearStartMonth}, Sales threshold: ${settings.salesThreshold}`,
						},
					],
					structuredContent: settings,
				};
			},
		);

		server.registerTool(
			"update_company_settings",
			{
				title: "Update Company Settings",
				description:
					"Admin-only tool to update your company's currency, fiscal year start month, and sales threshold.",
				inputSchema: CompanySettingsSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async (input) => {
				const result = await updateCompanySettings(
					tenant,
					input,
					settingsKv,
					runDb,
				);
				if ("forbidden" in result && result.forbidden) {
					return {
						isError: true,
						content: [{ type: "text", text: result.forbidden }],
					};
				}
				return {
					content: [
						{
							type: "text",
							text: `Updated company settings: ${input.currency}, fiscal month ${input.fiscalYearStartMonth}, threshold ${input.salesThreshold}.`,
						},
					],
					structuredContent: result.settings,
				};
			},
		);

		server.registerTool(
			"invite_member",
			{
				title: "Invite Company Member",
				description:
					"Admin-only tool to create a pending invitation for a teammate by email.",
				inputSchema: z.object({
					email: z.string().email().describe("Teammate email address."),
					role: z
						.enum(["member", "admin"])
						.default("member")
						.describe("Role to grant when they accept."),
				}),
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async ({ email, role }) => {
				const result = await inviteMember(tenant, authDb, email, role);
				if ("forbidden" in result && result.forbidden) {
					return {
						isError: true,
						content: [{ type: "text", text: result.forbidden }],
					};
				}
				return {
					content: [
						{
							type: "text",
							text: `Created ${role} invitation for ${email}. They can accept it at /accept-invite after signing in.`,
						},
					],
					structuredContent: result.invitation,
				};
			},
		);

		server.registerTool(
			"remove_member",
			{
				title: "Remove Company Member",
				description:
					"Admin-only tool to remove a member from your company. They lose access on their very next call.",
				inputSchema: z.object({
					email: z.string().email().describe("Member email address to remove."),
				}),
				annotations: {
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ email }) => {
				const result = await removeMember(tenant, authDb, email);
				if ("forbidden" in result && result.forbidden) {
					return {
						isError: true,
						content: [{ type: "text", text: result.forbidden }],
					};
				}
				if ("notFound" in result && result.notFound) {
					return {
						isError: true,
						content: [{ type: "text", text: result.notFound }],
					};
				}
				return {
					content: [
						{
							type: "text",
							text: `Removed ${result.removedEmail} from your company.`,
						},
					],
					structuredContent: result,
				};
			},
		);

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
				const result = await runDb((client) =>
					listOrders(client, tenant.orgId, input),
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
				const result = await runDb((client) =>
					getSalesSummary(client, tenant.orgId, groupBy),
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
				const result = await runDb((client) =>
					createOrder(client, tenant.orgId, input),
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
				const schema = await runDb((client) => describeSchema(client));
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
				const result = await runDb((client) =>
					runBusinessQuestion(client, tenant.orgId, question),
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
				const result = await runDb((client) =>
					compareDesigns(client, tenant.orgId, comparison),
				);
				return {
					content: [{ type: "text", text: result.anomalyExplanation }],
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

					const runtimeEnv = env as unknown as {
						HYPERDRIVE?: { connectionString: string };
						DEDICATED_HYPERDRIVE?: { connectionString: string };
						SETTINGS_KV?: KVNamespace;
						DATABASE_URL: string;
					};

					const connections: TenantConnections = {
						shared:
							runtimeEnv.HYPERDRIVE?.connectionString || runtimeEnv.DATABASE_URL,
						dedicated: runtimeEnv.DEDICATED_HYPERDRIVE?.connectionString,
					};

					const mcpHandler = createScopedMcpHandler(
						tenant,
						connections,
						env.AUTH_DB,
						runtimeEnv.SETTINGS_KV,
					);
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
