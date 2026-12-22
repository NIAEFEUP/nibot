import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { postToSpace } from "../.test-build/src/chat/post.js";
import { runScheduledFlutterCheck } from "../.test-build/src/cron/flutter.js";
import { runScheduledMealsCheck } from "../.test-build/src/cron/meals.js";
import worker from "../.test-build/src/index.js";
import {
	buildMealsCardMessage,
	buildMealsMessage,
} from "../.test-build/src/meals/message.js";
import {
	fetchMultirestMenu,
	parseMultirestMenu,
} from "../.test-build/src/meals/multirest.js";
import { fetchSasMenu, parseSasMenu } from "../.test-build/src/meals/sas.js";
import { fetchTodayMenus } from "../.test-build/src/meals/service.js";
import { isoWeekOf, lisbonNow } from "../.test-build/src/time.js";

const dateIso = "2026-12-21";
const sas = readFileSync(new URL("fixtures/sas.html", import.meta.url), "utf8");
const multirest = readFileSync(
	new URL("fixtures/multirest.html", import.meta.url),
	"utf8",
);

function testEnv() {
	const kv = new Map();
	return {
		kv,
		env: {
			APPSTATE: {
				get: async (name) => kv.get(name),
				put: async (name, value) => kv.set(name, value),
			},
			GOOGLE_CHAT: {
				fetch: async () => {
					throw new Error("Unmocked federation request");
				},
			},
			UNI_SPACE_ID: "UNI123",
			MEALS_SPACE_ID: "FOOD123",
		},
	};
}

test("SAS parser extracts sorted dishes, decodes entities, and detects unpublished and broken pages", () => {
	assert.deepEqual(parseSasMenu(sas, dateIso)?.dishes, [
		{ category: "Sopa", dish: "Creme de legumes" },
		{ category: "Carne", dish: "Frango & arroz" },
	]);
	assert.equal(parseSasMenu(sas, "2026-12-22"), null);
	assert.equal(
		parseSasMenu("<h3>INFORMAÇÃO NÃO DISPONÍVEL</h3>", dateIso),
		null,
	);
	assert.throws(() => parseSasMenu("<html>Unexpected error</html>", dateIso));
	assert.throws(() =>
		parseSasMenu(sas.replaceAll("card-subtitle", "changed"), dateIso),
	);
});

test("Multirest parser isolates dates, sorts dishes and reads desserts", () => {
	const menu = parseMultirestMenu(multirest, dateIso);
	assert.deepEqual(menu?.dishes, [
		{ category: "Sopa", dish: "Sopa de legumes" },
		{ category: "Carne", dish: "Frango & arroz" },
	]);
	assert.deepEqual(menu?.desserts, ["Maçã"]);
	assert.equal(parseMultirestMenu(multirest, "2026-12-22"), null);
	assert.equal(parseMultirestMenu(multirest, "2026-12-27"), null);
	assert.throws(() =>
		parseMultirestMenu("<html>Unexpected error</html>", dateIso),
	);
	assert.throws(() =>
		parseMultirestMenu(multirest.replaceAll("<th>", "<td>"), dateIso),
	);
});

test("Lisbon summer, winter and DST transition dates", () => {
	for (const [instant, iso, hour] of [
		["2026-03-28T10:30:00Z", "2026-03-28", 10],
		["2026-03-29T09:30:00Z", "2026-03-29", 10],
		["2026-10-24T09:30:00Z", "2026-10-24", 10],
		["2026-10-25T10:30:00Z", "2026-10-25", 10],
		["2026-06-30T23:30:00Z", "2026-07-01", 0],
	])
		assert.deepEqual(lisbonNow(new Date(instant)), { iso, hour, minute: 30 });
});

test("ISO weeks use week-years across calendar boundaries", () => {
	assert.deepEqual(isoWeekOf("2027-01-01"), { week: 53, year: 2026 });
	assert.deepEqual(isoWeekOf("2024-12-30"), { week: 1, year: 2025 });
	assert.deepEqual(isoWeekOf("2027-01-04"), { week: 1, year: 2027 });
});

test("both providers use abort signals, including a stalled body", async (t) => {
	// Use a short real abort timer, avoiding an eight-second test wait.
	t.mock.method(AbortSignal, "timeout", (ms) => {
		assert.equal(ms, 8000);
		const controller = new AbortController();
		setTimeout(() => controller.abort(new Error("timeout")), 5);
		return controller.signal;
	});
	t.mock.method(globalThis, "fetch", async (_url, { signal }) => ({
		ok: true,
		text: () =>
			new Promise((_resolve, reject) =>
				signal.addEventListener("abort", () => reject(signal.reason), {
					once: true,
				}),
			),
	}));
	await Promise.all([
		assert.rejects(fetchSasMenu(dateIso, "LUNCH"), /timeout/),
		assert.rejects(fetchMultirestMenu(dateIso), /timeout/),
	]);
});

test("parallel requests preserve partial results and distinguish HTTP and parser failures", async (t) => {
	t.mock.method(globalThis, "fetch", async (url) => {
		if (url.includes("period=LUNCH")) return new Response(sas);
		if (url.includes("period=DINNER"))
			return new Response("error", { status: 503 });
		return new Response("unexpected markup");
	});
	const result = await fetchTodayMenus(dateIso);
	assert.equal(result.sasLunch?.source, "sas");
	assert.equal(result.sasDinner, "error");
	assert.equal(result.multirest, "error");
	const message = buildMealsMessage({ dateIso, ...result });
	assert.match(message, /Frango & arroz/);
	assert.match(message, /Não foi possível obter/);
});

