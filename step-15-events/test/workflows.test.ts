import { env } from "cloudflare:workers";
import type { Client } from "pg";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { type TenantContext, createTenantEnvelope } from "../src/tenant.ts";
import {
	type ApprovalEventPayload,
	type SalesReportSummary,
	type WorkflowBindingLike,
	approveReport,
	computeSalesReportSummary,
	getReportStatus,
	runSalesReportPipeline,
	startSalesReport,
} from "../src/workflows.ts";

const adminTenant: TenantContext = {
	userId: "user-wf-admin",
	orgId: "org-wf-1",
	role: "admin",
	tier: "shared",
};

const memberTenant: TenantContext = {
	userId: "user-wf-member",
	orgId: "org-wf-1",
	role: "member",
	tier: "shared",
};

function makeFakeReportDb() {
	const reports = new Map<
		string,
		{
			org_id: string;
			report_id: string;
			workflow_instance_id: string;
			user_id: string;
			report_year: number;
			status: string;
			current_step: string;
			summary_json: SalesReportSummary | null;
			approved_by: string | null;
			refused_reason: string | null;
			error_message: string | null;
		}
	>();

	const sampleRows = [
		{
			order_id: "ORD-1",
			order_date: "2026-01-15",
			customer_id: "CUST-1",
			customer_name: "Karachi Foods",
			product_id: "PROD-RICE",
			product_name: "Basmati Rice 5kg",
			quantity: 2,
			line_total: "50.00",
		},
		{
			order_id: "ORD-2",
			order_date: "2026-03-10",
			customer_id: "CUST-2",
			customer_name: "Lahore Mart",
			product_id: "PROD-OIL",
			product_name: "Cooking Oil 5L",
			quantity: 3,
			line_total: "90.00",
		},
	];

	const client = {
		async query(sql: string, params: unknown[] = []) {
			const s = sql.replace(/\s+/g, " ").trim();
			if (s.startsWith("INSERT INTO sales_reports")) {
				const [orgId, reportId, instId, userId, year] = params as [
					string,
					string,
					string,
					string,
					number,
				];
				if (!reports.has(`${orgId}:${reportId}`)) {
					reports.set(`${orgId}:${reportId}`, {
						org_id: orgId,
						report_id: reportId,
						workflow_instance_id: instId,
						user_id: userId,
						report_year: year,
						status: "running",
						current_step: "queued",
						summary_json: null,
						approved_by: null,
						refused_reason: null,
						error_message: null,
					});
				}
				return { rows: [] };
			}
			if (s.startsWith("SELECT o.order_id")) {
				return { rows: sampleRows };
			}
			if (s.includes("SET status = 'awaiting_approval'")) {
				const [orgId, reportId, summaryJson] = params as [
					string,
					string,
					string,
				];
				const r = reports.get(`${orgId}:${reportId}`);
				if (r) {
					r.status = "awaiting_approval";
					r.current_step = "awaiting-approval";
					r.summary_json = JSON.parse(summaryJson) as SalesReportSummary;
				}
				return { rows: [] };
			}
			if (s.includes("SET status = 'published'")) {
				const [orgId, reportId, approvedBy] = params as [
					string,
					string,
					string,
				];
				const r = reports.get(`${orgId}:${reportId}`);
				if (r) {
					r.status = "published";
					r.current_step = "published";
					r.approved_by = approvedBy;
				}
				return { rows: [] };
			}
			if (s.includes("SET status = 'refused'")) {
				const [orgId, reportId, reason] = params as [string, string, string];
				const r = reports.get(`${orgId}:${reportId}`);
				if (r) {
					r.status = "refused";
					r.current_step = "refused";
					r.refused_reason = reason;
				}
				return { rows: [] };
			}
			if (s.startsWith("SELECT report_id, workflow_instance_id")) {
				const [orgId, reportId] = params as [string, string];
				const r = reports.get(`${orgId}:${reportId}`);
				return { rows: r ? [r] : [] };
			}
			if (s.startsWith("SELECT workflow_instance_id, status FROM sales_reports")) {
				const [orgId, reportId] = params as [string, string];
				const r = reports.get(`${orgId}:${reportId}`);
				return {
					rows: r
						? [
								{
									workflow_instance_id: r.workflow_instance_id,
									status: r.status,
								},
							]
						: [],
				};
			}
			return { rows: [] };
		},
	};

	return { client: client as unknown as Client, reports };
}

