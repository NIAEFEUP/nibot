import { toPlainText } from "../../../shared/html";
import type { DayMenu, Dish } from "../types";
import { fetchMenuHtml } from "./request";

/**
 * Scraper for the Multirest menu page (the unit everyone calls "Bar de Minas").
 *
 * There is no API and no date parameter: `meals.php` server-renders the current
 * week, Monday to Friday, lunch only. `js/script-meals.min.js` is UI sugar only.
 *
 * http://multirest.eu/meals.php?institution=3
 */

// HTTPS on both multirest.eu and www.multirest.eu fails hostname validation.
const MULTIREST_MENU_URL = "http://multirest.eu/meals.php";
const MULTIREST_INSTITUTION = "3"; // Cafetaria - Restaurante FEUP

/** Row labels, normalised to the names used in the Chat message. */
const CATEGORY_LABELS: Record<string, string> = {
	carne: "Carne",
	peixe: "Peixe",
	vegetariano: "Vegetariano",
	dieta: "Dieta",
	sopa: "Sopa",
};

/** Display order for the rows we publish. */
const CATEGORY_ORDER = ["Sopa", "Carne", "Peixe", "Vegetariano", "Dieta"];

const MEAL_BLOCK = '<div class="meal">';
const BLOCK_DATE = /data-date="(\d{2})\/(\d{2})\/(\d{4})"/;
const ROW = /<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/g;
const DISH_LINK = /<a[^>]*>([\s\S]*?)<\/a>/;
const DESSERT = /<div class="entry"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/g;

/** Builds the menu URL (institution is the only parameter the page honours). */
export function buildMultirestUrl(): string {
	return `${MULTIREST_MENU_URL}?institution=${MULTIREST_INSTITUTION}`;
}

function splitDays(html: string): { dateIso: string; html: string }[] {
	const days: { dateIso: string; html: string }[] = [];

	// Every day is a sibling `<div class="meal">`, so splitting is enough: the
	// page only ever contains one week of them.
	for (const content of html.split(MEAL_BLOCK).slice(1)) {
		const date = BLOCK_DATE.exec(content);
		if (!date) continue;

		days.push({
			dateIso: `${date[3]}-${date[2]}-${date[1]}`,
			html: content,
		});
	}

	return days;
}

function parseDishes(html: string): Dish[] {
	const dishes: Dish[] = [];

	for (const row of html.matchAll(ROW)) {
		const label = toPlainText(row[1]).replace(/:$/, "").toLowerCase();
		const category = CATEGORY_LABELS[label];
		if (typeof category !== "string") continue; // e.g. the "Sobremesas" row

		const link = DISH_LINK.exec(row[2]);
		const dish = toPlainText(link?.[1] ?? row[2]);
		if (!dish) continue;

		dishes.push({ category, dish });
	}

	return dishes.sort(
		(a, b) =>
			CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category),
	);
}

/** Extracts the dessert list of one day block (they live outside the row table). */
function parseDesserts(html: string): string[] {
	const desserts: string[] = [];

	for (const entry of html.matchAll(DESSERT)) {
		const dessert = toPlainText(entry[1]);
		if (dessert) desserts.push(dessert);
	}

	return desserts;
}

/**
 * Parses the menu for `dateIso` out of a `meals.php` response.
 *
 * Returns `null` on weekends (the page only covers Monday to Friday) and when
 * the day has no dishes at all.
 */
export function parseMultirestMenu(
	html: string,
	dateIso: string,
): DayMenu | null {
	if (!html.includes('class="multirest_meals"') && !html.includes(MEAL_BLOCK)) {
		throw new Error("Unrecognized Multirest menu page");
	}
	const days = splitDays(html);
	if (html.includes(MEAL_BLOCK) && days.length === 0)
		throw new Error("Unrecognized Multirest dates");
	const day = days.find((d) => d.dateIso === dateIso);
	if (!day) return null;

	const dishes = parseDishes(day.html);
	if (dishes.length === 0) {
		if (
			/<table\b[^>]*class="meal_table[^"]*"[^>]*>\s*<\/table>/i.test(day.html)
		)
			return null;
		throw new Error("Unrecognized Multirest day menu");
	}

	const desserts = parseDesserts(day.html);

	return {
		source: "multirest",
		dateIso,
		dishes,
		...(desserts.length > 0 ? { desserts } : {}),
	};
}

/** Fetches the current week's menu and picks `dateIso` out of it. */
export async function fetchMultirestMenu(
	dateIso: string,
	signal?: AbortSignal,
): Promise<DayMenu | null> {
	return parseMultirestMenu(
		await fetchMenuHtml(buildMultirestUrl(), signal),
		dateIso,
	);
}
