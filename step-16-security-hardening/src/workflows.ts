import {
	WorkflowEntrypoint,
	type WorkflowEvent,
	type WorkflowStep,
} from "cloudflare:workers";
import type { Client } from "pg";
import { z } from "zod";
import { type TenantConnections, forTenant } from "./db.ts";
import {
	type TenantContext,
	type TenantEnvelope,
	createTenantEnvelope,
	resolveTenantContext,
} from "./tenant.ts";

export const StartSalesReportInputSchema = z.object({
	year: z
		.number()
		.int()
		.min(2020)
		.max(2100)
		.describe("Calendar year (UTC) to aggregate into the annual sales report."),
});

export const ReportIdInputSchema = z.object({
	reportId: z
		.string()
		.trim()
		.min(1)
		.describe("The reportId returned by start_sales_report."),
});

export interface SalesReportParams {
	reportId: string;
	year: number;
	envelope: TenantEnvelope;
}

export interface ApprovalEventPayload {
	approvedByUserId: string;
	approvedAt: string;
}

export interface OrderSummaryRow {
	order_id: string;
	order_date: string;
	customer_id: string;
	customer_name: string;
	product_id: string;
	product_name: string;
	quantity: number;
	line_total: number;
}

export interface SalesReportSummary {
	year: number;
	orderCount: number;
	lineItemCount: number;
	totalRevenue: number;
	byMonth: Array<{ month: string; revenue: number; orders: number }>;
	byProduct: Array<{
		productId: string;
		productName: string;
		quantity: number;
		revenue: number;
	}>;
	byCustomer: Array<{
		customerId: string;
		customerName: string;
		orders: number;
		revenue: number;
	}>;
}

export const REPORT_PAGE_SIZE = 100;

export function computeSalesReportSummary(
	year: number,
	rows: OrderSummaryRow[],
): SalesReportSummary {
	const orderIds = new Set<string>();
	const monthMap = new Map<string, { revenue: number; orders: Set<string> }>();
	const productMap = new Map<
		string,
		{ productName: string; quantity: number; revenue: number }
	>();
	const customerMap = new Map<
		string,
		{ customerName: string; orders: Set<string>; revenue: number }
	>();

	let totalRevenue = 0;

	for (const r of rows) {
		orderIds.add(r.order_id);
		totalRevenue += r.line_total;

		const month = r.order_date.slice(0, 7);
		const m = monthMap.get(month) ?? { revenue: 0, orders: new Set<string>() };
		m.revenue += r.line_total;
		m.orders.add(r.order_id);
		monthMap.set(month, m);

		const p = productMap.get(r.product_id) ?? {
			productName: r.product_name,
			quantity: 0,
			revenue: 0,
		};
		p.quantity += r.quantity;
		p.revenue += r.line_total;
		productMap.set(r.product_id, p);

		const c = customerMap.get(r.customer_id) ?? {
			customerName: r.customer_name,
			orders: new Set<string>(),
			revenue: 0,
		};
		c.orders.add(r.order_id);
		c.revenue += r.line_total;
		customerMap.set(r.customer_id, c);
	}

	const round2 = (n: number) => Math.round(n * 100) / 100;

	return {
		year,
		orderCount: orderIds.size,
		lineItemCount: rows.length,
		totalRevenue: round2(totalRevenue),
		byMonth: [...monthMap.entries()]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([month, v]) => ({
				month,
				revenue: round2(v.revenue),
				orders: v.orders.size,
			})),
		byProduct: [...productMap.entries()]
			.sort(([, a], [, b]) => b.revenue - a.revenue)
			.map(([productId, v]) => ({
				productId,
				productName: v.productName,
				quantity: v.quantity,
				revenue: round2(v.revenue),
			})),
		byCustomer: [...customerMap.entries()]
			.sort(([, a], [, b]) => b.revenue - a.revenue)
			.map(([customerId, v]) => ({
				customerId,
				customerName: v.customerName,
				orders: v.orders.size,
				revenue: round2(v.revenue),
			})),
	};
}

