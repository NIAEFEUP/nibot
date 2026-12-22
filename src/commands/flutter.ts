import { saveToKV } from "../database";
import {
	buildFlutterStatusMessage,
	FLUTTER_LAST_NOTIFIED_KEY,
	fetchFlutterStatus,
} from "../flutter/status";
import type { Command } from "./types";

export const flutterCommand: Command = {
	id: 2,
	name: "/flutter",
	description: "Run the Flutter version check now",
	errorMessage:
		"⚠️ Couldn't check the Flutter version right now - try again later.",
	async execute({ env, signal }) {
		const { currentVersion, latestFlutterVersion } =
			await fetchFlutterStatus(signal);
		signal.throwIfAborted();
		// A manual check marks the latest version as notified, as before.
		await saveToKV(FLUTTER_LAST_NOTIFIED_KEY, latestFlutterVersion, env);
		return {
			text: buildFlutterStatusMessage(currentVersion, latestFlutterVersion),
		};
	},
};
