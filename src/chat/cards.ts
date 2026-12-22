import { escapeHtml } from "../shared/html";
import type { ChatPayload } from "./message";

interface CardSection {
	/** Optional plain-text section heading rendered by Google Chat. */
	header?: string;
	/** HTML-formatted paragraphs. Construct these with the html template tag. */
	paragraphs: readonly string[];
}

interface CardOptions {
	id: string;
	title: string;
	subtitle?: string;
	fallbackText: string;
	sections: readonly CardSection[];
}

/** Static markup is trusted; interpolated plain text is escaped and made non-linking. */
export function html(
	strings: TemplateStringsArray,
	...values: string[]
): string {
	let result = strings[0];
	for (const [index, value] of values.entries()) {
		const plain = value.replace(/[.:@]/g, "$&\u200b");
		result += escapeHtml(plain) + strings[index + 1];
	}
	return result;
}

/** Creates the same Cards v2 layout for interactions and scheduled messages. */
export function createCardMessage(options: CardOptions): ChatPayload {
	return {
		fallbackText: options.fallbackText,
		cardsV2: [
			{
				cardId: options.id,
				card: {
					header: { title: options.title, subtitle: options.subtitle },
					sections: options.sections.map(({ header, paragraphs }) => ({
						header,
						widgets: paragraphs.map((text) => ({ textParagraph: { text } })),
					})),
				},
			},
		],
	};
}

/** Standard compact card for guidance, status, or an actionable error. */
export function noticeCard(title: string, detail: string): ChatPayload {
	return createCardMessage({
		id: "notice",
		title,
		fallbackText: `${title} — ${detail}`,
		sections: [{ paragraphs: [html`${detail}`] }],
	});
}
