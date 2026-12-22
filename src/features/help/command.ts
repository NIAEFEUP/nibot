import { createCardMessage, html } from "../../chat/cards";
import type { Command } from "../../commands/types";

export const helpCommand: Command = {
	id: 1,
	name: "/help",
	description: "Show this message",
	execute({ commands }) {
		return createCardMessage({
			id: "help",
			title: "NIFEUP Helper",
			subtitle: "Available commands",
			fallbackText: `NIFEUP Helper commands: ${commands.map(({ name }) => name).join(", ")}`,
			sections: [
				{
					paragraphs: commands.map(
						({ name, description }) => html`<b>${name}</b><br>${description}`,
					),
				},
			],
		});
	},
};
