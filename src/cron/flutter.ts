import { postToSpace } from "../chat/post";
import { readFromKV, saveToKV } from "../database";
import {
	buildFlutterStatusMessage,
	FLUTTER_LAST_NOTIFIED_KEY,
	fetchFlutterStatus,
} from "../flutter/status";

/**
 * Scheduled check, runs every 6 hours via the cron trigger.
 *
 * Stays silent unless a new Flutter stable version is out AND the UNI
 * project is still behind, and only notifies once per release (deduped
 * with the `flutter_last_notified_version` KV key).
 */
export async function runScheduledFlutterCheck(env: Env): Promise<void> {
	const { currentVersion, latestFlutterVersion } = await fetchFlutterStatus();

	console.log("Latest Flutter stable version:", latestFlutterVersion);
	console.log("Current Flutter version in pubspec.yaml:", currentVersion);

	const lastNotifiedVersion = await readFromKV(FLUTTER_LAST_NOTIFIED_KEY, env);
	console.log("Last notified version:", lastNotifiedVersion);

	if (lastNotifiedVersion === latestFlutterVersion) {
		console.log("Already notified for version", latestFlutterVersion);
		return;
	}
	if (currentVersion === latestFlutterVersion) {
		console.log("Project is up to date. No notification sent.");
		return;
	}

	const message = {
		text: buildFlutterStatusMessage(currentVersion, latestFlutterVersion),
	};
	const sent = await postToSpace(
		env,
		env.UNI_SPACE_ID,
		message,
		`flutter-${latestFlutterVersion}`,
	);
	if (!sent) return;
	await saveToKV(FLUTTER_LAST_NOTIFIED_KEY, latestFlutterVersion, env);
}
