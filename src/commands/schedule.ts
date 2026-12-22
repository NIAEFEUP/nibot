import type { Command } from "./types";

/** Placeholder until neet exposes an authenticated event creation API. */
export const scheduleCommand: Command = {
	id: 3,
	name: "/schedule",
	description: "Create a neet event (coming soon)",
	execute() {
		return {
			text:
				"🛠️ `/schedule` is coming soon!\n\n" +
				"It will create an availability event on " +
				"[neet](https://neet.niaefeup.pt) and share the link here, " +
				"e.g. `/schedule Mon - Fri 8am - 6pm`.",
		};
	},
};
