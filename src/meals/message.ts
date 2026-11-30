import type { ChatPayload } from "../chat/post";
import { formatPtShortDate } from "../time";
import type { DayMenu } from "./types";

/**
 * Builds the daily menu message for Google Chat.
 *
 * Two renderings share one model:
 * - `buildMealsCardMessage` → a rich Cards v2 message (used by the daily post),
 * - `buildMealsMessage`     → the plain text version (used by `/ementa`).
 *
 * Chat text syntax is `*bold*` / `_italic_` (single markers), and a message is
 * limited to 4096 characters, so both renderings are size-guarded.
 *
 * https://developers.google.com/workspace/chat/format-messages
 * https://developers.google.com/workspace/chat/api/reference/rest/v1/cards
 */

/** Chat rejects texts over 4096 chars; leave headroom. */
const MAX_MESSAGE_LENGTH = 3800;

/** How many desserts to show before summarising the rest. */
const MAX_DESSERTS = 5;

/** Display labels. Purely cosmetic — the scrapers key off the real identifiers. */
const SOURCE_LABELS = {
	sas: "Cantina FEUP",
	multirest: "Bar de Minas",
} as const;

export interface MealsMessageInput {
	/** Day the menus belong to, as `YYYY-MM-DD`. */
	dateIso: string;
	sasLunch: DayMenu | null;
	sasDinner: DayMenu | null;
	multirest: DayMenu | null;
}

/** One rendered period, e.g. `Cantina FEUP · Almoço`. */
interface Period {
	title: string;
	label: string;
	lines: string[];
}

function dessertSummary(menu: DayMenu | null): string | null {
	const desserts = menu?.desserts ?? [];
	if (desserts.length === 0) return null;

	const shown = desserts.slice(0, MAX_DESSERTS);
	const hidden = desserts.length - shown.length;
	return `${shown.join(", ")}${hidden > 0 ? `, … (+${hidden})` : ""}`;
}

function toPeriods(input: MealsMessageInput): Period[] {
	const periods: Period[] = [];

	const push = (
		source: keyof typeof SOURCE_LABELS,
		label: string,
		menu: DayMenu | null,
	) => {
		if (!menu || menu.dishes.length === 0) return;

		const lines = menu.dishes.map(
			({ category, dish }) => `• *${category}:* ${dish}`,
		);
		const desserts = dessertSummary(menu);
		if (desserts) lines.push(`• *Sobremesas:* ${desserts}`);

		periods.push({
			title: `${SOURCE_LABELS[source]} · ${label}`,
			label,
			lines,
		});
	};

	push("sas", "Almoço", input.sasLunch);
	push("sas", "Jantar", input.sasDinner);
	push("multirest", "Almoço", input.multirest);

	return periods;
}

function header(isoDate: string): string {
	return `🍽️ *Ementas de hoje* — ${formatPtShortDate(isoDate)}`;
}

/** Short plain-text fallback used when the message carries a card. */
function fallbackText(isoDate: string): string {
	return `🍽️ Ementas de hoje — ${formatPtShortDate(isoDate)}`;
}

/** One decorated-text widget per dish, so category and dish stay aligned. */
function sectionWidgets(menu: DayMenu | null): unknown[] {
	if (!menu) return [];

	const widgets = menu.dishes.map(({ category, dish }) => ({
		decoratedText: {
			topLabel: category,
			text: dish,
			wrapText: true,
		},
	}));

	const desserts = dessertSummary(menu);
	if (desserts) {
		widgets.push({
			decoratedText: {
				topLabel: "Sobremesas",
				text: desserts,
				wrapText: true,
			},
		});
	}

	return widgets;
}

/**
 * Renders the daily post as a Cards v2 message, or `null` when no source has a
 * menu for the day (so callers can stay silent instead of posting an empty one).
 */
export function buildMealsCardMessage(
	input: MealsMessageInput,
): ChatPayload | null {
	const sections: unknown[] = [];

	const pushSection = (title: string, menu: DayMenu | null) => {
		const widgets = sectionWidgets(menu);
		if (widgets.length === 0) return;
		sections.push({ header: title, widgets });
	};

	pushSection(`${SOURCE_LABELS.sas} · Almoço`, input.sasLunch);
	pushSection(`${SOURCE_LABELS.sas} · Jantar`, input.sasDinner);
	pushSection(`${SOURCE_LABELS.multirest} · Almoço`, input.multirest);

	if (sections.length === 0) return null;

	return {
		text: fallbackText(input.dateIso),
		cardsV2: [
			{
				cardId: `ementas-${input.dateIso}`,
				card: {
					header: {
						title: "🍽️ Ementas de hoje",
						subtitle: formatPtShortDate(input.dateIso),
					},
					sections,
				},
			},
		],
	};
}

/**
 * Renders the daily menu as plain text, or `null` when there is nothing to say.
 * Used by the `/ementa` command, which replies with text rather than a card.
 */
export function buildMealsMessage(input: MealsMessageInput): string | null {
	const periods = toPeriods(input);
	if (periods.length === 0) return null;

	const blocks = [header(input.dateIso)];

	// The two SAS periods belong to one block; Multirest gets its own section.
	const sasPeriods = periods.filter((p) =>
		p.title.startsWith(SOURCE_LABELS.sas),
	);
	const otherPeriods = periods.filter(
		(p) => !p.title.startsWith(SOURCE_LABELS.sas),
	);

	if (sasPeriods.length > 0) {
		blocks.push(
			[
				`*${SOURCE_LABELS.sas}*`,
				...sasPeriods.flatMap((p) => [`_${p.label}_`, ...p.lines, ""]),
			]
				.join("\n")
				.trim(),
		);
	}

	for (const period of otherPeriods) {
		blocks.push(
			[
				`*${SOURCE_LABELS.multirest}*`,
				`_${period.label}_`,
				...period.lines,
			].join("\n"),
		);
	}

	const message = blocks.join("\n\n");
	if (message.length <= MAX_MESSAGE_LENGTH) return message;

	// Last resort: drop the dessert lines (the bulkiest ones) and re-render.
	const withoutDesserts = message
		.split("\n")
		.filter((line) => !line.includes("*Sobremesas:*"))
		.join("\n");

	if (withoutDesserts.length <= MAX_MESSAGE_LENGTH) return withoutDesserts;

	// Still too long: hard-truncate on a line boundary.
	const truncated = withoutDesserts.slice(0, MAX_MESSAGE_LENGTH - 2);
	return `${truncated.slice(0, truncated.lastIndexOf("\n"))}\n…`;
}
