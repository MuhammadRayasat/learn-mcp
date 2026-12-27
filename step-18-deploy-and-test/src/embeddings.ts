export const EMBEDDING_DIMENSIONS = 1024;
export const DEFAULT_SIMILARITY_THRESHOLD = 0.45;

export interface AiBindingLike {
	run(
		model: string,
		inputs: { text: string[] },
	): Promise<{ data?: number[][] }>;
}

function assertDimensions(vectors: number[][]): number[][] {
	for (const vec of vectors) {
		if (!Array.isArray(vec) || vec.length !== EMBEDDING_DIMENSIONS) {
			throw new Error(
				`Expected ${EMBEDDING_DIMENSIONS}-dimensional embedding, got ${Array.isArray(vec) ? vec.length : "non-array"}.`,
			);
		}
	}
	return vectors;
}

const STOP_WORDS = new Set([
	"a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "for",
	"from", "give", "how", "i", "if", "in", "is", "it", "my", "of", "on",
	"or", "our", "the", "this", "to", "we", "what", "when", "with", "you",
]);

/**
 * Deterministic 1024-d unit-vector embedder for unit tests and CI (no network needed).
 * Hashes meaningful tokens and character trigrams into a normalized 1024-d vector.
 */
export function deterministicTestEmbed(text: string): number[] {
	const vec = new Float64Array(EMBEDDING_DIMENSIONS);
	const tokens = text
		.toLowerCase()
		.replace(/[^a-z0-9%\s]/g, " ")
		.split(/\s+/)
		.filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

	for (const token of tokens) {
		// Whole-token hash (higher weight)
		let h = 2166136261;
		for (let i = 0; i < token.length; i++) {
			h ^= token.charCodeAt(i);
			h = Math.imul(h, 16777619);
		}
		vec[Math.abs(h) % EMBEDDING_DIMENSIONS] += 2.0;

		// Character trigrams for morphological similarity (e.g. discount/discounts, return/returns)
		if (token.length >= 3) {
			for (let i = 0; i <= token.length - 3; i++) {
				const tri = token.slice(i, i + 3);
				let th = 2166136261;
				for (let j = 0; j < tri.length; j++) {
					th ^= tri.charCodeAt(j);
					th = Math.imul(th, 16777619);
				}
				vec[Math.abs(th) % EMBEDDING_DIMENSIONS] += 0.5;
			}
		}
	}

	let norm = 0;
	for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
		norm += vec[i]! * vec[i]!;
	}
	norm = Math.sqrt(norm) || 1;
	const out = new Array<number>(EMBEDDING_DIMENSIONS);
	for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
		out[i] = vec[i]! / norm;
	}
	return out;
}

export async function embedTexts(
	texts: string[],
	options: { ai?: AiBindingLike; useTestEmbedder?: boolean } = {},
): Promise<number[][]> {
	if (texts.length === 0) {
		return [];
	}
	if (options.useTestEmbedder || !options.ai) {
		return assertDimensions(texts.map((t) => deterministicTestEmbed(t)));
	}

	const result = await options.ai.run("@cf/baai/bge-m3", { text: texts });
	if (!result?.data || result.data.length !== texts.length) {
		throw new Error(
			`Workers AI bge-m3 returned ${result?.data?.length ?? 0} embeddings for ${texts.length} inputs.`,
		);
	}
	return assertDimensions(result.data);
}

export function formatVectorLiteral(vec: number[]): string {
	return `[${vec.join(",")}]`;
}

export function splitDocumentIntoPassages(
	content: string,
): Array<{ line: number; content: string }> {
	return content
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0)
		.map((line, index) => ({
			line: index + 1,
			content: line,
		}));
}

