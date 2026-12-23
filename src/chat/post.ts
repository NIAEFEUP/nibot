import type { ChatPayload, ChatTextMessage } from "./message";

const REQUEST_TIMEOUT_MS = 10_000;

export type ChatDeliveryResult =
	| { ok: true }
	| { ok: false; status?: number; mentionRejected?: boolean };

/** Sends as NI Bot through the keyless Google Cloud federated credential binding. */
export async function deliverToSpace(
	env: Env,
	spaceId: string,
	message: ChatPayload | ChatTextMessage,
	requestId: string,
): Promise<ChatDeliveryResult> {
	if (!spaceId || !/^[A-Za-z0-9_-]+$/.test(spaceId) || !env.GOOGLE_CHAT) {
		console.error(
			"Chat space ID or federated credential binding missing or invalid",
		);
		return { ok: false };
	}

	try {
		const url = new URL(
			`https://chat.googleapis.com/v1/spaces/${spaceId}/messages`,
		);
		url.searchParams.set("requestId", requestId);
		const response = await env.GOOGLE_CHAT.fetch(url.toString(), {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(message),
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		if (response.ok) return { ok: true };
		console.error(`Chat message creation returned ${response.status}`);
		// Only fall back after an explicit mention-related validation error.
		let mentionRejected = false;
		if (response.status === 400) {
			const body = await response.text();
			mentionRejected = /\bmention(?:s|ed|ing)?\b/i.test(body);
		}
		return { ok: false, status: response.status, mentionRejected };
	} catch (error) {
		console.error(
			"Chat authentication or message delivery failed:",
			error instanceof Error ? error.message : "Unknown error",
		);
		return { ok: false };
	}
}

export async function postToSpace(
	env: Env,
	spaceId: string,
	message: ChatPayload | ChatTextMessage,
	requestId: string,
): Promise<boolean> {
	return (await deliverToSpace(env, spaceId, message, requestId)).ok;
}
