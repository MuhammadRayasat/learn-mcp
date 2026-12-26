import { Client } from "pg";

/**
 * Runs a callback inside a single transaction scoped to `orgId` via
 * `set_config('app.tenant_id', $1, true)` (transaction-local so pooled
 * Hyperdrive connections never leak tenant state across requests).
 */
export async function forTenant<T>(
	connectionString: string,
	orgId: string,
	fn: (client: Client) => Promise<T>,
): Promise<T> {
	const client = new Client({ connectionString });
	client.on("error", (err) => {
		console.error("Postgres client error:", err.message);
	});
	await client.connect();
	try {
		await client.query("BEGIN");
		await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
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
