import type { Client } from "pg";
import { z } from "zod";
import { isAdmin } from "./company.ts";
import {
	type AiBindingLike,
	DEFAULT_SIMILARITY_THRESHOLD,
	embedTexts,
	formatVectorLiteral,
	splitDocumentIntoPassages,
} from "./embeddings.ts";
import type { TenantContext } from "./tenant.ts";

export const SearchPolicyInputSchema = z.object({
	question: z
		.string()
		.trim()
		.min(3)
		.max(500)
		.describe("The user's policy question in plain words."),
});

export const FindProductsInputSchema = z.object({
	query: z
		.string()
		.trim()
		.min(2)
		.max(300)
		.describe("Natural-language product description, e.g. 'cold storage'."),
});

export const AddPolicyDocumentInputSchema = z.object({
	documentId: z
		.string()
		.trim()
		.min(1)
		.max(80)
		.regex(/^[a-zA-Z0-9_-]+$/, "Use letters, numbers, hyphens, or underscores.")
		.describe("Unique document ID, e.g. 'discount-policy'."),
	title: z.string().trim().min(1).max(160).describe("Human-readable title."),
	content: z
		.string()
		.trim()
		.min(10)
		.max(12000)
		.describe("Policy text with one numbered rule per line (max 12,000 chars)."),
});

export interface SamplePolicyDoc {
	documentId: string;
	title: string;
	content: string;
}

export const SAMPLE_POLICIES: Record<string, SamplePolicyDoc[]> = {
	"demo-org": [
		{
			documentId: "discount-policy",
			title: "Discount Policy",
			content: [
				"1. New customers may receive up to a 10% introductory discount on their first order.",
				"2. Bulk orders above 50,000 PKR qualify for a 12% volume discount with manager approval.",
				"3. Seasonal clearance items are final sale and cannot be combined with any other discount.",
			].join("\n"),
		},
		{
			documentId: "returns-policy",
			title: "Returns Policy",
			content: [
				"1. Unopened dry goods may be returned within 14 days of delivery with the original invoice.",
				"2. Opened food or beverage items cannot be returned unless damaged or expired on arrival.",
			].join("\n"),
		},
		{
			documentId: "credit-policy",
			title: "Credit Terms",
			content: [
				"1. Standard wholesale accounts have Net 15 payment terms after three completed prepaid orders.",
			].join("\n"),
		},
	],
	"karachi-retail": [
		{
			documentId: "discount-policy",
			title: "Discount Policy",
			content: [
				"1. New customers may receive up to a 20% welcome discount on their first order.",
				"2. Repeat enterprise buyers receive a 15% loyalty discount on monthly restocks.",
			].join("\n"),
		},
		{
			documentId: "returns-policy",
			title: "Returns Policy",
			content: [
				"1. Unopened packages are eligible for a full refund within 30 days.",
				"2. Opened cold-chain items are non-returnable unless temperature logs show spoilage.",
			].join("\n"),
		},
		{
			documentId: "credit-policy",
			title: "Credit Terms",
			content: [
				"1. Verified retail partners qualify for Net 30 credit up to 200,000 PKR.",
			].join("\n"),
		},
	],
};

export async function searchSalesPolicy(
	client: Client,
	orgId: string,
	question: string,
	embedOpts: { ai?: AiBindingLike; useTestEmbedder?: boolean },
	threshold = DEFAULT_SIMILARITY_THRESHOLD,
) {
	const [queryVec] = await embedTexts([question], embedOpts);
	const vecLiteral = formatVectorLiteral(queryVec!);

	const res = await client.query<{
		document_id: string;
		line: number;
		content: string;
		similarity: number;
	}>(
		`SELECT document_id,
		        line,
		        content,
		        ROUND((1 - (embedding <=> $2::vector))::numeric, 4)::float8 AS similarity
		 FROM policy_passages
		 WHERE org_id = $1
		 ORDER BY embedding <=> $2::vector ASC
		 LIMIT 3`,
		[orgId, vecLiteral],
	);

	const matches = res.rows.filter((r) => r.similarity >= threshold);
	if (matches.length === 0) {
		return {
			abstained: true,
			passages: [],
			message:
				"The company's sales policies do not cover this question. Tell the user clearly that no matching policy rule was found.",
		};
	}

	return {
		abstained: false,
		passages: matches,
		message:
			"Answer using only these cited passages and include the document_id and line number for every claim.",
	};
}

export async function findProducts(
	client: Client,
	orgId: string,
	query: string,
	embedOpts: { ai?: AiBindingLike; useTestEmbedder?: boolean },
	threshold = 0.25,
) {
	const [queryVec] = await embedTexts([query], embedOpts);
	const vecLiteral = formatVectorLiteral(queryVec!);

	const res = await client.query<{
		product_id: string;
		name: string;
		description: string | null;
		current_price: string;
		similarity: number;
	}>(
		`SELECT product_id,
		        name,
		        description,
		        current_price::text,
		        ROUND((1 - (description_embedding <=> $2::vector))::numeric, 4)::float8 AS similarity
		 FROM products
		 WHERE org_id = $1 AND description_embedding IS NOT NULL
		 ORDER BY description_embedding <=> $2::vector ASC
		 LIMIT 5`,
		[orgId, vecLiteral],
	);

	const matches = res.rows.filter((r) => r.similarity >= threshold);
	if (matches.length === 0) {
		return {
			abstained: true,
			products: [],
			message: "No products matched that description in your company catalog.",
		};
	}

	return {
		abstained: false,
		products: matches.map((p) => ({
			productId: p.product_id,
			name: p.name,
			description: p.description,
			currentPrice: Number(p.current_price),
			similarity: p.similarity,
		})),
		message: "Cite the matched product names and IDs.",
	};
}

export async function addPolicyDocument(
	ctx: TenantContext,
	client: Client,
	input: z.infer<typeof AddPolicyDocumentInputSchema>,
	embedOpts: { ai?: AiBindingLike; useTestEmbedder?: boolean },
) {
	if (!isAdmin(ctx)) {
		return {
			forbidden: `403 Forbidden: Only company admins can add or update policy documents (your role is "${ctx.role}").`,
		};
	}

	const passages = splitDocumentIntoPassages(input.content);
	if (passages.length === 0 || passages.length > 100) {
		return {
			validationError:
				"Document must contain between 1 and 100 non-empty rule lines.",
		};
	}

	const vectors = await embedTexts(
		passages.map((p) => p.content),
		embedOpts,
	);

	await client.query(
		`INSERT INTO policy_documents (org_id, document_id, title, updated_at)
		 VALUES ($1, $2, $3, NOW())
		 ON CONFLICT (org_id, document_id) DO UPDATE SET
		   title = EXCLUDED.title,
		   updated_at = NOW()`,
		[ctx.orgId, input.documentId, input.title],
	);

	await client.query(
		`DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2`,
		[ctx.orgId, input.documentId],
	);

	for (let i = 0; i < passages.length; i++) {
		const p = passages[i]!;
		const vecLiteral = formatVectorLiteral(vectors[i]!);
		await client.query(
			`INSERT INTO policy_passages (org_id, document_id, line, content, embedding)
			 VALUES ($1, $2, $3, $4, $5::vector)`,
			[ctx.orgId, input.documentId, p.line, p.content, vecLiteral],
		);
	}

	return {
		documentId: input.documentId,
		title: input.title,
		passageCount: passages.length,
	};
}

