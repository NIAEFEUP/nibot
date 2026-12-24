import { dailyBirthdaysJob } from "../features/birthdays/job";
import { dailyMealsJob } from "../features/food/job";
import type { ScheduledJob } from "./types";

/** All scheduled features. Register their cron expressions in cloudflare.config.ts too. */
export const scheduledJobs: readonly ScheduledJob[] = [
	dailyMealsJob,
	dailyBirthdaysJob,
];
