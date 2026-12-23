/** Cards v2 subset used by NI Bot, with plain-text fallback for notifications. */
export interface ChatPayload {
	fallbackText: string;
	cardsV2: {
		cardId: string;
		card: {
			header: { title: string; subtitle?: string };
			sections: {
				header?: string;
				widgets: { textParagraph: { text: string } }[];
			}[];
		};
	}[];
}

/** Plain text allows asynchronous Chat API messages to contain user mentions. */
export interface ChatTextMessage {
	text: string;
	markupSyntax: "MARKUP_SYNTAX_CHAT";
}

/** Google Workspace add-on action for replying to the current interaction. */
export function createMessageAction(
	message: ChatPayload,
	privateMessageViewer?: string,
) {
	return {
		hostAppDataAction: {
			chatDataAction: {
				createMessageAction: {
					message: privateMessageViewer
						? {
								...message,
								privateMessageViewer: { name: privateMessageViewer },
							}
						: message,
				},
			},
		},
	};
}
