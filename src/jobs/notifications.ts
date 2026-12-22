import type { ChatPayload } from "../chat/message";
import { postToSpace } from "../chat/post";

interface Notification {
	spaceId: string;
	requestId: string;
	prepare(): Promise<ChatPayload | null>;
}

/** Prepare and send a notification using the Chat API's idempotent request ID. */
export async function sendScheduledNotification(
	env: Env,
	notification: Notification,
): Promise<void> {
	const { spaceId, requestId, prepare } = notification;
	const message = await prepare();
	if (!message) {
		console.log(`No notification to send: ${requestId}`);
		return;
	}
	if (!(await postToSpace(env, spaceId, message, requestId))) return;
	console.log(`Notification delivered: ${requestId}`);
}
