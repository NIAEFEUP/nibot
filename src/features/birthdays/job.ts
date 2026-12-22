import type { ChatTextMessage } from "../../chat/message";
import { postToSpace } from "../../chat/post";
import type { ScheduledJob } from "../../jobs/types";
import { lisbonNow } from "../../shared/dates";
import {
	birthdayMessageText,
	getBirthdaySnapshot,
	isBirthdayDelivered,
	markBirthdayDelivered,
} from "./service";

/** 08:00 and 09:00 UTC cover 09:00 Europe/Lisbon through DST changes. */
export const dailyBirthdaysJob: ScheduledJob = {
	name: "Birthday announcements",
	cron: "0 8,9 * * *",
	async execute({ env, scheduledTime }) {
		const now = lisbonNow(scheduledTime);
		if (
			(now.hour !== 9 || now.minute !== 0) &&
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
		if (snapshot.people.length === 0) {
			console.log(`No birthdays to announce for ${now.iso}`);
			return;
		}

		const deliveries = await Promise.allSettled(
			snapshot.people.map(async (person) => {
				if (await isBirthdayDelivered(env, now.iso, person.key)) return;
				const message: ChatTextMessage = {
					text: birthdayMessageText(now.iso, person, snapshot.phrases),
					markupSyntax: "MARKUP_SYNTAX_CHAT",
				};
				const requestId = `birthday-${now.iso}-${person.key}`;
				if (
					!(await postToSpace(env, env.BIRTHDAYS_SPACE_ID, message, requestId))
				) {
					throw new Error(`Birthday message delivery failed: ${person.key}`);
				}
				await markBirthdayDelivered(env, now.iso, person.key);
			}),
		);
		const failures = deliveries.flatMap((result) =>
			result.status === "rejected" ? [result.reason] : [],
		);
		if (failures.length > 0)
			throw new AggregateError(failures, "Birthday announcements failed");
		console.log(`Birthday announcements processed for ${now.iso}`);
	},
};
