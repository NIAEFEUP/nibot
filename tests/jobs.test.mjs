import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { noticeCard } from "../.test-build/src/chat/cards.js";
import { postToSpace } from "../.test-build/src/chat/post.js";
import { buildMealsCard } from "../.test-build/src/features/food/message.js";
import { fetchTodayMenus } from "../.test-build/src/features/food/service.js";
import worker from "../.test-build/src/index.js";
import { dispatchScheduledJobs } from "../.test-build/src/jobs/dispatch.js";
import { sendScheduledNotification } from "../.test-build/src/jobs/notifications.js";
import { scheduledJobs } from "../.test-build/src/jobs/registry.js";

const dateIso = "2026-12-21";
const sas = readFileSync(new URL("fixtures/sas.html", import.meta.url), "utf8");
const multirest = readFileSync(
	new URL("fixtures/multirest.html", import.meta.url),
	"utf8",
);
const mealsCron = "30 9,10 * * *";
const scheduledTime = Date.parse(`${dateIso}T10:30:00Z`);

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
			MEALS_SPACE_ID: "FOOD123",
		},
	};
}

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
	t.mock.method(globalThis, "fetch", async (url) => {
		if (String(url).includes("multirest.eu")) return new Response(multirest);
		if (String(url).includes("sas.up.pt")) return new Response(sas);
		assert.fail(`Unexpected request: ${url}`);
	});
	return posts;
}

test("scheduled job registry matches Wrangler triggers", () => {
	const config = readFileSync(
		new URL("../wrangler.jsonc", import.meta.url),
		"utf8",
	);
	const match = config.match(/"crons"\s*:\s*(\[[^\]]*\])/);
	assert.ok(match);
	assert.deepEqual(JSON.parse(match[1]), [
		...new Set(scheduledJobs.map(({ cron }) => cron)),
	]);
	assert.deepEqual(
		scheduledJobs.map(({ name }) => name),
		["Daily menus"],
	);
});

test("scheduled dispatcher handles shared triggers independently and reports failures", async () => {
	const { env } = testEnv();
	const seen = [];
	const jobs = [
		{
			name: "broken",
			cron: mealsCron,
			async execute() {
				throw new Error("broken");
			},
		},
		{
			name: "working",
			cron: mealsCron,
			execute({ scheduledTime: time }) {
				seen.push(time.getTime());
			},
		},
		{
			name: "different",
			cron: "0 1 * * *",
			execute() {
				assert.fail("Wrong cron executed");
			},
		},
	];
	await assert.rejects(
		dispatchScheduledJobs({ cron: mealsCron, scheduledTime }, env, jobs),
		AggregateError,
	);
	assert.deepEqual(seen, [scheduledTime]);
	await dispatchScheduledJobs({ cron: "unknown", scheduledTime }, env, jobs);
	assert.deepEqual(seen, [scheduledTime]);
});

test("scheduled meal posts use Lisbon event time, same HTML card and existing KV deduplication", async (t) => {
	const { env, kv } = testEnv();
	const posts = mockChat(t, env);
	const run = (cron, instant) =>
		worker.default.scheduled({ cron, scheduledTime: Date.parse(instant) }, env);
	await run("unknown", `${dateIso}T10:30:00Z`);
	await run("0 */6 * * *", `${dateIso}T12:00:00Z`);
	await run(mealsCron, `${dateIso}T09:30:00Z`);
	await run(mealsCron, `${dateIso}T10:00:00Z`);
	assert.equal(posts.length, 0);
	await run(mealsCron, `${dateIso}T10:30:00Z`);
	await run(mealsCron, `${dateIso}T10:30:00Z`);
	assert.equal(posts.length, 1);
	assert.match(
		posts[0].url,
		/spaces\/FOOD123\/messages\?requestId=meals-2026-12-21/,
	);
	assert.deepEqual(
		posts[0].body,
		JSON.parse(JSON.stringify(buildMealsCard(await fetchTodayMenus(dateIso)))),
	);
	assert.match(JSON.stringify(posts[0].body), /<b>Sopa<\/b>/);
	assert.doesNotMatch(JSON.stringify(posts[0].body), /Sobremesas|Maçã/);
	assert.equal(kv.get("meals_last_sent_date"), dateIso);
});

