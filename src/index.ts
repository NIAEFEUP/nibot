import { handleChatRequest } from "./chat/http";
import { handleBirthdaySnapshotRequest } from "./features/birthdays/ingress";
import { dispatchScheduledJobs } from "./jobs/dispatch";
import { scheduledJobs } from "./jobs/registry";

export { LunchPoll } from "./features/food/poll";

/** List local cron test commands from the same registry used to execute them. */
function statusPage(): string {
	const commands = scheduledJobs.map(({ name, cron }) => {
		const url = new URL("http://localhost:8787/__scheduled");
		url.searchParams.set("cron", cron);
		return `- ${name}: curl "${url.href}"`;
	});
	return [
		"nibot is running.",
		"",
		'To test the scheduled handlers locally, use "cf dev -- --test-scheduled" and then:',
		...commands,
	].join("\n");
}

export default {
	async fetch(req, env, ctx) {
		let url: URL;
		try {
			url = new URL(req.url);
		} catch {
			return new Response("Bad request", { status: 400 });
		}
		if (req.method === "POST" && url.pathname === "/chat/events") {
			return handleChatRequest(req, env, ctx);
		}
		if (
			req.method === "POST" &&
			url.pathname === "/internal/birthdays/snapshot"
		) {
			return handleBirthdaySnapshotRequest(req, env);
		}
		if (req.method === "GET") return new Response(statusPage());
		return new Response("Not found", { status: 404 });
	},
	async scheduled(event, env, ctx) {
		const lunchPolls = ctx?.exports
			? (ctx.exports as unknown as { LunchPoll: LunchPollNamespace }).LunchPoll
			: undefined;
		await dispatchScheduledJobs(event, env, scheduledJobs, lunchPolls);
	},
} satisfies ExportedHandler<Env>;
