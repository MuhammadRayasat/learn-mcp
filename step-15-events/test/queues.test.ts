import { env } from "cloudflare:workers";
import type { Client } from "pg";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
	type ImportQueueMessage,
	getImportStatus,
	parseImportCsv,
	processImportDlqMessage,
	processImportMessage,
	startBulkImport,
} from "../src/imports.ts";
import type { TenantContext } from "../src/tenant.ts";

const tenant: TenantContext = {
	userId: "user-q1",
	orgId: "org-q1",
	role: "admin",
	tier: "shared",
};

function makeFakePgClient() {
	const imports = new Map<
		string,
		{
			org_id: string;
			import_id: string;
			user_id: string;
			status: string;
			total_rows: number;
			rows_done: number;
			rows_failed: number;
			refused_reason: string | null;
		}
	>();
	const importRows = new Map<
		string,
		{
			org_id: string;
			import_id: string;
			row_number: number;
			status: string;
			order_id: string | null;
			error: string | null;
		}
	>();
	const orders = new Map<string, { order_id: string; total: number }>();

	const recalcImport = (orgId: string, importId: string) => {
		const imp = imports.get(`${orgId}:${importId}`);
		if (!imp) return;
		const rows = [...importRows.values()].filter(
			(r) => r.org_id === orgId && r.import_id === importId,
		);
		imp.rows_done = rows.filter((r) => r.status === "done").length;
		imp.rows_failed = rows.filter((r) => r.status === "failed").length;
		if (imp.status !== "refused") {
			imp.status = rows.length >= imp.total_rows ? "completed" : "processing";
		}
	};

	const client = {
		async query(sql: string, params: unknown[] = []) {
			const s = sql.replace(/\s+/g, " ").trim();

			if (s.startsWith("INSERT INTO imports")) {
				const [orgId, importId, userId, totalRows] = params as [
					string,
					string,
					string,
					number,
				];
				imports.set(`${orgId}:${importId}`, {
					org_id: orgId,
					import_id: importId,
					user_id: userId,
					status: "queued",
					total_rows: totalRows,
					rows_done: 0,
					rows_failed: 0,
					refused_reason: null,
				});
				return { rows: [] };
			}

			if (s.startsWith("UPDATE imports SET status = 'refused'")) {
				const [orgId, importId] = params as [string, string];
				const imp = imports.get(`${orgId}:${importId}`);
				if (imp) {
					imp.status = "refused";
					imp.refused_reason = "User is no longer a member of this company.";
				}
				return { rows: [] };
			}

			if (s.startsWith("SELECT status FROM imports")) {
				const [orgId, importId] = params as [string, string];
				const imp = imports.get(`${orgId}:${importId}`);
				return { rows: imp ? [{ status: imp.status }] : [] };
			}

			if (s.startsWith("SELECT status FROM import_rows")) {
				const [orgId, importId, rowNum] = params as [string, string, number];
				const row = importRows.get(`${orgId}:${importId}:${rowNum}`);
				return { rows: row ? [{ status: row.status }] : [] };
			}

			if (s.startsWith("SELECT customer_id FROM customers")) {
				const [orgId, custId] = params as [string, string];
				if (orgId === "org-q1" && custId === "CUST-1") {
					return { rows: [{ customer_id: "CUST-1" }] };
				}
				return { rows: [] };
			}

			if (s.startsWith("SELECT product_id, current_price")) {
				const [orgId, prodId] = params as [string, string];
				if (orgId === "org-q1" && prodId === "PROD-RICE") {
					return { rows: [{ product_id: "PROD-RICE", current_price: "25.00" }] };
				}
				return { rows: [] };
			}

			if (s.startsWith("INSERT INTO orders")) {
				const [orderId, orgId, _custId, _date, total] = params as [
					string,
					string,
					string,
					string,
					number,
				];
				if (!orders.has(`${orgId}:${orderId}`)) {
					orders.set(`${orgId}:${orderId}`, { order_id: orderId, total });
				}
				return { rows: [] };
			}

			if (s.startsWith("INSERT INTO order_items")) {
				return { rows: [] };
			}

			if (s.startsWith("INSERT INTO import_rows")) {
				const [orgId, importId, rowNumber, status, orderId, error] = params as [
					string,
					string,
					number,
					string,
					string | null,
					string | null,
				];
				const key = `${orgId}:${importId}:${rowNumber}`;
				if (!importRows.has(key)) {
					importRows.set(key, {
						org_id: orgId,
						import_id: importId,
						row_number: rowNumber,
						status,
						order_id: orderId,
						error,
					});
				}
				return { rows: [] };
			}

			if (s.startsWith("UPDATE imports i SET rows_done")) {
				const [orgId, importId] = params as [string, string];
				recalcImport(orgId, importId);
				return { rows: [] };
			}

			if (s.startsWith("SELECT import_id, status, total_rows")) {
				const [orgId, importId] = params as [string, string];
				const imp = imports.get(`${orgId}:${importId}`);
				return { rows: imp ? [imp] : [] };
			}

			if (s.startsWith("SELECT row_number, error_reason FROM import_rows")) {
				const [orgId, importId] = params as [string, string];
				const rows = [...importRows.values()]
					.filter(
						(r) =>
							r.org_id === orgId &&
							r.import_id === importId &&
							r.status === "failed",
					)
					.sort((a, b) => a.row_number - b.row_number)
					.map((r) => ({ row_number: r.row_number, error_reason: r.error }));
				return { rows };
			}

			return { rows: [] };
		},
	};

	return {
		client: client as unknown as Client,
		orders,
		imports,
		importRows,
	};
}

