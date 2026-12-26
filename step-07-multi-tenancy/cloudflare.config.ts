import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-07",
		compatibilityDate: "2026-12-26",
		entrypoint,
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-07-auth",
				id: "02214139-d9fc-4616-8bc6-d7f748de2697",
			}),
			SETTINGS_KV: bindings.kv({
				id: "3114fd08af6b4735abbb21efa75cb2b7",
			}),
			BETTER_AUTH_SECRET: bindings.secret(),
			BETTER_AUTH_URL: bindings.secret(),
			DATABASE_URL: bindings.secret(),
		},
	},
});
