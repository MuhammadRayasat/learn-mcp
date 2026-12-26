import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import {
	CompanySettingsSchema,
	updateCompanySettings,
} from "../../src/company.ts";
import { selectConnectionString } from "../../src/db.ts";
import indexSource from "../../src/index.ts?raw";
import {
	createTenantEnvelope,
	resolveTenantContext,
	tenantKey,
	tenantObjectName,
} from "../../src/tenant.ts";

describe("step-07 cross-tenant isolation suite", () => {
	beforeAll(async () => {
		await env.AUTH_DB.exec(
			'CREATE TABLE IF NOT EXISTS "member" ("id" text not null primary key, "organizationId" text not null, "userId" text not null, "role" text not null, "createdAt" date not null)',
		);
	}, 20000);

	it("builds tenant-scoped KV keys, DO names, and envelopes", () => {
		const ctx = {
			orgId: "org-a",
			userId: "user-1",
			role: "admin",
			tier: "shared" as const,
		};
		expect(tenantKey(ctx, "settings")).toBe("org:org-a:settings");
		expect(tenantObjectName(ctx, "draft")).toBe("org:org-a:draft");
		const envl = createTenantEnvelope(ctx, "req-1");
		expect(envl).toEqual({
			orgId: "org-a",
			userId: "user-1",
			requestId: "req-1",
		});
	});

	it("routes shared vs dedicated tenants to separate database connections", () => {
		const connections = {
			shared: "postgres://shared-db",
			dedicated: "postgres://enterprise-db",
		};
		expect(selectConnectionString({ tier: "shared" }, connections)).toBe(
			"postgres://shared-db",
		);
		expect(selectConnectionString({ tier: "dedicated" }, connections)).toBe(
			"postgres://enterprise-db",
		);
	});

	it("rejects a removed member on their very next call", async () => {
		await env.AUTH_DB.prepare(
			'INSERT OR REPLACE INTO "member" (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)',
		)
			.bind("m-1", "org-a", "user-removed", "member", Date.now())
			.run();

		const active = await resolveTenantContext(
			env.AUTH_DB,
			"user-removed",
			"org-a",
		);
		expect(active?.orgId).toBe("org-a");

		await env.AUTH_DB.prepare('DELETE FROM "member" WHERE id = ?')
			.bind("m-1")
			.run();

		const afterRemoval = await resolveTenantContext(
			env.AUTH_DB,
			"user-removed",
			"org-a",
		);
		expect(afterRemoval).toBeNull();
	}, 20000);

	it("blocks a demoted member from admin-only update_company_settings", async () => {
		const memberCtx = {
			orgId: "org-a",
			userId: "user-demoted",
			role: "member",
			tier: "shared" as const,
		};
		const result = await updateCompanySettings(
			memberCtx,
			CompanySettingsSchema.parse({
				currency: "USD",
				fiscalYearStartMonth: 1,
				salesThreshold: 5000,
			}),
			undefined,
			async () => {
				throw new Error("Should not touch DB when forbidden");
			},
		);
		expect("forbidden" in result && result.forbidden).toContain("403 Forbidden");
	});

	it("never accepts org_id or user_id as tool input in src/index.ts", () => {
		expect(indexSource).not.toMatch(
			/inputSchema:\s*z\.object\(\{[^}]*(orgId|org_id|userId|user_id)/,
		);
	});
});
