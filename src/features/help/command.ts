import { createCardMessage, html } from "../../chat/cards";
import type { Command } from "../../commands/types";

export const helpCommand: Command = {
	id: 1,
	name: "/help",
	description: "Show this message",
	execute({ commands }) {
		return createCardMessage({
			id: "help",
			title: "NI Bot",
			subtitle: "Available commands",
			fallbackText: `NI Bot commands: ${commands.map(({ name }) => name).join(", ")}`,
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
