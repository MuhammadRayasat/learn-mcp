import type { Client } from "pg";
import { z } from "zod";
import {
	type TenantContext,
	type TenantEnvelope,
	createTenantEnvelope,
	resolveTenantContext,
} from "./tenant.ts";

export const MAX_IMPORT_BYTES = 50_000;
export const MAX_IMPORT_ROWS = 500;
export const BATCH_SIZE = 50;

export const BulkImportInputSchema = z.object({
	csv: z
		.string()
		.trim()
		.min(1)
		.max(MAX_IMPORT_BYTES)
		.describe(
			"CSV text with header 'customer_id,product_id,quantity,order_date' (max 500 rows, 50 KB).",
		),
});

export interface ImportCsvRow {
	rowNumber: number;
	customerId: string;
	productId: string;
	quantityRaw: string;
	orderDateRaw: string;
}

export interface ImportQueueMessage {
	importId: string;
	envelope: TenantEnvelope;
	rows: ImportCsvRow[];
}

export function parseImportCsv(
	csvText: string,
): { rows: ImportCsvRow[] } | { error: string } {
	const lines = csvText
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l.length > 0);

	if (lines.length < 2) {
		return {
			error:
				"CSV must include a header row ('customer_id,product_id,quantity,order_date') and at least one data row.",
		};
	}

	const header = lines[0]!
		.split(",")
		.map((h) => h.trim().toLowerCase());
	const expected = ["customer_id", "product_id", "quantity", "order_date"];
	if (
		header.length !== expected.length ||
		expected.some((col, i) => header[i] !== col)
	) {
		return {
			error: `Invalid CSV header. Expected "${expected.join(",")}" but got "${lines[0]}".`,
		};
	}

	const dataLines = lines.slice(1);
	if (dataLines.length > MAX_IMPORT_ROWS) {
		return {
			error: `CSV has ${dataLines.length} rows, which exceeds the ${MAX_IMPORT_ROWS}-row limit.`,
		};
	}

	const rows: ImportCsvRow[] = dataLines.map((line, idx) => {
		const parts = line.split(",").map((p) => p.trim());
		return {
			rowNumber: idx + 1,
			customerId: parts[0] ?? "",
			productId: parts[1] ?? "",
			quantityRaw: parts[2] ?? "",
			orderDateRaw: parts[3] ?? "",
		};
	});

	return { rows };
}

export async function startBulkImport(
	ctx: TenantContext,
	queue: Queue<ImportQueueMessage>,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	csvText: string,
) {
	const parsed = parseImportCsv(csvText);
	if ("error" in parsed) {
		return { validationError: parsed.error };
	}

	const importId = crypto.randomUUID();
	const envelope = createTenantEnvelope(ctx);

	await runDb(async (client) => {
		await client.query(
			`INSERT INTO imports (org_id, import_id, started_by_user_id, status, total_rows)
			 VALUES ($1, $2, $3, 'queued', $4)`,
			[ctx.orgId, importId, ctx.userId, parsed.rows.length],
		);
	});

	let batchesQueued = 0;
	for (let i = 0; i < parsed.rows.length; i += BATCH_SIZE) {
		const batch = parsed.rows.slice(i, i + BATCH_SIZE);
		await queue.send({
			importId,
			envelope,
			rows: batch,
		});
		batchesQueued++;
	}

	return {
		importId,
		totalRows: parsed.rows.length,
		batchesQueued,
		status: "queued" as const,
	};
}

async function recordRowResult(
	client: Client,
	orgId: string,
	importId: string,
	rowNumber: number,
	status: "done" | "failed",
	orderId: string | null,
	errorReason: string | null,
): Promise<boolean> {
	const res = await client.query(
		`INSERT INTO import_rows (org_id, import_id, row_number, status, order_id, error_reason)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 ON CONFLICT (org_id, import_id, row_number) DO NOTHING`,
		[orgId, importId, rowNumber, status, orderId, errorReason],
	);
	return (res.rowCount ?? 0) > 0;
}

async function refreshImportCounters(
	client: Client,
	orgId: string,
	importId: string,
): Promise<void> {
	await client.query(
		`UPDATE imports i
		 SET rows_done = (
		       SELECT COUNT(*)::int FROM import_rows r
		       WHERE r.org_id = i.org_id AND r.import_id = i.import_id AND r.status = 'done'
		     ),
		     rows_failed = (
		       SELECT COUNT(*)::int FROM import_rows r
		       WHERE r.org_id = i.org_id AND r.import_id = i.import_id AND r.status = 'failed'
		     ),
		     status = CASE
		       WHEN i.status = 'refused' THEN 'refused'
		       WHEN (
		         SELECT COUNT(*) FROM import_rows r
		         WHERE r.org_id = i.org_id AND r.import_id = i.import_id
		       ) >= i.total_rows THEN 'completed'
		       ELSE 'processing'
		     END,
		     updated_at = NOW()
		 WHERE i.org_id = $1 AND i.import_id = $2`,
		[orgId, importId],
	);
}

