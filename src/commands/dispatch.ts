import { noticeCard } from "../chat/cards";
import type { ChatPayload } from "../chat/message";
import { commandRegistry, commands } from "./registry";
import type { Command, CommandContext } from "./types";

/** Leave time for inbound request verification and JSON response serialization. */
const COMMAND_TIMEOUT_MS = 20_000;
type CommandInput = Omit<CommandContext, "signal" | "commands">;

/** Google can include the slash command itself in argumentText. */
function normalizeArguments(text: string, name: string): string {
	const trimmed = text.trim();
	const firstWord = trimmed.split(/\s/, 1)[0];
	return firstWord === name ? trimmed.slice(name.length).trim() : trimmed;
}

/** Central execution, cancellation, and user-facing error handling. */
export async function executeCommand(
	command: Command,
	input: CommandInput,
	timeoutMs = COMMAND_TIMEOUT_MS,
): Promise<ChatPayload> {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | null = null;
	try {
		const deadline = new Promise<never>((_, reject) => {
			timer = setTimeout(() => {
				const error = new Error("Command execution timed out");
				controller.abort(error);
				reject(error);
			}, timeoutMs);
		});
		return await Promise.race([
			deadline,
			Promise.resolve().then(() =>
				command.execute({
					...input,
					arguments: normalizeArguments(input.arguments, command.name),
					commands,
					signal: controller.signal,
				}),
			),
		]);
	} catch (error) {
		console.error(`Command ${command.name} failed:`, error);
		return noticeCard(
			command.errorTitle ?? "Command unavailable",
			command.errorMessage ??
				"Couldn't run the command right now. Try again later.",
		);
	} finally {
		clearTimeout(timer);
	}
}

export async function dispatchCommand(
	commandId: number,
	input: CommandInput,
	withVisibility = false,
): Promise<
	ChatPayload | { message: ChatPayload; visibility: "private" | "public" }
> {
	const command = commandRegistry.get(commandId);
	if (!command)
		return noticeCard(
			"Unknown command",
			"Use /help to see the available commands.",
		);
	const message = await executeCommand(command, input);
	return withVisibility
		? { message, visibility: command.visibility ?? "private" }
		: message;
}
