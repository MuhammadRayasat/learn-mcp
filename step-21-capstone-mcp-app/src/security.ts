export interface TokenClaimsLike {
	iss?: string;
	aud?: string | string[];
	exp?: number;
	sub?: string;
}

/**
 * Verifies issuer, audience (must match this server only), and expiry.
 */
export function verifyTokenClaims(
	claims: TokenClaimsLike,
	options: {
		expectedIssuer: string;
		expectedAudience: string;
		nowEpochSeconds?: number;
	},
): { ok: true } | { ok: false; reason: string } {
	const now = options.nowEpochSeconds ?? Math.floor(Date.now() / 1000);

	if (!claims.sub) {
		return { ok: false, reason: "Missing token subject (sub)." };
	}
	if (claims.iss !== options.expectedIssuer) {
		return { ok: false, reason: "Token issuer does not match this server." };
	}
	const audiences = Array.isArray(claims.aud)
		? claims.aud
		: claims.aud
			? [claims.aud]
			: [];
	if (!audiences.includes(options.expectedAudience)) {
		return { ok: false, reason: "Token audience is not issued for this server." };
	}
	if (typeof claims.exp !== "number" || claims.exp <= now) {
		return { ok: false, reason: "Token has expired." };
	}
	return { ok: true };
}

export interface ConfirmationContext {
	orgId: string;
	userId: string;
	toolName: string;
	targetId: string;
	exp: number;
}

function toBase64Url(bytes: Uint8Array): string {
	let bin = "";
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
	const padded = str.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(str.length / 4) * 4, "=");
	const bin = atob(padded);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"],
	);
}

/**
 * Constant-time byte comparison to prevent timing side-channels.
 */
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
	}
	return diff === 0;
}

/**
 * Seals a confirmation token bound to company, user, tool name, target ID, and expiry.
 * Used for destructive actions (e.g. tasks_cancel) as an HMAC-protected two-step fallback.
 */
export async function createConfirmationToken(
	secret: string,
	input: Omit<ConfirmationContext, "exp">,
	ttlSeconds = 300,
	nowEpochSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
	const payload: ConfirmationContext = {
		...input,
		exp: nowEpochSeconds + ttlSeconds,
	};
	const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
	const payloadB64 = toBase64Url(payloadBytes);
	const key = await importHmacKey(secret);
	const sig = new Uint8Array(
		await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64)),
	);
	return `${payloadB64}.${toBase64Url(sig)}`;
}

export async function verifyConfirmationToken(
	secret: string,
	token: string,
	expected: Omit<ConfirmationContext, "exp">,
	nowEpochSeconds = Math.floor(Date.now() / 1000),
): Promise<{ ok: true } | { ok: false; reason: string }> {
	const parts = token.split(".");
	if (parts.length !== 2 || !parts[0] || !parts[1]) {
		return { ok: false, reason: "Malformed confirmation token." };
	}
	const [payloadB64, sigB64] = parts;
	const key = await importHmacKey(secret);
	const expectedSig = new Uint8Array(
		await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadB64)),
	);
	let providedSig: Uint8Array;
	try {
		providedSig = fromBase64Url(sigB64);
	} catch {
		return { ok: false, reason: "Invalid confirmation token encoding." };
	}
	if (!constantTimeEqual(expectedSig, providedSig)) {
		return { ok: false, reason: "Confirmation token signature mismatch." };
	}

	let parsed: ConfirmationContext;
	try {
		parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as ConfirmationContext;
	} catch {
		return { ok: false, reason: "Invalid confirmation token payload." };
	}

	if (parsed.exp <= nowEpochSeconds) {
		return { ok: false, reason: "Confirmation token has expired." };
	}
	if (
		parsed.orgId !== expected.orgId ||
		parsed.userId !== expected.userId ||
		parsed.toolName !== expected.toolName ||
		parsed.targetId !== expected.targetId
	) {
		return {
			ok: false,
			reason: "Confirmation token does not match this company, user, tool, or target.",
		};
	}

	return { ok: true };
}

/**
 * Strips control chars and marks outsider-supplied text clearly as untrusted data.
 */
export function wrapUntrustedData(label: string, rawText: string): string {
	const cleaned = rawText.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 500);
	return `[UNTRUSTED_DATA:${label}] ${cleaned} [/UNTRUSTED_DATA]`;
}

/**
 * Redacts connection strings, bearer tokens, and secret-like key/value pairs from logs/outputs.
 */
export function redactSecrets(input: string): string {
	return input
		.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[REDACTED_DATABASE_URL]")
		.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED_TOKEN]")
		.replace(/(BETTER_AUTH_SECRET|API_KEY|SECRET|PASSWORD)\s*=\s*[^\s,;]+/gi, "$1=[REDACTED]");
}

export interface AuditEntry {
	timestamp: string;
	orgId: string;
	userId: string;
	toolName: string;
	outcome: "allowed" | "denied" | "error";
	detail: string;
}

export function createAuditEntry(input: Omit<AuditEntry, "timestamp">): AuditEntry {
	return {
		timestamp: new Date().toISOString(),
		orgId: input.orgId,
		userId: input.userId,
		toolName: input.toolName,
		outcome: input.outcome,
		detail: redactSecrets(input.detail),
	};
}

