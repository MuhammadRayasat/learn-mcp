import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import prompts from "../evals/prompts.json";
import { createAuditEntry } from "../src/security.ts";

describe("step-17 evals, architecture, and structured observability", () => {
	it("contains 30 valid eval prompts with expected tool names", () => {
		expect(prompts).toHaveLength(30);
		const ids = new Set(prompts.map((p) => p.id));
		expect(ids.size).toBe(30);
		for (const p of prompts) {
			expect(p.prompt.length).toBeGreaterThan(5);
			expect(p.expectedTool.length).toBeGreaterThan(2);
		}
	});

	it("emits structured audit log entries with secrets redacted", () => {
		const entry = createAuditEntry({
			orgId: "org-1",
			userId: "user-1",
			toolName: "list_orders",
			outcome: "allowed",
			detail: "Returned 5 orders Bearer secret-token-xyz",
		});
		expect(entry.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		expect(entry.toolName).toBe("list_orders");
		expect(entry.outcome).toBe("allowed");
		expect(entry.detail).not.toContain("secret-token-xyz");
	});
});

