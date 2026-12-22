import { postToSpace } from "../chat/post";
import { readFromKV, saveToKV } from "../database";
import { buildTodayMealsPayload } from "../meals/service";
import { lisbonNow } from "../time";

/** KV key holding the `YYYY-MM-DD` of the last day a menu was posted. */
const LAST_SENT_KEY = "meals_last_sent_date";

/** Local hour the message should go out at (Europe/Lisbon). */
const SEND_HOUR = 10;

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
