import { describe, expect, it } from "vite-plus/test";
import {
	type CompanyBillingState,
	applyStripePlanEvent,
	buildUpgradeCheckoutUrl,
	checkPlanUsage,
	verifyStripeWebhookSignature,
} from "../src/billing.ts";

async function signStripeBody(secret: string, ts: number, body: string): Promise<string> {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const mac = new Uint8Array(
		await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${body}`)),
	);
	const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
	return `t=${ts},v1=${hex}`;
}

describe("step-20 billing, webhooks & plan limits", () => {
	it("enforces monthly tool limits and returns an outside-the-chat Stripe upgrade URL", () => {
		const freeState: CompanyBillingState = {
			orgId: "org-bill-1",
			plan: "free",
			callsUsedThisMonth: 100,
			monthKey: "2026-12",
			processedWebhookIds: new Set(),
		};
		const blocked = checkPlanUsage(freeState);
		expect(blocked.allowed).toBe(false);
		expect(blocked.remaining).toBe(0);
		expect(blocked.upgradeUrl).toContain("https://checkout.stripe.com/test/stockroom");
		expect(buildUpgradeCheckoutUrl("org-bill-1", "pro")).toContain("plan=pro");
	});

	it("verifies Stripe webhook HMAC signatures and rejects tampering or stale timestamps", async () => {
		const secret = "whsec_test_unit_only";
		const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
		const now = 1_800_000_000;
		const validSig = await signStripeBody(secret, now, body);

		expect((await verifyStripeWebhookSignature(body, validSig, secret, now)).ok).toBe(true);
		expect((await verifyStripeWebhookSignature(body, validSig, secret, now + 600)).ok).toBe(false);
		expect((await verifyStripeWebhookSignature(`${body} `, validSig, secret, now)).ok).toBe(false);
	});

	it("applies Stripe events idempotently and refuses cross-company events", () => {
		const state: CompanyBillingState = {
			orgId: "org-bill-1",
			plan: "free",
			callsUsedThisMonth: 50,
			monthKey: "2026-12",
			processedWebhookIds: new Set(),
		};

		// Cross-company event refused
		expect(
			applyStripePlanEvent(state, {
				eventId: "evt_other",
				type: "checkout.session.completed",
				orgId: "org-bill-2",
				plan: "team",
			}).applied,
		).toBe(false);
		expect(state.plan).toBe("free");

		// Upgrade applied once
		expect(
			applyStripePlanEvent(state, {
				eventId: "evt_up_1",
				type: "checkout.session.completed",
				orgId: "org-bill-1",
				plan: "pro",
			}),
		).toEqual({ applied: true, plan: "pro" });

		// Duplicate replay ignored
		expect(
			applyStripePlanEvent(state, {
				eventId: "evt_up_1",
				type: "checkout.session.completed",
				orgId: "org-bill-1",
				plan: "team",
			}).applied,
		).toBe(false);
		expect(state.plan).toBe("pro");

		// Cancellation reverts to free
		expect(
			applyStripePlanEvent(state, {
				eventId: "evt_cancel_1",
				type: "customer.subscription.deleted",
				orgId: "org-bill-1",
				plan: "free",
			}),
		).toEqual({ applied: true, plan: "free" });
	});
});

