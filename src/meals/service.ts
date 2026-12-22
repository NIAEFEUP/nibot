import type { ChatPayload } from "../chat/message";
import { buildMealsCardMessage, buildMealsMessage } from "./message";
import { fetchMultirestMenu } from "./multirest";
import { fetchSasMenu } from "./sas";
import type { MenuResult } from "./types";

/**
 * Fetches today's menus from every source, tolerating individual failures.
 *
 * Individual failures are logged and reported separately from unpublished menus.
 */
export async function fetchTodayMenus(dateIso: string, signal?: AbortSignal) {
	const [sasLunch, sasDinner, multirest] = await Promise.all([
		fetchSasMenu(dateIso, "LUNCH", signal).catch((err) =>
			logFailure("SAS lunch", err),
		),
		fetchSasMenu(dateIso, "DINNER", signal).catch((err) =>
			logFailure("SAS dinner", err),
		),
		fetchMultirestMenu(dateIso, signal).catch((err) =>
			logFailure("Multirest", err),
		),
	]);

	return { sasLunch, sasDinner, multirest };
}

function logFailure(source: string, err: unknown): MenuResult {
	console.error(`${source} menu fetch failed:`, err);
	return "error";
}

/** Today's message as a Cards v2 payload, or `null` when nothing is published. */
export async function buildTodayMealsPayload(
	dateIso: string,
): Promise<ChatPayload | null> {
	const { sasLunch, sasDinner, multirest } = await fetchTodayMenus(dateIso);
	return buildMealsCardMessage({ dateIso, sasLunch, sasDinner, multirest });
}

/** Today's message as plain text, including availability and error states. */
export async function buildTodayMealsMessage(
	dateIso: string,
	signal?: AbortSignal,
): Promise<string> {
	const { sasLunch, sasDinner, multirest } = await fetchTodayMenus(
		dateIso,
		signal,
	);
	return buildMealsMessage({ dateIso, sasLunch, sasDinner, multirest });
}
