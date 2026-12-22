import { createCardMessage, html } from "../../chat/cards";
import type { ChatPayload } from "../../chat/message";
import { formatPtShortDate } from "../../shared/dates";
import type { DailyMenus, DayMenu } from "./types";

const MAX_DESSERTS = 5;
// Three sections share the 32 KB Chat message budget. Reserve room for JSON,
// card metadata and the plain-text fallback, even if a scraper returns huge text.
const MAX_SECTION_BYTES = 7_000;

function mealPeriods(menus: DailyMenus) {
	return [
		{ header: "Cantina FEUP · Almoço", menu: menus.sasLunch },
		{ header: "Cantina FEUP · Jantar", menu: menus.sasDinner },
		{ header: "Bar de Minas · Almoço", menu: menus.multirest },
	];
}

export function hasPublishedMenu(menus: DailyMenus): boolean {
	return mealPeriods(menus).some(
		({ menu }) => menu !== null && menu !== "error",
	);
}

function unavailableMessage(menu: null | "error"): string {
	return menu === "error"
		? html`<b>⚠️ Ementa indisponível</b><br>Não foi possível obter a ementa. Tenta mais tarde.`
		: html`<i>Ementa ainda não publicada.</i>`;
}

function shorten(value: string, limit: number): string {
	return value.length > limit ? `${value.slice(0, limit)}…` : value;
}

function dishParagraph(menu: DayMenu): string {
	const dishes = [...menu.dishes];
	const desserts = menu.desserts ?? [];
	if (desserts.length > 0) {
		const hidden = desserts.length - MAX_DESSERTS;
		dishes.push({
			category: "Sobremesas",
			dish: `${desserts.slice(0, MAX_DESSERTS).join(", ")}${hidden > 0 ? `, … (+${hidden})` : ""}`,
		});
	}

	const paragraphs: string[] = [];
	const encoder = new TextEncoder();
	let bytes = 0;
	for (const { category, dish } of dishes) {
		const paragraph = html`<b>${shorten(category, 100)}</b>: ${shorten(dish, 500)}`;
		const size = encoder.encode(JSON.stringify(paragraph)).byteLength + 32;
		if (bytes + size > MAX_SECTION_BYTES) {
			paragraphs.push(html`<i>… Outros pratos disponíveis na ementa.</i>`);
			break;
		}
		paragraphs.push(paragraph);
		bytes += size;
	}
	return paragraphs.join("<br>");
}

/** Identical structured menu rendering for /food and the daily notification. */
export function buildMealsCard(menus: DailyMenus): ChatPayload {
	const periods = mealPeriods(menus);
	const date = formatPtShortDate(menus.dateIso);
	const allUnpublished = periods.every(({ menu }) => menu === null);
	const allFailed = periods.every(({ menu }) => menu === "error");
	const fallbackText = allUnpublished
		? "Ainda não há ementas publicadas para hoje. Tenta mais tarde."
		: allFailed
			? "Não consegui obter as ementas agora. Tenta mais tarde."
			: `Ementas de hoje — ${date}`;
	const sections =
		allUnpublished || allFailed
			? [
					{
						paragraphs: [
							html`<b>${allUnpublished ? "Ementas ainda não publicadas" : "Ementas indisponíveis"}</b><br>${fallbackText}`,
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
	return createCardMessage({
		id: `ementas-${menus.dateIso}`,
		title: "🍽️ Ementas de hoje",
		subtitle: date,
		fallbackText,
		sections,
	});
}
