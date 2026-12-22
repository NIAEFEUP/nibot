import type { ChatPayload } from "../chat/message";
import { postToSpace } from "../chat/post";

interface Notification {
	spaceId: string;
	stateKey: string;
	stateValue: string;
	requestId: string;
	prepare(): Promise<ChatPayload | null>;
}

/** Prepare and send only when this occurrence has not been delivered successfully. */
export async function sendScheduledNotification(
	env: Env,
	notification: Notification,
): Promise<void> {
	const { spaceId, stateKey, stateValue, requestId, prepare } = notification;
	if ((await env.APPSTATE.get(stateKey)) === stateValue) {
		console.log(`Notification already delivered: ${requestId}`);
		return;
	}
	const message = await prepare();
	if (!message) {
		console.log(`No notification to send: ${requestId}`);
		return;
	}
	if (!(await postToSpace(env, spaceId, message, requestId))) return;
	await env.APPSTATE.put(stateKey, stateValue);
	console.log(`Notification delivered: ${requestId}`);
}
