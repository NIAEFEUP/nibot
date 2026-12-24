import { scheduledJobs } from "./registry";
import type { ScheduledJob } from "./types";

/** A trigger may be shared by multiple jobs; one failure does not suppress another. */
export async function dispatchScheduledJobs(
	event: { cron: string; scheduledTime: number },
	env: Env,
	jobs: readonly ScheduledJob[] = scheduledJobs,
	lunchPolls?: LunchPollNamespace,
): Promise<void> {
	const scheduledTime = new Date(event.scheduledTime);
	console.log(
		`Scheduled event ${event.cron} at ${scheduledTime.toISOString()}`,
	);
	const matching = jobs.filter(({ cron }) => cron === event.cron);
	if (matching.length === 0) {
		console.warn("Unknown cron expression:", event.cron);
		return;
	}
	const results = await Promise.allSettled(
		matching.map(async (job) => {
			try {
				await job.execute({ env, scheduledTime, lunchPolls });
			} catch (error) {
				console.error(`Scheduled job ${job.name} failed:`, error);
				throw error;
			}
		}),
	);
	const failures = results.flatMap((result) =>
		result.status === "rejected" ? [result.reason] : [],
	);
	if (failures.length > 0)
		throw new AggregateError(failures, "Scheduled jobs failed");
}
