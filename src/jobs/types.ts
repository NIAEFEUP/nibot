/** A scheduled feature receives the original Cloudflare trigger timestamp. */
export interface ScheduledJobContext {
	env: Env;
	scheduledTime: Date;
	lunchPolls?: LunchPollNamespace;
}

export interface ScheduledJob {
	name: string;
	cron: string;
	execute(context: ScheduledJobContext): void | Promise<void>;
}
