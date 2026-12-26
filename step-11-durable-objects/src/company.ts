import type { Client } from "pg";
import { z } from "zod";
import { type TenantContext, tenantKey } from "./tenant.ts";

export const CompanySettingsSchema = z.object({
	currency: z
		.string()
		.trim()
		.toUpperCase()
		.length(3)
		.describe("3-letter ISO currency code, e.g. 'PKR' or 'USD'."),
	fiscalYearStartMonth: z
		.number()
		.int()
		.min(1)
		.max(12)
		.describe("Fiscal year start month (1 = January, 7 = July)."),
	salesThreshold: z
		.number()
		.min(0)
		.max(1_000_000_000)
		.describe("High-value order alert threshold."),
});

export type CompanySettings = z.infer<typeof CompanySettingsSchema>;

const DEFAULT_SETTINGS: CompanySettings = {
	currency: "PKR",
	fiscalYearStartMonth: 7,
	salesThreshold: 10000,
};

export function isAdmin(ctx: Pick<TenantContext, "role">): boolean {
	return ctx.role === "admin" || ctx.role === "owner";
}

export async function listMyCompanies(authDb: D1Database, userId: string) {
	const { results } = await authDb
		.prepare(
			"SELECT o.id AS orgId, o.name, o.slug, m.role FROM member m JOIN organization o ON o.id = m.organizationId WHERE m.userId = ? ORDER BY o.createdAt ASC",
		)
		.bind(userId)
		.all<{ orgId: string; name: string; slug: string; role: string }>();

	return {
		companies: results,
		note: "To switch companies, disconnect and reconnect the MCP connector and pick the other company during sign-in.",
	};
}

export async function getCompanySettings(
	ctx: TenantContext,
	kv: KVNamespace | undefined,
	runWithClient: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
): Promise<CompanySettings> {
	const cacheKey = tenantKey(ctx, "settings");
	if (kv) {
		const cached = await kv.get<CompanySettings>(cacheKey, "json");
		if (cached) {
			return cached;
		}
	}

	const settings = await runWithClient(async (client) => {
		const res = await client.query<{
			currency: string;
			fiscal_year_start_month: number;
			sales_threshold: string;
		}>(
			`SELECT currency, fiscal_year_start_month, sales_threshold::text
			 FROM company_settings
			 WHERE org_id = $1`,
			[ctx.orgId],
		);
		const row = res.rows[0];
		if (!row) {
			return DEFAULT_SETTINGS;
		}
		return {
			currency: row.currency,
			fiscalYearStartMonth: row.fiscal_year_start_month,
			salesThreshold: Number(row.sales_threshold),
		};
	});

	if (kv) {
		await kv.put(cacheKey, JSON.stringify(settings), { expirationTtl: 300 });
	}
	return settings;
}

export async function updateCompanySettings(
	ctx: TenantContext,
	input: CompanySettings,
	kv: KVNamespace | undefined,
	runWithClient: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
) {
	if (!isAdmin(ctx)) {
		return {
			forbidden: `403 Forbidden: Only company admins can update company settings (your role is "${ctx.role}").`,
		};
	}

	await runWithClient(async (client) => {
		await client.query(
			`INSERT INTO company_settings (org_id, currency, fiscal_year_start_month, sales_threshold, updated_at)
			 VALUES ($1, $2, $3, $4, NOW())
			 ON CONFLICT (org_id) DO UPDATE SET
			   currency = EXCLUDED.currency,
			   fiscal_year_start_month = EXCLUDED.fiscal_year_start_month,
			   sales_threshold = EXCLUDED.sales_threshold,
			   updated_at = NOW()`,
			[
				ctx.orgId,
				input.currency,
				input.fiscalYearStartMonth,
				input.salesThreshold,
			],
		);
	});

	if (kv) {
		await kv.delete(tenantKey(ctx, "settings"));
	}

	return { settings: input };
}

export async function inviteMember(
	ctx: TenantContext,
	authDb: D1Database,
	email: string,
	role: "member" | "admin",
) {
	if (!isAdmin(ctx)) {
		return {
			forbidden: `403 Forbidden: Only company admins can invite members (your role is "${ctx.role}").`,
		};
	}

	const id = crypto.randomUUID();
	const now = Date.now();
	const expiresAt = now + 7 * 24 * 60 * 60 * 1000;

	await authDb
		.prepare(
			"INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, createdAt, inviterId) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)",
		)
		.bind(id, ctx.orgId, email.toLowerCase(), role, expiresAt, now, ctx.userId)
		.run();

	return {
		invitation: {
			id,
			email: email.toLowerCase(),
			role,
			status: "pending",
		},
	};
}

export async function removeMember(
	ctx: TenantContext,
	authDb: D1Database,
	memberEmail: string,
) {
	if (!isAdmin(ctx)) {
		return {
			forbidden: `403 Forbidden: Only company admins can remove members (your role is "${ctx.role}").`,
		};
	}

	const target = await authDb
		.prepare(
			'SELECT m.id, m.userId FROM member m JOIN "user" u ON u.id = m.userId WHERE m.organizationId = ? AND LOWER(u.email) = LOWER(?) LIMIT 1',
		)
		.bind(ctx.orgId, memberEmail)
		.first<{ id: string; userId: string }>();

	if (!target) {
		return {
			notFound: `Member "${memberEmail}" was not found in your company.`,
		};
	}
	if (target.userId === ctx.userId) {
		return {
			notFound: "You cannot remove yourself while signed in as the active admin.",
		};
	}

	await authDb
		.prepare("DELETE FROM member WHERE id = ? AND organizationId = ?")
		.bind(target.id, ctx.orgId)
		.run();

	return {
		removedEmail: memberEmail.toLowerCase(),
	};
}