test("message rendering escapes card HTML, text formatting and links and shows unavailable periods", () => {
	const input = {
		dateIso,
		sasLunch: {
			source: "sas",
			dateIso,
			dishes: [
				{
					category: "<b>*Carne*</b>",
					dish: '<a href="https://evil.example">_click_</a> & `code`',
				},
			],
			desserts: ["<img> https://evil.example"],
		},
		sasDinner: null,
		multirest: "error",
	};
	const card = JSON.stringify(buildMealsCardMessage(input));
	assert.match(card, /&lt;b&gt;/);
	assert.match(card, /&amp;/);
	assert.doesNotMatch(card, /<a|<img|https:\/\//);
	assert.match(card, /Ementa ainda não publicada/);
	assert.match(card, /Não foi possível obter/);
	const text = buildMealsMessage(input);
	assert.doesNotMatch(text, /_click_|`code`|<a|https:\/\//);
	assert.match(text, /∗Carne∗/);
	assert.match(
		buildMealsMessage({ ...input, sasLunch: null, multirest: null }),
		/Ainda não há/,
	);
	assert.match(
		buildMealsMessage({ ...input, sasLunch: "error", sasDinner: "error" }),
		/Não consegui/,
	);
});

function mockChat(t, env, deliveryStatus = 200) {
	const posts = [];
	t.mock.method(env.GOOGLE_CHAT, "fetch", async (rawUrl, options) => {
		const url = String(rawUrl);
		assert.equal(new URL(url).hostname, "chat.googleapis.com");
		assert.equal(options.method, "POST");
		assert.equal(options.headers.Authorization, undefined);
		assert.ok(options.signal instanceof AbortSignal);
		posts.push({ url, body: JSON.parse(options.body) });
		return new Response("{}", { status: deliveryStatus });
	});
	t.mock.method(globalThis, "fetch", async (rawUrl) => {
		const url = String(rawUrl);
		assert.doesNotMatch(
			url,
			/(?:chat|oauth2|sts|iamcredentials)\.googleapis\.com/,
		);
		if (url.includes("flutter_infra"))
			return Response.json({
				current_release: { stable: "a" },
				releases: [{ hash: "a", version: "3.40.0" }],
			});
		if (url.includes("githubusercontent"))
			return new Response('environment:\n  flutter: "3.38.0"');
		return new Response(url.includes("multirest") ? multirest : sas);
	});
	return posts;
}

test("scheduled dispatch uses event time, skips the wrong trigger and dedupes successful posts", async (t) => {
	const { env, kv } = testEnv();
	const posts = mockChat(t, env);
	const scheduled = (cron, instant) =>
		worker.default.scheduled({ cron, scheduledTime: Date.parse(instant) }, env);
	await scheduled("unknown", "2026-12-21T10:30:00Z");
	await scheduled("30 9,10 * * *", "2026-12-21T09:30:00Z");
	await scheduled("30 9,10 * * *", "2026-12-21T10:00:00Z");
	assert.equal(posts.length, 0);
	await scheduled("30 9,10 * * *", "2026-12-21T10:30:00Z");
	await scheduled("30 9,10 * * *", "2026-12-21T10:30:00Z");
	assert.equal(posts.length, 1);
	assert.match(
		posts[0].url,
		/spaces\/FOOD123\/messages\?requestId=meals-2026-12-21/,
	);
	assert.ok(posts[0].body.cardsV2);
	assert.equal(kv.get("meals_last_sent_date"), dateIso);
	await scheduled("0 */6 * * *", "2026-12-21T12:00:00Z");
	await scheduled("0 */6 * * *", "2026-12-21T18:00:00Z");
	assert.equal(posts.length, 2);
	assert.match(posts[1].url, /spaces\/UNI123\/messages/);
	assert.equal(kv.get("flutter_last_notified_version"), "3.40.0");
});

test("failed Chat delivery leaves both KV keys unset so retry remains possible", async (t) => {
	const { env, kv } = testEnv();
	const posts = mockChat(t, env, 500);
	await runScheduledMealsCheck(env, Date.parse("2026-12-21T10:30:00Z"));
	await runScheduledFlutterCheck(env);
	assert.equal(kv.size, 0);
	await runScheduledMealsCheck(env, Date.parse("2026-12-21T10:30:00Z"));
	assert.equal(posts.length, 3);
	assert.equal(posts[0].url, posts[2].url);
});

test("federation rejection and invalid destinations are handled without setting KV", async (t) => {
	const { env, kv } = testEnv();
	const posts = mockChat(t, env);
	assert.equal(
		await postToSpace(env, "../other", { text: "test" }, "test"),
		false,
	);
	assert.equal(posts.length, 0);
	assert.equal(
		await postToSpace(
			{ ...env, GOOGLE_CHAT: undefined },
			"FOOD123",
			{ text: "test" },
			"test",
		),
		false,
	);
	t.mock.method(env.GOOGLE_CHAT, "fetch", async () => {
		throw new Error("gcp_impersonation_denied");
	});
	await runScheduledMealsCheck(env, Date.parse("2026-12-21T10:30:00Z"));
	await runScheduledFlutterCheck(env);
	assert.equal(kv.size, 0);
});
