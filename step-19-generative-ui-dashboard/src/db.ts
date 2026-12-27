import { Client } from "pg";
import type { TenantContext } from "./tenant.ts";

export interface TenantConnections {
	shared: string;
	dedicated?: string;
}

export function selectConnectionString(
	ctx: Pick<TenantContext, "tier">,
	connections: TenantConnections,
): string {
	if (ctx.tier === "dedicated") {
		if (!connections.dedicated) {
			throw new Error("Dedicated tenant database connection is not configured.");
		}
		return connections.dedicated;
	}
	return connections.shared;
}

/**
 * Tenant router: picks the shared or dedicated database connection based on
 * `ctx.tier`, opens a transaction, sets `app.tenant_id` for this transaction
 * only, runs `fn`, and commits.
 */
export async function forTenant<T>(
	ctx: Pick<TenantContext, "orgId" | "tier">,
	connections: TenantConnections,
	fn: (client: Client) => Promise<T>,
): Promise<T> {
	const connectionString = selectConnectionString(ctx, connections);
	const client = new Client({ connectionString });
	client.on("error", (err) => {
		console.error("Postgres client error:", err.message);
	});
	await client.connect();
	try {
		await client.query("BEGIN");
		await client.query("SELECT set_config('app.tenant_id', $1, true)", [
			ctx.orgId,
		]);
		const result = await fn(client);
		await client.query("COMMIT");
		return result;
	} catch (err) {
		await client.query("ROLLBACK").catch(() => {});
		throw err;
	} finally {
		await client.end().catch((err) => {
			console.error("Postgres client close error:", err);
		});
	}
}
