import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { birthdaysCommand } from "../.test-build/src/features/birthdays/command.js";
import {
	birthdayMessageText,
	getBirthdaySnapshot,
	phraseFor,
	safeChatText,
} from "../.test-build/src/features/birthdays/service.js";
import worker from "../.test-build/src/index.js";
import { lisbonNow } from "../.test-build/src/shared/dates.js";

const secret = "test-only-birthday-signing-secret";

function testEnv() {
	const values = new Map();
	return {
		values,
		env: {
			NIBOT_BIRTHDAYS_STATE: {
				get: async (key) => values.get(key) ?? null,
				put: async (key, value) => values.set(key, value),
			},
			BIRTHDAYS_HMAC_SECRET: secret,
			BIRTHDAYS_SPACE_ID: "BIRTHDAY123",
			BIRTHDAYS_FEATURE: "1",
			GOOGLE_CHAT: {
				fetch: async () => {
					throw new Error("Unmocked federation request");
				},
			},
		},
	};
}

function signedRequest(
	snapshot,
	{ timestamp = String(Math.floor(Date.now() / 1000)), rawBody } = {},
) {
	const body = rawBody ?? JSON.stringify(snapshot);
	const signature = createHmac("sha256", secret)
		.update(`${timestamp}.${body}`)
		.digest("hex");
	return new Request("https://nibot.niaefeup.pt/internal/birthdays/snapshot", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"X-Nibot-Timestamp": timestamp,
			"X-Nibot-Signature": signature,
		},
		body,
	});
}

const snapshot = {
	dateIso: "2026-12-22",
	people: [
		{ key: "row-12", name: "Alex Example", chatUserId: "123456789" },
		{ key: "row-13", name: "Sam Example", chatUserId: null },
	],
};

test("birthday announcement switch disables scheduled work even with the local force flag", async (t) => {
	const { env } = testEnv();
	t.mock.method(env.NIBOT_BIRTHDAYS_STATE, "get", async () => {
		assert.fail("Disabled announcements must not read KV");
	});
	t.mock.method(env.GOOGLE_CHAT, "fetch", async () => {
		assert.fail("Disabled announcements must not send Chat messages");
	});
	env.BIRTHDAYS_DEV_FORCE = "1";
	for (const flag of [undefined, "0", "invalid"]) {
		env.BIRTHDAYS_FEATURE = flag;
		await worker.default.scheduled(
			{
				cron: "0 8-11 * * *",
				scheduledTime: Date.parse("2026-12-22T09:00:00Z"),
			},
			env,
		);
	}
});

test("birthday snapshot endpoint authenticates, validates, and stores the payload", async () => {
	const { env } = testEnv();
	const response = await worker.default.fetch(signedRequest(snapshot), env);
	assert.equal(response.status, 200);
	assert.deepEqual(await response.json(), {
		accepted: true,
		dateIso: snapshot.dateIso,
	});
	assert.deepEqual(await getBirthdaySnapshot(env, snapshot.dateIso), snapshot);
});

test("birthday snapshot endpoint rejects bad signatures, stale timestamps, and invalid data", async () => {
	const { env } = testEnv();
	const badSignature = signedRequest(snapshot);
	badSignature.headers.set("X-Nibot-Signature", "0".repeat(64));
	assert.equal((await worker.default.fetch(badSignature, env)).status, 401);
	assert.equal(
		(
			await worker.default.fetch(
				signedRequest(snapshot, { timestamp: "1" }),
				env,
			)
		).status,
		401,
	);
	assert.equal(
		(
			await worker.default.fetch(
				signedRequest(snapshot, { rawBody: "x".repeat(64_001) }),
				env,
			)
		).status,
		413,
	);
	assert.equal(
		(
			await worker.default.fetch(
				signedRequest({
					...snapshot,
					people: [{ ...snapshot.people[0], name: "" }],
				}),
				env,
			)
		).status,
		400,
	);
});

