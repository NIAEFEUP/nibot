import assert from "node:assert/strict";
import { test } from "node:test";
import { handleChatEvent } from "../.test-build/src/chat/events.js";
import { LunchPoll } from "../.test-build/src/features/food/poll.js";
import { lisbonNow } from "../.test-build/src/shared/dates.js";

const space = "spaces/FOOD123";
const date = lisbonNow().iso;
const original = `${space}/messages/menu1`;
const thread = `${space}/threads/thread1`;

function fixture(t, options = {}) {
	const data = new Map();
	const calls = [];
	let failPatch = options.failPatch ?? 0;
	const env = {
		GOOGLE_CHAT: {
			fetch: async (url, init) => {
				const request = new URL(url);
				calls.push({
					url: request,
					method: init.method,
					body: init.body && JSON.parse(init.body),
				});
				if (init.method === "PATCH" && failPatch-- > 0)
					return new Response("failed", { status: 503 });
				if (init.method === "POST")
					return Response.json({ name: `${space}/messages/summary1` });
				return Response.json({ name: request.pathname.slice("/v1/".length) });
			},
		},
	};
	t.mock.method(
		globalThis,
		"fetch",
		async () => new Response("", { status: 503 }),
	);
	const object = new LunchPoll(
		{
			storage: {
				get: async (key) => data.get(key),
				put: async (key, value) => data.set(key, structuredClone(value)),
			},
		},
		env,
	);
	return { object, calls, env };
}

async function initialize(object, pollDate = date) {
	await object.fetch(
		new Request("https://poll/init", {
			method: "POST",
			body: JSON.stringify({ date: pollDate, space, original, thread }),
		}),
	);
}
async function vote(object, user, location, pollDate = date) {
	return object.fetch(
		new Request("https://poll/vote", {
			method: "POST",
			body: JSON.stringify({
				date: pollDate,
				space,
				user,
				displayName: user,
				location,
			}),
		}),
	);
}

test("lunch poll switches, withdraws, deduplicates and updates one thread reply", async (t) => {
	const { object, calls } = fixture(t);
	await initialize(object);
	await vote(object, "users/alex", "bar");
	await vote(object, "users/alex", "bar");
	await vote(object, "users/alex", "cantina");
	await vote(object, "users/alex", "cancel");
	const summaryCreates = calls.filter((call) => call.method === "POST");
	assert.equal(summaryCreates.length, 1);
	assert.equal(
		summaryCreates[0].url.searchParams.get("messageReplyOption"),
		"REPLY_MESSAGE_OR_FAIL",
	);
	assert.equal(summaryCreates[0].body.thread.name, thread);
	assert.equal(calls.filter((call) => call.method === "PATCH").length, 7);
	assert.match(
		calls.filter((call) => call.method === "PATCH").at(-1).body.text,
		/Bar de Minas \(0\): —/,
	);
});

test("simultaneous votes serialize so the card and names contain both voters", async (t) => {
	const { object, calls } = fixture(t);
	await initialize(object);
	await Promise.all([
		vote(object, "users/a", "bar"),
		vote(object, "users/b", "cantina"),
	]);
	const cardPatches = calls.filter(
		(call) => call.method === "PATCH" && call.body.cardsV2,
	);
	assert.equal(cardPatches.length, 2);
	assert.match(JSON.stringify(cardPatches.at(-1).body), /Bar de Minas \(1\)/);
	assert.match(JSON.stringify(cardPatches.at(-1).body), /Cantina FEUP \(1\)/);
	const finalSummary = calls
		.filter((call) => call.method === "PATCH" && call.body.text)
		.at(-1);
	assert.match(finalSummary.body.text, /users\/a/);
	assert.match(finalSummary.body.text, /users\/b/);
});

test("stale poll date is rejected and failed deliveries are retried on the next click", async (t) => {
	const { object, calls } = fixture(t, { failPatch: 1 });
	await initialize(object);
	assert.equal(
		(await vote(object, "users/a", "bar", "2000-01-01")).status,
		409,
	);
	const first = await vote(object, "users/a", "bar");
	assert.equal((await first.json()).delivered, false);
	const second = await vote(object, "users/a", "bar");
	assert.equal((await second.json()).delivered, true);
	assert.equal(calls.filter((call) => call.method === "POST").length, 1);
	assert.equal(
		calls.filter((call) => call.method === "PATCH" && call.body.cardsV2).length,
		2,
	);
});

test("button events require today's date, the source space and an authenticated Chat user", async () => {
	const ids = [];
	const polls = {
		idFromName: (id) => {
			ids.push(id);
			return id;
		},
		get: () => ({ fetch: async () => new Response("ok") }),
	};
	const env = {};
	const event = (eventDate, eventSpace, user = "users/42") => ({
		commonEventObject: {
			parameters: { date: eventDate, space, location: "bar" },
		},
		chat: {
			user: user ? { name: user, displayName: "Alex" } : {},
			space: { name: eventSpace },
		},
	});
	await handleChatEvent(event("2000-01-01", space), env, polls);
	await handleChatEvent(event(date, "spaces/OTHER"), env, polls);
	await handleChatEvent(event(date, space, ""), env, polls);
	assert.equal(ids.length, 0);
	await handleChatEvent(event(date, space), env, polls);
	assert.deepEqual(ids, [`${date}:${space}`]);
});
