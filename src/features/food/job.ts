import { sendScheduledNotification } from "../../jobs/notifications";
import type { ScheduledJob } from "../../jobs/types";
import { lisbonNow } from "../../shared/dates";
import { buildMealsCard, hasPublishedMenu } from "./message";
import { initializeLunchPoll } from "./poll";
import { fetchTodayMenus } from "./service";

/** The two UTC triggers account for Lisbon's daylight saving time. */
export const dailyMealsJob: ScheduledJob = {
	name: "Daily menus",
	cron: "30 9,10 * * *",
	async execute({ env, scheduledTime, lunchPolls }) {
		const now = lisbonNow(scheduledTime);
		if ((now.hour !== 10 || now.minute !== 30) && env.MEALS_DEV_FORCE !== "1") {
			console.log(
				`Skipping menus: Lisbon time is ${now.hour}:${String(now.minute).padStart(2, "0")}`,
			);
			return;
		}
		const space = `spaces/${env.MEALS_SPACE_ID}`;
		await sendScheduledNotification(env, {
			spaceId: env.MEALS_SPACE_ID,
			requestId: `meals-${now.iso}`,
			async prepare() {
				const menus = await fetchTodayMenus(now.iso);
				return hasPublishedMenu(menus)
					? buildMealsCard(menus, { space })
					: null;
			},
			async onDelivered(message) {
				if (message?.name)
					await initializeLunchPoll(
						lunchPolls,
						now.iso,
						space,
						message.name,
						message.thread?.name,
					);
			},
		});
	},
};
