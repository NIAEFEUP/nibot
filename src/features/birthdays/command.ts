import { createCardMessage, html, noticeParagraph } from "../../chat/cards";
import type { Command } from "../../commands/types";
import { formatPtShortDate, lisbonNow } from "../../shared/dates";
import { getBirthdaySnapshot, safeChatText } from "./service";

const MAX_CARD_PEOPLE = 20;

function limitText(value: string, maxCharacters: number): string {
	const characters = Array.from(value);
	return characters.length <= maxCharacters
		? value
		: `${characters.slice(0, maxCharacters - 1).join("")}…`;
}

export const birthdaysCommand: Command = {
	id: 3,
	name: "/birthdays",
	description: "🎂 Today's Birthdays",
	errorTitle: "⚠️ Birthdays unavailable",
	errorMessage: "Couldn't retrieve today's birthdays. Please try again later.",
	async execute({ env }) {
		const dateIso = lisbonNow().iso;
		const snapshot = await getBirthdaySnapshot(env, dateIso);
		if (!snapshot) {
			return createCardMessage({
				id: `birthdays-${dateIso}`,
				title: "🎂 Today's Birthdays",
				subtitle: formatPtShortDate(dateIso),
				fallbackText: "Birthday list unavailable. Please try again later.",
				sections: [
					{
						paragraphs: [
							noticeParagraph(
								"⚠️ Birthday list unavailable",
								"Today's list hasn't been loaded yet. Please try again later.",
							),
						],
					},
				],
			});
		}
		const visiblePeople = snapshot.people.slice(0, MAX_CARD_PEOPLE);
		const paragraphs = visiblePeople.map((person) => {
			const name = limitText(safeChatText(person.name), 64);
			return html`🎂 <b>${name}</b>`;
		});
		if (snapshot.people.length > visiblePeople.length) {
			paragraphs.push(
				html`<i>And ${String(snapshot.people.length - visiblePeople.length)} more birthday(s).</i>`,
			);
		}
		return createCardMessage({
			id: `birthdays-${dateIso}`,
			title: "🎂 Today's Birthdays",
			subtitle: formatPtShortDate(dateIso),
			fallbackText:
				snapshot.people.length === 0
					? "No birthdays today. Please check back tomorrow."
					: `Today's birthdays: ${visiblePeople
							.map(({ name }) => limitText(safeChatText(name), 64))
							.join(
								", ",
							)}${snapshot.people.length > visiblePeople.length ? ` and ${snapshot.people.length - visiblePeople.length} more` : ""}`,
			sections: [
				{
					header:
						snapshot.people.length > 0
							? `${snapshot.people.length} ${snapshot.people.length === 1 ? "birthday" : "birthdays"}`
							: undefined,
					paragraphs:
						paragraphs.length > 0
							? paragraphs
							: [
									noticeParagraph(
										"ℹ️ No birthdays today",
										"Please check back tomorrow.",
									),
								],
				},
			],
		});
	},
};
