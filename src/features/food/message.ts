import {
	addCardButtons,
	createCardMessage,
	html,
	noticeParagraph,
} from "../../chat/cards";
import type { ChatPayload } from "../../chat/message";
import { formatPtShortDate } from "../../shared/dates";
import type { DailyMenus, DayMenu } from "./types";

// Three sections share the 32 KB Chat message budget. Reserve room for JSON,
// card metadata and the plain-text fallback, even if a scraper returns huge text.
const MAX_SECTION_BYTES = 7_000;

const CATEGORY_DISPLAY: Record<string, { emoji: string; label: string }> = {
	sopa: { emoji: "🍲", label: "Soup" },
	carne: { emoji: "🥩", label: "Meat" },
	pescado: { emoji: "🐟", label: "Fish" },
	peixe: { emoji: "🐟", label: "Fish" },
	vegetariano: { emoji: "🌱", label: "Vegetarian" },
	horticola: { emoji: "🥬", label: "Vegetables" },
	dieta: { emoji: "🥗", label: "Diet" },
};

function mealPeriods(menus: DailyMenus) {
	return [
		{ header: "Bar de Minas · Lunch", menu: menus.multirest },
		{ header: "Cantina FEUP · Lunch", menu: menus.sasLunch },
		{ header: "Cantina FEUP · Dinner", menu: menus.sasDinner },
	];
}

export function hasPublishedMenu(menus: DailyMenus): boolean {
	return mealPeriods(menus).some(
		({ menu }) => menu !== null && menu !== "error",
	);
}

function unavailableMessage(menu: null | "error"): string {
	return menu === "error"
		? noticeParagraph(
				"⚠️ Menu unavailable",
				"Couldn't fetch the menu. Please try again later.",
			)
		: noticeParagraph("ℹ️ Menu not yet published", "Please check back later.");
}

function shorten(value: string, limit: number): string {
	return value.length > limit ? `${value.slice(0, limit)}…` : value;
}

function displayCategory(category: string): string {
	const key = category
		.trim()
		.replace(/:$/, "")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLocaleLowerCase("pt-PT");
	const display = CATEGORY_DISPLAY[key];
	return display ? `${display.emoji} ${display.label}` : `🍽️ ${category}`;
}

function dishParagraph(menu: DayMenu): string {
	const paragraphs: string[] = [];
	const encoder = new TextEncoder();
	let bytes = 0;
	for (const { category, dish } of menu.dishes) {
		const paragraph = html`<b>${displayCategory(shorten(category, 100))}:</b> ${shorten(dish, 500)}`;
		const size = encoder.encode(JSON.stringify(paragraph)).byteLength + 32;
		if (bytes + size > MAX_SECTION_BYTES) {
			paragraphs.push(html`<i>… More dishes available in the menu.</i>`);
			break;
		}
		paragraphs.push(paragraph);
		bytes += size;
	}
	return paragraphs.join("<br>");
}

/** Identical structured menu rendering for /food and the daily notification. */
export function buildMealsCard(
	menus: DailyMenus,
	poll?: { space: string; counts?: [number, number] },
): ChatPayload {
	const periods = mealPeriods(menus);
	const date = formatPtShortDate(menus.dateIso);
	const allUnpublished = periods.every(({ menu }) => menu === null);
	const allFailed = periods.every(({ menu }) => menu === "error");
	const fallbackText = allUnpublished
		? "Menus not yet published. Please check back later."
		: allFailed
			? "Couldn't fetch the menus. Please try again later."
			: `Menu for today — ${date}`;
	const sections =
		allUnpublished || allFailed
			? [
					{
						paragraphs: [
							noticeParagraph(
								allUnpublished
									? "ℹ️ Menus not yet published"
									: "⚠️ Menus unavailable",
								allUnpublished
									? "Please check back later."
									: "Couldn't fetch the menus. Please try again later.",
							),
						],
					},
				]
			: periods.map(({ header, menu }) => ({
					header,
					paragraphs:
						menu && menu !== "error"
							? [dishParagraph(menu)]
							: [unavailableMessage(menu)],
				}));
	const card = createCardMessage({
		id: `ementas-${menus.dateIso}`,
		title: "🍽️ Today's Menus",
		subtitle: date,
		fallbackText,
		sections,
	});
	if (poll)
		addCardButtons(card, [
			{
				text: `Bar de Minas (${poll.counts?.[0] ?? 0})`,
				action: "lunchVote",
				parameters: { date: menus.dateIso, space: poll.space, location: "bar" },
			},
			{
				text: `Cantina FEUP (${poll.counts?.[1] ?? 0})`,
				action: "lunchVote",
				parameters: {
					date: menus.dateIso,
					space: poll.space,
					location: "cantina",
				},
			},
			{
				text: "Cancelar voto",
				action: "lunchVote",
				parameters: {
					date: menus.dateIso,
					space: poll.space,
					location: "cancel",
				},
			},
		]);
	if (poll) {
		const cardSections = card.cardsV2[0].card.sections;
		const section = cardSections[cardSections.length - 1];
		if (section) section.header = "🍴 Quem almoça hoje?";
	}
	return card;
}
