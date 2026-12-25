import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { fetchClientMetadataResource } from "./oauth-network.ts";

export interface AuthEnv {
	AUTH_DB: D1Database;
	BETTER_AUTH_SECRET: string;
	BETTER_AUTH_URL: string;
}

export function createAuth(env: AuthEnv) {
	const baseURL = env.BETTER_AUTH_URL.replace(/\/+$/, "");

	return betterAuth({
		database: env.AUTH_DB,
		secret: env.BETTER_AUTH_SECRET,
		baseURL,
		emailAndPassword: {
			enabled: true,
		},
		plugins: [
			jwt(),
			organization(),
			mcp({
				loginPage: "/login",
				consentPage: "/consent",
				resource: `${baseURL}/mcp`,
				allowDynamicClientRegistration: true,
			}),
			cimd({
				fetchClientMetadataResource,
				metadataProfile: "mcp-2026-07-28",
			}),
		],
		databaseHooks: {
			user: {
				create: {
					after: async (user) => {
						const orgId = crypto.randomUUID();
						const memberId = crypto.randomUUID();
						const now = Date.now();
						const slug = `personal-${user.id.slice(0, 8)}-${now}`;
						const orgName = `${user.name || user.email}'s Company`;

						await env.AUTH_DB.batch([
							env.AUTH_DB.prepare(
								"INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)",
							).bind(orgId, orgName, slug, now),
							env.AUTH_DB.prepare(
								"INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)",
							).bind(memberId, orgId, user.id, "admin", now),
						]);
					},
				},
			},
		},
	});
}

