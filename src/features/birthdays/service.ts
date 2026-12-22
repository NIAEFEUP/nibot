import type { BirthdayPerson, BirthdaySnapshot } from "./types";

const SNAPSHOT_TTL_SECONDS = 3 * 24 * 60 * 60;
const BIRTHDAY_PHRASES = [
	"És mesmo canss",
	"Mais um ano a fatigar",
	"Não te esqueças de trazer bolo para a reunião",
	"A idade é só um número. O bolo é que é obrigatório",
	"Hoje tens autorização para repetir sobremesa",
	"Parabéns por mais uma volta ao sol sem perder o passe",
	"Que nunca te falte café, bolo e desculpas para faltar à reunião",
	"Mais um nível desbloqueado. As costas que atualizem depois",
	"Hoje a dieta fica oficialmente suspensa",
	"Que este ano venha com menos deadlines e mais bolo",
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
	await env.NIBOT_BIRTHDAYS_STATE.put(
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
	const raw = await env.NIBOT_BIRTHDAYS_STATE.get(snapshotKey(dateIso));
	if (!raw) return null;
	try {
		const snapshot = JSON.parse(raw) as BirthdaySnapshot;
		if (snapshot.dateIso !== dateIso || !Array.isArray(snapshot.people))
			return null;
		return { dateIso: snapshot.dateIso, people: snapshot.people };
	} catch {
		console.error(`Invalid birthday snapshot in KV for ${dateIso}`);
		return null;
	}
}

/** Stable pseudo-random phrase selection: retries retain the same text. */
export function phraseFor(dateIso: string, person: BirthdayPerson): string {
	let hash = 2_166_136_261;
	for (const character of `${dateIso}:${person.key}`) {
		hash = Math.imul(hash ^ character.charCodeAt(0), 16_777_619) >>> 0;
	}
	return BIRTHDAY_PHRASES[hash % BIRTHDAY_PHRASES.length];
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
): string {
	const personText = person.chatUserId
		? `<users/${person.chatUserId}>`
		: safeChatText(person.name);
	return `Parabéns, ${personText}! ${safeChatText(phraseFor(dateIso, person))}... Tem um feliz aniversário! ❤️`;
}

/** Idempotency marker for successful deliveries only. */
export async function isBirthdayDelivered(
	env: Env,
	dateIso: string,
	personKey: string,
): Promise<boolean> {
	return (
		(await env.NIBOT_BIRTHDAYS_STATE.get(deliveryKey(dateIso, personKey))) ===
		"sent"
	);
}

export async function markBirthdayDelivered(
	env: Env,
	dateIso: string,
	personKey: string,
): Promise<void> {
	await env.NIBOT_BIRTHDAYS_STATE.put(deliveryKey(dateIso, personKey), "sent", {
		expirationTtl: 8 * 24 * 60 * 60,
	});
}
