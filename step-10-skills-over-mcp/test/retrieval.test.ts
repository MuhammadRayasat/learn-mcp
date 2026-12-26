import type { Client } from "pg";
import { describe, expect, it } from "vite-plus/test";
import retrievalCases from "../evals/retrieval.json";
import { runRetrievalEval } from "../evals/run-retrieval.ts";
import {
	EMBEDDING_DIMENSIONS,
	deterministicTestEmbed,
	embedTexts,
} from "../src/embeddings.ts";
import { addPolicyDocument } from "../src/policies.ts";

describe("step-08 semantic search & retrieval eval", () => {
	it("produces 1024-dimensional embeddings and fails loudly on dimension mismatch", async () => {
		const vec = deterministicTestEmbed("New customer introductory discount");
		expect(vec).toHaveLength(EMBEDDING_DIMENSIONS);

		await expect(
			embedTexts(["hello"], {
				ai: {
					run: async () => ({ data: [[1, 2, 3]] }),
				},
			}),
		).rejects.toThrow("Expected 1024-dimensional embedding");
	});

	it("passes all 12 retrieval eval questions (found-in-top-3 and abstention)", () => {
		const report = runRetrievalEval(retrievalCases);
		expect(report.foundInTop3).toBe(report.answeredTotal);
		expect(report.abstainCorrect).toBe(report.abstainTotal);
		expect(report.passed).toBe(true);
	});

	it("blocks non-admin members from calling add_policy_document", async () => {
		const result = await addPolicyDocument(
			{ orgId: "org-a", userId: "u-1", role: "member", tier: "shared" },
			{} as Client,
			{
				documentId: "discount-policy",
				title: "Discounts",
				content: "1. Up to 10% off for new accounts.",
			},
			{ useTestEmbedder: true },
		);
		expect("forbidden" in result && result.forbidden).toContain("403 Forbidden");
	});
});

