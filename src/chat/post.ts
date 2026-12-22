import type { ChatPayload, ChatTextMessage } from "./message";

const REQUEST_TIMEOUT_MS = 10_000;

/** Sends as NI Bot through the keyless Google Cloud federated credential binding. */
export async function postToSpace(
	env: Env,
	spaceId: string,
	message: ChatPayload | ChatTextMessage,
	requestId: string,
): Promise<boolean> {
	if (!spaceId || !/^[A-Za-z0-9_-]+$/.test(spaceId) || !env.GOOGLE_CHAT) {
		console.error(
			"Chat space ID or federated credential binding missing or invalid",
		);
		return false;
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
		if (!response.ok) {
			console.error(`Chat message creation returned ${response.status}`);
			return false;
		}
		return true;
	} catch (error) {
		// The binding reports federation error codes without exposing credentials.
		console.error(
			"Chat authentication or message delivery failed:",
			error instanceof Error ? error.message : "Unknown error",
		);
		return false;
	}
}
