import { App } from "@modelcontextprotocol/ext-apps";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

interface TaskViewData {
	taskId: string;
	year: number;
	spanMonths: number;
	status: "working" | "input_required" | "completed" | "failed" | "cancelled";
	progressLabel: string;
	inputRequiredMessage: string | null;
	summary: {
		totalRevenue: number;
		orderCount: number;
		lineItemCount: number;
	} | null;
	reason: string | null;
}

const badgeColors: Record<TaskViewData["status"], string> = {
	working: "#2563eb",
	input_required: "#d97706",
	completed: "#16a34a",
	failed: "#dc2626",
	cancelled: "#64748b",
};

function TaskStatusWidget() {
	const [task, setTask] = useState<TaskViewData | null>(null);

	useEffect(() => {
		const app = new App({ name: "stockroom-task-status", version: "1.0.0" });
		app.ontoolresult = (result) => {
			const data = result.structuredContent as unknown as TaskViewData | undefined;
			if (data?.taskId) {
				setTask(data);
			}
		};
		app.connect().catch(() => {});
	}, []);

	if (!task) {
		return (
			<div style={{ fontFamily: "system-ui, sans-serif", padding: 16, color: "#475569" }}>
				Waiting for task status...
			</div>
		);
	}

	return (
		<div
			style={{
				fontFamily: "system-ui, sans-serif",
				border: "1px solid #e2e8f0",
				borderRadius: 12,
				padding: 16,
				maxWidth: 480,
			}}
		>
			<div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
				<strong>Sales Report Task ({task.year})</strong>
				<span
					style={{
						background: badgeColors[task.status],
						color: "#fff",
						borderRadius: 999,
						padding: "2px 10px",
						fontSize: 12,
						fontWeight: 600,
					}}
				>
					{task.status.replace("_", " ")}
				</span>
			</div>
			<p style={{ fontSize: 12, color: "#64748b", margin: "8px 0" }}>
				ID: <code>{task.taskId}</code> · Step: <strong>{task.progressLabel}</strong> ({task.spanMonths} mo)
			</p>
			{task.inputRequiredMessage && (
				<div
					style={{
						background: "#fffbeb",
						border: "1px solid #fcd34d",
						borderRadius: 8,
						padding: 10,
						fontSize: 13,
						marginTop: 8,
					}}
				>
					{task.inputRequiredMessage}
				</div>
			)}
			{task.summary && (
				<div style={{ marginTop: 12, fontSize: 13 }}>
					<div>Total Revenue: <strong>${task.summary.totalRevenue}</strong></div>
					<div>Orders: <strong>{task.summary.orderCount}</strong> ({task.summary.lineItemCount} items)</div>
				</div>
			)}
			{task.reason && (
				<p style={{ fontSize: 12, color: "#b91c1c", marginTop: 8 }}>{task.reason}</p>
			)}
		</div>
	);
}

const rootEl = document.getElementById("root");
if (rootEl) {
	createRoot(rootEl).render(
		<React.StrictMode>
			<TaskStatusWidget />
		</React.StrictMode>,
	);
}

