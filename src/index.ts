import { handleChatEvent } from "./chat/events";
import { verifyChatRequest } from "./chat/verify";
import { runScheduledFlutterCheck } from "./cron/flutter";
import { runScheduledMealsCheck } from "./cron/meals";

/**
 * Daily menu trigger.
 *
 * Cloudflare cron expressions are UTC, while 10:30 in Porto is 09:30 UTC in
 * summer and 10:30 UTC in winter, so both hours fire and the handler decides
 * whether it is 10:30 locally (see `runScheduledMealsCheck`).
 */
const MEALS_CRON = "30 9,10 * * *";

/** Flutter release check trigger. */
const FLUTTER_CRON = "0 */6 * * *";

/** Builds a `__scheduled` test URL, falling back to a relative one. */
function scheduledTestUrl(baseUrl: string, cron: string): string {
	try {
		const target = new URL(baseUrl);
		target.pathname = "/__scheduled";
		target.searchParams.set("cron", cron);
		return target.href;
	} catch {
		return `/__scheduled?cron=${encodeURIComponent(cron)}`;
	}
}

function statusPage(requestUrl: string): string {
	return (
		"nibot is running.\n\n" +
		'To test the scheduled handlers locally, use "wrangler dev --test-scheduled" and then:\n' +
		`- menu:    curl "${scheduledTestUrl(requestUrl, MEALS_CRON)}"\n` +
		`- flutter: curl "${scheduledTestUrl(requestUrl, FLUTTER_CRON)}"`
	);
}

export default {
	async fetch(req, env) {
		let url: URL;
		try {
			url = new URL(req.url);
		} catch {
			return new Response("Bad request", { status: 400 });
		}

		if (req.method === "POST" && url.pathname === "/chat/events") {
			if (!(await verifyChatRequest(req))) {
				return new Response("Unauthorized", { status: 401 });
			}

			const event = await req.json().catch(() => null);
			const action = await handleChatEvent(event, env);
			return new Response(JSON.stringify(action), {
				headers: { "Content-Type": "application/json" },
			});
		}

		if (req.method === "GET") {
			return new Response(statusPage(req.url));
		}

		return new Response("Not found", { status: 404 });
	},

	async scheduled(event, env, _ctx): Promise<void> {
		console.log(
			"Running scheduled handler at",
			new Date(event.scheduledTime).toISOString(),
			"for cron",
			event.cron,
		);

		if (event.cron === MEALS_CRON) {
			await runScheduledMealsCheck(env, event.scheduledTime);
			return;
		}

		if (event.cron === FLUTTER_CRON) {
			await runScheduledFlutterCheck(env);
			return;
		}

		console.warn("Unknown cron expression:", event.cron);
	},
} satisfies ExportedHandler<Env>;