test("birthday announcement uses a real mention or safely falls back to the name", async (t) => {
	const { env, values } = testEnv();
	values.set(
		`birthdays:snapshot:${snapshot.dateIso}`,
		JSON.stringify(snapshot),
	);
	const calls = [];
	t.mock.method(env.GOOGLE_CHAT, "fetch", async (url, options) => {
		calls.push({ url: String(url), body: JSON.parse(options.body) });
		return new Response("{}", { status: 200 });
	});
	await worker.default.scheduled(
		{
			cron: "0 8-11 * * *",
			scheduledTime: Date.parse("2026-12-22T08:00:00Z"),
		},
		env,
	);
	assert.equal(calls.length, 0);
	await worker.default.scheduled(
		{ cron: "0 8-11 * * *", scheduledTime: Date.parse("2026-12-22T09:00:00Z") },
		env,
	);
	assert.equal(calls.length, 2);
	assert.match(
		calls[0].url,
		/spaces\/BIRTHDAY123\/messages\?requestId=birthday-2026-12-22-row-12/,
	);
	assert.equal(calls[0].body.markupSyntax, "MARKUP_SYNTAX_CHAT");
	assert.match(
		calls[0].body.text,
		/^Parabéns, <users\/123456789>! .+\.\.\. Tem um feliz aniversário! ❤️$/,
	);
	assert.doesNotMatch(calls[1].body.text, /<users\/all>|[*_~`]/);
	const before = calls.length;
	await worker.default.scheduled(
		{ cron: "0 8-11 * * *", scheduledTime: Date.parse("2026-12-22T09:00:00Z") },
		env,
	);
	assert.equal(calls.length, before);
});

test("birthday delivery retries only failed recipients with the same request ID", async (t) => {
	const { env, values } = testEnv();
	values.set(
		`birthdays:snapshot:${snapshot.dateIso}`,
		JSON.stringify(snapshot),
	);
	const calls = [];
	let failFirstRecipient = true;
	t.mock.method(env.GOOGLE_CHAT, "fetch", async (url, options) => {
		calls.push({ url: String(url), body: JSON.parse(options.body) });
		if (failFirstRecipient && String(url).includes("row-12"))
			return new Response("error", { status: 500 });
		return new Response("{}", { status: 200 });
	});
	const event = {
		cron: "0 8-11 * * *",
		scheduledTime: Date.parse("2026-12-22T09:00:00Z"),
	};
	await assert.rejects(worker.default.scheduled(event, env), AggregateError);
	assert.equal(calls.length, 2);
	failFirstRecipient = false;
	await worker.default.scheduled(event, env);
	assert.equal(calls.length, 3);
	assert.equal(calls[0].url, calls[2].url);
});

test("birthday cron selects 09:00 Lisbon through daylight saving changes", async (t) => {
	const { env, values } = testEnv();
	for (const dateIso of ["2026-03-29", "2026-10-25"]) {
		values.set(
			`birthdays:snapshot:${dateIso}`,
			JSON.stringify({ ...snapshot, dateIso, people: [snapshot.people[0]] }),
		);
	}
	const calls = [];
	t.mock.method(env.GOOGLE_CHAT, "fetch", async (url) => {
		calls.push(String(url));
		return new Response("{}", { status: 200 });
	});
	for (const [iso, rightHour, wrongHour] of [
		["2026-03-29", "08", "07"],
		["2026-10-25", "09", "08"],
	]) {
		const before = calls.length;
		await worker.default.scheduled(
			{
				cron: "0 8-11 * * *",
				scheduledTime: Date.parse(`${iso}T${wrongHour}:00:00Z`),
			},
			env,
		);
		assert.equal(calls.length, before);
		await worker.default.scheduled(
			{
				cron: "0 8-11 * * *",
				scheduledTime: Date.parse(`${iso}T${rightHour}:00:00Z`),
			},
			env,
		);
		assert.equal(calls.length, before + 1);
	}
});

test("birthday phrase choice is stable per member and external text is neutralized", () => {
	const person = { key: "row-12", name: "<users/all>_*", chatUserId: null };
	const first = phraseFor(snapshot.dateIso, person);
	assert.equal(phraseFor(snapshot.dateIso, person), first);
	assert.equal(
		birthdayMessageText(snapshot.dateIso, person),
		`Parabéns, ‹users/all›＿∗! ${safeChatText(first)}... Tem um feliz aniversário! ❤️`,
	);
});

test("birthday command bounds large snapshots and escapes card content", async () => {
	const { env, values } = testEnv();
	const dateIso = lisbonNow().iso;
	const people = Array.from({ length: 100 }, (_, index) => ({
		key: `row-${index}`,
		name: `A&B <users/all> ${"x".repeat(90)}`,
		chatUserId: null,
	}));
	values.set(
		`birthdays:snapshot:${dateIso}`,
		JSON.stringify({
			dateIso,
			people,
		}),
	);
	const message = await birthdaysCommand.execute({
		env,
		arguments: "",
		signal: new AbortController().signal,
		commands: [],
	});
	const body = JSON.stringify(message);
	assert.ok(Buffer.byteLength(body, "utf8") < 32_000);
	assert.match(body, /A&amp;B ‹users\/all›/);
	assert.match(body, /80 more birthday/);
	assert.doesNotMatch(body, /<users\/all>|\*bold\*/);
});

test("late snapshots recover at 10:00 and rejected mentions fall back to names", async (t) => {
	const { env, values } = testEnv();
	const calls = [];
	t.mock.method(env.GOOGLE_CHAT, "fetch", async (url, options) => {
		const body = JSON.parse(options.body);
		calls.push({ url: String(url), text: body.text });
		if (body.text.includes("<users/123456789>")) {
			return new Response(
				JSON.stringify({ error: { message: "Invalid user mention" } }),
				{ status: 400 },
			);
		}
		return new Response("{}", { status: 200 });
	});
	const event = {
		cron: "0 8-11 * * *",
		scheduledTime: Date.parse("2026-12-22T09:00:00Z"),
	};
	await worker.default.scheduled(event, env);
	assert.equal(calls.length, 0);
	values.set(
		`birthdays:snapshot:${snapshot.dateIso}`,
		JSON.stringify({ ...snapshot, people: [snapshot.people[0]] }),
	);
	await worker.default.scheduled(
		{ ...event, scheduledTime: Date.parse("2026-12-22T10:00:00Z") },
		env,
	);
	assert.equal(calls.length, 2);
	assert.equal(calls[0].url, calls[1].url);
	assert.match(calls[1].text, /^Parabéns, Alex Example!/);
	await worker.default.scheduled(
		{ ...event, scheduledTime: Date.parse("2026-12-22T11:00:00Z") },
		env,
	);
	assert.equal(calls.length, 2);
});

test("birthday rate limits retry the same request ID", async (t) => {
	const { env, values } = testEnv();
	values.set(
		`birthdays:snapshot:${snapshot.dateIso}`,
		JSON.stringify({ ...snapshot, people: [snapshot.people[0]] }),
	);
	const calls = [];
	t.mock.method(env.GOOGLE_CHAT, "fetch", async (url) => {
		calls.push(String(url));
		return new Response("{}", { status: calls.length === 1 ? 429 : 200 });
	});
	await worker.default.scheduled(
		{ cron: "0 8-11 * * *", scheduledTime: Date.parse("2026-12-22T09:00:00Z") },
		env,
	);
	assert.equal(calls.length, 2);
	assert.equal(calls[0], calls[1]);
});
