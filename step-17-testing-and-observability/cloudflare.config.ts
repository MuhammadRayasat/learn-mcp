import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

const UserState = exports.durableObject({
	storage: "sqlite",
});

const SalesReportWorkflow = exports.workflow({
	name: "learn-mcp-step-17-sales-report",
});

export default defineConfig({
	worker: {
		name: "learn-mcp-step-17",
		compatibilityDate: "2026-12-27",
		entrypoint,
		exports: {
			UserState,
			SalesReportWorkflow,
		},
		triggers: [
			triggers.queue({
				name: "learn-mcp-step-17-events",
				maxBatchSize: 10,
				maxRetries: 3,
			}),
			triggers.queue({
				name: "learn-mcp-step-17-order-imports",
				maxBatchSize: 10,
				maxRetries: 3,
				deadLetterQueue: "learn-mcp-step-17-order-imports-dlq",
			}),
			triggers.queue({
				name: "learn-mcp-step-17-order-imports-dlq",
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
			// Cloudflare Free plan allows 10 D1 databases per account; reusing step-13 auth DB + BETTER_AUTH_SECRET.
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-13-auth",
				id: "7d71fd0e-1994-4521-9db1-057a844fd461",
			}),
			SETTINGS_KV: bindings.kv({
				id: "f0498243abeb417e8c0316cd1151bd50",
			}),
			EVENTS_QUEUE: bindings.queue({
				name: "learn-mcp-step-17-events",
			}),
			ORDER_IMPORTS: bindings.queue({
				name: "learn-mcp-step-17-order-imports",
			}),
			AI: bindings.ai(),
			BETTER_AUTH_SECRET: bindings.secret(),
			BETTER_AUTH_URL: bindings.secret(),
			DATABASE_URL: bindings.secret(),
		},
	},
});
