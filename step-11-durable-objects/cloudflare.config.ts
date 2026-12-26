import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

const UserState = exports.durableObject({
	storage: "sqlite",
});

export default defineConfig({
	worker: {
		name: "learn-mcp-step-11",
		compatibilityDate: "2026-12-26",
		entrypoint,
		exports: {
			UserState,
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-11-auth",
				id: "07f28bd4-90b6-40d4-b7ba-d639ae396484",
			}),
			SETTINGS_KV: bindings.kv({
				id: "b4e6793df62b43c79398ded2ed5468d2",
			}),
			AI: bindings.ai(),
			BETTER_AUTH_SECRET: bindings.secret(),
			BETTER_AUTH_URL: bindings.secret(),
			DATABASE_URL: bindings.secret(),
		},
	},
});
