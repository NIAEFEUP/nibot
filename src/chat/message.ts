/** Shared message body used by synchronous responses and Chat API requests. */
export interface ChatPayload {
	text: string;
	cardsV2?: unknown[];
}

/** Google Workspace add-on action for replying to the current interaction. */
export function createMessageAction(message: ChatPayload) {
	return {
		hostAppDataAction: {
			chatDataAction: {
				createMessageAction: { message },
			},
		},
	};
}
