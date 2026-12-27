import {
	useApp,
	useDocumentTheme,
	useHostStyleVariables,
} from "@modelcontextprotocol/ext-apps/react";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";

interface OrderRow {
	order_id: string;
	order_date: string;
	status: string;
	customer_name: string;
	line_count: number;
	total: number;
}

function OrdersTableApp() {
	const [orders, setOrders] = useState<OrderRow[]>([]);
	const [loading, setLoading] = useState(true);
	const theme = useDocumentTheme();

	const { app, error } = useApp({
		appInfo: { name: "stockroom-orders-table", version: "0.9.0" },
		capabilities: {},
		onAppCreated: (createdApp) => {
			createdApp.ontoolresult = (result) => {
				const sc = result.structuredContent as
					| { orders?: OrderRow[] }
					| undefined;
				if (sc?.orders) {
					setOrders(sc.orders);
				}
				setLoading(false);
			};
		},
	});

	useHostStyleVariables(app, app?.getHostContext());

	const isDark = theme === "dark";
	const border = isDark ? "#334155" : "#e2e8f0";
	const muted = isDark ? "#94a3b8" : "#64748b";
	const badgeBg = isDark ? "#1e293b" : "#f1f5f9";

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
			<div
				style={{
					display: "flex",
					justifyContent: "space-between",
					alignItems: "center",
					marginBottom: 10,
				}}
			>
				<h2 style={{ margin: 0, fontSize: 16 }}>Recent Sales Orders</h2>
				<span style={{ fontSize: 12, color: muted }}>
					{loading ? "Loading..." : `${orders.length} orders`}
				</span>
			</div>

			{orders.length === 0 && !loading ? (
				<p style={{ color: muted, fontSize: 13 }}>No matching orders found.</p>
			) : (
				<div style={{ overflowX: "auto" }}>
					<table
						style={{
							width: "100%",
							borderCollapse: "collapse",
							fontSize: 13,
						}}
					>
						<thead>
							<tr style={{ borderBottom: `1px solid ${border}`, textAlign: "left" }}>
								<th style={{ padding: "8px 6px" }}>Order</th>
								<th style={{ padding: "8px 6px" }}>Date</th>
								<th style={{ padding: "8px 6px" }}>Customer</th>
								<th style={{ padding: "8px 6px" }}>Items</th>
								<th style={{ padding: "8px 6px", textAlign: "right" }}>Total</th>
								<th style={{ padding: "8px 6px" }}>Status</th>
							</tr>
						</thead>
						<tbody>
							{orders.map((o) => (
								<tr key={o.order_id} style={{ borderBottom: `1px solid ${border}` }}>
									<td style={{ padding: "8px 6px", fontWeight: 600 }}>{o.order_id}</td>
									<td style={{ padding: "8px 6px", color: muted }}>{o.order_date}</td>
									<td style={{ padding: "8px 6px" }}>{o.customer_name}</td>
									<td style={{ padding: "8px 6px" }}>{o.line_count}</td>
									<td style={{ padding: "8px 6px", textAlign: "right", fontWeight: 600 }}>
										${o.total.toFixed(2)}
									</td>
									<td style={{ padding: "8px 6px" }}>
										<span
											style={{
												background: badgeBg,
												padding: "2px 8px",
												borderRadius: 999,
												fontSize: 11,
											}}
										>
											{o.status}
										</span>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</div>
	);
}

createRoot(document.getElementById("root")!).render(<OrdersTableApp />);