describe("step-12 bulk order imports with Cloudflare Queues", () => {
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
		]);
	});

	it("parses valid CSV and rejects missing headers", () => {
		const ok = parseImportCsv(
			"customer_id,product_id,quantity,order_date\nCUST-1,PROD-RICE,2,2026-12-27\nCUST-1,PROD-MISSING,1,2026-12-27",
		);
		expect("rows" in ok).toBe(true);
		if ("rows" in ok) {
			expect(ok.rows).toHaveLength(2);
			expect(ok.rows[0]?.rowNumber).toBe(1);
			expect(ok.rows[1]?.rowNumber).toBe(2);
		}

		const bad = parseImportCsv("wrong,header\n1,2");
		expect("error" in bad).toBe(true);
	});

	it("enqueues TenantEnvelope batches, processes valid/invalid rows, and stays idempotent on retry", async () => {
		const db = makeFakePgClient();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		const runDbForOrg = async <T>(_orgId: string, fn: (c: Client) => Promise<T>) =>
			fn(db.client);

		const sent: ImportQueueMessage[] = [];
		const fakeQueue = {
			async send(msg: ImportQueueMessage) {
				sent.push(msg);
			},
		} as unknown as Queue<ImportQueueMessage>;

		const queued = await startBulkImport(
			tenant,
			fakeQueue,
			runDb,
			[
				"customer_id,product_id,quantity,order_date",
				"CUST-1,PROD-RICE,2,2026-12-27",
				"CUST-1,PROD-NOPE,1,2026-12-27",
				"CUST-1,PROD-RICE,0,2026-12-27",
			].join("\n"),
		);

		expect("importId" in queued && queued.importId).toBeTruthy();
		if (!("importId" in queued) || !queued.importId) return;
		expect(queued.totalRows).toBe(3);
		expect(sent).toHaveLength(1);
		expect(sent[0]?.envelope.orgId).toBe("org-q1");
		expect(sent[0]?.envelope.userId).toBe("user-q1");

		// Seed D1 user + org + membership so resolveTenantContext succeeds
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('user-q1', 'Q1', 'q1@example.com', 1, 0, 0)",
			),
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO organization (id, name, slug, createdAt) VALUES ('org-q1', 'Q1 Co', 'q1-co', 0)",
			),
			env.AUTH_DB.prepare(
				"INSERT OR IGNORE INTO member (id, organizationId, userId, role, createdAt) VALUES ('mem-q1', 'org-q1', 'user-q1', 'admin', 0)",
			),
		]);

		await processImportMessage(sent[0]!, env.AUTH_DB, runDbForOrg);
		// Retry the exact same message -> must stay idempotent (still 1 order, 1 done, 2 failed)
		await processImportMessage(sent[0]!, env.AUTH_DB, runDbForOrg);

		expect(db.orders.size).toBe(1);

		const status = await getImportStatus(tenant, runDb, queued.importId);
		expect("importId" in status && status.importId).toBeTruthy();
		if ("importId" in status && status.importId) {
			expect(status.status).toBe("completed");
			expect(status.finished).toBe(true);
			expect(status.rowsDone).toBe(1);
			expect(status.rowsFailed).toBe(2);
			expect(status.failures).toHaveLength(2);
		}
	});

	it("refuses import in queue consumer if user was removed from the company", async () => {
		const db = makeFakePgClient();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		const runDbForOrg = async <T>(_orgId: string, fn: (c: Client) => Promise<T>) =>
			fn(db.client);

		const sent: ImportQueueMessage[] = [];
		const fakeQueue = {
			async send(msg: ImportQueueMessage) {
				sent.push(msg);
			},
		} as unknown as Queue<ImportQueueMessage>;

		const queued = await startBulkImport(
			{ ...tenant, userId: "user-removed" },
			fakeQueue,
			runDb,
			"customer_id,product_id,quantity,order_date\nCUST-1,PROD-RICE,2,2026-12-27",
		);
		expect("importId" in queued && queued.importId).toBeTruthy();
		if (!("importId" in queued) || !queued.importId) return;

		await processImportMessage(sent[0]!, env.AUTH_DB, runDbForOrg);
		expect(db.orders.size).toBe(0);

		const status = await getImportStatus(tenant, runDb, queued.importId);
		expect("importId" in status && status.importId).toBeTruthy();
		if ("importId" in status && status.importId) {
			expect(status.status).toBe("refused");
			expect(status.refusedReason).toContain("no longer a member");
		}
	});

	it("records DLQ failures cleanly", async () => {
		const db = makeFakePgClient();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		const runDbForOrg = async <T>(_orgId: string, fn: (c: Client) => Promise<T>) =>
			fn(db.client);

		const sent: ImportQueueMessage[] = [];
		const fakeQueue = {
			async send(msg: ImportQueueMessage) {
				sent.push(msg);
			},
		} as unknown as Queue<ImportQueueMessage>;

		const queued = await startBulkImport(
			tenant,
			fakeQueue,
			runDb,
			"customer_id,product_id,quantity,order_date\nCUST-1,PROD-RICE,2,2026-12-27",
		);
		if (!("importId" in queued) || !queued.importId) return;

		await processImportDlqMessage(sent[0]!, runDbForOrg);
		const status = await getImportStatus(tenant, runDb, queued.importId);
		expect("importId" in status && status.importId).toBeTruthy();
		if ("importId" in status && status.importId) {
			expect(status.status).toBe("completed");
			expect(status.rowsFailed).toBe(1);
			expect(status.failures[0]?.reason).toContain("DLQ");
		}
	});
});
