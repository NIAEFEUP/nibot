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
	const values = new Map();
	return {
		env: {
			BIRTHDAYS_STATE: {
				get: async (key) => values.get(key) ?? null,
				put: async (key, value) => values.set(key, value),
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

test("scheduled job registry matches Cloudflare config triggers", () => {
	const config = readFileSync(
		new URL("../cloudflare.config.ts", import.meta.url),
		"utf8",
	);
	const configuredCrons = [...config.matchAll(/schedule:\s*"([^"]+)"/g)].map(
		(match) => match[1],
	);
	assert.deepEqual(configuredCrons, [
		...new Set(scheduledJobs.map(({ cron }) => cron)),
	]);
	assert.deepEqual(
		scheduledJobs.map(({ name }) => name),
		["Daily menus", "Birthday announcements"],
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

test("scheduled meal posts use Lisbon event time, same HTML card and stable request ID", async (t) => {
	const { env } = testEnv();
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
	assert.equal(posts.length, 2);
	assert.match(
		posts[0].url,
		/spaces\/FOOD123\/messages\?requestId=meals-2026-12-21/,
	);
	assert.deepEqual(
		posts[0].body,
		JSON.parse(
			JSON.stringify(
				buildMealsCard(await fetchTodayMenus(dateIso), {
					space: "spaces/FOOD123",
				}),
			),
		),
	);
	assert.match(JSON.stringify(posts[0].body), /<b>🍲 Soup:<\/b>/);
	assert.doesNotMatch(JSON.stringify(posts[0].body), /Sobremesas|Maçã/);
	assert.equal(posts[1].url, posts[0].url);
});

test("daily delivery skips completely unavailable menus", async (t) => {
	const { env } = testEnv();
	t.mock.method(globalThis, "fetch", async (url) =>
		String(url).includes("multirest.eu")
			? new Response('<div class="multirest_meals"></div>')
			: new Response("<h3>INFORMAÇÃO NÃO DISPONÍVEL</h3>"),
	);
	await worker.default.scheduled({ cron: mealsCron, scheduledTime }, env);
});

test("failed Chat delivery can be retried with the same idempotent request ID", async (t) => {
	const { env } = testEnv();
	const posts = mockChat(t, env, 500);
	await worker.default.scheduled({ cron: mealsCron, scheduledTime }, env);
	await worker.default.scheduled({ cron: mealsCron, scheduledTime }, env);
	assert.equal(posts.length, 2);
	assert.equal(posts[0].url, posts[1].url);
});

test("shared delivery uses stable request IDs and handles federation rejection", async (t) => {
	const { env } = testEnv();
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
		requestId: "test-1",
		prepare: async () => message,
	};
	await sendScheduledNotification(env, plan);
	await sendScheduledNotification(env, plan);
	assert.equal(posts.length, 2);
	assert.equal(posts[0].url, posts[1].url);
	t.mock.method(env.GOOGLE_CHAT, "fetch", async () => {
		throw new Error("gcp_impersonation_denied");
	});
	await sendScheduledNotification(env, {
		...plan,
		requestId: "test-1",
	});
});

test("the daily job selects the correct UTC run on both DST transition days", async (t) => {
	const { env } = testEnv();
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
	}
});
