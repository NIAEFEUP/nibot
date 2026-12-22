import { createCardMessage, html } from "../../chat/cards";
import type { Command } from "../../commands/types";

/** Placeholder until neet exposes an authenticated event creation API. */
export const scheduleCommand: Command = {
	id: 3,
	name: "/schedule",
	description: "Create a neet event (coming soon)",
	execute() {
		return createCardMessage({
			id: "schedule",
			title: "Availability scheduling",
			subtitle: "Coming soon",
			fallbackText:
				"/schedule is coming soon! It will create an availability event on neet.",
			sections: [
				{
					paragraphs: [
						html`Create an availability event on <a href="https://neet.niaefeup.pt">neet</a> and share its link in this space.`,
					],
				},
				{
					header: "Example",
					paragraphs: [html`<b>/schedule</b> Mon - Fri 8am - 6pm`],
				},
			],
		});
	},
};
