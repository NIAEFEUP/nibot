import { isoWeekOf, ptMonthNumber } from "../../../shared/dates";
import { toPlainText } from "../../../shared/html";
import type { DayMenu, Dish, MealPeriod } from "../types";
import { fetchMenuHtml } from "./request";

/**
 * Scraper for the SAS menu page (Unidade de Alimentação de Engenharia, the unit
 * everyone calls "Cantina FEUP").
 *
 * There is no API: `menu.php` server-renders one `<h4>` heading per day followed
 * by Bootstrap cards holding the dish of each category.
 *
 * https://sas.up.pt/ementas/menu.php?week=49&year=2026&campus=2&establishment=5&lang=pt&period=LUNCH
 */

const SAS_MENU_URL = "https://sas.up.pt/ementas/menu.php";
const SAS_CAMPUS = "2"; // Polo 2 - Asprela
const SAS_ESTABLISHMENT = "5"; // Unidade de Alimentação de Engenharia

/** Category labels, in the order they appear on the page. */
const SAS_CATEGORIES = [
	"Sopa",
	"Carne",
	"Pescado",
	"Vegetariano",
	"Hortícola",
	"Dieta",
];

/** Builds the menu URL for one ISO week and period. */
export function buildSasUrl(
	period: MealPeriod,
	week: number,
	year: number,
): string {
	const query = new URLSearchParams({
		week: String(week),
		year: String(year),
		campus: SAS_CAMPUS,
		establishment: SAS_ESTABLISHMENT,
		lang: "pt",
		period,
	});
	return `${SAS_MENU_URL}?${query.toString()}`;
}

const DAY_HEADING = /<h4[^>]*>([\s\S]*?)<\/h4>/gi;
const DAY_DATE = /(\d{1,2})\s+de\s+([A-Za-zÀ-ÿ]+)\s+de\s+(\d{4})/i;
const CATEGORY_CARD =
	/<h5[^>]*card-title[^>]*>([\s\S]*?)<\/h5>\s*<p[^>]*card-subtitle[^>]*>([\s\S]*?)<\/p>/gi;

/** Splits the page into `{ dateIso, html }` day blocks. */
function splitDays(html: string): { dateIso: string; html: string }[] {
	const headings = [...html.matchAll(DAY_HEADING)];
	const days: { dateIso: string; html: string }[] = [];

	headings.forEach((heading, index) => {
		const title = toPlainText(heading[1]);
		const match = DAY_DATE.exec(title);
		if (!match) return;

		const month = ptMonthNumber(match[2]);
		if (!month) return;

		const start = (heading.index ?? 0) + heading[0].length;
		const end = headings[index + 1]?.index ?? html.length;

		days.push({
			dateIso: `${match[3]}-${String(month).padStart(2, "0")}-${match[1].padStart(2, "0")}`,
			html: html.slice(start, end),
		});
	});

	return days;
}

/** Extracts the dishes of one day block. */
function parseDishes(html: string): Dish[] {
	const dishes: Dish[] = [];

	for (const match of html.matchAll(CATEGORY_CARD)) {
		const category = toPlainText(match[1]);
		const dish = toPlainText(match[2]);
		if (!category || !dish) continue;
		dishes.push({ category, dish });
	}

	return dishes.sort((a, b) => {
		const aIndex = SAS_CATEGORIES.indexOf(a.category);
		const bIndex = SAS_CATEGORIES.indexOf(b.category);
		return (aIndex === -1 ? 99 : aIndex) - (bIndex === -1 ? 99 : bIndex);
	});
}

/**
 * Parses the menu for `dateIso` out of a `menu.php` response.
 *
 * Returns `null` when the week has no published menu
 * ("INFORMAÇÃO NÃO DISPONÍVEL") or the requested day is not in the page.
 */
export function parseSasMenu(html: string, dateIso: string): DayMenu | null {
	const days = splitDays(html);
	if (days.length === 0) {
		if (/INFORMAÇÃO NÃO DISPONÍVEL/i.test(toPlainText(html))) return null;
		throw new Error("Unrecognized SAS menu page");
	}
	const day = days.find((d) => d.dateIso === dateIso);
	if (!day) return null;

	const dishes = parseDishes(day.html);
	if (dishes.length === 0) {
		if (
			/^\s*<div\b[^>]*class=["'][^"']*\brow\b[^"']*["'][^>]*>\s*<\/div>/i.test(
				day.html,
			) ||
			/INFORMAÇÃO NÃO DISPONÍVEL/i.test(toPlainText(day.html))
		)
			return null;
		throw new Error("Unrecognized SAS day menu");
	}

	return { source: "sas", dateIso, dishes };
}

/** Fetches the SAS menu for the week containing `dateIso`. */
export async function fetchSasMenu(
	dateIso: string,
	period: MealPeriod,
	signal?: AbortSignal,
): Promise<DayMenu | null> {
	const { week, year } = isoWeekOf(dateIso);
	const url = buildSasUrl(period, week, year);

	return parseSasMenu(await fetchMenuHtml(url, signal), dateIso);
}