describe("step-13 durable sales report workflow", () => {
	beforeAll(async () => {
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare(
				"CREATE TABLE IF NOT EXISTS user (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, emailVerified INTEGER NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)",
			),
			env.AUTH_DB.prepare(
				"CREATE TABLE IF NOT EXISTS organization (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, createdAt INTEGER NOT NULL)",
			),
			env.AUTH_DB.prepare(
				"CREATE TABLE IF NOT EXISTS member (id TEXT PRIMARY KEY, organizationId TEXT NOT NULL, userId TEXT NOT NULL, role TEXT NOT NULL, createdAt INTEGER NOT NULL)",
			),
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO organization (id, name, slug, createdAt) VALUES ('org-wf-1', 'WF Co', 'wf-co', 0)",
			),
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('user-wf-admin', 'Admin', 'admin@wf.test', 1, 0, 0)",
			),
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('user-wf-member', 'Member', 'member@wf.test', 1, 0, 0)",
			),
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO member (id, organizationId, userId, role, createdAt) VALUES ('mem-wf-admin', 'org-wf-1', 'user-wf-admin', 'admin', 0)",
			),
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO member (id, organizationId, userId, role, createdAt) VALUES ('mem-wf-member', 'org-wf-1', 'user-wf-member', 'member', 0)",
			),
		]);
	});

	it("computes deterministic summaries by month, product, and customer", () => {
		const summary = computeSalesReportSummary(2026, [
			{
				order_id: "O1",
				order_date: "2026-01-10",
				customer_id: "C1",
				customer_name: "Ali",
				product_id: "P1",
				product_name: "Rice",
				quantity: 2,
				line_total: 50,
			},
			{
				order_id: "O1",
				order_date: "2026-01-10",
				customer_id: "C1",
				customer_name: "Ali",
				product_id: "P2",
				product_name: "Oil",
				quantity: 1,
				line_total: 30,
			},
		]);

		expect(summary.orderCount).toBe(1);
		expect(summary.lineItemCount).toBe(2);
		expect(summary.totalRevenue).toBe(80);
		expect(summary.byMonth[0]?.month).toBe("2026-01");
		expect(summary.byProduct).toHaveLength(2);
		expect(summary.byCustomer[0]?.revenue).toBe(80);
	});

	it("runs durable steps, waits for approval, and publishes when approver is still admin", async () => {
		const db = makeFakeReportDb();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		const runDbForOrg = async <T>(
			_orgId: string,
			fn: (c: Client) => Promise<T>,
		) => fn(db.client);

		const stepNames: string[] = [];
		const sentEvents: ApprovalEventPayload[] = [];
		const fakeWf: WorkflowBindingLike = {
			async create({ id }) {
				return { id: id ?? "inst-1" };
			},
			async get() {
				return {
					async status() {
						return { status: "running" };
					},
					async sendEvent({ payload }) {
						sentEvents.push(payload);
					},
				};
			},
		};

		const started = await startSalesReport(memberTenant, fakeWf, runDb, 2026);
		const res = await runSalesReportPipeline(
			{
				reportId: started.reportId,
				year: 2026,
				envelope: createTenantEnvelope(memberTenant, "req-1"),
			},
			{
				authDb: env.AUTH_DB,
				runDbForOrg,
				stepDo: async (name, fn) => {
					stepNames.push(name);
					return fn();
				},
				waitForApproval: async () => {
					// Member must be denied approval
					const denied = await approveReport(
						memberTenant,
						fakeWf,
						runDb,
						started.reportId,
					);
					expect("forbidden" in denied).toBe(true);

					// Admin succeeds
					const ok = await approveReport(
						adminTenant,
						fakeWf,
						runDb,
						started.reportId,
					);
					expect("approvalSent" in ok).toBe(true);
					return sentEvents[0]!;
				},
			},
		);

		expect(res.status).toBe("published");
		expect(stepNames).toContain("mark-running");
		expect(stepNames).toContain("load-orders-page-1");
		expect(stepNames).toContain("compute-summaries");
		expect(stepNames).toContain("save-draft-report");
		expect(stepNames).toContain("publish-or-refuse");

		const status = await getReportStatus(
			memberTenant,
			fakeWf,
			runDb,
			started.reportId,
		);
		expect("reportId" in status && status.reportId).toBeTruthy();
		if ("reportId" in status && status.reportId) {
			expect(status.status).toBe("published");
			expect(status.approvedBy).toBe("user-wf-admin");
			expect(status.summary?.totalRevenue).toBe(140);
		}
	});

	it("refuses to publish if approver lost admin role before publish step", async () => {
		const db = makeFakeReportDb();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		const runDbForOrg = async <T>(
			_orgId: string,
			fn: (c: Client) => Promise<T>,
		) => fn(db.client);

		const res = await runSalesReportPipeline(
			{
				reportId: "rep-refused",
				year: 2026,
				envelope: createTenantEnvelope(memberTenant, "req-2"),
			},
			{
				authDb: env.AUTH_DB,
				runDbForOrg,
				stepDo: async (_name, fn) => fn(),
				waitForApproval: async () => ({
					approvedByUserId: "user-wf-member",
					approvedAt: new Date().toISOString(),
				}),
			},
		);

		expect(res.status).toBe("refused");
		expect(res.reason).toContain("no longer an admin");
	});
});

