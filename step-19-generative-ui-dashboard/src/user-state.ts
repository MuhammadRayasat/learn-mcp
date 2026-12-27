import { DurableObject } from "cloudflare:workers";

export interface DraftItem {
	productId: string;
	quantity: number;
}

export interface DraftOrder {
	customerId: string;
	items: DraftItem[];
	updatedAt: string;
}

export interface RateLimitResult {
	allowed: boolean;
	remaining: number;
	retryAfterSeconds: number;
}

const DRAFT_KEY = "draft_order";
const RATE_KEY = "write_rate_window";
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export class UserState extends DurableObject {
	async checkAndConsumeWriteLimit(
		limit = 20,
		windowMs = 60_000,
	): Promise<RateLimitResult> {
		const now = Date.now();
		const stored = await this.ctx.storage.get<{
			windowStart: number;
			count: number;
		}>(RATE_KEY);

		if (!stored || now - stored.windowStart >= windowMs) {
			await this.ctx.storage.put(RATE_KEY, { windowStart: now, count: 1 });
			return {
				allowed: true,
				remaining: limit - 1,
				retryAfterSeconds: 0,
			};
		}

		if (stored.count >= limit) {
			const retryAfterSeconds = Math.max(
				1,
				Math.ceil((stored.windowStart + windowMs - now) / 1000),
			);
			return {
				allowed: false,
				remaining: 0,
				retryAfterSeconds,
			};
		}

		const nextCount = stored.count + 1;
		await this.ctx.storage.put(RATE_KEY, {
			windowStart: stored.windowStart,
			count: nextCount,
		});
		return {
			allowed: true,
			remaining: limit - nextCount,
			retryAfterSeconds: 0,
		};
	}

	async addToDraft(
		customerId: string,
		productId: string,
		quantity: number,
	): Promise<DraftOrder> {
		const existing = await this.ctx.storage.get<DraftOrder>(DRAFT_KEY);
		const items =
			existing && existing.customerId === customerId ? [...existing.items] : [];

		const idx = items.findIndex((i) => i.productId === productId);
		if (idx >= 0) {
			items[idx] = {
				productId,
				quantity: items[idx]!.quantity + quantity,
			};
		} else {
			items.push({ productId, quantity });
		}

		const draft: DraftOrder = {
			customerId,
			items,
			updatedAt: new Date().toISOString(),
		};

		await this.ctx.storage.put(DRAFT_KEY, draft);
		await this.ctx.storage.setAlarm(Date.now() + DRAFT_TTL_MS);
		return draft;
	}

	async viewDraft(): Promise<DraftOrder | null> {
		return (await this.ctx.storage.get<DraftOrder>(DRAFT_KEY)) ?? null;
	}

	async clearDraft(): Promise<void> {
		await this.ctx.storage.delete(DRAFT_KEY);
		await this.ctx.storage.deleteAlarm();
	}

	override async alarm(): Promise<void> {
		await this.ctx.storage.delete(DRAFT_KEY);
	}
}