export async function runSalesReportPipeline(
	params: SalesReportParams,
	deps: {
		authDb: D1Database;
		runDbForOrg: <T>(
			orgId: string,
			fn: (client: Client) => Promise<T>,
		) => Promise<T>;
		stepDo: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
		waitForApproval: () => Promise<ApprovalEventPayload>;
	},
): Promise<{ status: "published" | "refused"; reason?: string }> {
	const { reportId, year, envelope } = params;
	const orgId = envelope.orgId;
	const startDate = `${year}-01-01`;
	const endDate = `${year + 1}-01-01`;

	await deps.stepDo("mark-running", async () => {
		await deps.runDbForOrg(orgId, async (client) => {
			await client.query(
				`INSERT INTO sales_reports
				 (org_id, report_id, workflow_instance_id, user_id, report_year, status, current_step)
				 VALUES ($1, $2, $3, $4, $5, 'running', 'load-orders')
				 ON CONFLICT (org_id, report_id) DO UPDATE
				 SET status = 'running',
				     current_step = 'load-orders',
				     updated_at = NOW()`,
				[orgId, reportId, reportId, envelope.userId, year],
			);
		});
	});

	const allRows: OrderSummaryRow[] = [];
	let offset = 0;
	let page = 1;
	while (true) {
		const pageRows = await deps.stepDo(`load-orders-page-${page}`, async () => {
			return deps.runDbForOrg(orgId, async (client) => {
				const res = await client.query<{
					order_id: string;
					order_date: string;
					customer_id: string;
					customer_name: string;
					product_id: string;
					product_name: string;
					quantity: number;
					line_total: string;
				}>(
					`SELECT o.order_id,
					        o.order_date::text AS order_date,
					        o.customer_id,
					        c.name AS customer_name,
					        oi.product_id,
					        p.name AS product_name,
					        oi.quantity::int AS quantity,
					        (oi.quantity * oi.unit_price)::text AS line_total
					 FROM orders o
					 JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
					 JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
					 JOIN products p ON p.org_id = o.org_id AND p.product_id = oi.product_id
					 WHERE o.org_id = $1
					   AND o.order_date >= $2
					   AND o.order_date < $3
					 ORDER BY o.order_date ASC, o.order_id ASC, oi.product_id ASC
					 LIMIT $4 OFFSET $5`,
					[orgId, startDate, endDate, REPORT_PAGE_SIZE, offset],
				);
				return res.rows.map((r) => ({
					...r,
					quantity: Number(r.quantity),
					line_total: Number(r.line_total),
				}));
			});
		});

		allRows.push(...pageRows);
		if (pageRows.length < REPORT_PAGE_SIZE) break;
		offset += REPORT_PAGE_SIZE;
		page += 1;
	}

	const summary = await deps.stepDo("compute-summaries", async () => {
		return computeSalesReportSummary(year, allRows);
	});

	await deps.stepDo("save-draft-report", async () => {
		await deps.runDbForOrg(orgId, async (client) => {
			await client.query(
				`UPDATE sales_reports
				 SET status = 'awaiting_approval',
				     current_step = 'awaiting-approval',
				     summary_json = $3::jsonb,
				     updated_at = NOW()
				 WHERE org_id = $1 AND report_id = $2`,
				[orgId, reportId, JSON.stringify(summary)],
			);
		});
	});

	const approval = await deps.waitForApproval();

	return deps.stepDo("publish-or-refuse", async () => {
		const starter = await resolveTenantContext(
			deps.authDb,
			envelope.userId,
			orgId,
		);
		const approver = await resolveTenantContext(
			deps.authDb,
			approval.approvedByUserId,
			orgId,
		);

		let refuseReason: string | null = null;
		if (!starter) {
			refuseReason = "Report starter is no longer a member of this company.";
		} else if (!approver || approver.role !== "admin") {
			refuseReason = "Approver is no longer an admin of this company.";
		}

		await deps.runDbForOrg(orgId, async (client) => {
			if (refuseReason) {
				await client.query(
					`UPDATE sales_reports
					 SET status = 'refused',
					     current_step = 'refused',
					     refused_reason = $3,
					     updated_at = NOW()
					 WHERE org_id = $1 AND report_id = $2`,
					[orgId, reportId, refuseReason],
				);
			} else {
				await client.query(
					`UPDATE sales_reports
					 SET status = 'published',
					     current_step = 'published',
					     approved_by = $3,
					     updated_at = NOW()
					 WHERE org_id = $1 AND report_id = $2`,
					[orgId, reportId, approval.approvedByUserId],
				);
			}
		});

		if (refuseReason) {
			return { status: "refused" as const, reason: refuseReason };
		}
		return { status: "published" as const };
	});
}

interface WorkflowEnvLike {
	AUTH_DB: D1Database;
	HYPERDRIVE?: { connectionString: string };
	DEDICATED_HYPERDRIVE?: { connectionString: string };
	DATABASE_URL: string;
}

export class SalesReportWorkflow extends WorkflowEntrypoint<
	WorkflowEnvLike,
	SalesReportParams
