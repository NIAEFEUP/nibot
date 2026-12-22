import { fetchMultirestMenu } from "./providers/multirest";
import { fetchSasMenu } from "./providers/sas";
import type { DailyMenus, MenuResult } from "./types";

/** Fetch menus concurrently and report failures separately from unpublished menus. */
export async function fetchTodayMenus(
	dateIso: string,
	signal?: AbortSignal,
): Promise<DailyMenus> {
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
	return { dateIso, sasLunch, sasDinner, multirest };
}

function logFailure(source: string, error: unknown): MenuResult {
	console.error(`${source} menu fetch failed:`, error);
	return "error";
}
