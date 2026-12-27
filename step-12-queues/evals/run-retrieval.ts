import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	DEFAULT_SIMILARITY_THRESHOLD,
	deterministicTestEmbed,
	splitDocumentIntoPassages,
} from "../src/embeddings.ts";
import { SAMPLE_POLICIES } from "../src/policies.ts";

interface EvalCase {
	orgId: string;
	question: string;
	expectedDocument: string;
	expectedLine: number | null;
}

function cosine(a: number[], b: number[]): number {
	let sum = 0;
	for (let i = 0; i < a.length; i++) {
		sum += a[i]! * b[i]!;
	}
	return sum;
}

export function runRetrievalEval(cases: EvalCase[]) {
	let answeredTotal = 0;
	let foundInTop3 = 0;
	let abstainTotal = 0;
	let abstainCorrect = 0;

	for (const item of cases) {
		const docs = SAMPLE_POLICIES[item.orgId] ?? [];
		const qVec = deterministicTestEmbed(item.question);
		const scored = docs.flatMap((doc) =>
			splitDocumentIntoPassages(doc.content).map((p) => ({
				documentId: doc.documentId,
				line: p.line,
				similarity: cosine(qVec, deterministicTestEmbed(p.content)),
			})),
		);
		scored.sort((a, b) => b.similarity - a.similarity);
		const top3 = scored
			.slice(0, 3)
			.filter((s) => s.similarity >= DEFAULT_SIMILARITY_THRESHOLD);

		if (item.expectedDocument === "abstain") {
			abstainTotal++;
			if (top3.length === 0) {
				abstainCorrect++;
			}
		} else {
			answeredTotal++;
			if (
				top3.some(
					(m) =>
						m.documentId === item.expectedDocument &&
						m.line === item.expectedLine,
				)
			) {
				foundInTop3++;
			}
		}
	}

	return {
		answeredTotal,
		foundInTop3,
		abstainTotal,
		abstainCorrect,
		passed: foundInTop3 === answeredTotal && abstainCorrect === abstainTotal,
	};
}

if (
	typeof process !== "undefined" &&
	process.argv[1]?.includes("run-retrieval")
) {
	const cases = JSON.parse(
		readFileSync(join(process.cwd(), "evals", "retrieval.json"), "utf8"),
	) as EvalCase[];
	const report = runRetrievalEval(cases);
	console.log("Retrieval Eval Report:", JSON.stringify(report, null, 2));
	if (!report.passed) {
		process.exit(1);
	}
}