export async function processImportMessage(
	msg: ImportQueueMessage,
	authDb: D1Database,
	runDbForOrg: <T>(
		orgId: string,
		fn: (client: Client) => Promise<T>,
	) => Promise<T>,
): Promise<void> {
	const { importId, envelope, rows } = msg;

	// Re-check live membership & role in D1 before touching data.
	const liveMember = await resolveTenantContext(
		authDb,
		envelope.userId,
		envelope.orgId,
	);
	if (!liveMember) {
		await runDbForOrg(envelope.orgId, async (client) => {
			await client.query(
				`UPDATE imports
				 SET status = 'refused',
				     refused_reason = 'User is no longer a member of this company.',
				     updated_at = NOW()
				 WHERE org_id = $1 AND import_id = $2`,
				[envelope.orgId, importId],
			);
		});
		return;
	}

	await runDbForOrg(envelope.orgId, async (client) => {
		const imp = await client.query<{ status: string }>(
			`SELECT status FROM imports WHERE org_id = $1 AND import_id = $2`,
			[envelope.orgId, importId],
		);
		if (!imp.rows[0] || imp.rows[0].status === "refused") {
			return;
		}

		for (const row of rows) {
			const qty = Number(row.quantityRaw);
			if (!row.customerId || !row.productId) {
				await recordRowResult(
					client,
					envelope.orgId,
					importId,
					row.rowNumber,
					"failed",
					null,
					"Missing customer_id or product_id.",
				);
				continue;
			}
			if (!Number.isInteger(qty) || qty < 1 || qty > 10000) {
				await recordRowResult(
					client,
					envelope.orgId,
					importId,
					row.rowNumber,
					"failed",
					null,
					`Invalid quantity "${row.quantityRaw}". Must be a whole number 1–10000.`,
				);
				continue;
			}
			if (!/^\d{4}-\d{2}-\d{2}$/.test(row.orderDateRaw)) {
				await recordRowResult(
					client,
					envelope.orgId,
					importId,
					row.rowNumber,
					"failed",
					null,
					`Invalid order_date "${row.orderDateRaw}". Expected YYYY-MM-DD.`,
				);
				continue;
			}

			const custRes = await client.query<{ customer_id: string }>(
				`SELECT customer_id FROM customers WHERE org_id = $1 AND customer_id = $2`,
				[envelope.orgId, row.customerId],
			);
			if (!custRes.rows[0]) {
				await recordRowResult(
					client,
					envelope.orgId,
					importId,
					row.rowNumber,
					"failed",
					null,
					`Customer "${row.customerId}" was not found.`,
				);
				continue;
			}

			const prodRes = await client.query<{
				product_id: string;
				current_price: string;
			}>(
				`SELECT product_id, current_price::text FROM products WHERE org_id = $1 AND product_id = $2`,
				[envelope.orgId, row.productId],
			);
			const prod = prodRes.rows[0];
			if (!prod) {
				await recordRowResult(
					client,
					envelope.orgId,
					importId,
					row.rowNumber,
					"failed",
					null,
					`Product "${row.productId}" was not found.`,
				);
				continue;
			}

			// Deterministic order_id per (importId, rowNumber) ensures retries never duplicate orders.
			const orderId = `IMP-${importId.slice(0, 8).toUpperCase()}-${row.rowNumber}`;
			await client.query(
				`INSERT INTO orders (org_id, order_id, customer_id, order_date, status)
				 VALUES ($1, $2, $3, $4::date, 'completed')
				 ON CONFLICT (org_id, order_id) DO NOTHING`,
				[envelope.orgId, orderId, row.customerId, row.orderDateRaw],
			);
			await client.query(
				`INSERT INTO order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
				 VALUES ($1, $2, 1, $3, $4, $5)
				 ON CONFLICT (org_id, order_id, line_no) DO NOTHING`,
				[
					envelope.orgId,
					orderId,
					prod.product_id,
					qty,
					Number(prod.current_price),
				],
			);

			await recordRowResult(
				client,
				envelope.orgId,
				importId,
				row.rowNumber,
				"done",
				orderId,
				null,
			);
		}

		await refreshImportCounters(client, envelope.orgId, importId);
	});
}

export async function processImportDlqMessage(
	msg: ImportQueueMessage,
	runDbForOrg: <T>(
		orgId: string,
		fn: (client: Client) => Promise<T>,
	) => Promise<T>,
): Promise<void> {
	const { importId, envelope, rows } = msg;
	await runDbForOrg(envelope.orgId, async (client) => {
		for (const row of rows) {
			await recordRowResult(
				client,
				envelope.orgId,
				importId,
				row.rowNumber,
				"failed",
				null,
				"Message exhausted queue retries and was moved to DLQ.",
			);
		}
		await refreshImportCounters(client, envelope.orgId, importId);
	});
}

export async function getImportStatus(
	ctx: TenantContext,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	importId: string,
) {
	return runDb(async (client) => {
		const impRes = await client.query<{
			import_id: string;
			status: string;
			total_rows: number;
			rows_done: number;
			rows_failed: number;
			refused_reason: string | null;
		}>(
			`SELECT import_id, status, total_rows, rows_done, rows_failed, refused_reason
			 FROM imports
			 WHERE org_id = $1 AND import_id = $2`,
			[ctx.orgId, importId],
		);
		const imp = impRes.rows[0];
		if (!imp) {
			return { notFound: `Import "${importId}" was not found.` };
		}

		const failRes = await client.query<{
			row_number: number;
			error_reason: string | null;
		}>(
			`SELECT row_number, error_reason
			 FROM import_rows
			 WHERE org_id = $1 AND import_id = $2 AND status = 'failed'
			 ORDER BY row_number ASC
			 LIMIT 20`,
			[ctx.orgId, importId],
		);

		return {
			importId: imp.import_id,
			status: imp.status,
			finished: imp.status === "completed" || imp.status === "refused",
			totalRows: imp.total_rows,
			rowsDone: imp.rows_done,
			rowsFailed: imp.rows_failed,
			refusedReason: imp.refused_reason,
			failures: failRes.rows.map((f) => ({
				rowNumber: f.row_number,
				reason: f.error_reason,
			})),
		};
	});
}

