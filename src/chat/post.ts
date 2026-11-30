/**
 * Posts a message to a Google Chat space via an incoming webhook.
 *
 * Shared by the scheduled jobs and any command that needs to push a message
 * into a different space than the one the interaction came from. Incoming
 * webhooks accept both plain `text` and rich `cardsV2` payloads.
 *
 * https://developers.google.com/workspace/chat/quickstart/webhooks
 */

/** Message body accepted by an incoming webhook. */
export interface ChatPayload {
	/** Fallback text, also used in notification previews. */
	text: string;
	/** Rich card message. */
	cardsV2?: unknown[];
}

/** Hosts a webhook URL is allowed to point at (Google Chat, plus local dev). */
const ALLOWED_WEBHOOK_HOSTS = new Set([
	"chat.googleapis.com",
	"localhost",
	"127.0.0.1",
]);

/**
 * Parses and allowlists a webhook URL.
 *
 * Returns the normalized URL, or `null` when it is missing, unparsable, not
 * HTTPS (localhost excepted, for `wrangler dev`) or not a known Chat host.
 */
export function resolveWebhookUrl(rawUrl: string | undefined): string | null {
	if (!rawUrl) return null;

	try {
		const url = new URL(rawUrl);
		const isLocal =
			url.hostname === "localhost" || url.hostname === "127.0.0.1";
		const hasAllowedScheme = url.protocol === "https:" || isLocal;

		return ALLOWED_WEBHOOK_HOSTS.has(url.hostname) && hasAllowedScheme
			? url.toString()
			: null;
	} catch {
		return null;
	}
}

export async function postToSpace(
	webhookUrl: string | undefined,
	payload: ChatPayload | string,
	label = "webhook",
): Promise<boolean> {
	if (!webhookUrl) {
		console.warn(`${label} not configured, skipping notification`);
		return false;
	}

	const target = resolveWebhookUrl(webhookUrl);
	if (!target) {
		console.error(`${label} is not an allowed webhook URL, skipping`);
		return false;
	}

	const body = typeof payload === "string" ? { text: payload } : payload;

	// The target is a Cloudflare secret set by us, not user input, and it was
	// allowlisted to chat.googleapis.com by resolveWebhookUrl() above.
	// pi-lens-ignore: ts-ssrf -- validated + allowlisted webhook URL from a secret
	const res = await fetch(target, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify(body),
	});

	if (!res.ok) {
		console.error(
			`${label} returned ${res.status} ${res.statusText}: ${await res
				.text()
				.catch(() => "")}`,
		);
		return false;
	}

	return true;
}
