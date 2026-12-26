import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function isPrivateOrSpecialHost(hostname: string): boolean {
	const lower = hostname.toLowerCase();
	if (
		lower === "localhost" ||
		lower.endsWith(".localhost") ||
		lower === "0.0.0.0" ||
		lower === "::1" ||
		lower === "[::1]"
	) {
		return true;
	}
	if (/^127\./.test(lower) || /^10\./.test(lower) || /^192\.168\./.test(lower)) {
		return true;
	}
	if (/^169\.254\./.test(lower)) {
		return true;
	}
	const m172 = /^172\.(\d+)\./.exec(lower);
	if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) {
		return true;
	}
	return false;
}

/**
 * Safe fetch transport for Client ID Metadata Documents (CIMD).
 * Refuses HTTP redirects (301/302/303/307/308), blocks special-use hosts,
 * and allows 304 Not Modified so Better Auth can revalidate cached metadata.
 */
export function createSafeMetadataFetch(
	fetcher: typeof fetch = fetch,
): ClientMetadataResourceFetch {
	return async (url, init) => {
		const targetUrl =
			typeof url === "string" || url instanceof URL ? url.toString() : url.url;
		const parsed = new URL(targetUrl);
		if (parsed.protocol !== "https:") {
			throw new Error(`CIMD metadata URL must use HTTPS: ${targetUrl}`);
		}
		if (isPrivateOrSpecialHost(parsed.hostname)) {
			throw new Error(`CIMD metadata host is not allowed: ${parsed.hostname}`);
		}

		const response = await fetcher(url, {
			...init,
			redirect: "manual",
		});

		if (REDIRECT_STATUSES.has(response.status)) {
			throw new Error(
				`CIMD metadata fetch refused redirect (${response.status}) for ${targetUrl}`,
			);
		}

		// Allow 304 Not Modified through for conditional If-None-Match revalidation.
		return response;
	};
}

export const fetchClientMetadataResource = createSafeMetadataFetch();
