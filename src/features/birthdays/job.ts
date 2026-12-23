import type { ChatTextMessage } from "../../chat/message";
import { deliverToSpace } from "../../chat/post";
import type { ScheduledJob } from "../../jobs/types";
import { lisbonNow } from "../../shared/dates";
import {
	birthdayMessageText,
	getBirthdaySnapshot,
	isBirthdayDelivered,
	markBirthdayDelivered,
} from "./service";
import type { BirthdayPerson } from "./types";

const MIN_SEND_INTERVAL_MS = 1100;
const MAX_RATE_LIMIT_RETRIES = 2;

function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 09:00 Lisbon delivery, with hourly recovery through 11:00 local time. */
export const dailyBirthdaysJob: ScheduledJob = {
	name: "Birthday announcements",
	cron: "0 8-11 * * *",
	async execute({ env, scheduledTime }) {
		if (env.BIRTHDAYS_FEATURE !== "1") {
			console.log("Skipping birthdays: scheduled announcements are disabled");
			return;
		}
		const now = lisbonNow(scheduledTime);
		if (
			(now.hour < 9 || now.hour > 11 || now.minute !== 0) &&
			env.BIRTHDAYS_DEV_FORCE !== "1"
		) {
			console.log(
				`Skipping birthdays: Lisbon time is ${now.hour}:${String(now.minute).padStart(2, "0")}`,
			);
			return;
		}
		const snapshot = await getBirthdaySnapshot(env, now.iso);
		if (!snapshot) {
			console.warn(`No birthday snapshot found for ${now.iso}`);
			return;
		}
		const failures: unknown[] = [];
		let nextSend = 0;
		async function send(person: BirthdayPerson, requestId: string) {
			const message: ChatTextMessage = {
				text: birthdayMessageText(now.iso, person),
				markupSyntax: "MARKUP_SYNTAX_CHAT",
			};
			for (let retry = 0; ; retry++) {
				const delay = Math.max(0, nextSend - Date.now());
				if (delay > 0) await wait(delay);
				const result = await deliverToSpace(
					env,
					env.BIRTHDAYS_SPACE_ID,
					message,
					requestId,
				);
				nextSend = Date.now() + MIN_SEND_INTERVAL_MS;
				if (
					result.ok ||
					result.status !== 429 ||
					retry >= MAX_RATE_LIMIT_RETRIES
				)
					return result;
				nextSend = Date.now() + MIN_SEND_INTERVAL_MS * 2 ** (retry + 1);
			}
		}
		for (const person of snapshot.people) {
			try {
				if (await isBirthdayDelivered(env, now.iso, person.key)) continue;
				const requestId = `birthday-${now.iso}-${person.key}`;
				let result = await send(person, requestId);
				if (!result.ok && result.mentionRejected && person.chatUserId) {
					result = await send({ ...person, chatUserId: null }, requestId);
				}
				if (!result.ok)
					throw new Error(`Birthday message delivery failed: ${person.key}`);
				await markBirthdayDelivered(env, now.iso, person.key);
			} catch (error) {
				failures.push(error);
			}
		}
		if (failures.length > 0)
			throw new AggregateError(failures, "Birthday announcements failed");
		console.log(`Birthday announcements processed for ${now.iso}`);
	},
};
