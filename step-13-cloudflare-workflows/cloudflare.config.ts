import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

const UserState = exports.durableObject({
	storage: "sqlite",
});

const SalesReportWorkflow = exports.workflow({
	name: "learn-mcp-step-13-sales-report",
});

export default defineConfig({
	worker: {
		name: "learn-mcp-step-13",
		compatibilityDate: "2026-12-27",
		entrypoint,
		exports: {
			UserState,
			SalesReportWorkflow,
		},
		triggers: [
			triggers.queue({
				name: "learn-mcp-step-13-order-imports",
				maxBatchSize: 10,
				maxRetries: 3,
				deadLetterQueue: "learn-mcp-step-13-order-imports-dlq",
			}),
			triggers.queue({
				name: "learn-mcp-step-13-order-imports-dlq",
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
				name: "learn-mcp-step-13-auth",
				id: "7d71fd0e-1994-4521-9db1-057a844fd461",
			}),
			SETTINGS_KV: bindings.kv({
				id: "d290f2a7e0ce4cc686c0ff631faeff88",
			}),
			ORDER_IMPORTS: bindings.queue({
				name: "learn-mcp-step-13-order-imports",
			}),
			AI: bindings.ai(),
			BETTER_AUTH_SECRET: bindings.secret(),
			BETTER_AUTH_URL: bindings.secret(),
			DATABASE_URL: bindings.secret(),
		},
	},
});
