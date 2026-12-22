import assert from "node:assert/strict";
import { test } from "node:test";
import { handleChatEvent } from "../.test-build/src/chat/events.js";
import { createMessageAction } from "../.test-build/src/chat/message.js";
import { executeCommand } from "../.test-build/src/commands/dispatch.js";
import {
	commands,
	createCommandRegistry,
} from "../.test-build/src/commands/registry.js";
import worker from "../.test-build/src/index.js";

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

const readMessage = (action) =>
	action.hostAppDataAction.chatDataAction.createMessageAction.message;

test("registry preserves IDs, validates duplicate commands, and exposes automatic help", async () => {
	const registry = createCommandRegistry(commands);
	assert.deepEqual(
		[...registry].map(([id, command]) => [id, command.name]),
		[
			[1, "/help"],
			[2, "/flutter"],
			[4, "/food"],
			[3, "/schedule"],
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
	for (const command of commands) {
		assert.ok(message.text.includes(command.name));
		assert.ok(message.text.includes(command.description));
	}
});

test("interaction dispatcher preserves welcome, mention, removal, unknown and schedule responses", async () => {
	const { env } = testEnv();
	assert.match(
		readMessage(
			await handleChatEvent({ chat: { addedToSpacePayload: {} } }, env),
		).text,
		/NI Bot/,
	);
	assert.match(
		readMessage(await handleChatEvent({ chat: { messagePayload: {} } }, env))
			.text,
		/help/,
	);
	assert.deepEqual(
		await handleChatEvent({ chat: { removedFromSpacePayload: {} } }, env),
		{},
	);
	assert.deepEqual(await handleChatEvent(null, env), {});
	for (const id of [999, true, undefined]) {
		assert.match(
			readMessage(await handleChatEvent(commandEvent(id), env)).text,
			/Unknown command/,
		);
	}
	assert.match(
		readMessage(await handleChatEvent(commandEvent(3), env)).text,
		/coming soon/,
	);
});

test("commands receive normalized arguments, context and return rich messages", async () => {
	const { env } = testEnv();
	const message = {
		text: "Card preview",
		cardsV2: [{ cardId: "test", card: { header: { title: "Test" } } }],
	};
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
		assert.deepEqual(await executeCommand({ ...command, execute }, input), {
			text: "Friendly error",
		});
	}
	let signal;
	const stalled = {
		...command,
		execute(context) {
			signal = context.signal;
			return new Promise(() => {});
		},
	};
	assert.deepEqual(await executeCommand(stalled, input, 5), {
		text: "Friendly error",
	});
	assert.equal(signal.aborted, true);
});

test("food and Flutter commands use shared providers and keep synchronous behavior", async (t) => {
	const { env, kv } = testEnv();
	t.mock.method(globalThis, "fetch", async (url) => {
		if (url.includes("flutter_infra"))
			return Response.json({
				current_release: { stable: "a" },
				releases: [{ hash: "a", version: "3.40.0" }],
			});
		if (url.includes("githubusercontent"))
			return new Response('environment:\n  flutter: "3.38.0"');
		if (url.includes("sas.up.pt"))
			return new Response("<h3>INFORMAÇÃO NÃO DISPONÍVEL</h3>");
		if (url.includes("multirest"))
			return new Response('<div class="multirest_meals"></div>');
		assert.fail(`Unexpected request: ${url}`);
	});
	const food = readMessage(await handleChatEvent(commandEvent(4), env));
	assert.match(food.text, /Ainda não há/);
	const flutter = readMessage(await handleChatEvent(commandEvent(2), env));
	assert.match(flutter.text, /3\.40\.0/);
	assert.match(flutter.text, /3\.38\.0/);
	assert.equal(kv.get("flutter_last_notified_version"), "3.40.0");
});

test("HTTP endpoint verifies requests before dispatch and rejects invalid tokens", async (t) => {
	const { env } = testEnv();
	const app = worker.default;
	let expiresAt = Date.now() / 1000 + 300;
	t.mock.method(globalThis, "fetch", async (url) => {
		assert.match(url, /^https:\/\/oauth2\.googleapis\.com\/tokeninfo/);
		return Response.json({
			aud: "https://nibot.niaefeup.pt/chat/events",
			email: "service-528130578805@gcp-sa-gsuiteaddons.iam.gserviceaccount.com",
			email_verified: true,
			exp: expiresAt,
		});
	});
	const request = (authenticated) =>
		new Request("https://nibot.niaefeup.pt/chat/events", {
			method: "POST",
			body: JSON.stringify(commandEvent(1)),
			headers: authenticated ? { Authorization: "Bearer token" } : {},
		});
	assert.equal((await app.fetch(request(false), env)).status, 401);
	const response = await app.fetch(request(true), env);
	assert.equal(response.status, 200);
	assert.match(readMessage(await response.json()).text, /NI Bot/);
	expiresAt = "invalid";
	assert.equal((await app.fetch(request(true), env)).status, 401);
});

test("status page advertises the local scheduled test endpoint", async () => {
	const { env } = testEnv();
	const response = await worker.default.fetch(
		new Request("https://nibot.niaefeup.pt/"),
		env,
	);
	const status = await response.text();
	assert.match(status, /http:\/\/localhost:8787\/__scheduled\?cron=30\+9%2C10/);
	assert.doesNotMatch(status, /https:\/\/nibot\.niaefeup\.pt\/__scheduled/);
});
