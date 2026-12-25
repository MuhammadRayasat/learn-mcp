import { Client } from "pg";

export async function withPgClient<T>(
	connectionString: string,
	fn: (client: Client) => Promise<T>,
): Promise<T> {
	const client = new Client({ connectionString });
	client.on("error", (err) => {
		console.error("Postgres client error:", err.message);
	});
	await client.connect();
	try {
		return await fn(client);
	} finally {
		await client.end().catch((err) => {
			console.error("Postgres client close error:", err);
		});
	}
}

