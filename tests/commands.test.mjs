import assert from "node:assert/strict";
import { test } from "node:test";
import { createCardMessage, html } from "../.test-build/src/chat/cards.js";
import { handleChatEvent } from "../.test-build/src/chat/events.js";
import { createMessageAction } from "../.test-build/src/chat/message.js";
import { executeCommand } from "../.test-build/src/commands/dispatch.js";
import {
	commands,
	createCommandRegistry,
} from "../.test-build/src/commands/registry.js";
import worker from "../.test-build/src/index.js";
import { lisbonNow } from "../.test-build/src/shared/dates.js";

function testEnv() {
	const values = new Map();
	return {
		env: {
			NIBOT_BIRTHDAYS_STATE: {
				get: async (key) => values.get(key) ?? null,
				put: async (key, value) => values.set(key, value),
			},
			GOOGLE_CHAT: {
				fetch: async () => {
					assert.fail("Commands must respond synchronously");
				},
			},
		},
	};
}

function commandEvent(id, text = "") {
	return {
		chat: {
			user: { name: "users/123" },
			appCommandPayload: {
				appCommandMetadata: { appCommandId: id },
				message: { argumentText: text },
				space: { name: "spaces/ABC" },
				thread: { name: "spaces/ABC/threads/DEF" },
			},
		},
	};
}

const readMessage = (action) => {
	const message =
		action.hostAppDataAction.chatDataAction.createMessageAction.message;
	assert.equal(typeof message.fallbackText, "string");
	assert.equal(message.text, undefined);
	assert.ok(message.cardsV2.length);
	return message;
};

const cardHtml = (message) =>
	message.cardsV2
		.flatMap(({ card }) =>
			card.sections.flatMap(({ widgets }) =>
				widgets.map(({ textParagraph }) => textParagraph.text),
			),
		)
		.join("\n");

test("registry uses consecutive IDs, validates duplicate commands, and exposes automatic help", async () => {
	const registry = createCommandRegistry(commands);
	assert.deepEqual(
		[...registry].map(([id, command]) => [id, command.name]),
		[
			[1, "/help"],
			[2, "/food"],
			[3, "/birthdays"],
		],
	);
	assert.throws(
		() =>
			createCommandRegistry([
				...commands,
				{ ...commands[0], name: "/duplicate" },
			]),
		/Duplicate/,
	);
	assert.throws(
		() => createCommandRegistry([...commands, { ...commands[0], id: 8 }]),
		/Duplicate/,
	);
	assert.throws(
		() => createCommandRegistry([{ ...commands[0], id: 0 }]),
		/Invalid/,
	);
	const { env } = testEnv();
	const message = readMessage(await handleChatEvent(commandEvent("1"), env));
	assert.deepEqual(message.privateMessageViewer, { name: "users/123" });
	for (const command of commands) {
		assert.ok(cardHtml(message).includes(`<b>${command.name}</b>`));
		assert.ok(cardHtml(message).includes(html`${command.description}`));
	}
	assert.doesNotMatch(cardHtml(message), /\/schedule|\/flutter/);
});

test("interaction dispatcher preserves welcome, mention, removal and unknown responses", async () => {
	const { env } = testEnv();
	assert.match(
		readMessage(
			await handleChatEvent({ chat: { addedToSpacePayload: {} } }, env),
		).fallbackText,
		/NI Bot/,
	);
	assert.match(
		readMessage(await handleChatEvent({ chat: { messagePayload: {} } }, env))
			.fallbackText,
		/help/,
	);
	assert.deepEqual(
		await handleChatEvent({ chat: { removedFromSpacePayload: {} } }, env),
		{},
	);
	assert.deepEqual(await handleChatEvent(null, env), {});
	for (const id of [4, 5, 999, true, undefined]) {
		assert.match(
			readMessage(await handleChatEvent(commandEvent(id), env)).fallbackText,
			/Unknown command/,
		);
	}
});

test("commands receive normalized arguments, context and return rich messages", async () => {
	const { env } = testEnv();
	const message = createCardMessage({
		id: "test",
		title: "Test",
		fallbackText: "Card preview",
		sections: [{ paragraphs: [html`<b>Test</b>`] }],
	});
	const command = {
		id: 5,
		name: "/example",
		description: "Example",
		execute(context) {
			assert.equal(context.arguments, "a b");
			assert.equal(context.spaceName, "spaces/ABC");
			assert.equal(context.userName, "users/123");
			assert.equal(context.threadName, "spaces/ABC/threads/DEF");
			assert.ok(context.signal instanceof AbortSignal);
			return message;
		},
	};
	const input = {
		env,
		arguments: "  /example\n a b ",
		spaceName: "spaces/ABC",
		userName: "users/123",
		threadName: "spaces/ABC/threads/DEF",
	};
	assert.deepEqual(await executeCommand(command, input), message);
	assert.deepEqual(
		await executeCommand(command, { ...input, arguments: "a b" }),
		message,
	);
	assert.deepEqual(readMessage(createMessageAction(message)), message);
});

