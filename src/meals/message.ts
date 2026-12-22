import type { ChatPayload } from "../chat/message";
import { formatPtShortDate } from "../time";
import type { DayMenu, MenuResult } from "./types";

const MAX_MESSAGE_LENGTH = 3800;
const MAX_DESSERTS = 5;

export interface MealsMessageInput {
	dateIso: string;
	sasLunch: MenuResult;
	sasDinner: MenuResult;
	multirest: MenuResult;
}

function periods(input: MealsMessageInput) {
	return [
		{ title: "Cantina FEUP · Almoço", menu: input.sasLunch },
		{ title: "Cantina FEUP · Jantar", menu: input.sasDinner },
		{ title: "Bar de Minas · Almoço", menu: input.multirest },
	];
}

/** Break URL and email syntax so scraped text cannot create automatic links. */
function disableLinks(value: string): string {
	return value.replace(/[.:@]/g, "$&\u200b");
}

/** Escape the HTML subset supported by Google Chat card widgets. */
function escapeCard(value: string): string {
	return disableLinks(value)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/** Chat text uses Markdown-like markers with no general literal escape. */
function escapeText(value: string): string {
	return disableLinks(value)
		.replace(/\*/g, "∗")
		.replace(/_/g, "＿")
		.replace(/~/g, "～")
		.replace(/`/g, "｀")
		.replace(/</g, "＜")
		.replace(/>/g, "＞");
}

function menuLines(menu: DayMenu) {
	const dishes = [...menu.dishes];
	const desserts = menu.desserts ?? [];
	if (desserts.length > 0) {
		const hidden = desserts.length - MAX_DESSERTS;
		dishes.push({
			category: "Sobremesas",
			dish: `${desserts.slice(0, MAX_DESSERTS).join(", ")}${hidden > 0 ? `, … (+${hidden})` : ""}`,
		});
	}
	return dishes;
}

function unavailableMessage(menu: null | "error"): string {
	return menu === "error"
		? "⚠️ Não foi possível obter a ementa. Tenta mais tarde."
		: "Ementa ainda não publicada.";
}

export function buildMealsCardMessage(
	input: MealsMessageInput,
): ChatPayload | null {
	const entries = periods(input);
	// Keep the daily job quiet when no provider has a published menu.
	if (!entries.some(({ menu }) => menu && menu !== "error")) return null;
	return {
		text: `🍽️ Ementas de hoje — ${formatPtShortDate(input.dateIso)}`,
		cardsV2: [
			{
				cardId: `ementas-${input.dateIso}`,
				card: {
					header: {
						title: "🍽️ Ementas de hoje",
						subtitle: formatPtShortDate(input.dateIso),
					},
					sections: entries.map(({ title, menu }) => ({
						header: title,
						widgets:
							menu && menu !== "error"
								? menuLines(menu).map(({ category, dish }) => ({
										decoratedText: {
											topLabel: escapeCard(category),
											text: escapeCard(dish),
											wrapText: true,
										},
									}))
								: [{ textParagraph: { text: unavailableMessage(menu) } }],
					})),
				},
			},
		],
	};
}

export function buildMealsMessage(input: MealsMessageInput): string {
	const entries = periods(input);
	if (entries.every(({ menu }) => menu === null)) {
		return "🤷 Ainda não há ementas publicadas para hoje. Tenta mais tarde.";
	}
	if (entries.every(({ menu }) => menu === "error")) {
		return "⚠️ Não consegui obter as ementas agora. Tenta mais tarde.";
	}
	const blocks = [`🍽️ *Ementas de hoje* — ${formatPtShortDate(input.dateIso)}`];
	for (const { title, menu } of entries) {
		const lines =
			menu && menu !== "error"
				? menuLines(menu).map(
						({ category, dish }) =>
							`• *${escapeText(category)}:* ${escapeText(dish)}`,
					)
				: [unavailableMessage(menu)];
		// Bound each period independently so an oversized dish cannot hide other providers.
		const maxPeriodLength = Math.floor(
			(MAX_MESSAGE_LENGTH - 150) / entries.length,
		);
		const body = lines.join("\n");
		blocks.push(
			`*${title}*\n${body.length > maxPeriodLength ? `${body.slice(0, maxPeriodLength - 1)}…` : body}`,
		);
	}
	return blocks.join("\n\n");
}
