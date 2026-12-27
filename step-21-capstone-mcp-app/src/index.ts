import { env } from "cloudflare:workers";
import { requireMcpAuth } from "@better-auth/mcp";
import {
	RESOURCE_MIME_TYPE,
	registerAppResource,
	registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import inventoryDashboardHtml from "../dist-widgets/inventory-dashboard.html?raw";
import orderFormHtml from "../dist-widgets/order-form.html?raw";
import ordersTableHtml from "../dist-widgets/orders-table.html?raw";
import salesChartHtml from "../dist-widgets/sales-chart.html?raw";
import salesDashboardHtml from "../dist-widgets/sales-dashboard.html?raw";
import taskStatusHtml from "../dist-widgets/task-status.html?raw";
import { createAuth } from "./auth.ts";
import {
	PLANS,
	buildUpgradeCheckoutUrl,
	checkPlanUsage,
} from "./billing.ts";
import {
	CompanySettingsSchema,
	getCompanySettings,
	inviteMember,
	listMyCompanies,
	removeMember,
	updateCompanySettings,
} from "./company.ts";
import { type TenantConnections, forTenant } from "./db.ts";
import type { AiBindingLike } from "./embeddings.ts";
import {
	EmitTestEventInputSchema,
	ListRecentEventsInputSchema,
	type OutboxEventMessage,
	listRecentEvents,
	markEventPublished,
	writeEventToOutbox,
} from "./events.ts";
import {
	BulkImportInputSchema,
	type ImportQueueMessage,
	getImportStatus,
	processImportDlqMessage,
	processImportMessage,
	startBulkImport,
} from "./imports.ts";
import {
	CreatePurchaseOrderInputSchema,
	PurchaseOrderIdInputSchema,
	StockMovementInputSchema,
	approvePurchaseOrder,
	createPurchaseOrder,
	listStock,
	recordStockMovement,
} from "./inventory.ts";
import { renderConsentPage, renderLoginPage } from "./pages.ts";
import {
	AddPolicyDocumentInputSchema,
	FindProductsInputSchema,
	SearchPolicyInputSchema,
	addPolicyDocument,
	findProducts,
	searchSalesPolicy,
} from "./policies.ts";
import {
	createAuditEntry,
	createConfirmationToken,
	verifyConfirmationToken,
	verifyTokenClaims,
} from "./security.ts";
import {
	UpdatePlaybookInputSchema,
	createSkillsExtension,
	updateCompanyPlaybook,
} from "./skills.ts";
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
import {
	GenerateSalesReportTaskInputSchema,
	TaskIdInputSchema,
	TaskUpdateInputSchema,
	type TerminableWorkflowBindingLike,
	cancelTask,
	createReportTask,
	getTask,
	updateTask,
} from "./tasks.ts";
import { type TenantContext, resolveTenantContext, tenantObjectName } from "./tenant.ts";
import { UserState } from "./user-state.ts";
import {
	ReportIdInputSchema,
	SalesReportWorkflow,
	StartSalesReportInputSchema,
	type WorkflowBindingLike,
	approveReport,
	getReportStatus,
	startSalesReport,
} from "./workflows.ts";

export { SalesReportWorkflow, UserState };

export function createScopedMcpHandler(
	tenant: TenantContext,
	connections: TenantConnections,
	authDb: D1Database,
	settingsKv?: KVNamespace,
	ai?: AiBindingLike,
	userStateNs?: DurableObjectNamespace<UserState>,
	orderImportsQueue?: Queue<ImportQueueMessage>,
	salesReportWorkflow?: WorkflowBindingLike,
	eventsQueue?: Queue<OutboxEventMessage>,
	confirmationSecret?: string,
) {
	const runDb = <T>(fn: Parameters<typeof forTenant<T>>[2]) =>
		forTenant(tenant, connections, fn);

	async function enforceWriteLimit(): Promise<string | null> {
		if (!userStateNs) return null;
		const stub = userStateNs.getByName(
			tenantObjectName(tenant, `user:${tenant.userId}`),
		);
		const rl = await stub.checkAndConsumeWriteLimit(20, 60_000);
		if (!rl.allowed) {
			return `Rate limit exceeded (20 write calls per minute). Please wait ${rl.retryAfterSeconds} second(s) and try again.`;
		}
		return null;
	}

	return createMcpHandler(() => {
		const server = new McpServer({
			name: "learn-mcp-step-21-inventory",
			version: "1.0.0",
		});

		createSkillsExtension(tenant, runDb).attach(server);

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

		registerAppResource(
			server,
			"Orders Table",
			"ui://stockroom/orders-table.html",
			{
				description: "Interactive table of recent sales orders.",
			},
			async () => ({
				contents: [
					{
						uri: "ui://stockroom/orders-table.html",
						mimeType: RESOURCE_MIME_TYPE,
						text: ordersTableHtml,
					},
				],
			}),
		);

		registerAppResource(
			server,
			"Sales Chart",
			"ui://stockroom/sales-chart.html",
			{
				description: "Bar chart of sales totals by month, product, or customer.",
			},
			async () => ({
				contents: [
					{
						uri: "ui://stockroom/sales-chart.html",
						mimeType: RESOURCE_MIME_TYPE,
						text: salesChartHtml,
					},
				],
			}),
		);

		registerAppResource(
			server,
			"Order Form",
			"ui://stockroom/order-form.html",
			{
				description: "Interactive order entry form calling create_order.",
			},
			async () => ({
				contents: [
					{
						uri: "ui://stockroom/order-form.html",
						mimeType: RESOURCE_MIME_TYPE,
						text: orderFormHtml,
					},
				],
			}),
		);

		registerAppTool(
			server,
			"list_orders",
			{
				title: "List Sales Orders",
				description:
					"Show an interactive orders table widget for your company with optional filters (customer, product, date range, status) and cursor pagination.",
				inputSchema: ListOrdersInputSchema,
				_meta: {
					ui: { resourceUri: "ui://stockroom/orders-table.html" },
				},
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

		registerAppTool(
			server,
			"get_sales_summary",
			{
				title: "Get Sales Summary",
				description:
					"Show an interactive sales chart widget with aggregated totals grouped by month, product, or customer for your company.",
				inputSchema: z.object({
					groupBy: SummaryGroupByEnum.describe(
						"How to group totals: month, product, or customer.",
					),
				}),
				_meta: {
					ui: { resourceUri: "ui://stockroom/sales-chart.html" },
				},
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

		registerAppTool(
			server,
			"open_order_form",
			{
				title: "Open New Order Form",
				description:
					"Open an interactive order-entry form widget in the chat so the user can pick a customer, product, and quantity and submit a new order.",
				inputSchema: z.object({}),
				_meta: {
					ui: { resourceUri: "ui://stockroom/order-form.html" },
				},
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				const data = await runDb(async (client) => {
					const customersRes = await client.query<{
						customer_id: string;
						name: string;
					}>(
						"SELECT customer_id, name FROM customers WHERE org_id = $1 ORDER BY name",
						[tenant.orgId],
					);
					const productsRes = await client.query<{
						product_id: string;
						name: string;
						current_price: string;
					}>(
						"SELECT product_id, name, current_price::text FROM products WHERE org_id = $1 ORDER BY name",
						[tenant.orgId],
					);
					return {
						customers: customersRes.rows,
						products: productsRes.rows.map((p) => ({
							product_id: p.product_id,
							name: p.name,
							current_price: Number(p.current_price),
						})),
					};
				});
				return {
					content: [
						{
							type: "text",
							text: `Order form ready (${data.customers.length} customers, ${data.products.length} products).`,
						},
					],
					structuredContent: data,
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
				const limited = await enforceWriteLimit();
				if (limited) {
					return { isError: true, content: [{ type: "text", text: limited }] };
				}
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

		server.registerTool(
			"search_sales_policy",
			{
				title: "Search Sales Policy",
				description:
					"Search your company's sales policies (discounts, returns, credit terms) by meaning. Always cite the returned document_id and line number, or tell the user the policies do not cover it when abstained is true.",
				inputSchema: SearchPolicyInputSchema.shape,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ question }) => {
				const result = await runDb((client) =>
					searchSalesPolicy(client, tenant.orgId, question, { ai }),
				);
				return {
					content: [
						{
							type: "text",
							text: result.abstained
								? result.message
								: result.passages
										.map(
											(p) =>
												`[${p.document_id}:${p.line}] (sim ${p.similarity}) ${p.content}`,
										)
										.join("\n"),
						},
					],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"find_products",
			{
				title: "Find Products by Meaning",
				description:
					"Search your company's product catalog by meaning using product descriptions.",
				inputSchema: FindProductsInputSchema.shape,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ query }) => {
				const result = await runDb((client) =>
					findProducts(client, tenant.orgId, query, { ai }),
				);
				return {
					content: [
						{
							type: "text",
							text: result.abstained
								? result.message
								: result.products
										.map(
											(p) =>
												`- ${p.name} (${p.productId}, $${p.currentPrice}): ${p.description ?? ""}`,
										)
										.join("\n"),
						},
					],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"add_policy_document",
			{
				title: "Add or Update Policy Document",
				description:
					"Admin-only tool to split a sales policy document into one passage per line, embed it with Workers AI bge-m3, and store it for your company.",
				inputSchema: AddPolicyDocumentInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async (input) => {
				const result = await runDb((client) =>
					addPolicyDocument(tenant, client, input, { ai }),
				);
				if ("forbidden" in result && result.forbidden) {
					return {
						isError: true,
						content: [{ type: "text", text: result.forbidden }],
					};
				}
				if ("validationError" in result && result.validationError) {
					return {
						isError: true,
						content: [{ type: "text", text: result.validationError }],
					};
				}
				return {
					content: [
						{
							type: "text",
							text: `Saved policy "${result.title}" (${result.documentId}) with ${result.passageCount} embedded passages.`,
						},
					],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"update_company_playbook",
			{
				title: "Update Company Playbook",
				description:
					"Admin-only tool to update your company's sales targets, payment terms, and sign-off rules (stored as plain data for the company-playbook skill).",
				inputSchema: UpdatePlaybookInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async (input) => {
				const result = await updateCompanyPlaybook(tenant, input, runDb);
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
							text: `Updated company playbook for ${tenant.orgId}.`,
						},
					],
					structuredContent: result.playbook,
				};
			},
		);

		server.registerTool(
			"add_to_draft",
			{
				title: "Add Item to Draft Order",
				description:
					"Add a product and quantity to your personal draft order (stored in your UserState Durable Object across messages).",
				inputSchema: z.object({
					customerId: z
						.string()
						.trim()
						.min(1)
						.max(64)
						.describe("Customer ID for this draft (e.g. 'CUST-1')."),
					productId: z
						.string()
						.trim()
						.min(1)
						.max(64)
						.describe("Product ID to add (e.g. 'PROD-BASMATI-RICE-5KG')."),
					quantity: z
						.number()
						.int()
						.min(1)
						.max(10000)
						.describe("Positive whole quantity."),
				}),
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async ({ customerId, productId, quantity }) => {
				const limited = await enforceWriteLimit();
				if (limited) {
					return { isError: true, content: [{ type: "text", text: limited }] };
				}
				if (!userStateNs) {
					return {
						isError: true,
						content: [{ type: "text", text: "UserState binding unavailable." }],
					};
				}
				const stub = userStateNs.getByName(
					tenantObjectName(tenant, `user:${tenant.userId}`),
				);
				const draft = await stub.addToDraft(customerId, productId, quantity);
				return {
					content: [
						{
							type: "text",
							text: `Draft for ${draft.customerId} now has ${draft.items.length} item(s).`,
						},
					],
					structuredContent: { draft },
				};
			},
		);

		server.registerTool(
			"view_draft",
			{
				title: "View Draft Order",
				description: "Inspect your current saved draft order.",
				inputSchema: z.object({}),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				if (!userStateNs) {
					return {
						isError: true,
						content: [{ type: "text", text: "UserState binding unavailable." }],
					};
				}
				const stub = userStateNs.getByName(
					tenantObjectName(tenant, `user:${tenant.userId}`),
				);
				const draft = await stub.viewDraft();
				return {
					content: [
						{
							type: "text",
							text: draft
								? `Draft for ${draft.customerId}: ${draft.items.map((i) => `${i.productId} x${i.quantity}`).join(", ")}`
								: "Your draft order is currently empty.",
						},
					],
					structuredContent: { draft },
				};
			},
		);

		server.registerTool(
			"clear_draft",
			{
				title: "Clear Draft Order",
				description: "Discard your current draft order.",
				inputSchema: z.object({}),
				annotations: {
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				const limited = await enforceWriteLimit();
				if (limited) {
					return { isError: true, content: [{ type: "text", text: limited }] };
				}
				if (!userStateNs) {
					return {
						isError: true,
						content: [{ type: "text", text: "UserState binding unavailable." }],
					};
				}
				const stub = userStateNs.getByName(
					tenantObjectName(tenant, `user:${tenant.userId}`),
				);
				await stub.clearDraft();
				return {
					content: [{ type: "text", text: "Draft order cleared." }],
					structuredContent: { cleared: true },
				};
			},
		);

		server.registerTool(
			"submit_draft",
			{
				title: "Submit Draft Order",
				description:
					"Validate your draft order, save it to Neon as a real order, and clear the draft only after saving succeeds.",
				inputSchema: z.object({}),
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async () => {
				const limited = await enforceWriteLimit();
				if (limited) {
					return { isError: true, content: [{ type: "text", text: limited }] };
				}
				if (!userStateNs) {
					return {
						isError: true,
						content: [{ type: "text", text: "UserState binding unavailable." }],
					};
				}
				const stub = userStateNs.getByName(
					tenantObjectName(tenant, `user:${tenant.userId}`),
				);
				const draft = await stub.viewDraft();
				if (!draft || draft.items.length === 0) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: "Your draft order is empty. Call add_to_draft first.",
							},
						],
					};
				}
				const result = await runDb((client) =>
					createOrder(client, tenant.orgId, {
						customerId: draft.customerId,
						items: draft.items,
					}),
				);
				if (!("order" in result) || !result.order) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text:
									("notFoundError" in result && result.notFoundError) ||
									"Could not submit draft order.",
							},
						],
					};
				}
				await stub.clearDraft();
				return {
					content: [
						{
							type: "text",
							text: `Submitted order ${result.order.orderId} for ${result.order.customerName} totaling $${result.order.total}, and cleared your draft.`,
						},
					],
					structuredContent: result.order,
				};
			},
		);

		server.registerTool(
			"bulk_import_orders",
			{
				title: "Bulk Import Orders (CSV)",
				description:
					"Start an asynchronous bulk import of sales orders from CSV text ('customer_id,product_id,quantity,order_date'). Validates input, creates an import job, enqueues batches to Cloudflare Queues, and immediately returns an importId to poll with get_import_status.",
				inputSchema: BulkImportInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async (input) => {
				const limited = await enforceWriteLimit();
				if (limited) {
					return {
						isError: true,
						content: [{ type: "text", text: limited }],
					};
				}
				if (!orderImportsQueue) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: "Order imports queue binding is not configured.",
							},
						],
					};
				}
				const result = await startBulkImport(
					tenant,
					orderImportsQueue,
					runDb,
					input.csv,
				);
				if ("validationError" in result && result.validationError) {
					return {
						isError: true,
						content: [{ type: "text", text: result.validationError }],
					};
				}
				return {
					content: [
						{
							type: "text",
							text: `Queued bulk import ${result.importId} with ${result.totalRows} row(s) across ${result.batchesQueued} batch(es). Use get_import_status to check progress.`,
						},
					],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"get_import_status",
			{
				title: "Get Bulk Import Status",
				description:
					"Check the progress, counts, and any per-row failures for a bulk order import job.",
				inputSchema: {
					importId: z.string().trim().min(1).describe("The importId returned by bulk_import_orders."),
				},
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ importId }) => {
				const status = await getImportStatus(tenant, runDb, importId);
				if (!("importId" in status) || !status.importId) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text:
									("notFound" in status && status.notFound) ||
									`Import "${importId}" not found.`,
							},
						],
					};
				}
				const failureSummary =
					status.failures.length > 0
						? `\nFailed rows:\n${status.failures.map((f) => `- Row ${f.rowNumber}: ${f.reason ?? "Unknown error"}`).join("\n")}`
						: "";
				return {
					content: [
						{
							type: "text",
							text: `Import ${status.importId}: ${status.status} (${status.rowsDone}/${status.totalRows} done, ${status.rowsFailed} failed).${status.refusedReason ? ` Refused: ${status.refusedReason}` : ""}${failureSummary}`,
						},
					],
					structuredContent: status,
				};
			},
		);

		server.registerTool(
			"start_sales_report",
			{
				title: "Start Annual Sales Report",
				description:
					"Start a durable Cloudflare Workflow that aggregates a year of Neon sales orders in pages, computes summaries, saves a draft report, and waits for an admin's approval. Returns reportId and instanceId immediately.",
				inputSchema: StartSalesReportInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async (input) => {
				const limited = await enforceWriteLimit();
				if (limited) {
					return {
						isError: true,
						content: [{ type: "text", text: limited }],
					};
				}
				if (!salesReportWorkflow) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: "Sales report workflow export is not configured.",
							},
						],
					};
				}
				const result = await startSalesReport(
					tenant,
					salesReportWorkflow,
					runDb,
					input.year,
				);
				return {
					content: [
						{
							type: "text",
							text: `Started annual sales report ${result.reportId} for ${result.year} (workflow instance ${result.instanceId}). Check progress with get_report_status.`,
						},
					],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"get_report_status",
			{
				title: "Get Sales Report Status",
				description:
					"Check the current step, workflow status, any error or refusal reason, and summary of a durable annual sales report.",
				inputSchema: ReportIdInputSchema.shape,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async (input) => {
				const status = await getReportStatus(
					tenant,
					salesReportWorkflow,
					runDb,
					input.reportId,
				);
				if (!("reportId" in status) || !status.reportId) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text:
									("notFound" in status && status.notFound) ||
									`Sales report "${input.reportId}" was not found.`,
							},
						],
					};
				}
				return {
					content: [
						{
							type: "text",
							text: `Report ${status.reportId} (${status.year}): ${status.status} (step: ${status.currentStep})${status.summary ? ` — Total revenue: $${status.summary.totalRevenue} across ${status.summary.orderCount} order(s).` : ""}${status.refusedReason ? ` Refused: ${status.refusedReason}` : ""}${status.errorMessage ? ` Error: ${status.errorMessage}` : ""}`,
						},
					],
					structuredContent: status,
				};
			},
		);

		server.registerTool(
			"approve_report",
			{
				title: "Approve and Publish Sales Report",
				description:
					"Admin-only tool to send the approval event to a sales report workflow that is awaiting approval. The workflow re-checks both the approver's admin role and the starter's membership in D1 before publishing.",
				inputSchema: ReportIdInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async (input) => {
				const limited = await enforceWriteLimit();
				if (limited) {
					return {
						isError: true,
						content: [{ type: "text", text: limited }],
					};
				}
				if (!salesReportWorkflow) {
					return {
						isError: true,
						content: [
							{
								type: "text",
								text: "Sales report workflow export is not configured.",
							},
						],
					};
				}
				const result = await approveReport(
					tenant,
					salesReportWorkflow,
					runDb,
					input.reportId,
				);
				if ("forbidden" in result) {
					return {
						isError: true,
						content: [{ type: "text", text: result.forbidden }],
					};
				}
				if ("notFound" in result) {
					return {
						isError: true,
						content: [{ type: "text", text: result.notFound }],
					};
				}
				if ("invalidState" in result) {
					return {
						isError: true,
						content: [{ type: "text", text: result.invalidState }],
					};
				}
				return {
					content: [
						{
							type: "text",
							text: `Approval event sent for report ${result.reportId} (instance ${result.instanceId}). Check get_report_status to confirm it is published.`,
						},
					],
					structuredContent: result,
				};
			},
		);

		const taskStatusUri = "ui://stockroom/task-status.html";
		registerAppResource(
			server,
			"Task Status Widget",
			taskStatusUri,
			{
				description: "Shows live status, confirmation prompts, and finished summary for MCP Tasks.",
				mimeType: RESOURCE_MIME_TYPE,
			},
			async () => ({
				contents: [
					{
						uri: taskStatusUri,
						mimeType: RESOURCE_MIME_TYPE,
						text: taskStatusHtml,
					},
				],
			}),
		);

		registerAppTool(
			server,
			"generate_sales_report",
			{
				title: "Generate Sales Report (Task)",
				description:
					"Start a task-based annual sales report backed by Cloudflare Workflows. Returns a task handle immediately. Ranges over 12 months move to input_required until confirmed with tasks_update.",
				inputSchema: GenerateSalesReportTaskInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
				_meta: {
					ui: { resourceUri: taskStatusUri },
				},
			},
			async (input) => {
				const limited = await enforceWriteLimit();
				if (limited) {
					return { isError: true, content: [{ type: "text", text: limited }] };
				}
				if (!salesReportWorkflow) {
					return {
						isError: true,
						content: [{ type: "text", text: "Sales report workflow export is not configured." }],
					};
				}
				const task = await createReportTask(
					tenant,
					salesReportWorkflow as TerminableWorkflowBindingLike,
					runDb,
					{ year: input.year, spanMonths: input.spanMonths ?? 12 },
				);
				return {
					content: [
						{
							type: "text",
							text: task.inputRequiredMessage
								? `Task ${task.taskId} is input_required: ${task.inputRequiredMessage}`
								: `Started task ${task.taskId} (${task.status}). Check progress with tasks_get or cancel with tasks_cancel.`,
						},
					],
					structuredContent: task as unknown as Record<string, unknown>,
				};
			},
		);

		registerAppTool(
			server,
			"tasks_get",
			{
				title: "Get Task Status (tasks/get)",
				description:
					"Read the status, progress step, confirmation message, or finished report summary for an MCP task handle.",
				inputSchema: TaskIdInputSchema.shape,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
				_meta: {
					ui: { resourceUri: taskStatusUri },
				},
			},
			async ({ taskId }) => {
				const task = await getTask(
					tenant,
					salesReportWorkflow as TerminableWorkflowBindingLike | undefined,
					runDb,
					taskId,
				);
				if ("notFound" in task) {
					return { isError: true, content: [{ type: "text", text: task.notFound }] };
				}
				return {
					content: [
						{
							type: "text",
							text: `Task ${task.taskId}: ${task.status} (step: ${task.progressLabel})${task.inputRequiredMessage ? ` — ${task.inputRequiredMessage}` : ""}${task.summary ? ` — Total revenue: $${task.summary.totalRevenue}` : ""}${task.reason ? ` — ${task.reason}` : ""}`,
						},
					],
					structuredContent: task as unknown as Record<string, unknown>,
				};
			},
		);

		registerAppTool(
			server,
			"tasks_update",
			{
				title: "Update Task Confirmation (tasks/update)",
				description:
					"Confirm or cancel an input_required task. Only the same company and user who started the task may answer, and membership is re-checked in D1.",
				inputSchema: TaskUpdateInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
				_meta: {
					ui: { resourceUri: taskStatusUri },
				},
			},
			async ({ taskId, confirm }) => {
				if (!salesReportWorkflow) {
					return {
						isError: true,
						content: [{ type: "text", text: "Sales report workflow export is not configured." }],
					};
				}
				const res = await updateTask(
					tenant,
					salesReportWorkflow as TerminableWorkflowBindingLike,
					authDb,
					runDb,
					taskId,
					confirm,
				);
				if ("notFound" in res) {
					return { isError: true, content: [{ type: "text", text: res.notFound }] };
				}
				if ("forbidden" in res) {
					return { isError: true, content: [{ type: "text", text: res.forbidden }] };
				}
				return {
					content: [
						{
							type: "text",
							text: `Task ${res.taskId} updated: ${res.status}${res.reason ? ` — ${res.reason}` : ""}.`,
						},
					],
					structuredContent: res as unknown as Record<string, unknown>,
				};
			},
		);

		server.registerTool(
			"request_cancel_confirmation",
			{
				title: "Request Cancel Confirmation Token",
				description:
					"First step for cancelling a task safely: returns an HMAC-sealed confirmation token bound to your company, user, tool name, and task ID (valid for 5 minutes).",
				inputSchema: TaskIdInputSchema.shape,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async ({ taskId }) => {
				if (!confirmationSecret) {
					return {
						isError: true,
						content: [{ type: "text", text: "Confirmation secret is not configured." }],
					};
				}
				const confirmationToken = await createConfirmationToken(
					confirmationSecret,
					{
						orgId: tenant.orgId,
						userId: tenant.userId,
						toolName: "tasks_cancel",
						targetId: taskId,
					},
					300,
				);
				console.log(
					JSON.stringify(
						createAuditEntry({
							orgId: tenant.orgId,
							userId: tenant.userId,
							toolName: "request_cancel_confirmation",
							outcome: "allowed",
							detail: `Issued cancel confirmation for task ${taskId}`,
						}),
					),
				);
				return {
					content: [
						{
							type: "text",
							text: `To cancel task ${taskId}, call tasks_cancel within 5 minutes with confirmationToken: ${confirmationToken}`,
						},
					],
					structuredContent: { taskId, confirmationToken, expiresInSeconds: 300 },
				};
			},
		);

		server.registerTool(
			"tasks_cancel",
			{
				title: "Cancel Task",
				description:
					"Cancel a running or waiting task and terminate its backing Cloudflare Workflow instance. Accepts a sealed confirmationToken from request_cancel_confirmation.",
				inputSchema: {
					...TaskIdInputSchema.shape,
					confirmationToken: z
						.string()
						.trim()
						.min(1)
						.optional()
						.describe("Sealed confirmation token returned by request_cancel_confirmation."),
				},
				annotations: {
					readOnlyHint: false,
					destructiveHint: true,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ taskId, confirmationToken }) => {
				if (confirmationSecret && confirmationToken) {
					const verified = await verifyConfirmationToken(
						confirmationSecret,
						confirmationToken,
						{
							orgId: tenant.orgId,
							userId: tenant.userId,
							toolName: "tasks_cancel",
							targetId: taskId,
						},
					);
					if (!verified.ok) {
						console.log(
							JSON.stringify(
								createAuditEntry({
									orgId: tenant.orgId,
									userId: tenant.userId,
									toolName: "tasks_cancel",
									outcome: "denied",
									detail: verified.reason,
								}),
							),
						);
						return { isError: true, content: [{ type: "text", text: verified.reason }] };
					}
				}
				if (!salesReportWorkflow) {
					return {
						isError: true,
						content: [{ type: "text", text: "Sales report workflow export is not configured." }],
					};
				}
				const res = await cancelTask(
					tenant,
					salesReportWorkflow as TerminableWorkflowBindingLike,
					runDb,
					taskId,
				);
				if ("notFound" in res) {
					return { isError: true, content: [{ type: "text", text: res.notFound }] };
				}
				console.log(
					JSON.stringify(
						createAuditEntry({
							orgId: tenant.orgId,
							userId: tenant.userId,
							toolName: "tasks_cancel",
							outcome: "allowed",
							detail: `Cancelled task ${taskId}`,
						}),
					),
				);
				return {
					content: [{ type: "text", text: `Cancelled task ${res.taskId} and terminated its workflow.` }],
					structuredContent: res,
				};
			},
		);

		server.registerTool(
			"list_recent_events",
			{
				title: "List Recent Events (Fallback)",
				description:
					"Fallback tool for clients without Beta MCP Events support. Returns recent order.created and sales.threshold_reached events for your active company.",
				inputSchema: ListRecentEventsInputSchema.shape,
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async (input) => {
				const result = await listRecentEvents(tenant, runDb, {
					limit: input.limit ?? 20,
					eventType: input.eventType,
				});
				return {
					content: [
						{
							type: "text",
							text:
								result.events.length === 0
									? "No recent events for your company yet."
									: result.events
											.map(
												(e) =>
													`- [${e.eventType}] ${e.eventId} (${e.publishedAt ? "published" : "queued"})`,
											)
											.join("\n"),
						},
					],
					structuredContent: result,
				};
			},
		);

		server.registerTool(
			"emit_test_event",
			{
				title: "Emit Test Event (Outbox + Queue)",
				description:
					"Write a compact order.created or sales.threshold_reached event to the transactional outbox and enqueue it for async delivery.",
				inputSchema: EmitTestEventInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async (input) => {
				const payload =
					input.eventType === "order.created"
						? {
								orderId: input.orderId ?? `ORD-${Date.now()}`,
								total: input.total,
								customerName: input.customerName ?? "Karachi Foods",
							}
						: {
								month: input.month ?? new Date().toISOString().slice(0, 7),
								total: input.total,
								threshold: input.threshold ?? 1000,
							};

				const evt = await runDb((client) =>
					writeEventToOutbox(client, tenant, input.eventType, payload),
				);
				if (eventsQueue) {
					await eventsQueue.send(evt);
				}
				return {
					content: [
						{
							type: "text",
							text: `Recorded ${evt.eventType} event ${evt.eventId} in the outbox${eventsQueue ? " and queued it for delivery" : ""}. Check list_recent_events to view it.`,
						},
					],
					structuredContent: evt as unknown as Record<string, unknown>,
				};
			},
		);

		const salesDashboardUri = "ui://stockroom/sales-dashboard.html";
		registerAppResource(
			server,
			"Sales Overview Dashboard",
			salesDashboardUri,
			{
				description: "Intent-driven Stockroom dashboard combining revenue KPIs, top products, recent orders, and recent events.",
				mimeType: RESOURCE_MIME_TYPE,
			},
			async () => ({
				contents: [
					{
						uri: salesDashboardUri,
						mimeType: RESOURCE_MIME_TYPE,
						text: salesDashboardHtml,
					},
				],
			}),
		);

		registerAppTool(
			server,
			"open_sales_dashboard",
			{
				title: "Open Sales Dashboard",
				description:
					"Show an intent-driven sales overview dashboard widget with total revenue, order count, top products, recent orders, and recent events.",
				inputSchema: {},
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
				_meta: {
					ui: { resourceUri: salesDashboardUri },
				},
			},
			async () => {
				const { ordersResult, summaryResult } = await runDb(async (client) => ({
					ordersResult: await listOrders(client, tenant.orgId, { limit: 10 }),
					summaryResult: await getSalesSummary(client, tenant.orgId, "product"),
				}));
				const eventsResult = await listRecentEvents(tenant, runDb, { limit: 5 });

				const ordersList =
					"orders" in ordersResult && ordersResult.orders
						? ordersResult.orders
						: [];
				const recentOrders = ordersList.map((o) => ({
					orderId: o.order_id,
					customerName: o.customer_name,
					orderDate: o.order_date,
					total: o.total,
				}));
				const topProducts = summaryResult.rows.slice(0, 5).map((r) => ({
					name: r.group_key,
					revenue: Number(r.total_sales),
				}));
				const totalRevenue = topProducts.reduce((sum, p) => sum + p.revenue, 0);
				const payload = {
					companyOrgId: tenant.orgId,
					totalRevenue,
					orderCount: recentOrders.length,
					recentOrders,
					topProducts,
					recentEvents: eventsResult.events.map((e) => ({
						eventType: e.eventType,
						eventId: e.eventId,
						status: e.publishedAt ? "Published" : "Queued",
					})),
				};

				return {
					content: [
						{
							type: "text" as const,
							text: `Sales Dashboard — Total revenue: $${totalRevenue.toFixed(2)}, Recent orders: ${recentOrders.length}, Top products: ${topProducts.map((p) => `${p.name} ($${p.revenue.toFixed(2)})`).join(", ") || "none yet"}, Recent events: ${payload.recentEvents.length}.`,
						},
					],
					structuredContent: payload,
				};
			},
		);

		server.registerTool(
			"get_my_plan",
			{
				title: "Get My Plan & Usage",
				description:
					"Show your active company's billing plan (Free/Pro/Team), monthly tool-call limit, and an external Stripe test-mode upgrade link. No card details ever enter the chat.",
				inputSchema: {},
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async () => {
				const monthKey = new Date().toISOString().slice(0, 7);
				const usage = checkPlanUsage({
					orgId: tenant.orgId,
					plan: "free",
					callsUsedThisMonth: 0,
					monthKey,
					processedWebhookIds: new Set(),
				});
				const upgradeToProUrl = buildUpgradeCheckoutUrl(tenant.orgId, "pro");
				const upgradeToTeamUrl = buildUpgradeCheckoutUrl(tenant.orgId, "team");
				const payload = {
					orgId: tenant.orgId,
					plan: usage.plan,
					monthlyLimit: usage.limit,
					remaining: usage.remaining,
					month: monthKey,
					availablePlans: PLANS,
					upgradeToProUrl,
					upgradeToTeamUrl,
				};
				return {
					content: [
						{
							type: "text" as const,
							text: `Plan: ${usage.plan.toUpperCase()} (${usage.remaining}/${usage.limit} calls remaining in ${monthKey}).\nUpgrade outside the chat:\n- Pro ($29/mo, 2,000 calls): ${upgradeToProUrl}\n- Team ($99/mo, 10,000 calls): ${upgradeToTeamUrl}`,
						},
					],
					structuredContent: payload,
				};
			},
		);

		const inventoryDashboardUri = "ui://stockroom/inventory-dashboard.html";
		registerAppResource(
			server,
			"Stockroom Inventory Dashboard",
			inventoryDashboardUri,
			{
				description: "Shows SKU counts, low-stock alerts, and on-hand levels.",
				mimeType: RESOURCE_MIME_TYPE,
			},
			async () => ({
				contents: [
					{
						uri: inventoryDashboardUri,
						mimeType: RESOURCE_MIME_TYPE,
						text: inventoryDashboardHtml,
					},
				],
			}),
		);

		registerAppTool(
			server,
			"open_inventory_dashboard",
			{
				title: "Open Inventory Dashboard",
				description:
					"Show the Stockroom Inventory dashboard widget with total SKUs, low-stock alerts, and on-hand levels.",
				inputSchema: {},
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
				_meta: { ui: { resourceUri: inventoryDashboardUri } },
			},
			async () => {
				const stock = await listStock(tenant, runDb, false);
				const payload = {
					totalSkus: stock.items.length,
					lowStockCount: stock.lowStockCount,
					items: stock.items,
				};
				return {
					content: [
						{
							type: "text" as const,
							text: `Stockroom Inventory: ${payload.totalSkus} SKU(s), ${payload.lowStockCount} low-stock alert(s).`,
						},
					],
					structuredContent: payload,
				};
			},
		);

		server.registerTool(
			"list_stock",
			{
				title: "List Inventory Stock",
				description: "List SKUs, on-hand counts, and low-stock status for your company.",
				inputSchema: {
					onlyLowStock: z.boolean().optional().default(false),
				},
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					idempotentHint: true,
					openWorldHint: false,
				},
			},
			async ({ onlyLowStock }) => {
				const res = await listStock(tenant, runDb, Boolean(onlyLowStock));
				return {
					content: [
						{
							type: "text",
							text:
								res.items.length === 0
									? "No matching inventory items found."
									: res.items
											.map(
												(i) =>
													`- ${i.sku} (${i.name}): ${i.onHand} on hand (reorder at ${i.reorderLevel})${i.lowStock ? " [LOW]" : ""}`,
											)
											.join("\n"),
						},
					],
					structuredContent: res,
				};
			},
		);

		server.registerTool(
			"record_stock_movement",
			{
				title: "Record Stock Movement",
				description:
					"Adjust on-hand inventory for a SKU (positive to restock, negative to ship). Blocks negative stock and flags low-stock alerts.",
				inputSchema: StockMovementInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async (input) => {
				const res = await recordStockMovement(tenant, runDb, input);
				if ("error" in res) {
					return { isError: true, content: [{ type: "text", text: res.error }] };
				}
				return {
					content: [
						{
							type: "text",
							text: `Movement ${res.movementId}: ${res.sku} is now ${res.onHand} on hand.${res.lowStockAlert ? " LOW STOCK ALERT!" : ""}`,
						},
					],
					structuredContent: res,
				};
			},
		);

		server.registerTool(
			"create_purchase_order",
			{
				title: "Create Draft Purchase Order",
				description: "Draft a purchase order for a supplier SKU and quantity.",
				inputSchema: CreatePurchaseOrderInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async (input) => {
				const res = await createPurchaseOrder(tenant, runDb, input);
				if ("error" in res) {
					return { isError: true, content: [{ type: "text", text: res.error }] };
				}
				return {
					content: [
						{
							type: "text",
							text: `Created draft PO ${res.poId} for ${res.quantity} x ${res.sku} (total $${res.totalCost}).`,
						},
					],
					structuredContent: res,
				};
			},
		);

		server.registerTool(
			"approve_purchase_order",
			{
				title: "Approve Purchase Order",
				description: "Manager-only (admin) tool to approve a draft purchase order.",
				inputSchema: PurchaseOrderIdInputSchema.shape,
				annotations: {
					readOnlyHint: false,
					destructiveHint: false,
					idempotentHint: false,
					openWorldHint: false,
				},
			},
			async ({ poId }) => {
				const res = await approvePurchaseOrder(tenant, runDb, poId);
				if ("forbidden" in res) {
					return { isError: true, content: [{ type: "text", text: res.forbidden }] };
				}
				if ("notFound" in res) {
					return { isError: true, content: [{ type: "text", text: res.notFound }] };
				}
				return {
					content: [
						{
							type: "text",
							text: `Approved purchase order ${res.poId}.`,
						},
					],
					structuredContent: res,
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
					const claimCheck = verifyTokenClaims(
						claims as {
							sub?: string;
							iss?: string;
							aud?: string | string[];
							exp?: number;
						},
						{
							expectedIssuer: `${env.BETTER_AUTH_URL.replace(/\/+$/, "")}/api/auth`,
							expectedAudience: resourceUrl,
						},
					);
					if (!claimCheck.ok) {
						return new Response(`Unauthorized: ${claimCheck.reason}`, {
							status: 401,
						});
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
						AI?: AiBindingLike;
						ORDER_IMPORTS?: Queue<ImportQueueMessage>;
						EVENTS_QUEUE?: Queue<OutboxEventMessage>;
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
						runtimeEnv.AI,
						(ctx as unknown as {
							exports?: {
								UserState?: DurableObjectNamespace<UserState>;
							};
						}).exports?.UserState,
						runtimeEnv.ORDER_IMPORTS,
						(ctx as unknown as {
							exports?: {
								SalesReportWorkflow?: WorkflowBindingLike;
							};
						}).exports?.SalesReportWorkflow,
						runtimeEnv.EVENTS_QUEUE,
						env.BETTER_AUTH_SECRET,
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

	async queue(
		batch: MessageBatch<ImportQueueMessage | OutboxEventMessage>,
		_envArg: unknown,
		_ctx: ExecutionContext,
	): Promise<void> {
		const runtimeEnv = env as unknown as {
			AUTH_DB: D1Database;
			HYPERDRIVE?: { connectionString: string };
			DEDICATED_HYPERDRIVE?: { connectionString: string };
			DATABASE_URL: string;
		};
		const connections: TenantConnections = {
			shared:
				runtimeEnv.HYPERDRIVE?.connectionString || runtimeEnv.DATABASE_URL,
			dedicated: runtimeEnv.DEDICATED_HYPERDRIVE?.connectionString,
		};
		const runDbForOrg = <T>(
			orgId: string,
			fn: Parameters<typeof forTenant<T>>[2],
		) =>
			forTenant(
				{
					orgId,
					tier: "shared",
				},
				connections,
				fn,
			);

		if (batch.queue === "learn-mcp-step-21-events") {
			for (const message of batch.messages) {
				const evt = message.body as OutboxEventMessage;
				await runDbForOrg(evt.envelope.orgId, (client) =>
					markEventPublished(client, evt.envelope.orgId, evt.eventId),
				);
				message.ack();
			}
			return;
		}

		const isDlq = batch.queue === "learn-mcp-step-21-order-imports-dlq";
		for (const message of batch.messages) {
			if (isDlq) {
				await processImportDlqMessage(message.body as ImportQueueMessage, runDbForOrg);
				message.ack();
			} else {
				await processImportMessage(
					message.body as ImportQueueMessage,
					runtimeEnv.AUTH_DB,
					runDbForOrg,
				);
				message.ack();
			}
		}
	},
} satisfies ExportedHandler<unknown, ImportQueueMessage | OutboxEventMessage>;
