/** Routes Google Workspace add-on events and returns synchronous DataActions. */
import { dispatchCommand } from "../commands/dispatch";
import { createCardMessage, html, noticeCard } from "./cards";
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
		return createMessageAction(
			createCardMessage({
				id: "welcome",
				title: "Welcome to NI Bot",
				fallbackText: "Hi, I'm NI Bot! Type /help to see what I can do.",
				sections: [
					{
						paragraphs: [
							html`<b>Hi! 👋</b><br>I'm NI Bot. Type <b>/help</b> to see what I can do.`,
						],
					},
				],
			}),
		);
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
		const result = await dispatchCommand(
			commandId,
			{
				env,
				arguments: typeof text === "string" ? text : "",
				spaceName: payload.space?.name,
				threadName: payload.thread?.name ?? payload.message?.thread?.name,
				userName: chat.user?.name,
			},
			true,
		);
		if ("message" in result) {
			return createMessageAction(
				result.message,
				result.visibility === "private" ? chat.user?.name : undefined,
			);
		}
		return createMessageAction(result);
	}
	if (chat.messagePayload) {
		return createMessageAction(
			noticeCard("NI Bot", "Try /help to see what I can do."),
		);
	}
	return {};
}
