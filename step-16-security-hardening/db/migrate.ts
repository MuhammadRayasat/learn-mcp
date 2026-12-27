import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

function loadDatabaseUrl(): string {
	if (process.env.DATABASE_URL) {
		return process.env.DATABASE_URL;
	}
	const devVarsPath = join(process.cwd(), ".dev.vars");
	if (existsSync(devVarsPath)) {
		const lines = readFileSync(devVarsPath, "utf8").split(/\r?\n/);
		for (const line of lines) {
			const match = /^DATABASE_URL=(.+)$/.exec(line.trim());
			if (match?.[1]) {
				return match[1].trim();
			}
		}
	}
	throw new Error("DATABASE_URL is not set in environment or .dev.vars");
}

async function main() {
	const connectionString = loadDatabaseUrl();
	const client = new Client({
		connectionString,
		connectionTimeoutMillis: 15000,
	});
	client.on("error", (err) => {
		console.error("Postgres client error:", err.message);
	});

	console.log("Connecting to Neon...");
	await client.connect();
	console.log("Connected!");
	try {
		await client.query(`
			CREATE TABLE IF NOT EXISTS schema_migrations (
				filename TEXT PRIMARY KEY,
				applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
			)
		`);

		const migrationsDir = join(process.cwd(), "db", "migrations");
		const files = readdirSync(migrationsDir)
			.filter((f) => f.endsWith(".sql"))
			.sort();

		for (const file of files) {
			const already = await client.query(
				"SELECT 1 FROM schema_migrations WHERE filename = $1",
				[file],
			);
			if (already.rowCount && already.rowCount > 0) {
				console.log(`Skipping ${file} (already applied)`);
				continue;
			}

			const sql = readFileSync(join(migrationsDir, file), "utf8");
			await client.query("BEGIN");
			try {
				await client.query(sql);
				await client.query(
					"INSERT INTO schema_migrations (filename) VALUES ($1)",
					[file],
				);
				await client.query("COMMIT");
				console.log(`Applied ${file}`);
			} catch (err) {
				await client.query("ROLLBACK");
				throw err;
			}
		}
	} finally {
		await client.end();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});

