import type {
	ChatMessageResource,
	ChatPayload,
	ChatTextMessage,
} from "./message";

const REQUEST_TIMEOUT_MS = 10_000;

export type ChatDeliveryResult =
	| { ok: true; message?: ChatMessageResource }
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
		if (response.ok)
			return {
				ok: true,
				message: (await response.json().catch(() => undefined)) as
					| ChatMessageResource
					| undefined,
			};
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

async function chatRequest(
	env: Env,
	url: URL,
	method: string,
	body?: unknown,
): Promise<ChatMessageResource | null> {
	if (!env.GOOGLE_CHAT) return null;
	try {
		const response = await env.GOOGLE_CHAT.fetch(url.toString(), {
			method,
			headers: { "Content-Type": "application/json" },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		if (!response.ok) {
			console.error(`Chat message operation returned ${response.status}`);
			return null;
		}
		return (await response.json()) as ChatMessageResource;
	} catch (error) {
		console.error(
			"Chat message operation failed:",
			error instanceof Error ? error.message : "Unknown error",
		);
		return null;
	}
}

export function createChatMessage(
	env: Env,
	spaceName: string,
	message: ChatPayload | ChatTextMessage,
	requestId: string,
) {
	const match = /^spaces\/([A-Za-z0-9_-]+)$/.exec(spaceName);
	if (!match) return Promise.resolve(null);
	const url = new URL(`https://chat.googleapis.com/v1/${spaceName}/messages`);
	url.searchParams.set("requestId", requestId);
	return chatRequest(env, url, "POST", message);
}

export function updateChatMessage(
	env: Env,
	messageName: string,
	message: ChatPayload | ChatTextMessage,
) {
	if (!/^spaces\/[A-Za-z0-9_-]+\/messages\/[A-Za-z0-9_-]+$/.test(messageName))
		return Promise.resolve(null);
	const url = new URL(`https://chat.googleapis.com/v1/${messageName}`);
	url.searchParams.set("updateMask", "text" in message ? "text" : "cardsV2");
	return chatRequest(env, url, "PATCH", message);
}

export function createThreadReply(
	env: Env,
	spaceName: string,
	threadName: string,
	message: ChatTextMessage,
	requestId: string,
) {
	if (
		!/^spaces\/[A-Za-z0-9_-]+$/.test(spaceName) ||
		!/^spaces\/[A-Za-z0-9_-]+\/threads\/[A-Za-z0-9_-]+$/.test(threadName)
	)
		return Promise.resolve(null);
	const url = new URL(`https://chat.googleapis.com/v1/${spaceName}/messages`);
	url.searchParams.set("messageReplyOption", "REPLY_MESSAGE_OR_FAIL");
	url.searchParams.set("requestId", requestId);
	return chatRequest(env, url, "POST", {
		...message,
		thread: { name: threadName },
	});
}

export async function postToSpace(
	env: Env,
	spaceId: string,
	message: ChatPayload | ChatTextMessage,
	requestId: string,
): Promise<boolean> {
	return (await deliverToSpace(env, spaceId, message, requestId)).ok;
}
