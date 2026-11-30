import { buildTodayMealsMessage } from "../cron/meals";
import { lisbonNow } from "../time";

/**
 * Manual menu lookup, triggered by the /ementa command.
 *
 * Shares the fetch/format path with the scheduled post, but always answers
 * (no KV dedupe, no time window) and posts into the space the command came from.
 */
export async function ementaCommand(_env: Env): Promise<string> {
	const now = lisbonNow();

	try {
		const message = await buildTodayMealsMessage(now.iso);
		return (
			message ??
			"🤷 Ainda não há ementas publicadas para hoje. Tenta mais tarde."
		);
	} catch (err) {
		console.error("Ementa check failed:", err);
		return "⚠️ Não consegui obter as ementas agora - tenta mais tarde.";
	}
}
