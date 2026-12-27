import type { Client } from "pg";
import { z } from "zod";
import { wrapUntrustedData } from "./security.ts";
import type { TenantContext } from "./tenant.ts";

export const StockMovementInputSchema = z.object({
	sku: z.string().trim().min(1).max(64),
	delta: z.number().int().min(-10000).max(10000).refine((n) => n !== 0, {
		message: "delta must be non-zero",
	}),
	reason: z.string().trim().min(1).max(200),
});

export const CreatePurchaseOrderInputSchema = z.object({
	supplierId: z.string().trim().min(1).max(64),
	sku: z.string().trim().min(1).max(64),
	quantity: z.number().int().min(1).max(10000),
});

export const PurchaseOrderIdInputSchema = z.object({
	poId: z.string().trim().min(1).max(64),
});

export interface InventoryItemRow {
	sku: string;
	name: string;
	supplierId: string;
	onHand: number;
	reorderLevel: number;
	unitCost: number;
	lowStock: boolean;
}

export async function listStock(
	ctx: TenantContext,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	onlyLowStock = false,
): Promise<{ items: InventoryItemRow[]; lowStockCount: number }> {
	return runDb(async (client) => {
		const res = await client.query<{
			sku: string;
			name: string;
			supplier_id: string;
			on_hand: number;
			reorder_level: number;
			unit_cost: string;
		}>(
			`SELECT sku, name, supplier_id, on_hand, reorder_level, unit_cost::text
			 FROM inventory_items
			 WHERE org_id = $1
			 ORDER BY sku ASC`,
			[ctx.orgId],
		);
		const all: InventoryItemRow[] = res.rows.map((r) => {
			const onHand = Number(r.on_hand);
			const reorderLevel = Number(r.reorder_level);
			return {
				sku: r.sku,
				name: r.name,
				supplierId: r.supplier_id,
				onHand,
				reorderLevel,
				unitCost: Number(r.unit_cost),
				lowStock: onHand <= reorderLevel,
			};
		});
		const lowStockCount = all.filter((i) => i.lowStock).length;
		return {
			items: onlyLowStock ? all.filter((i) => i.lowStock) : all,
			lowStockCount,
		};
	});
}

export async function recordStockMovement(
	ctx: TenantContext,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	input: z.infer<typeof StockMovementInputSchema>,
): Promise<
	| { error: string }
	| { movementId: string; sku: string; onHand: number; lowStockAlert: boolean }
> {
	return runDb(async (client) => {
		const itemRes = await client.query<{
			on_hand: number;
			reorder_level: number;
		}>(
			`SELECT on_hand, reorder_level FROM inventory_items WHERE org_id = $1 AND sku = $2`,
			[ctx.orgId, input.sku],
		);
		const item = itemRes.rows[0];
		if (!item) {
			return { error: `SKU "${input.sku}" was not found for your company.` };
		}
		const newOnHand = Number(item.on_hand) + input.delta;
		if (newOnHand < 0) {
			return {
				error: `Insufficient stock for "${input.sku}". On hand: ${item.on_hand}, requested delta: ${input.delta}.`,
			};
		}

		const movementId = `MOV-${crypto.randomUUID().slice(0, 8)}`;
		const safeReason = wrapUntrustedData("movement_reason", input.reason);
		await client.query(
			`UPDATE inventory_items SET on_hand = $3 WHERE org_id = $1 AND sku = $2`,
			[ctx.orgId, input.sku, newOnHand],
		);
		await client.query(
			`INSERT INTO stock_movements (org_id, movement_id, sku, delta, reason, created_by)
			 VALUES ($1, $2, $3, $4, $5, $6)`,
			[ctx.orgId, movementId, input.sku, input.delta, safeReason, ctx.userId],
		);
		return {
			movementId,
			sku: input.sku,
			onHand: newOnHand,
			lowStockAlert: newOnHand <= Number(item.reorder_level),
		};
	});
}

export async function createPurchaseOrder(
	ctx: TenantContext,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	input: z.infer<typeof CreatePurchaseOrderInputSchema>,
): Promise<
	| { error: string }
	| { poId: string; supplierId: string; sku: string; quantity: number; totalCost: number; status: "draft" }
> {
	return runDb(async (client) => {
		const itemRes = await client.query<{ unit_cost: string; supplier_id: string }>(
			`SELECT unit_cost::text, supplier_id FROM inventory_items WHERE org_id = $1 AND sku = $2`,
			[ctx.orgId, input.sku],
		);
		const item = itemRes.rows[0];
		if (!item) {
			return { error: `SKU "${input.sku}" was not found.` };
		}
		const poId = `PO-${crypto.randomUUID().slice(0, 8)}`;
		const unitCost = Number(item.unit_cost);
		const totalCost = Math.round(unitCost * input.quantity * 100) / 100;
		await client.query(
			`INSERT INTO purchase_orders (org_id, po_id, supplier_id, sku, quantity, unit_cost, status, created_by)
			 VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7)`,
			[ctx.orgId, poId, input.supplierId, input.sku, input.quantity, unitCost, ctx.userId],
		);
		return {
			poId,
			supplierId: input.supplierId,
			sku: input.sku,
			quantity: input.quantity,
			totalCost,
			status: "draft",
		};
	});
}

export async function approvePurchaseOrder(
	ctx: TenantContext,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	poId: string,
): Promise<
	| { forbidden: string }
	| { notFound: string }
	| { poId: string; status: "approved"; approvedBy: string }
> {
	if (ctx.role !== "admin") {
		return { forbidden: "Only company admins (managers) can approve purchase orders." };
	}
	return runDb(async (client) => {
		const res = await client.query<{ po_id: string }>(
			`UPDATE purchase_orders
			 SET status = 'approved', approved_by = $3
			 WHERE org_id = $1 AND po_id = $2 AND status = 'draft'
			 RETURNING po_id`,
			[ctx.orgId, poId, ctx.userId],
		);
		if (!res.rows[0]) {
			return { notFound: `Draft purchase order "${poId}" was not found.` };
		}
		return { poId, status: "approved", approvedBy: ctx.userId };
	});
}

