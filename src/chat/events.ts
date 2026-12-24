/** Routes Google Workspace add-on events and returns synchronous DataActions. */
import { dispatchCommand } from "../commands/dispatch";
import { castLunchVote } from "../features/food/poll";
import { lisbonNow } from "../shared/dates";
import { createCardMessage, html, noticeCard } from "./cards";
import { createMessageAction } from "./message";

interface ChatEvent {
	chat?: {
		addedToSpacePayload?: unknown;
		removedFromSpacePayload?: unknown;
		messagePayload?: unknown;
		space?: { name?: string };
		buttonClickedPayload?: { message?: { space?: { name?: string } } };
		user?: { name?: string; displayName?: string };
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
	lunchPolls?: LunchPollNamespace,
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
	const action = (
		body as {
			commonEventObject?: {
				parameters?: Record<string, string>;
				user?: { name?: string; displayName?: string };
			};
			chat?: {
				user?: { name?: string; displayName?: string };
				space?: { name?: string };
			};
		}
	)?.commonEventObject;
	const parameters = action?.parameters;
	if (parameters?.date && parameters.space && parameters.location) {
		const date = parameters.date;
		const identity = chat.user?.name ?? action?.user?.name;
		const space =
			payload?.space?.name ??
			chat.space?.name ??
			chat.buttonClickedPayload?.message?.space?.name;
		if (date !== lisbonNow().iso || space !== parameters.space || !identity)
			return {};
		await castLunchVote(lunchPolls, {
			date,
			space,
			user: identity,
			displayName:
				chat.user?.displayName ?? action?.user?.displayName ?? identity,
			location: parameters.location,
		});
		return {};
	}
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
