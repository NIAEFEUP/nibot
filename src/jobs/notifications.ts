import type { ChatPayload } from "../chat/message";
import { deliverToSpace } from "../chat/post";

interface Notification {
	spaceId: string;
	requestId: string;
	prepare(): Promise<ChatPayload | null>;
	onDelivered?(
		message: { name?: string; thread?: { name?: string } } | undefined,
	): Promise<void> | void;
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
	const result = await deliverToSpace(env, spaceId, message, requestId);
	if (!result.ok) return;
	await notification.onDelivered?.(result.message);
	console.log(`Notification delivered: ${requestId}`);
}
