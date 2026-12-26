import {
	useApp,
	useDocumentTheme,
	useHostStyleVariables,
} from "@modelcontextprotocol/ext-apps/react";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";

interface SummaryData {
	title?: string;
	rows?: Array<Record<string, unknown>>;
}

function SalesChartApp() {
	const [summary, setSummary] = useState<SummaryData>({});
	const theme = useDocumentTheme();

	const { app, error } = useApp({
		appInfo: { name: "stockroom-sales-chart", version: "0.9.0" },
		capabilities: {},
		onAppCreated: (createdApp) => {
			createdApp.ontoolresult = (result) => {
				const sc = result.structuredContent as SummaryData | undefined;
				if (sc) {
					setSummary(sc);
				}
			};
		},
	});

	useHostStyleVariables(app, app?.getHostContext());

	const isDark = theme === "dark";
	const muted = isDark ? "#94a3b8" : "#64748b";
	const track = isDark ? "#1e293b" : "#f1f5f9";
	const rows = summary.rows ?? [];

	const items = rows.map((r) => {
		const label = String(r.month ?? r.product ?? r.customer ?? "Item");
		const value = Number(r.revenue ?? r.total_spend ?? 0);
		return { label, value };
	});
	const maxVal = Math.max(1, ...items.map((i) => i.value));

	if (error) {
		return <div style={{ padding: 12, color: "#dc2626" }}>{error.message}</div>;
	}

	return (
		<div
			style={{
				fontFamily: "system-ui, sans-serif",
				padding: 14,
				color: isDark ? "#f8fafc" : "#0f172a",
			}}
		>
			<h2 style={{ margin: "0 0 12px", fontSize: 16 }}>
				{summary.title || "Sales Summary"}
			</h2>
			{items.length === 0 ? (
				<p style={{ color: muted, fontSize: 13 }}>No sales data to chart.</p>
			) : (
				<div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
					{items.map((item) => (
						<div key={item.label}>
							<div
								style={{
									display: "flex",
									justifyContent: "space-between",
									fontSize: 12,
									marginBottom: 4,
								}}
							>
								<span>{item.label}</span>
								<strong>${item.value.toFixed(2)}</strong>
							</div>
							<div
								style={{
									height: 10,
									background: track,
									borderRadius: 999,
									overflow: "hidden",
								}}
							>
								<div
									style={{
										width: `${Math.max(4, (item.value / maxVal) * 100)}%`,
										height: "100%",
										background: "#2563eb",
										borderRadius: 999,
									}}
								/>
							</div>
						</div>
					))}
				</div>
			)}
		</div>
	);
}

createRoot(document.getElementById("root")!).render(<SalesChartApp />);