test("daily delivery skips completely unavailable menus without storing state", async (t) => {
	const { env, kv } = testEnv();
	t.mock.method(globalThis, "fetch", async (url) =>
		String(url).includes("multirest.eu")
			? new Response('<div class="multirest_meals"></div>')
			: new Response("<h3>INFORMAÇÃO NÃO DISPONÍVEL</h3>"),
	);
	await worker.default.scheduled({ cron: mealsCron, scheduledTime }, env);
	assert.equal(kv.size, 0);
});

test("failed Chat delivery preserves state so scheduled delivery can be retried", async (t) => {
	const { env, kv } = testEnv();
	const posts = mockChat(t, env, 500);
	await worker.default.scheduled({ cron: mealsCron, scheduledTime }, env);
	await worker.default.scheduled({ cron: mealsCron, scheduledTime }, env);
	assert.equal(kv.size, 0);
	assert.equal(posts.length, 2);
	assert.equal(posts[0].url, posts[1].url);
});

test("shared delivery skips preparation for an already delivered state and handles federation rejection", async (t) => {
	const { env, kv } = testEnv();
	const posts = mockChat(t, env);
	const message = noticeCard("Test", "A message");
	assert.equal(await postToSpace(env, "../other", message, "test"), false);
	assert.equal(
		await postToSpace(
			{ ...env, GOOGLE_CHAT: undefined },
			"FOOD123",
			message,
			"test",
		),
		false,
	);
	assert.equal(posts.length, 0);
	const plan = {
		spaceId: "FOOD123",
		stateKey: "test_last",
		stateValue: "1",
		requestId: "test-1",
		prepare: async () => message,
	};
	await sendScheduledNotification(env, plan);
	assert.equal(kv.get("test_last"), "1");
	await sendScheduledNotification(env, {
		...plan,
		prepare: async () => {
			assert.fail("Already delivered notification was prepared");
		},
	});
	t.mock.method(env.GOOGLE_CHAT, "fetch", async () => {
		throw new Error("gcp_impersonation_denied");
	});
	await sendScheduledNotification(env, {
		...plan,
		stateValue: "2",
		requestId: "test-2",
	});
	assert.equal(kv.get("test_last"), "1");
});

test("the daily job selects the correct UTC run on both DST transition days", async (t) => {
	const { env, kv } = testEnv();
	const posts = mockChat(t, env);
	let fixtureSas = sas;
	let fixtureMultirest = multirest;
	t.mock.method(
		globalThis,
		"fetch",
		async (url) =>
			new Response(
				String(url).includes("multirest.eu") ? fixtureMultirest : fixtureSas,
			),
	);
	for (const [iso, portugueseDate, numericDate, rightHour, wrongHour] of [
		["2026-03-29", "29 de março de 2026", "29/03/2026", "09", "10"],
		["2026-10-25", "25 de outubro de 2026", "25/10/2026", "10", "09"],
	]) {
		fixtureSas = sas.replace("21 de dezembro de 2026", portugueseDate);
		fixtureMultirest = multirest.replaceAll("21/12/2026", numericDate);
		const before = posts.length;
		await worker.default.scheduled(
			{
				cron: mealsCron,
				scheduledTime: Date.parse(`${iso}T${wrongHour}:30:00Z`),
			},
			env,
		);
		assert.equal(posts.length, before);
		await worker.default.scheduled(
			{
				cron: mealsCron,
				scheduledTime: Date.parse(`${iso}T${rightHour}:30:00Z`),
			},
			env,
		);
		assert.equal(posts.length, before + 1);
		assert.equal(kv.get("meals_last_sent_date"), iso);
	}
});
