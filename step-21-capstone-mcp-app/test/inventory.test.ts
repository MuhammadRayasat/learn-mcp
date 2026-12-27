import type { Client } from "pg";
import { describe, expect, it } from "vite-plus/test";
import {
	approvePurchaseOrder,
	createPurchaseOrder,
	listStock,
	recordStockMovement,
} from "../src/inventory.ts";
import type { TenantContext } from "../src/tenant.ts";

const manager: TenantContext = {
	userId: "u-mgr",
	orgId: "org-inv-1",
	role: "admin",
	tier: "shared",
};

const staff: TenantContext = {
	userId: "u-staff",
	orgId: "org-inv-1",
	role: "member",
	tier: "shared",
};

function makeFakeInventoryDb() {
	const items = new Map<
		string,
		{
			org_id: string;
			sku: string;
			name: string;
			supplier_id: string;
			on_hand: number;
			reorder_level: number;
			unit_cost: string;
		}
	>([
		[
			"org-inv-1:RICE-5KG",
			{
				org_id: "org-inv-1",
				sku: "RICE-5KG",
				name: "Basmati Rice 5kg",
				supplier_id: "SUP-1",
				on_hand: 15,
				reorder_level: 10,
				unit_cost: "12.50",
			},
		],
	]);
	const pos = new Map<string, { org_id: string; po_id: string; status: string }>();

	const client = {
		async query(sql: string, params: unknown[] = []) {
			const s = sql.replace(/\s+/g, " ").trim();
			if (s.startsWith("SELECT sku, name, supplier_id")) {
				const orgId = params[0] as string;
				return { rows: [...items.values()].filter((i) => i.org_id === orgId) };
			}
			if (s.startsWith("SELECT on_hand, reorder_level")) {
				const [orgId, sku] = params as [string, string];
				const it = items.get(`${orgId}:${sku}`);
				return { rows: it ? [it] : [] };
			}
			if (s.startsWith("UPDATE inventory_items SET on_hand")) {
				const [orgId, sku, next] = params as [string, string, number];
				const it = items.get(`${orgId}:${sku}`);
				if (it) it.on_hand = next;
				return { rows: [] };
			}
			if (s.startsWith("SELECT unit_cost::text, supplier_id")) {
				const [orgId, sku] = params as [string, string];
				const it = items.get(`${orgId}:${sku}`);
				return { rows: it ? [it] : [] };
			}
			if (s.startsWith("INSERT INTO purchase_orders")) {
				const [orgId, poId] = params as [string, string];
				pos.set(`${orgId}:${poId}`, { org_id: orgId, po_id: poId, status: "draft" });
				return { rows: [] };
			}
			if (s.startsWith("UPDATE purchase_orders SET status = 'approved'")) {
				const [orgId, poId] = params as [string, string];
				const po = pos.get(`${orgId}:${poId}`);
				if (po && po.status === "draft") {
					po.status = "approved";
					return { rows: [{ po_id: poId }] };
				}
				return { rows: [] };
			}
			return { rows: [] };
		},
	};
	return { client: client as unknown as Client };
}

describe("step-21 capstone Stockroom Inventory", () => {
	it("triggers lowStockAlert when stock drops to or below reorder level and blocks negative stock", async () => {
		const db = makeFakeInventoryDb();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);

		const neg = await recordStockMovement(staff, runDb, {
			sku: "RICE-5KG",
			delta: -20,
			reason: "Too large sale",
		});
		expect("error" in neg).toBe(true);

		const ok = await recordStockMovement(staff, runDb, {
			sku: "RICE-5KG",
			delta: -6,
			reason: "Sold to Karachi Foods",
		});
		expect("lowStockAlert" in ok && ok.lowStockAlert).toBe(true);

		const low = await listStock(staff, runDb, true);
		expect(low.lowStockCount).toBe(1);
	});

	it("allows staff to draft a PO but only admins (managers) to approve it", async () => {
		const db = makeFakeInventoryDb();
		const runDb = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);

		const po = await createPurchaseOrder(staff, runDb, {
			supplierId: "SUP-1",
			sku: "RICE-5KG",
			quantity: 20,
		});
		expect("poId" in po).toBe(true);
		if (!("poId" in po)) return;
		expect(po.totalCost).toBe(250);

		const denied = await approvePurchaseOrder(staff, runDb, po.poId);
		expect("forbidden" in denied).toBe(true);

		const approved = await approvePurchaseOrder(manager, runDb, po.poId);
		expect("status" in approved && approved.status === "approved").toBe(true);
	});
});

