import type { ChatPayload } from "../chat/message";

export interface CommandMetadata {
	id: number;
	name: `/${string}`;
	description: string;
}

/** Normalized interaction context. Commands don't need to parse Google event JSON. */
export interface CommandContext {
	env: Env;
	arguments: string;
	spaceName?: string;
	threadName?: string;
	userName?: string;
	signal: AbortSignal;
	commands: readonly CommandMetadata[];
}

export interface Command extends CommandMetadata {
	/** Visibility of the synchronous command reply. Private unless explicitly public. */
	visibility?: "private" | "public";
	/** Optional localized fallback for unexpected command failures or timeouts. */
	errorTitle?: string;
	errorMessage?: string;
	execute(context: CommandContext): ChatPayload | Promise<ChatPayload>;
}
