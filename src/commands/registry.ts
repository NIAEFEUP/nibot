import { birthdaysCommand } from "../features/birthdays/command";
import { foodCommand } from "../features/food/command";
import { helpCommand } from "../features/help/command";
import type { Command } from "./types";

/** Single source of truth for command discovery and dispatch. */
export const commands: readonly Command[] = [
	helpCommand,
	foodCommand,
	birthdaysCommand,
];

export function createCommandRegistry(
	definitions: readonly Command[],
): ReadonlyMap<number, Command> {
	const registry = new Map<number, Command>();
	const names = new Set<string>();
	for (const command of definitions) {
		if (!Number.isInteger(command.id) || command.id < 1 || command.id > 1000) {
			throw new Error(`Invalid Chat command ID: ${command.id}`);
		}
		if (
			command.name.length > 50 ||
			!/^\/[^\s/]+$/.test(command.name) ||
			!command.description ||
			command.description.length > 50
		) {
			throw new Error(`Invalid Chat command metadata: ${command.name}`);
		}
		if (registry.has(command.id) || names.has(command.name)) {
			throw new Error(
				`Duplicate Chat command: ${command.name} (${command.id})`,
			);
		}
		registry.set(command.id, command);
		names.add(command.name);
	}
	return registry;
}

export const commandRegistry = createCommandRegistry(commands);
