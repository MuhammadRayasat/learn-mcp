import { App } from "@modelcontextprotocol/ext-apps";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

interface DashboardData {
	companyOrgId: string;
	totalRevenue: number;
	orderCount: number;
	recentOrders: Array<{
		orderId: string;
		customerName: string;
		orderDate: string;
		total: number;
	}>;
	topProducts: Array<{
		name: string;
		revenue: number;
	}>;
	recentEvents: Array<{
		eventType: string;
		eventId: string;
		status: string;
	}>;
}

function SalesDashboardWidget() {
	const [data, setData] = useState<DashboardData | null>(null);

	useEffect(() => {
		const app = new App({ name: "stockroom-sales-dashboard", version: "1.0.0" });
		app.ontoolresult = (result) => {
			const payload = result.structuredContent as unknown as DashboardData | undefined;
			if (payload && typeof payload.orderCount === "number") {
				setData(payload);
			}
		};
		app.connect().catch(() => {});
	}, []);

	if (!data) {
		return (
			<div style={{ fontFamily: "system-ui, sans-serif", padding: 16, color: "#475569" }}>
				Loading Stockroom dashboard...
			</div>
		);
	}

	const maxRev = Math.max(1, ...data.topProducts.map((p) => p.revenue));

	return (
		<div style={{ fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 640 }}>
			<h3 style={{ margin: "0 0 12px" }}>Stockroom Sales Overview</h3>
			<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
				<div style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 12 }}>
					<div style={{ fontSize: 12, color: "#64748b" }}>Total Revenue</div>
					<div style={{ fontSize: 22, fontWeight: 700 }}>${data.totalRevenue.toFixed(2)}</div>
				</div>
				<div style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 12 }}>
					<div style={{ fontSize: 12, color: "#64748b" }}>Recent Orders</div>
					<div style={{ fontSize: 22, fontWeight: 700 }}>{data.orderCount}</div>
				</div>
			</div>

			{data.topProducts.length > 0 && (
				<div style={{ marginBottom: 16 }}>
					<strong style={{ fontSize: 13 }}>Top Products</strong>
					<div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
						{data.topProducts.map((p) => (
							<div key={p.name} style={{ fontSize: 12 }}>
								<div style={{ display: "flex", justifyContent: "space-between" }}>
									<span>{p.name}</span>
									<span>${p.revenue.toFixed(2)}</span>
								</div>
								<div style={{ background: "#e2e8f0", borderRadius: 4, height: 6, marginTop: 2 }}>
									<div
										style={{
											background: "#2563eb",
											borderRadius: 4,
											height: 6,
											width: `${Math.round((p.revenue / maxRev) * 100)}%`,
										}}
									/>
								</div>
							</div>
						))}
					</div>
				</div>
			)}

			<div style={{ fontSize: 12, color: "#475569" }}>
				<strong>Recent Events:</strong>{" "}
				{data.recentEvents.length === 0
					? "None yet"
					: data.recentEvents.map((e) => `${e.eventType} (${e.status})`).join(", ")}
			</div>
		</div>
	);
}

const rootEl = document.getElementById("root");
if (rootEl) {
	createRoot(rootEl).render(
		<React.StrictMode>
			<SalesDashboardWidget />
		</React.StrictMode>,
	);
}

