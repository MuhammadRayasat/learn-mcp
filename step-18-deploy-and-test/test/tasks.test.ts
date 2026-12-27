import { env } from "cloudflare:workers";
import type { Client } from "pg";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
	type TerminableWorkflowBindingLike,
	cancelTask,
	createReportTask,
	getTask,
	updateTask,
} from "../src/tasks.ts";
import type { TenantContext } from "../src/tenant.ts";

const orgATenant: TenantContext = {
	userId: "user-t-a",
	orgId: "org-t-a",
	role: "admin",
	tier: "shared",
};

const orgBTenant: TenantContext = {
	userId: "user-t-b",
	orgId: "org-t-b",
	role: "admin",
	tier: "shared",
};

function makeFakeTaskDb() {
	const rows = new Map<
		string,
		{
			org_id: string;
			report_id: string;
			workflow_instance_id: string;
			user_id: string;
			report_year: number;
			span_months: number;
			status: string;
			current_step: string;
			summary_json: null;
			approved_by: string | null;
			refused_reason: string | null;
			error_message: string | null;
		}
	>();

	const client = {
		async query(sql: string, params: unknown[] = []) {
			const s = sql.replace(/\s+/g, " ").trim();
			if (s.startsWith("INSERT INTO sales_reports")) {
				const [orgId, reportId, userId, year, spanMonths, status, step] =
					params as [
						string,
						string,
						string,
						number,
						number,
						string,
						string,
					];
				rows.set(`${orgId}:${reportId}`, {
					org_id: orgId,
					report_id: reportId,
					workflow_instance_id: reportId,
					user_id: userId,
					report_year: year,
					span_months: spanMonths,
					status,
					current_step: step,
					summary_json: null,
					approved_by: null,
					refused_reason: null,
					error_message: null,
				});
				return { rows: [] };
			}
			if (s.includes("FROM sales_reports WHERE org_id = $1 AND report_id = $2")) {
				const [orgId, reportId] = params as [string, string];
				const r = rows.get(`${orgId}:${reportId}`);
				return { rows: r ? [r] : [] };
			}
			if (s.includes("SET status = 'cancelled'")) {
				const [orgId, reportId] = params as [string, string];
				const r = rows.get(`${orgId}:${reportId}`);
				if (r) {
					r.status = "cancelled";
					r.current_step = "cancelled";
					r.refused_reason = s.includes("no longer a member")
						? "User is no longer a member of this company."
						: "Cancelled.";
				}
				return { rows: [] };
			}
			if (s.includes("SET status = 'running'")) {
				const [orgId, reportId] = params as [string, string];
				const r = rows.get(`${orgId}:${reportId}`);
				if (r) {
					r.status = "running";
					r.current_step = "queued";
				}
				return { rows: [] };
			}
			return { rows: [] };
		},
	};

	return { client: client as unknown as Client, rows };
}

describe("step-14 MCP Tasks backed by Workflows", () => {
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
				"INSERT OR IGNORE INTO organization (id, name, slug, createdAt) VALUES ('org-t-a', 'Org A', 'org-a', 0)",
			),
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('user-t-a', 'A', 'a@t.test', 1, 0, 0)",
			),
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO member (id, organizationId, userId, role, createdAt) VALUES ('mem-t-a', 'org-t-a', 'user-t-a', 'admin', 0)",
			),
		]);
	});

	it("returns the same notFound error for another company's task ID", async () => {
		const db = makeFakeTaskDb();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		const wf: TerminableWorkflowBindingLike = {
			async create({ id }) {
				return { id: id ?? "w1" };
			},
			async get() {
				return {
					async status() {
						return { status: "running" };
					},
					async sendEvent() {},
					async terminate() {},
				};
			},
		};

		const created = await createReportTask(orgATenant, wf, runDb, {
			year: 2026,
			spanMonths: 12,
		});
		const otherOrg = await getTask(orgBTenant, wf, runDb, created.taskId);
		const missing = await getTask(orgBTenant, wf, runDb, created.taskId);
		expect("notFound" in otherOrg).toBe(true);
		expect(otherOrg).toEqual(missing);
	});

	it("terminates the Workflow run when a task is cancelled", async () => {
		const db = makeFakeTaskDb();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		let terminated = false;
		const wf: TerminableWorkflowBindingLike = {
			async create({ id }) {
				return { id: id ?? "w2" };
			},
			async get() {
				return {
					async status() {
						return { status: "running" };
					},
					async sendEvent() {},
					async terminate() {
						terminated = true;
					},
				};
			},
		};

		const created = await createReportTask(orgATenant, wf, runDb, {
			year: 2026,
			spanMonths: 12,
		});
		const cancelled = await cancelTask(orgATenant, wf, runDb, created.taskId);
		expect("status" in cancelled && cancelled.status === "cancelled").toBe(true);
		expect(terminated).toBe(true);
	});

	it("moves >12-month reports to input_required and resumes on tasks_update", async () => {
		const db = makeFakeTaskDb();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		let wfStarted = false;
		const wf: TerminableWorkflowBindingLike = {
			async create({ id }) {
				wfStarted = true;
				return { id: id ?? "w3" };
			},
			async get() {
				return {
					async status() {
						return { status: "running" };
					},
					async sendEvent() {},
					async terminate() {},
				};
			},
		};

		const created = await createReportTask(orgATenant, wf, runDb, {
			year: 2025,
			spanMonths: 18,
		});
		expect(created.status).toBe("input_required");
		expect(wfStarted).toBe(false);

		const resumed = await updateTask(
			orgATenant,
			wf,
			env.AUTH_DB,
			runDb,
			created.taskId,
			true,
		);
		expect("status" in resumed && resumed.status === "working").toBe(true);
		expect(wfStarted).toBe(true);
	});

	it("cancels an input_required task if the starter was removed from the company", async () => {
		const db = makeFakeTaskDb();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		const wf: TerminableWorkflowBindingLike = {
			async create({ id }) {
				return { id: id ?? "w4" };
			},
			async get() {
				return {
					async status() {
						return { status: "running" };
					},
					async sendEvent() {},
					async terminate() {},
				};
			},
		};

		const removedUser: TenantContext = {
			userId: "user-removed-t",
			orgId: "org-t-a",
			role: "member",
			tier: "shared",
		};
		const created = await createReportTask(removedUser, wf, runDb, {
			year: 2025,
			spanMonths: 18,
		});
		const res = await updateTask(
			removedUser,
			wf,
			env.AUTH_DB,
			runDb,
			created.taskId,
			true,
		);
		expect("status" in res && res.status === "cancelled").toBe(true);
		if ("reason" in res) {
			expect(res.reason).toContain("no longer a member");
		}
	});
});

