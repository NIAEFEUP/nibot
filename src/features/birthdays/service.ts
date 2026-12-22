import type { BirthdayPerson, BirthdaySnapshot } from "./types";

const SNAPSHOT_TTL_SECONDS = 3 * 24 * 60 * 60;
const DEFAULT_PHRASES = [
	"Another lap around the sun unlocked. 🎉",
	"Today's patch notes: +1 year, no known bugs.",
	"Cake-based uptime maintenance is scheduled. 🎂",
	"Age is just a version number. Happy birthday!",
];

function snapshotKey(dateIso: string): string {
	return `birthdays:snapshot:${dateIso}`;
}

function deliveryKey(dateIso: string, personKey: string): string {
	return `birthdays:sent:${dateIso}:${personKey}`;
}

/** Cache the Apps Script snapshot for the command and scheduled sender. */
export async function saveBirthdaySnapshot(
	env: Env,
	snapshot: BirthdaySnapshot,
): Promise<void> {
	await env.BIRTHDAYS_STATE.put(
		snapshotKey(snapshot.dateIso),
		JSON.stringify(snapshot),
		{
			expirationTtl: SNAPSHOT_TTL_SECONDS,
		},
	);
}

/** Return the birthday snapshot prepared for a particular Lisbon date. */
export async function getBirthdaySnapshot(
	env: Env,
	dateIso: string,
): Promise<BirthdaySnapshot | null> {
	const raw = await env.BIRTHDAYS_STATE.get(snapshotKey(dateIso));
	if (!raw) return null;
	try {
		const snapshot = JSON.parse(raw) as BirthdaySnapshot;
		if (snapshot.dateIso !== dateIso || !Array.isArray(snapshot.people))
			return null;
		return {
			...snapshot,
			phrases:
				Array.isArray(snapshot.phrases) && snapshot.phrases.length > 0
					? snapshot.phrases
					: DEFAULT_PHRASES,
		};
	} catch {
		console.error(`Invalid birthday snapshot in KV for ${dateIso}`);
		return null;
	}
}

/** Stable pseudo-random phrase selection: retries retain the same text. */
export function phraseFor(
	dateIso: string,
	person: BirthdayPerson,
	phrases: string[],
): string {
	const choices = phrases.length > 0 ? phrases : DEFAULT_PHRASES;
	let hash = 2_166_136_261;
	for (const character of `${dateIso}:${person.key}`) {
		hash = Math.imul(hash ^ character.charCodeAt(0), 16_777_619) >>> 0;
	}
	return choices[hash % choices.length];
}

/** Escape external names and phrase text for Chat's legacy markup parser. */
export function safeChatText(value: string): string {
	const replacements: Record<string, string> = {
		"\\": "＼",
		"*": "∗",
		_: "＿",
		"~": "～",
		"`": "｀",
		"<": "‹",
		">": "›",
	};
	return value.replace(/[\\*_~`<>]/g, (character) => replacements[character]);
}

export function birthdayMessageText(
	dateIso: string,
	person: BirthdayPerson,
	phrases: string[],
): string {
	const personText = person.chatUserId
		? `<users/${person.chatUserId}>`
		: safeChatText(person.name);
	return `🎂 ${personText} — ${safeChatText(phraseFor(dateIso, person, phrases))}`;
}

/** Idempotency marker for successful deliveries only. */
export async function isBirthdayDelivered(
	env: Env,
	dateIso: string,
	personKey: string,
): Promise<boolean> {
	return (
		(await env.BIRTHDAYS_STATE.get(deliveryKey(dateIso, personKey))) === "sent"
	);
}

export async function markBirthdayDelivered(
	env: Env,
	dateIso: string,
	personKey: string,
): Promise<void> {
	await env.BIRTHDAYS_STATE.put(deliveryKey(dateIso, personKey), "sent", {
		expirationTtl: 8 * 24 * 60 * 60,
	});
}

export const defaultBirthdayPhrases = DEFAULT_PHRASES;
