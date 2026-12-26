export type TenantTier = "shared" | "dedicated";

export interface TenantContext {
	orgId: string;
	userId: string;
	role: string;
	tier: TenantTier;
}

export interface TenantEnvelope {
	orgId: string;
	userId: string;
	requestId: string;
}

export function tenantKey(ctx: Pick<TenantContext, "orgId">, ...parts: string[]): string {
	return ["org", ctx.orgId, ...parts].join(":");
}

export function tenantObjectName(
	ctx: Pick<TenantContext, "orgId">,
	suffix?: string,
): string {
	return suffix ? `org:${ctx.orgId}:${suffix}` : `org:${ctx.orgId}`;
}

export function createTenantEnvelope(
	ctx: Pick<TenantContext, "orgId" | "userId">,
	requestId: string = crypto.randomUUID(),
): TenantEnvelope {
	return {
		orgId: ctx.orgId,
		userId: ctx.userId,
		requestId,
	};
}

/**
 * Resolves the caller's company, live role, and isolation tier from D1 on every request.
 * Returns null if the user is no longer a member of that company.
 */
export async function resolveTenantContext(
	authDb: D1Database,
	userId: string,
	tokenOrgId?: string,
	resolveTier?: (orgId: string) => Promise<TenantTier>,
): Promise<TenantContext | null> {
	const row = tokenOrgId
		? await authDb
				.prepare(
					"SELECT organizationId, role FROM member WHERE userId = ? AND organizationId = ? LIMIT 1",
				)
				.bind(userId, tokenOrgId)
				.first<{ organizationId: string; role: string }>()
		: await authDb
				.prepare(
					"SELECT organizationId, role FROM member WHERE userId = ? ORDER BY createdAt ASC LIMIT 1",
				)
				.bind(userId)
				.first<{ organizationId: string; role: string }>();

	if (!row) {
		return null;
	}

	const tier = resolveTier ? await resolveTier(row.organizationId) : "shared";

	return {
		orgId: row.organizationId,
		userId,
		role: row.role,
		tier,
	};
}

