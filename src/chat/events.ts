/** Routes Google Workspace add-on events and returns synchronous DataActions. */
import { dispatchCommand } from "../commands/dispatch";
import { createMessageAction } from "./message";

interface ChatEvent {
	chat?: {
		user?: { name?: string };
		addedToSpacePayload?: unknown;
		removedFromSpacePayload?: unknown;
		messagePayload?: unknown;
		appCommandPayload?: {
			appCommandMetadata?: { appCommandId?: number | string };
			space?: { name?: string };
			thread?: { name?: string };
			message?: {
				argumentText?: string;
				text?: string;
				thread?: { name?: string };
			};
		};
	};
}

export async function handleChatEvent(
	body: unknown,
	env: Env,
): Promise<Record<string, unknown>> {
	const chat = (body as ChatEvent | null)?.chat;
	if (!chat) return {};

	if (chat.addedToSpacePayload) {
		return createMessageAction({
			text: "Hi, I'm **NI Bot** 👋 Type `/help` to see what I can do.",
		});
	}
	if (chat.removedFromSpacePayload) return {};

	const payload = chat.appCommandPayload;
	if (payload) {
		const id = payload.appCommandMetadata?.appCommandId;
		const commandId =
			typeof id === "number" || typeof id === "string"
				? Number(id)
				: Number.NaN;
		const text = payload.message?.argumentText ?? payload.message?.text;
		const message = await dispatchCommand(commandId, {
			env,
			arguments: typeof text === "string" ? text : "",
			spaceName: payload.space?.name,
			threadName: payload.thread?.name ?? payload.message?.thread?.name,
			userName: chat.user?.name,
		});
		return createMessageAction(message);
	}
	if (chat.messagePayload) {
		return createMessageAction({ text: "Try `/help` to see what I can do." });
	}
	return {};
}
