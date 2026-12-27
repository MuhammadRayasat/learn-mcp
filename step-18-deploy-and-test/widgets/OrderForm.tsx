import {
	useApp,
	useDocumentTheme,
	useHostStyleVariables,
} from "@modelcontextprotocol/ext-apps/react";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";

interface FormSeed {
	customers?: Array<{ customer_id: string; name: string }>;
	products?: Array<{ product_id: string; name: string; current_price: number }>;
}

function OrderFormApp() {
	const [seed, setSeed] = useState<FormSeed>({});
	const [customerId, setCustomerId] = useState("CUST-1");
	const [productId, setProductId] = useState("PROD-BASMATI-RICE-5KG");
	const [quantity, setQuantity] = useState(1);
	const [status, setStatus] = useState<string>("");
	const [submitting, setSubmitting] = useState(false);
	const theme = useDocumentTheme();

	const { app, error } = useApp({
		appInfo: { name: "stockroom-order-form", version: "0.9.0" },
		capabilities: {},
		onAppCreated: (createdApp) => {
			createdApp.ontoolresult = (result) => {
				const sc = result.structuredContent as FormSeed | undefined;
				if (sc) {
					setSeed(sc);
					if (sc.customers?.[0]?.customer_id) {
						setCustomerId(sc.customers[0].customer_id);
					}
					if (sc.products?.[0]?.product_id) {
						setProductId(sc.products[0].product_id);
					}
				}
			};
		},
	});

	useHostStyleVariables(app, app?.getHostContext());

	const isDark = theme === "dark";
	const border = isDark ? "#334155" : "#cbd5e1";

	async function handleSubmit(e: React.FormEvent) {
		e.preventDefault();
		if (!app) return;
		setSubmitting(true);
		setStatus("");
		try {
			const res = await app.callServerTool({
				name: "create_order",
				arguments: {
					customerId,
					items: [{ productId, quantity: Number(quantity) }],
				},
			});
			const firstText = res.content?.find((c) => c.type === "text");
			const msg =
				firstText && "text" in firstText
					? firstText.text
					: "Order submitted.";
			setStatus(res.isError ? `Error: ${msg}` : msg);
		} catch (err) {
			setStatus(err instanceof Error ? err.message : "Failed to create order");
		} finally {
			setSubmitting(false);
		}
	}

	if (error) {
		return <div style={{ padding: 12, color: "#dc2626" }}>{error.message}</div>;
	}

	const inputStyle: React.CSSProperties = {
		width: "100%",
		boxSizing: "border-box",
		padding: "7px 8px",
		marginTop: 4,
		borderRadius: 6,
		border: `1px solid ${border}`,
		background: isDark ? "#0f172a" : "#ffffff",
		color: isDark ? "#f8fafc" : "#0f172a",
	};

	return (
		<div
			style={{
				fontFamily: "system-ui, sans-serif",
				padding: 14,
				color: isDark ? "#f8fafc" : "#0f172a",
			}}
		>
			<h2 style={{ margin: "0 0 10px", fontSize: 16 }}>Create Sales Order</h2>
			<form onSubmit={handleSubmit} style={{ display: "grid", gap: 10 }}>
				<label style={{ fontSize: 12, fontWeight: 600 }}>
					Customer
					{seed.customers && seed.customers.length > 0 ? (
						<select
							style={inputStyle}
							value={customerId}
							onChange={(e) => setCustomerId(e.target.value)}
						>
							{seed.customers.map((c) => (
								<option key={c.customer_id} value={c.customer_id}>
									{c.name} ({c.customer_id})
								</option>
							))}
						</select>
					) : (
						<input
							style={inputStyle}
							value={customerId}
							onChange={(e) => setCustomerId(e.target.value)}
						/>
					)}
				</label>

				<label style={{ fontSize: 12, fontWeight: 600 }}>
					Product
					{seed.products && seed.products.length > 0 ? (
						<select
							style={inputStyle}
							value={productId}
							onChange={(e) => setProductId(e.target.value)}
						>
							{seed.products.map((p) => (
								<option key={p.product_id} value={p.product_id}>
									{p.name} (${p.current_price.toFixed(2)})
								</option>
							))}
						</select>
					) : (
						<input
							style={inputStyle}
							value={productId}
							onChange={(e) => setProductId(e.target.value)}
						/>
					)}
				</label>

				<label style={{ fontSize: 12, fontWeight: 600 }}>
					Quantity
					<input
						type="number"
						min={1}
						max={10000}
						style={inputStyle}
						value={quantity}
						onChange={(e) => setQuantity(Number(e.target.value))}
					/>
				</label>

				<button
					type="submit"
					disabled={submitting || !app}
					style={{
						padding: "8px 12px",
						borderRadius: 6,
						border: 0,
						background: "#2563eb",
						color: "#fff",
						fontWeight: 600,
						cursor: "pointer",
					}}
				>
					{submitting ? "Creating..." : "Create Order"}
				</button>
			</form>
			{status && (
				<p style={{ marginTop: 10, fontSize: 13, fontWeight: 500 }}>{status}</p>
			)}
		</div>
	);
}

createRoot(document.getElementById("root")!).render(<OrderFormApp />);

