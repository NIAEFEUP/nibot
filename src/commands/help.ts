import type { Command } from "./types";

export const helpCommand: Command = {
	id: 1,
	name: "/help",
	description: "Show this message",
	execute({ commands }) {
		return {
			text: [
				"**NI Bot - commands**",
				"",
				...commands.map(
					({ name, description }) => `• \`${name}\` - ${description}`,
				),
			].join("\n"),
		};
	},
};
