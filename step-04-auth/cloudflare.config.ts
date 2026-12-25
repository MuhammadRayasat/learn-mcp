import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-04",
		compatibilityDate: "2026-12-24",
		entrypoint,
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			NOTES: bindings.kv({ id: "5f69aeaf0ba44de58d2e3faddd080d9c" }),
			AUTH_DB: bindings.d1({
				name: "learn-mcp-step-04-auth",
				id: "0deb264a-837e-45e3-b498-e3d4b08e59fa",
			}),
			BETTER_AUTH_SECRET: bindings.secret(),
			BETTER_AUTH_URL: bindings.secret(),
		},
	},
});
