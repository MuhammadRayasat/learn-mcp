import { DatabaseSync } from "node:sqlite";
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { fetchClientMetadataResource } from "./src/oauth-network.ts";

export const auth = betterAuth({
	database: new DatabaseSync(":memory:"),
	baseURL: "https://learn-mcp-step-04.mcpserver01.workers.dev",
	secret: "cli-placeholder-secret-at-least-32-chars",
	emailAndPassword: { enabled: true },
	plugins: [
		jwt(),
		organization(),
		mcp({
			loginPage: "/login",
			consentPage: "/consent",
			resource: "https://learn-mcp-step-04.mcpserver01.workers.dev/mcp",
			allowDynamicClientRegistration: true,
		}),
		cimd({
			fetchClientMetadataResource,
			metadataProfile: "mcp-2026-07-28",
		}),
	],
});
