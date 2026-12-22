import yaml from "js-yaml";

interface FlutterRelease {
	hash: string;
	channel: string;
	version: string;
	dart_sdk_version: string;
	dart_sdk_arch: string;
	release_date: string;
	archive: string;
	sha256: string;
}

interface FlutterReleasesJSON {
	base_url: string;
	current_release: {
		beta: string;
		dev: string;
		stable: string;
	};
	releases: FlutterRelease[];
}
export async function getLatestFlutterStableVersion(
	signal?: AbortSignal,
): Promise<string> {
	const timeout = AbortSignal.timeout(8_000);
	const res = await fetch(
		"https://storage.googleapis.com/flutter_infra_release/releases/releases_linux.json",
		{ signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
	);

	if (!res.ok) {
		throw new Error(
			`Failed to fetch releases: ${res.status}, ${res.statusText}`,
		);
	}

	const data: FlutterReleasesJSON = await res.json();

	const stableHash = data.current_release.stable;
	const latestRelease = data.releases.find((r) => r.hash === stableHash);
	if (!latestRelease) throw new Error("Stable release not found");

	const latestVersion = latestRelease.version;

	return latestVersion;
}

interface PubspecYaml {
	environment?: {
		flutter?: string;
		[key: string]: unknown;
	};
	[key: string]: unknown;
}

export async function getCurrentFlutterVersionFromPubspec(
	signal?: AbortSignal,
): Promise<string> {
	const pubspecUrl =
		"https://raw.githubusercontent.com/NIAEFEUP/uni/refs/heads/develop/packages/uni_app/pubspec.yaml";
	const timeout = AbortSignal.timeout(8_000);
	const pubspecRes = await fetch(pubspecUrl, {
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	if (!pubspecRes.ok) throw new Error("Failed to fetch pubspec.yaml");

	const pubspecText = await pubspecRes.text();

	const pubspecData = yaml.load(pubspecText) as PubspecYaml;

	const currentVersion = pubspecData.environment?.flutter;

	if (!currentVersion) {
		throw new Error("Could not find Flutter version in pubspec.yaml");
	}

	return currentVersion;
}
