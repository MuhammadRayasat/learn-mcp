import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import { tenantObjectName } from "../src/tenant.ts";

describe("step-11 UserState Durable Object", () => {
	it("isolates same userId across different companies", async () => {
		const nameA = tenantObjectName({ orgId: "org-a" }, "user:same-user");
		const nameB = tenantObjectName({ orgId: "org-b" }, "user:same-user");
		expect(nameA).not.toBe(nameB);

		const stubA = exports.UserState.getByName(nameA);
		const stubB = exports.UserState.getByName(nameB);

		await stubA.addToDraft("CUST-1", "PROD-BASMATI-RICE-5KG", 3);
		expect((await stubA.viewDraft())?.items).toHaveLength(1);
		expect(await stubB.viewDraft()).toBeNull();
	}, 45000);

	it("enforces exact 20/min rate limit under truly simultaneous calls", async () => {
		const stub = exports.UserState.getByName("org:rate-test:user:burst");
		const results = await Promise.all(
			Array.from({ length: 25 }, () => stub.checkAndConsumeWriteLimit(20, 60_000)),
		);

		const allowedCount = results.filter((r) => r.allowed).length;
		const blockedCount = results.filter((r) => !r.allowed).length;
		expect(allowedCount).toBe(20);
		expect(blockedCount).toBe(5);
	}, 20000);
});