test("central execution catches synchronous and async errors and aborts exceeded deadlines", async () => {
	const { env } = testEnv();
	const command = {
		id: 5,
		name: "/example",
		description: "Example",
		errorMessage: "Friendly error",
	};
	const input = { env, arguments: "" };
	for (const execute of [
		() => {
			throw new Error("sync");
		},
		async () => {
			throw new Error("async");
		},
	]) {
		assert.match(
			cardHtml(await executeCommand({ ...command, execute }, input)),
			/Friendly error/,
		);
	}
	let signal;
	const stalled = {
		...command,
		execute(context) {
			signal = context.signal;
			return new Promise(() => {});
		},
	};
	assert.match(
		cardHtml(await executeCommand(stalled, input, 5)),
		/Friendly error/,
	);
	assert.equal(signal.aborted, true);
});

test("food command uses the shared card renderer and responds synchronously", async (t) => {
	const { env } = testEnv();
	t.mock.method(globalThis, "fetch", async (url) => {
		if (url.includes("sas.up.pt"))
			return new Response("<h3>INFORMAÇÃO NÃO DISPONÍVEL</h3>");
		if (url.includes("multirest"))
			return new Response('<div class="multirest_meals"></div>');
		assert.fail(`Unexpected request: ${url}`);
	});
	const food = readMessage(await handleChatEvent(commandEvent(2), env));
	assert.deepEqual(food.privateMessageViewer, { name: "users/123" });
	assert.match(cardHtml(food), /Please check back later/);
	assert.match(cardHtml(food), /<b>ℹ️ Menus not yet published<\/b>/);
});

test("birthdays command reads today's cached snapshot", async () => {
	const { env } = testEnv();
	const dateIso = lisbonNow().iso;
	await env.NIBOT_BIRTHDAYS_STATE.put(
		`birthdays:snapshot:${dateIso}`,
		JSON.stringify({
			dateIso,
			people: [{ key: "row-2", name: "Alex Example", chatUserId: "123" }],
		}),
	);
	const birthdays = readMessage(await handleChatEvent(commandEvent(3), env));
	assert.equal(cardHtml(birthdays), "🎂 <b>Alex Example</b>");
	assert.equal(birthdays.cardsV2[0].card.sections[0].header, "1 birthday");
	assert.equal(birthdays.fallbackText, "Today's birthdays: Alex Example");
});

test("HTTP endpoint verifies requests before dispatch and rejects invalid tokens", async (t) => {
	const { env } = testEnv();
	const app = worker.default;
	let expiresAt = Date.now() / 1000 + 300;
	let audience = "https://nibot.nifeup.com/chat/events";
	t.mock.method(globalThis, "fetch", async (url) => {
		assert.match(url, /^https:\/\/oauth2\.googleapis\.com\/tokeninfo/);
		return Response.json({
			aud: audience,
			email: "service-528130578805@gcp-sa-gsuiteaddons.iam.gserviceaccount.com",
			email_verified: true,
			exp: expiresAt,
		});
	});
	const request = (
		authenticated,
		endpoint = "https://nibot.nifeup.com/chat/events",
	) =>
		new Request(endpoint, {
			method: "POST",
			body: JSON.stringify(commandEvent(1)),
			headers: authenticated ? { Authorization: "Bearer token" } : {},
		});
	assert.equal((await app.fetch(request(false), env)).status, 401);
	const response = await app.fetch(request(true), env);
	assert.equal(response.status, 200);
	assert.match(
		readMessage(await response.json()).fallbackText,
		/NIFEUP Helper/,
	);
	const legacyEndpoint = "https://nibot.niaefeup.pt/chat/events";
	assert.equal(
		(await app.fetch(request(true, legacyEndpoint), env)).status,
		401,
	);
	audience = legacyEndpoint;
	assert.equal(
		(await app.fetch(request(true, legacyEndpoint), env)).status,
		200,
	);
	assert.equal((await app.fetch(request(true), env)).status, 401);
	audience = "https://example.com/chat/events";
	assert.equal((await app.fetch(request(true, audience), env)).status, 401);
	audience = "https://nibot.nifeup.com/chat/events";
	expiresAt = "invalid";
	assert.equal((await app.fetch(request(true), env)).status, 401);
});

test("status page advertises the local scheduled test endpoint", async () => {
	const { env } = testEnv();
	const response = await worker.default.fetch(
		new Request("https://nibot.nifeup.com/"),
		env,
	);
	const status = await response.text();
	assert.match(status, /http:\/\/localhost:8787\/__scheduled\?cron=30\+9%2C10/);
	assert.doesNotMatch(
		status,
		/https:\/\/nibot\.(?:niaefeup\.pt|nifeup\.com)\/__scheduled/,
	);
	assert.doesNotMatch(status, /flutter|0\+\*%2F6/i);
});
