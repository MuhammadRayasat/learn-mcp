import type { Client } from "pg";
import { z } from "zod";
import {
	type TenantContext,
	type TenantEnvelope,
	createTenantEnvelope,
} from "./tenant.ts";

/**
 * Event: order.created
 * Payload is intentionally small and non-PII: only orderId, total, and customerName.
 */
export interface OrderCreatedPayload {
	orderId: string;
	total: number;
	customerName: string;
}

/**
 * Event: sales.threshold_reached
 * Emitted when a company's monthly sales cross its configured threshold.
 */
export interface SalesThresholdReachedPayload {
	month: string;
	total: number;
	threshold: number;
}

export type StockroomEventType = "order.created" | "sales.threshold_reached";

export type StockroomEventPayload =
	| OrderCreatedPayload
	| SalesThresholdReachedPayload;

export interface OutboxEventMessage {
	eventId: string;
	eventType: StockroomEventType;
	payload: StockroomEventPayload;
	envelope: TenantEnvelope;
	createdAt: string;
}

export const ListRecentEventsInputSchema = z.object({
	limit: z
		.number()
		.int()
		.min(1)
		.max(50)
		.default(20)
		.describe("Maximum number of recent company events to return (default 20)."),
	eventType: z
		.enum(["order.created", "sales.threshold_reached"])
		.optional()
		.describe("Optional filter by event type."),
});

export const EmitTestEventInputSchema = z.object({
	eventType: z
		.enum(["order.created", "sales.threshold_reached"])
		.describe("Which event type to record in the transactional outbox."),
	orderId: z.string().trim().min(1).optional(),
	customerName: z.string().trim().min(1).optional(),
	total: z.number().positive(),
	threshold: z.number().positive().optional(),
	month: z
		.string()
		.regex(/^\d{4}-\d{2}$/)
		.optional(),
});

/**
 * SSRF guard for webhook delivery URLs:
 * - HTTPS only
 * - Blocks localhost, .local, IPv4 private/loopback/link-local, and IPv6 loopback/ULA
 */
export function isSafeWebhookUrl(rawUrl: string): {
	safe: boolean;
	reason?: string;
} {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		return { safe: false, reason: "Invalid URL." };
	}

	if (parsed.protocol !== "https:") {
		return { safe: false, reason: "Webhook URL must use https://." };
	}

	const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
	if (
		host === "localhost" ||
		host.endsWith(".local") ||
		host.endsWith(".internal") ||
		host === "::1" ||
		host === "0.0.0.0" ||
		host.startsWith("fc") ||
		host.startsWith("fd") ||
		host.startsWith("fe80:")
	) {
		return { safe: false, reason: "Webhook host cannot be local or private." };
	}

	const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
	if (ipv4) {
		const a = Number(ipv4[1]);
		const b = Number(ipv4[2]);
		if (
			a === 10 ||
			a === 127 ||
			a === 0 ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168)
		) {
			return {
				safe: false,
				reason: "Webhook IP cannot be in a private or loopback range.",
			};
		}
	}

	return { safe: true };
}

/**
 * Simple in-memory / per-consumer deduplicator by unique eventId.
 */
export function deliverEventOnce(
	seenEventIds: Set<string>,
	event: OutboxEventMessage,
	targetOrgId: string,
): { delivered: boolean; skippedReason?: "cross-tenant" | "duplicate" } {
	if (event.envelope.orgId !== targetOrgId) {
		return { delivered: false, skippedReason: "cross-tenant" };
	}
	if (seenEventIds.has(event.eventId)) {
		return { delivered: false, skippedReason: "duplicate" };
	}
	seenEventIds.add(event.eventId);
	return { delivered: true };
}

/**
 * Writes an event into event_outbox inside the caller's DB transaction.
 */
export async function writeEventToOutbox(
	client: Client,
	ctx: Pick<TenantContext, "orgId" | "userId">,
	eventType: StockroomEventType,
	payload: StockroomEventPayload,
	eventId: string = crypto.randomUUID(),
): Promise<OutboxEventMessage> {
	const createdAt = new Date().toISOString();
	await client.query(
		`INSERT INTO event_outbox (org_id, event_id, event_type, payload_json)
		 VALUES ($1, $2, $3, $4::jsonb)
		 ON CONFLICT (org_id, event_id) DO NOTHING`,
		[ctx.orgId, eventId, eventType, JSON.stringify(payload)],
	);

	return {
		eventId,
		eventType,
		payload,
		envelope: createTenantEnvelope(ctx),
		createdAt,
	};
}

export async function markEventPublished(
	client: Client,
	orgId: string,
	eventId: string,
): Promise<void> {
	await client.query(
		`UPDATE event_outbox
		 SET published_at = COALESCE(published_at, NOW())
		 WHERE org_id = $1 AND event_id = $2`,
		[orgId, eventId],
	);
}

/**
 * Fallback tool for clients that do not yet support the Beta MCP Events extension.
 */
export async function listRecentEvents(
	ctx: TenantContext,
	runDb: <T>(fn: (client: Client) => Promise<T>) => Promise<T>,
	options: { limit: number; eventType?: StockroomEventType },
) {
	return runDb(async (client) => {
		const res = await client.query<{
			event_id: string;
			event_type: StockroomEventType;
			payload_json: StockroomEventPayload;
			published_at: string | null;
			created_at: string;
		}>(
			options.eventType
				? `SELECT event_id, event_type, payload_json, published_at::text, created_at::text
				   FROM event_outbox
				   WHERE org_id = $1 AND event_type = $2
				   ORDER BY created_at DESC
				   LIMIT $3`
				: `SELECT event_id, event_type, payload_json, published_at::text, created_at::text
				   FROM event_outbox
				   WHERE org_id = $1
				   ORDER BY created_at DESC
				   LIMIT $2`,
			options.eventType
				? [ctx.orgId, options.eventType, options.limit]
				: [ctx.orgId, options.limit],
		);

		return {
			events: res.rows.map((r) => ({
				eventId: r.event_id,
				eventType: r.event_type,
				payload: r.payload_json,
				publishedAt: r.published_at,
				createdAt: r.created_at,
			})),
		};
	});
}

