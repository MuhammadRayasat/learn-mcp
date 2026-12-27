import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

const UserState = exports.durableObject({
	storage: "sqlite",
});

export default defineConfig({
	worker: {
		name: "learn-mcp-step-12",
		compatibilityDate: "2026-12-27",
		entrypoint,
		exports: {
			UserState,
		},
		triggers: [
			triggers.queue({
				name: "learn-mcp-step-12-order-imports",
				maxBatchSize: 10,
				maxRetries: 3,
				deadLetterQueue: "learn-mcp-step-12-order-imports-dlq",
			}),
			triggers.queue({
				name: "learn-mcp-step-12-order-imports-dlq",
				maxBatchSize: 10,
			}),
		],
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-12-auth",
				id: "a42f7a23-c13d-45be-a06c-ecaf5c4466f4",
			}),
			SETTINGS_KV: bindings.kv({
				id: "c325bb8978ac449e9ec6d7d017744073",
			}),
			ORDER_IMPORTS: bindings.queue({
				name: "learn-mcp-step-12-order-imports",
			}),
			AI: bindings.ai(),
			BETTER_AUTH_SECRET: bindings.secret(),
			BETTER_AUTH_URL: bindings.secret(),
			DATABASE_URL: bindings.secret(),
		},
	},
});
