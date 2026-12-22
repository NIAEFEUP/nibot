import { saveBirthdaySnapshot } from "./service";
import type {
	BirthdayPerson,
	BirthdaySnapshot,
	BirthdaySnapshotInput,
} from "./types";

const MAX_BODY_BYTES = 64_000;
const MAX_PEOPLE = 100;
const MAX_PHRASES = 50;
const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

function isDateIso(value: unknown): value is string {
	if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
		return false;
	const date = new Date(`${value}T00:00:00.000Z`);
	return (
		!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
	);
}

function parseSnapshot(value: unknown): BirthdaySnapshot | null {
	if (!value || typeof value !== "object") return null;
	const input = value as BirthdaySnapshotInput;
	if (!isDateIso(input.dateIso) || !Array.isArray(input.people)) return null;
	if (input.people.length > MAX_PEOPLE) return null;
	const keys = new Set<string>();
	const people: BirthdayPerson[] = [];
	for (const item of input.people) {
		if (!item || typeof item !== "object") return null;
		const person = item as Record<string, unknown>;
		if (
			typeof person.key !== "string" ||
			!/^[A-Za-z0-9_-]{1,80}$/.test(person.key) ||
			typeof person.name !== "string" ||
			person.name.trim().length === 0 ||
			person.name.length > 100 ||
			keys.has(person.key)
		)
			return null;
		keys.add(person.key);
		people.push({
			key: person.key,
			name: person.name.trim(),
			chatUserId:
				typeof person.chatUserId === "string" &&
				/^\d{1,32}$/.test(person.chatUserId)
					? person.chatUserId
					: null,
		});
	}
	let phrases: string[] = [];
	if (input.phrases !== undefined) {
		if (!Array.isArray(input.phrases) || input.phrases.length > MAX_PHRASES)
			return null;
		if (
			input.phrases.some(
				(phrase) =>
					typeof phrase !== "string" ||
					phrase.trim().length === 0 ||
					phrase.length > 200,
			)
		)
			return null;
		phrases = input.phrases.map((phrase) => phrase.trim());
	}
	return { dateIso: input.dateIso, people, phrases };
}

function hexToBytes(value: string): Uint8Array | null {
	if (!/^[\da-f]{64}$/i.test(value)) return null;
	const pairs = value.match(/.{2}/g);
	return pairs
		? new Uint8Array(pairs.map((pair) => Number.parseInt(pair, 16)))
		: null;
}

async function verifySignature(
	secret: string,
	timestamp: string,
	body: string,
	signatureHex: string,
): Promise<boolean> {
	const signature = hexToBytes(signatureHex);
	if (!signature) return false;
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["verify"],
	);
	return crypto.subtle.verify(
		"HMAC",
		key,
		signature,
		new TextEncoder().encode(`${timestamp}.${body}`),
	);
}

async function readBoundedBody(req: Request): Promise<string | null> {
	const reader = req.body?.getReader();
	if (!reader) return "";
	const chunks: Uint8Array[] = [];
	let totalBytes = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		totalBytes += value.byteLength;
		if (totalBytes > MAX_BODY_BYTES) {
			await reader.cancel();
			return null;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(totalBytes);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder().decode(bytes);
}

/** Signed, bounded endpoint for snapshots from the Apps Script project. */
export async function handleBirthdaySnapshotRequest(
	req: Request,
	env: Env,
): Promise<Response> {
	const secret = env.BIRTHDAYS_HMAC_SECRET;
	const timestamp = req.headers.get("X-Nibot-Timestamp") ?? "";
	const signature = req.headers.get("X-Nibot-Signature") ?? "";
	const seconds = Number(timestamp);
	if (
		!secret ||
		!/^[1-9]\d{9,11}$/.test(timestamp) ||
		!Number.isFinite(seconds) ||
		Math.abs(Date.now() / 1000 - seconds) > MAX_CLOCK_SKEW_SECONDS
	)
		return new Response("Unauthorized", { status: 401 });
	const body = await readBoundedBody(req);
	if (body === null) return new Response("Payload too large", { status: 413 });
	if (!(await verifySignature(secret, timestamp, body, signature)))
		return new Response("Unauthorized", { status: 401 });
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		return new Response("Invalid JSON", { status: 400 });
	}
	const snapshot = parseSnapshot(parsed);
	if (!snapshot)
		return new Response("Invalid birthday snapshot", { status: 400 });
	await saveBirthdaySnapshot(env, snapshot);
	return Response.json({ accepted: true, dateIso: snapshot.dateIso });
}
