import {
	getCurrentFlutterVersionFromPubspec,
	getLatestFlutterStableVersion,
} from "../version-fetcher";

export const FLUTTER_LAST_NOTIFIED_KEY = "flutter_last_notified_version";

export interface FlutterStatus {
	currentVersion: string;
	latestFlutterVersion: string;
}

export async function fetchFlutterStatus(
	signal?: AbortSignal,
): Promise<FlutterStatus> {
	const [latestFlutterVersion, currentVersion] = await Promise.all([
		getLatestFlutterStableVersion(signal),
		getCurrentFlutterVersionFromPubspec(signal),
	]);
	return { currentVersion, latestFlutterVersion };
}

export function buildFlutterStatusMessage(
	currentVersion: string,
	latestFlutterVersion: string,
): string {
	if (currentVersion === latestFlutterVersion) {
		return (
			"✅ **Flutter Version Check**\n\n" +
			`• Latest stable: **${latestFlutterVersion}**\n` +
			`• UNI's version: **${currentVersion}**\n\n` +
			"🎉 UNI is up to date!"
		);
	}

	return (
		"🚀 **Flutter Version Check**\n\n" +
		`• Latest stable: **${latestFlutterVersion}**\n` +
		`• UNI's version: **${currentVersion}**\n\n` +
		"⚠️ **Update available!** UNI is behind."
	);
}
