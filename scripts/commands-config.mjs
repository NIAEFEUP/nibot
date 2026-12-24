import {
	commands,
	createCommandRegistry,
} from "../.test-build/src/commands/registry.js";

// Validate the same constraints used by command dispatch before exporting the
// registrations. This catches duplicate IDs/names and invalid metadata in CI.
createCommandRegistry(commands);

// Emits only appCommands, which can be reviewed and applied independently of the
// Chat application's identity, connection endpoints, and visibility settings.
console.log(
	JSON.stringify(
		{
			interactiveFeatureConfig: {
				appCommands: commands.map(({ id, name, description }) => ({
					commandId: id,
					commandType: "SLASH_COMMAND",
					command: name,
					description,
				})),
			},
		},
		null,
		2,
	),
);
