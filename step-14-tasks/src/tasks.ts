import type { Client } from "pg";
import { z } from "zod";
import {
	type TenantContext,
	createTenantEnvelope,
	resolveTenantContext,
} from "./tenant.ts";
import type { SalesReportSummary, WorkflowBindingLike } from "./workflows.ts";

export type McpTaskStatus =
	| "working"
	| "input_required"
	| "completed"
	| "failed"
	| "cancelled";

export const GenerateSalesReportTaskInputSchema = z.object({
	year: z
		.number()
		.int()
		.min(2020)
		.max(2100)
		.describe("Starting calendar year (UTC) for the sales report."),
	spanMonths: z
		.number()
		.int()
		.min(1)
		.max(36)
		.default(12)
		.describe(
			"Number of months to cover (default 12). Ranges over 12 months move the task to input_required for confirmation.",
		),
});

export const TaskIdInputSchema = z.object({
	taskId: z
		.string()
		.trim()
		.min(1)
		.describe("The task handle returned by generate_sales_report."),
});

export const TaskUpdateInputSchema = z.object({
	taskId: z
		.string()
		.trim()
		.min(1)
		.describe("The task handle currently in input_required status."),
	confirm: z
		.boolean()
		.describe(
			"Set true to confirm and proceed with the large report, or false to cancel the task.",
		),
});

export interface TaskRecord {
	taskId: string;
	year: number;
	spanMonths: number;
	status: McpTaskStatus;
	progressLabel: string;
	inputRequiredMessage: string | null;
	summary: SalesReportSummary | null;
	approvedBy: string | null;
	reason: string | null;
}

export interface TerminableWorkflowBindingLike extends WorkflowBindingLike {
	get(id: string): Promise<{
		status(): Promise<{ status: string; error?: { message: string } }>;
		sendEvent(options: {
			type: string;
			payload: { approvedByUserId: string; approvedAt: string };
		}): Promise<void>;
		terminate?: () => Promise<void>;
	}>;
}

export function mapDbStatusToTaskStatus(dbStatus: string): McpTaskStatus {
	switch (dbStatus) {
		case "published":
			return "completed";
		case "awaiting_approval":
		case "input_required":
			return "input_required";
		case "cancelled":
		case "refused":
			return "cancelled";
		case "failed":
			return "failed";
		default:
			return "working";
	}
}

export async function createReportTask(
	ctx: TenantContext,
	workflow: TerminableWorkflowBindingLike,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	input: { year: number; spanMonths: number },
): Promise<TaskRecord> {
	const taskId = crypto.randomUUID();
	const envelope = createTenantEnvelope(ctx);
	const needsConfirmation = input.spanMonths > 12;
	const initialDbStatus = needsConfirmation ? "input_required" : "running";
	const initialStep = needsConfirmation ? "confirm-large-range" : "queued";

	await runDb(async (client) => {
		await client.query(
			`INSERT INTO sales_reports
			 (org_id, report_id, workflow_instance_id, user_id, report_year, span_months, status, current_step)
			 VALUES ($1, $2, $2, $3, $4, $5, $6, $7)`,
			[
				ctx.orgId,
				taskId,
				ctx.userId,
				input.year,
				input.spanMonths,
				initialDbStatus,
				initialStep,
			],
		);
	});

	if (!needsConfirmation) {
		await workflow.create({
			id: taskId,
			params: { reportId: taskId, year: input.year, envelope },
		});
	}

	return {
		taskId,
		year: input.year,
		spanMonths: input.spanMonths,
		status: needsConfirmation ? "input_required" : "working",
		progressLabel: needsConfirmation
			? `Confirmation needed for ${input.spanMonths}-month report`
			: "Queued durable sales report workflow",
		inputRequiredMessage: needsConfirmation
			? `This report covers ${input.spanMonths} months starting in ${input.year} (more than 1 year of orders). Confirm with tasks_update(confirm: true) to run it, or confirm: false to cancel.`
			: null,
		summary: null,
		approvedBy: null,
		reason: null,
	};
}

export async function getTask(
	ctx: TenantContext,
	workflow: TerminableWorkflowBindingLike | undefined,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	taskId: string,
): Promise<{ notFound: string } | TaskRecord> {
	const row = await runDb(async (client) => {
		const res = await client.query<{
			report_id: string;
			workflow_instance_id: string;
			report_year: number;
			span_months: number;
			status: string;
			current_step: string;
			summary_json: SalesReportSummary | null;
			approved_by: string | null;
			refused_reason: string | null;
			error_message: string | null;
		}>(
			`SELECT report_id, workflow_instance_id, report_year, span_months, status, current_step,
			        summary_json, approved_by, refused_reason, error_message
			 FROM sales_reports
			 WHERE org_id = $1 AND report_id = $2`,
			[ctx.orgId, taskId],
		);
		return res.rows[0] ?? null;
	});

	// Return the exact same answer for another company's ID as for a missing ID.
	if (!row) {
		return { notFound: `Task "${taskId}" was not found.` };
	}

	let errorMessage = row.error_message;
	if (workflow && row.status === "running") {
		try {
			const inst = await workflow.get(row.workflow_instance_id);
			const st = await inst.status();
			if (st.error?.message) {
				errorMessage = st.error.message;
			}
		} catch {
			// Ignore lookup failure; DB state stays authoritative.
		}
	}

	const status = mapDbStatusToTaskStatus(row.status);
	const inputRequiredMessage =
		row.status === "input_required"
			? `This report covers ${row.span_months} months starting in ${row.report_year} (more than 1 year of orders). Confirm with tasks_update(confirm: true) to run it, or confirm: false to cancel.`
			: row.status === "awaiting_approval"
				? "Draft report is ready and awaiting admin approval via approve_report."
				: null;

	return {
		taskId: row.report_id,
		year: row.report_year,
		spanMonths: row.span_months,
		status,
		progressLabel: row.current_step,
		inputRequiredMessage,
		summary: row.summary_json,
		approvedBy: row.approved_by,
		reason: row.refused_reason ?? errorMessage,
	};
}

