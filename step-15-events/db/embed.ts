import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import {
	EMBEDDING_DIMENSIONS,
	embedTexts,
	formatVectorLiteral,
	splitDocumentIntoPassages,
} from "../src/embeddings.ts";
import { SAMPLE_POLICIES } from "../src/policies.ts";

function loadVar(name: string): string | undefined {
	if (process.env[name]) {
		return process.env[name];
	}
	for (const file of [".dev.vars", ".dev.vars.ai"]) {
		const p = join(process.cwd(), file);
		if (existsSync(p)) {
			for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
				const m = new RegExp(`^${name}=(.+)$`).exec(line.trim());
				if (m?.[1]) return m[1].trim();
			}
		}
	}
	return undefined;
}

async function embedViaWorkersAiRest(texts: string[]): Promise<number[][]> {
	const token = loadVar("WORKERS_AI_API_TOKEN");
	const accountId = loadVar("CLOUDFLARE_ACCOUNT_ID");
	if (!token || !accountId) {
		console.log(
			"WORKERS_AI_API_TOKEN or CLOUDFLARE_ACCOUNT_ID not set; using deterministic test embedder.",
		);
		return embedTexts(texts, { useTestEmbedder: true });
	}

	const res = await fetch(
		`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/baai/bge-m3`,
		{
			method: "POST",
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({ text: texts }),
		},
	);
	if (!res.ok) {
		throw new Error(`Workers AI REST call failed (${res.status})`);
	}
	const body = (await res.json()) as {
		result?: { data?: number[][] };
	};
	const vectors = body.result?.data ?? [];
	for (const v of vectors) {
		if (v.length !== EMBEDDING_DIMENSIONS) {
			throw new Error(`Expected ${EMBEDDING_DIMENSIONS} dims, got ${v.length}`);
		}
	}
	return vectors;
}

const PRODUCT_DESCRIPTIONS: Record<string, string> = {
	"PROD-BASMATI-RICE-5KG":
		"Long-grain aged Basmati rice 5kg bag for wholesale restaurants and retail.",
	"PROD-COOKING-OIL-5L":
		"Refined vegetable cooking oil 5L jerrycan for commercial kitchens.",
	"PROD-WHEAT-FLOUR-10KG":
		"Fine whole wheat chakki flour 10kg sack for bakeries and grocers.",
	"PROD-GREEN-TEA-BOX":
		"Premium loose-leaf green tea box, 100 sachets for offices and cafes.",
	"PROD-BLACK-TEA-BOX":
		"Strong Kenyan-blend black tea box for daily retail shelves.",
	"PROD-RED-LENTILS-5KG":
		"Cleaned split red masoor lentils 5kg pack for grocery distributors.",
	"PROD-SPICE-MIX-PACK":
		"Aromatic biryani and curry spice mix bulk pack for foodservice.",
};

async function main() {
	const dbUrl = loadVar("DATABASE_URL");
	if (!dbUrl) {
		throw new Error("DATABASE_URL is not set");
	}
	const extraOrgId = process.argv[2];
	const orgIds = extraOrgId
		? ["demo-org", "karachi-retail", extraOrgId]
		: ["demo-org", "karachi-retail"];

	const client = new Client({ connectionString: dbUrl });
	client.on("error", (err) => console.error("Postgres error:", err.message));
	await client.connect();

	try {
		for (const orgId of orgIds) {
			const docs = SAMPLE_POLICIES[orgId] ?? SAMPLE_POLICIES["demo-org"]!;
			await client.query("BEGIN");
			await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);

			for (const doc of docs) {
				const passages = splitDocumentIntoPassages(doc.content);
				const vectors = await embedViaWorkersAiRest(
					passages.map((p) => p.content),
				);

				await client.query(
					`INSERT INTO policy_documents (org_id, document_id, title, updated_at)
					 VALUES ($1, $2, $3, NOW())
					 ON CONFLICT (org_id, document_id) DO UPDATE SET title = EXCLUDED.title, updated_at = NOW()`,
					[orgId, doc.documentId, doc.title],
				);
				await client.query(
					`DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2`,
					[orgId, doc.documentId],
				);
				for (let i = 0; i < passages.length; i++) {
					await client.query(
						`INSERT INTO policy_passages (org_id, document_id, line, content, embedding)
						 VALUES ($1, $2, $3, $4, $5::vector)`,
						[
							orgId,
							doc.documentId,
							passages[i]!.line,
							passages[i]!.content,
							formatVectorLiteral(vectors[i]!),
						],
					);
				}
			}

			// Embed product descriptions for this org
			const prodRes = await client.query<{ product_id: string; name: string }>(
				"SELECT product_id, name FROM products WHERE org_id = $1",
				[orgId],
			);
			if (prodRes.rows.length > 0) {
				const descs = prodRes.rows.map(
					(p) => PRODUCT_DESCRIPTIONS[p.product_id] ?? p.name,
				);
				const prodVecs = await embedViaWorkersAiRest(descs);
				for (let i = 0; i < prodRes.rows.length; i++) {
					await client.query(
						`UPDATE products
						 SET description = $3, description_embedding = $4::vector
						 WHERE org_id = $1 AND product_id = $2`,
						[
							orgId,
							prodRes.rows[i]!.product_id,
							descs[i],
							formatVectorLiteral(prodVecs[i]!),
						],
					);
				}
			}

			await client.query("COMMIT");
			console.log(`Embedded policies and products for org_id="${orgId}"`);
		}
	} catch (err) {
		await client.query("ROLLBACK");
		throw err;
	} finally {
		await client.end();
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});

