import type { Client } from "pg";
import { describe, expect, it } from "vite-plus/test";
import {
	deliverEventOnce,
	isSafeWebhookUrl,
	listRecentEvents,
	writeEventToOutbox,
} from "../src/events.ts";
import type { TenantContext } from "../src/tenant.ts";

const orgA: TenantContext = {
	userId: "u-a",
	orgId: "org-e-a",
	role: "admin",
	tier: "shared",
};

const orgB: TenantContext = {
	userId: "u-b",
	orgId: "org-e-b",
	role: "admin",
	tier: "shared",
};

function makeFakeOutboxDb() {
	const rows = new Map<
		string,
		{
			org_id: string;
			event_id: string;
			event_type: string;
			payload_json: unknown;
			published_at: string | null;
			created_at: string;
		}
	>();

	const client = {
		async query(sql: string, params: unknown[] = []) {
			const s = sql.replace(/\s+/g, " ").trim();
			if (s.startsWith("INSERT INTO event_outbox")) {
				const [orgId, eventId, eventType, payloadJson] = params as [
					string,
					string,
					string,
					string,
				];
				const key = `${orgId}:${eventId}`;
				if (!rows.has(key)) {
					rows.set(key, {
						org_id: orgId,
						event_id: eventId,
						event_type: eventType,
						payload_json: JSON.parse(payloadJson),
						published_at: null,
						created_at: new Date().toISOString(),
					});
				}
				return { rows: [] };
			}
			if (s.includes("FROM event_outbox WHERE org_id = $1")) {
				const orgId = params[0] as string;
				return {
					rows: [...rows.values()].filter((r) => r.org_id === orgId),
				};
			}
			return { rows: [] };
		},
	};

	return { client: client as unknown as Client };
}

describe("step-15 MCP Events & Transactional Outbox", () => {
	it("never delivers one company's event to another company and ignores duplicates", async () => {
		const db = makeFakeOutboxDb();
		const evt = await writeEventToOutbox(
			db.client,
			orgA,
			"order.created",
			{ orderId: "ORD-99", total: 120, customerName: "Karachi Foods" },
			"evt-unique-1",
		);

		const seen = new Set<string>();
		// Cross-tenant must be skipped
		expect(deliverEventOnce(seen, evt, orgB.orgId)).toEqual({
			delivered: false,
			skippedReason: "cross-tenant",
		});
		// First delivery for orgA succeeds
		expect(deliverEventOnce(seen, evt, orgA.orgId)).toEqual({
			delivered: true,
		});
		// Duplicate delivery for orgA is ignored
		expect(deliverEventOnce(seen, evt, orgA.orgId)).toEqual({
			delivered: false,
			skippedReason: "duplicate",
		});

		const runDbA = async <T>(fn: (c: Client) => Promise<T>) => fn(db.client);
		const listedA = await listRecentEvents(orgA, runDbA, { limit: 10 });
		const listedB = await listRecentEvents(orgB, runDbA, { limit: 10 });
		expect(listedA.events).toHaveLength(1);
		expect(listedB.events).toHaveLength(0);
	});

	it("blocks unsafe webhook URLs (HTTP, localhost, private IPs)", () => {
		expect(isSafeWebhookUrl("https://hooks.example.com/stockroom").safe).toBe(
			true,
		);
		expect(isSafeWebhookUrl("http://hooks.example.com/stockroom").safe).toBe(
			false,
		);
		expect(isSafeWebhookUrl("https://localhost/hook").safe).toBe(false);
		expect(isSafeWebhookUrl("https://127.0.0.1/hook").safe).toBe(false);
		expect(isSafeWebhookUrl("https://10.0.0.5/hook").safe).toBe(false);
		expect(isSafeWebhookUrl("https://169.254.169.254/latest").safe).toBe(false);
	});
});

