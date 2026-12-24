#!/usr/bin/env bash
set -euo pipefail

project=nifeup-nibot
config_dir=$(mktemp -d)
trap 'rm -rf "$config_dir"' EXIT

desired="$config_dir/desired.json"
current="$config_dir/current.json"
npm run --silent commands:config > "$desired"

read_commands() {
	gcloud beta workspace-add-ons chat-app-config describe \
		--project="$project" --format='json(interactiveFeatureConfig.appCommands)' > "$current"
}

compare_commands() {
	node --input-type=module - "$desired" "$current" <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function readCommands(path) {
	const config = JSON.parse(readFileSync(path, "utf8"));
	return (config.interactiveFeatureConfig?.appCommands ?? [])
		.map(({ commandId, commandType, command, description }) => ({
			commandId: String(commandId),
			commandType,
			command,
			description,
		}))
		.sort((left, right) => left.commandId.localeCompare(right.commandId));
}

assert.deepEqual(readCommands(process.argv[2]), readCommands(process.argv[3]));
JS
}

read_commands
if [[ "${1:-}" == "--check" ]]; then
	compare_commands
elif compare_commands 2>/dev/null; then
	echo "Google Chat commands are already up to date."
else
	gcloud beta workspace-add-ons chat-app-config update \
		--project="$project" --config-file="$desired" --quiet
	read_commands
	compare_commands
fi
