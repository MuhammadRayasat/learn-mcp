export type PlanTier = "free" | "pro" | "team";

export interface PlanDefinition {
	tier: PlanTier;
	label: string;
	monthlyToolLimit: number;
	monthlyPriceUsd: number;
}

export const PLANS: Record<PlanTier, PlanDefinition> = {
	free: {
		tier: "free",
		label: "Free",
		monthlyToolLimit: 100,
		monthlyPriceUsd: 0,
	},
	pro: {
		tier: "pro",
		label: "Pro",
		monthlyToolLimit: 2_000,
		monthlyPriceUsd: 29,
	},
	team: {
		tier: "team",
		label: "Team",
		monthlyToolLimit: 10_000,
		monthlyPriceUsd: 99,
	},
};

export interface CompanyBillingState {
	orgId: string;
	plan: PlanTier;
	callsUsedThisMonth: number;
	monthKey: string;
	processedWebhookIds: Set<string>;
}

export function buildUpgradeCheckoutUrl(
	orgId: string,
	targetTier: Exclude<PlanTier, "free">,
): string {
	// Test-mode Stripe Checkout URL opened outside the chat so card details never enter MCP.
	const params = new URLSearchParams({
		plan: targetTier,
		client_reference_id: orgId,
	});
	return `https://checkout.stripe.com/test/stockroom?${params.toString()}`;
}

export function checkPlanUsage(state: CompanyBillingState): {
	allowed: boolean;
	remaining: number;
	limit: number;
	plan: PlanTier;
	upgradeUrl?: string;
} {
	const def = PLANS[state.plan];
	const remaining = Math.max(0, def.monthlyToolLimit - state.callsUsedThisMonth);
	if (state.callsUsedThisMonth >= def.monthlyToolLimit) {
		const nextTier: Exclude<PlanTier, "free"> =
			state.plan === "free" ? "pro" : "team";
		return {
			allowed: false,
			remaining: 0,
			limit: def.monthlyToolLimit,
			plan: state.plan,
			upgradeUrl: buildUpgradeCheckoutUrl(state.orgId, nextTier),
		};
	}
	return {
		allowed: true,
		remaining,
		limit: def.monthlyToolLimit,
		plan: state.plan,
	};
}

/**
 * Constant-time hex string equality check.
 */
function constantTimeEqualHex(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

/**
 * Verifies Stripe-Signature (`t=<unix>,v1=<hmac_sha256_hex>`) header.
 */
export async function verifyStripeWebhookSignature(
	rawBody: string,
	signatureHeader: string | null,
	webhookSecret: string,
	nowEpochSeconds = Math.floor(Date.now() / 1000),
	toleranceSeconds = 300,
): Promise<{ ok: true } | { ok: false; reason: string }> {
	if (!signatureHeader) {
		return { ok: false, reason: "Missing Stripe-Signature header." };
	}
	const parts = Object.fromEntries(
		signatureHeader.split(",").map((kv) => {
			const idx = kv.indexOf("=");
			return idx > 0 ? [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()] : ["", ""];
		}),
	);
	const ts = Number(parts.t);
	const sig = parts.v1;
	if (!Number.isFinite(ts) || !sig) {
		return { ok: false, reason: "Malformed Stripe-Signature header." };
	}
	if (Math.abs(nowEpochSeconds - ts) > toleranceSeconds) {
		return { ok: false, reason: "Stripe webhook timestamp outside tolerance window." };
	}

	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(webhookSecret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const mac = new Uint8Array(
		await crypto.subtle.sign(
			"HMAC",
			key,
			new TextEncoder().encode(`${ts}.${rawBody}`),
		),
	);
	const expectedHex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
	if (!constantTimeEqualHex(expectedHex, sig.toLowerCase())) {
		return { ok: false, reason: "Stripe webhook signature mismatch." };
	}
	return { ok: true };
}

export interface StripePlanEvent {
	eventId: string;
	type: "checkout.session.completed" | "customer.subscription.deleted";
	orgId: string;
	plan: PlanTier;
}

/**
 * Applies a verified Stripe webhook event idempotently (ignores duplicate eventId).
 */
export function applyStripePlanEvent(
	state: CompanyBillingState,
	event: StripePlanEvent,
): { applied: boolean; reason?: string; plan: PlanTier } {
	if (event.orgId !== state.orgId) {
		return { applied: false, reason: "Event orgId mismatch.", plan: state.plan };
	}
	if (state.processedWebhookIds.has(event.eventId)) {
		return { applied: false, reason: "Duplicate webhook event ignored.", plan: state.plan };
	}
	state.processedWebhookIds.add(event.eventId);
	state.plan =
		event.type === "customer.subscription.deleted" ? "free" : event.plan;
	return { applied: true, plan: state.plan };
}

