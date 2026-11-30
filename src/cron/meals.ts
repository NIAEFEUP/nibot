import type { ChatPayload } from "../chat/post";
import { postToSpace } from "../chat/post";
import { readFromKV, saveToKV } from "../database";
import { buildMealsCardMessage, buildMealsMessage } from "../meals/message";
import { fetchMultirestMenu } from "../meals/multirest";
import { fetchSasMenu } from "../meals/sas";
import type { DayMenu } from "../meals/types";
import { lisbonNow } from "../time";

/** KV key holding the `YYYY-MM-DD` of the last day a menu was posted. */
const LAST_SENT_KEY = "meals_last_sent_date";

/** Local hour the message should go out at (Europe/Lisbon). */
const SEND_HOUR = 10;

/**
 * Fetches today's menus from every source, tolerating individual failures.
 *
 * A source that errors is logged and treated as "no menu today", so one broken
 * page never hides the other canteen's menu.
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

function logFailure(source: string, err: unknown): null {
	console.error(`${source} menu fetch failed:`, err);
	return null;
}

/** Today's message as a Cards v2 payload, or `null` when nothing is published. */
export async function buildTodayMealsPayload(
	dateIso: string,
): Promise<ChatPayload | null> {
	const { sasLunch, sasDinner, multirest } = await fetchTodayMenus(dateIso);
	return buildMealsCardMessage({ dateIso, sasLunch, sasDinner, multirest });
}

/** Today's message as plain text, or `null` when no source published a menu. */
export async function buildTodayMealsMessage(
	dateIso: string,
): Promise<string | null> {
	const { sasLunch, sasDinner, multirest } = await fetchTodayMenus(dateIso);
	return buildMealsMessage({ dateIso, sasLunch, sasDinner, multirest });
}

/**
 * Scheduled daily menu post.
 *
 * The cron trigger is `30 8,9 * * *` because Cloudflare crons run in UTC while
 * 10:30 in Porto is 09:30 UTC in winter and 08:30 UTC in summer: only the run
 * that lands on 10:00 locally posts, and the KV date key guards against a
 * duplicate around a DST change.
 */
export async function runScheduledMealsCheck(env: Env): Promise<void> {
	const now = lisbonNow();

	if (now.hour !== SEND_HOUR && env.MEALS_DEV_FORCE !== "1") {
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
		console.log("No menu published for", now.iso, "- nothing to post");
		return;
	}

	const sent = await postToSpace(env.MEALS_WEBHOOK, payload, "MEALS_WEBHOOK");
	if (!sent) return;

	await saveToKV(LAST_SENT_KEY, now.iso, env);
	console.log("Posted meals for", now.iso);
}

export type { DayMenu };
