import { App } from "@modelcontextprotocol/ext-apps";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

interface InventoryDashboardData {
	totalSkus: number;
	lowStockCount: number;
	items: Array<{
		sku: string;
		name: string;
		onHand: number;
		reorderLevel: number;
		unitCost: number;
		lowStock: boolean;
	}>;
}

function InventoryDashboardWidget() {
	const [data, setData] = useState<InventoryDashboardData | null>(null);

	useEffect(() => {
		const app = new App({ name: "stockroom-inventory-dashboard", version: "1.0.0" });
		app.ontoolresult = (result) => {
			const payload = result.structuredContent as unknown as InventoryDashboardData | undefined;
			if (payload && Array.isArray(payload.items)) {
				setData(payload);
			}
		};
		app.connect().catch(() => {});
	}, []);

	if (!data) {
		return (
			<div style={{ fontFamily: "system-ui, sans-serif", padding: 16, color: "#475569" }}>
				Loading Stockroom Inventory...
			</div>
		);
	}

	return (
		<div style={{ fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 640 }}>
			<h3 style={{ margin: "0 0 12px" }}>Stockroom Inventory Overview</h3>
			<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
				<div style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 12 }}>
					<div style={{ fontSize: 12, color: "#64748b" }}>Total SKUs</div>
					<div style={{ fontSize: 22, fontWeight: 700 }}>{data.totalSkus}</div>
				</div>
				<div style={{ border: "1px solid #fecaca", background: "#fef2f2", borderRadius: 10, padding: 12 }}>
					<div style={{ fontSize: 12, color: "#b91c1c" }}>Low Stock Alerts</div>
					<div style={{ fontSize: 22, fontWeight: 700, color: "#b91c1c" }}>{data.lowStockCount}</div>
				</div>
			</div>
			{data.items.length === 0 ? (
				<p style={{ fontSize: 13, color: "#64748b" }}>No inventory items recorded yet.</p>
			) : (
				<table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
					<thead>
						<tr style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0" }}>
							<th style={{ padding: 6 }}>SKU</th>
							<th style={{ padding: 6 }}>Name</th>
							<th style={{ padding: 6 }}>On Hand</th>
							<th style={{ padding: 6 }}>Status</th>
						</tr>
					</thead>
					<tbody>
						{data.items.map((item) => (
							<tr key={item.sku} style={{ borderBottom: "1px solid #f1f5f9" }}>
								<td style={{ padding: 6 }}><code>{item.sku}</code></td>
								<td style={{ padding: 6 }}>{item.name}</td>
								<td style={{ padding: 6 }}>{item.onHand} / {item.reorderLevel}</td>
								<td style={{ padding: 6, color: item.lowStock ? "#b91c1c" : "#15803d", fontWeight: 600 }}>
									{item.lowStock ? "LOW" : "OK"}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</div>
	);
}

const rootEl = document.getElementById("root");
if (rootEl) {
	createRoot(rootEl).render(
		<React.StrictMode>
			<InventoryDashboardWidget />
		</React.StrictMode>,
	);
}