> {
	override async run(
		event: WorkflowEvent<SalesReportParams>,
		step: WorkflowStep,
	) {
		const runtimeEnv = this.env;
		const connections: TenantConnections = {
			shared:
				runtimeEnv.HYPERDRIVE?.connectionString || runtimeEnv.DATABASE_URL,
			dedicated: runtimeEnv.DEDICATED_HYPERDRIVE?.connectionString,
		};
		const runDbForOrg = <T>(
			orgId: string,
			fn: (client: Client) => Promise<T>,
		) => forTenant({ orgId, tier: "shared" }, connections, fn);

		return runSalesReportPipeline(event.payload, {
			authDb: runtimeEnv.AUTH_DB,
			runDbForOrg,
			stepDo: async <T>(name: string, fn: () => Promise<T>): Promise<T> =>
				(await step.do(name, async () => (await fn()) as never)) as T,
			waitForApproval: async () => {
				const ev = await step.waitForEvent<ApprovalEventPayload>(
					"wait-for-approval",
					{ type: "report-approval", timeout: "7 days" },
				);
				return ev.payload;
			},
		});
	}
}

export interface WorkflowBindingLike {
	create(options: {
		id?: string;
		params: SalesReportParams;
	}): Promise<{ id: string }>;
	get(id: string): Promise<{
		status(): Promise<{ status: string; error?: { message: string } }>;
		sendEvent(options: {
			type: string;
			payload: ApprovalEventPayload;
		}): Promise<void>;
	}>;
}

export async function startSalesReport(
	ctx: TenantContext,
	workflow: WorkflowBindingLike,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	year: number,
): Promise<{
	reportId: string;
	instanceId: string;
	year: number;
	status: "running";
}> {
	const reportId = crypto.randomUUID();
	const envelope = createTenantEnvelope(ctx);

	await runDb(async (client) => {
		await client.query(
			`INSERT INTO sales_reports
			 (org_id, report_id, workflow_instance_id, user_id, report_year, status, current_step)
			 VALUES ($1, $2, $2, $3, $4, 'running', 'queued')`,
			[ctx.orgId, reportId, ctx.userId, year],
		);
	});

	const instance = await workflow.create({
		id: reportId,
		params: { reportId, year, envelope },
	});

	return {
		reportId,
		instanceId: instance.id,
		year,
		status: "running",
	};
}

export async function getReportStatus(
	ctx: TenantContext,
	workflow: WorkflowBindingLike | undefined,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	reportId: string,
) {
	const row = await runDb(async (client) => {
		const res = await client.query<{
			report_id: string;
			workflow_instance_id: string;
			report_year: number;
			status: string;
			current_step: string;
			summary_json: SalesReportSummary | null;
			approved_by: string | null;
			refused_reason: string | null;
			error_message: string | null;
		}>(
			`SELECT report_id, workflow_instance_id, report_year, status, current_step,
			        summary_json, approved_by, refused_reason, error_message
			 FROM sales_reports
			 WHERE org_id = $1 AND report_id = $2`,
			[ctx.orgId, reportId],
		);
		return res.rows[0] ?? null;
	});

	if (!row) {
		return { notFound: `Sales report "${reportId}" was not found.` };
	}

	let workflowStatus: string | null = null;
	let workflowError: string | null = row.error_message;
	if (workflow) {
		try {
			const inst = await workflow.get(row.workflow_instance_id);
			const st = await inst.status();
			workflowStatus = st.status;
			if (st.error?.message) {
				workflowError = st.error.message;
			}
		} catch {
			// Leave DB state as source of truth if runtime status lookup is unavailable.
		}
	}

	return {
		reportId: row.report_id,
		instanceId: row.workflow_instance_id,
		year: row.report_year,
		status: row.status,
		currentStep: row.current_step,
		workflowStatus,
		summary: row.summary_json,
		approvedBy: row.approved_by,
		refusedReason: row.refused_reason,
		errorMessage: workflowError,
	};
}

export async function approveReport(
	ctx: TenantContext,
	workflow: WorkflowBindingLike,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	reportId: string,
): Promise<
	| { forbidden: string }
	| { notFound: string }
	| { invalidState: string }
	| { reportId: string; instanceId: string; approvalSent: true }
> {
	if (ctx.role !== "admin") {
		return {
			forbidden: "Only company admins can approve and publish sales reports.",
		};
	}

	const row = await runDb(async (client) => {
		const res = await client.query<{
			workflow_instance_id: string;
			status: string;
		}>(
			`SELECT workflow_instance_id, status
			 FROM sales_reports
			 WHERE org_id = $1 AND report_id = $2`,
			[ctx.orgId, reportId],
		);
		return res.rows[0] ?? null;
	});

	if (!row) {
		return { notFound: `Sales report "${reportId}" was not found.` };
	}

	if (row.status !== "awaiting_approval") {
		return {
			invalidState: `Report "${reportId}" is currently "${row.status}" and is not awaiting approval.`,
		};
	}

	const inst = await workflow.get(row.workflow_instance_id);
	await inst.sendEvent({
		type: "report-approval",
		payload: {
			approvedByUserId: ctx.userId,
			approvedAt: new Date().toISOString(),
		},
	});

	return {
		reportId,
		instanceId: row.workflow_instance_id,
		approvalSent: true,
	};
}