export async function updateTask(
	ctx: TenantContext,
	workflow: TerminableWorkflowBindingLike,
	authDb: D1Database,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	taskId: string,
	confirm: boolean,
): Promise<{ notFound: string } | { forbidden: string } | TaskRecord> {
	const row = await runDb(async (client) => {
		const res = await client.query<{
			report_id: string;
			workflow_instance_id: string;
			user_id: string;
			report_year: number;
			span_months: number;
			status: string;
		}>(
			`SELECT report_id, workflow_instance_id, user_id, report_year, span_months, status
			 FROM sales_reports
			 WHERE org_id = $1 AND report_id = $2`,
			[ctx.orgId, taskId],
		);
		return res.rows[0] ?? null;
	});

	if (!row) {
		return { notFound: `Task "${taskId}" was not found.` };
	}

	// Only the same company and user who started the task can answer input_required.
	if (row.user_id !== ctx.userId) {
		return {
			forbidden: "Only the user who started this task can respond to it.",
		};
	}

	// Re-check live membership in D1 when the answer arrives.
	const liveMember = await resolveTenantContext(authDb, ctx.userId, ctx.orgId);
	if (!liveMember) {
		await runDb(async (client) => {
			await client.query(
				`UPDATE sales_reports
				 SET status = 'cancelled',
				     current_step = 'cancelled',
				     refused_reason = 'User is no longer a member of this company.',
				     updated_at = NOW()
				 WHERE org_id = $1 AND report_id = $2`,
				[ctx.orgId, taskId],
			);
		});
		return {
			taskId,
			year: row.report_year,
			spanMonths: row.span_months,
			status: "cancelled",
			progressLabel: "cancelled",
			inputRequiredMessage: null,
			summary: null,
			approvedBy: null,
			reason: "User is no longer a member of this company.",
		};
	}

	if (!confirm) {
		await runDb(async (client) => {
			await client.query(
				`UPDATE sales_reports
				 SET status = 'cancelled',
				     current_step = 'cancelled',
				     refused_reason = 'Cancelled by user at confirmation step.',
				     updated_at = NOW()
				 WHERE org_id = $1 AND report_id = $2`,
				[ctx.orgId, taskId],
			);
		});
		return {
			taskId,
			year: row.report_year,
			spanMonths: row.span_months,
			status: "cancelled",
			progressLabel: "cancelled",
			inputRequiredMessage: null,
			summary: null,
			approvedBy: null,
			reason: "Cancelled by user at confirmation step.",
		};
	}

	const envelope = createTenantEnvelope(ctx);
	await runDb(async (client) => {
		await client.query(
			`UPDATE sales_reports
			 SET status = 'running',
			     current_step = 'queued',
			     updated_at = NOW()
			 WHERE org_id = $1 AND report_id = $2`,
			[ctx.orgId, taskId],
		);
	});
	await workflow.create({
		id: taskId,
		params: { reportId: taskId, year: row.report_year, envelope },
	});

	return {
		taskId,
		year: row.report_year,
		spanMonths: row.span_months,
		status: "working",
		progressLabel: "queued",
		inputRequiredMessage: null,
		summary: null,
		approvedBy: null,
		reason: null,
	};
}

export async function cancelTask(
	ctx: TenantContext,
	workflow: TerminableWorkflowBindingLike,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	taskId: string,
): Promise<{ notFound: string } | { taskId: string; status: "cancelled" }> {
	const row = await runDb(async (client) => {
		const res = await client.query<{
			workflow_instance_id: string;
			status: string;
		}>(
			`SELECT workflow_instance_id, status
			 FROM sales_reports
			 WHERE org_id = $1 AND report_id = $2`,
			[ctx.orgId, taskId],
		);
		return res.rows[0] ?? null;
	});

	if (!row) {
		return { notFound: `Task "${taskId}" was not found.` };
	}

	try {
		const inst = await workflow.get(row.workflow_instance_id);
		if (inst.terminate) {
			await inst.terminate();
		}
	} catch {
		// Instance may already be finished or not yet created (e.g. input_required).
	}

	await runDb(async (client) => {
		await client.query(
			`UPDATE sales_reports
			 SET status = 'cancelled',
			     current_step = 'cancelled',
			     refused_reason = 'Cancelled by caller.',
			     updated_at = NOW()
			 WHERE org_id = $1 AND report_id = $2`,
			[ctx.orgId, taskId],
		);
	});

	return { taskId, status: "cancelled" };
}

