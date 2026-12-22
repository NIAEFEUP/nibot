import type { ChatPayload } from "../chat/post";
import { postToSpace } from "../chat/post";
import { readFromKV, saveToKV } from "../database";
import { buildMealsCardMessage, buildMealsMessage } from "../meals/message";
import { fetchMultirestMenu } from "../meals/multirest";
import { fetchSasMenu } from "../meals/sas";
import type { MenuResult } from "../meals/types";
import { lisbonNow } from "../time";

/** KV key holding the `YYYY-MM-DD` of the last day a menu was posted. */
const LAST_SENT_KEY = "meals_last_sent_date";

/** Local hour the message should go out at (Europe/Lisbon). */
const SEND_HOUR = 10;

/**
 * Fetches today's menus from every source, tolerating individual failures.
 *
 * Individual failures are logged and reported separately from unpublished menus.
 */
export async function fetchTodayMenus(dateIso: string) {
	const [sasLunch, sasDinner, multirest] = await Promise.all([
		fetchSasMenu(dateIso, "LUNCH").catch((err) => logFailure("SAS lunch", err)),
		fetchSasMenu(dateIso, "DINNER").catch((err) =>
			logFailure("SAS dinner", err),
		),
		fetchMultirestMenu(dateIso).catch((err) => logFailure("Multirest", err)),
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
export async function buildTodayMealsMessage(dateIso: string): Promise<string> {
	const { sasLunch, sasDinner, multirest } = await fetchTodayMenus(dateIso);
	return buildMealsMessage({ dateIso, sasLunch, sasDinner, multirest });
}

/**
 * Scheduled daily menu post.
 *
 * The cron trigger is `30 9,10 * * *` because Cloudflare crons run in UTC while
 * 10:30 in Porto is 10:30 UTC in winter and 09:30 UTC in summer: only the run
 * that lands on 10:30 locally posts, and the KV date key guards against a
 * duplicate around a DST change.
 */
export async function runScheduledMealsCheck(
	env: Env,
	scheduledTime: number,
): Promise<void> {
	const now = lisbonNow(new Date(scheduledTime));

	if (
		(now.hour !== SEND_HOUR || now.minute !== 30) &&
		env.MEALS_DEV_FORCE !== "1"
	) {
		console.log(
			`Skipping meals post: it is ${now.hour}:${String(now.minute).padStart(2, "0")} in Lisbon, not ${SEND_HOUR}:30`,
		);
		return;
	}

	const lastSent = await readFromKV(LAST_SENT_KEY, env);
	if (lastSent === now.iso) {
		console.log("Meals already posted for", now.iso);
		return;
	}

	const payload = await buildTodayMealsPayload(now.iso);
	if (!payload) {
		console.log("No available menu for", now.iso, "- nothing to post");
		return;
	}

	const sent = await postToSpace(
		env,
		env.MEALS_SPACE_ID,
		payload,
		`meals-${now.iso}`,
	);
	if (!sent) return;

	await saveToKV(LAST_SENT_KEY, now.iso, env);
	console.log("Posted meals for", now.iso);
}
