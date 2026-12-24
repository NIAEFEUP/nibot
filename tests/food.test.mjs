import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
	buildMealsCard,
	hasPublishedMenu,
} from "../.test-build/src/features/food/message.js";
import {
	fetchMultirestMenu,
	parseMultirestMenu,
} from "../.test-build/src/features/food/providers/multirest.js";
import {
	fetchSasMenu,
	parseSasMenu,
} from "../.test-build/src/features/food/providers/sas.js";
import { fetchTodayMenus } from "../.test-build/src/features/food/service.js";
import { isoWeekOf, lisbonNow } from "../.test-build/src/shared/dates.js";

const dateIso = "2026-12-21";
const sas = readFileSync(new URL("fixtures/sas.html", import.meta.url), "utf8");
const multirest = readFileSync(
	new URL("fixtures/multirest.html", import.meta.url),
	"utf8",
);

test("SAS parser extracts sorted dishes, decodes entities, and detects unpublished and broken pages", () => {
	assert.deepEqual(parseSasMenu(sas, dateIso)?.dishes, [
		{ category: "Sopa", dish: "Creme de legumes" },
		{ category: "Carne", dish: "Frango & arroz" },
	]);
	assert.equal(parseSasMenu(sas, "2026-12-22"), null);
	assert.equal(
		parseSasMenu("<h3>INFORMAÇÃO NÃO DISPONÍVEL</h3>", dateIso),
		null,
	);
	assert.throws(() => parseSasMenu("<html>Unexpected error</html>", dateIso));
	assert.throws(() =>
		parseSasMenu(sas.replaceAll("card-subtitle", "changed"), dateIso),
	);
});

test("Multirest parser isolates dates, sorts dishes and excludes desserts", () => {
	const menu = parseMultirestMenu(multirest, dateIso);
	assert.deepEqual(menu?.dishes, [
		{ category: "Sopa", dish: "Sopa de legumes" },
		{ category: "Carne", dish: "Frango & arroz" },
	]);
	assert.deepEqual(menu, {
		source: "multirest",
		dateIso,
		dishes: [
			{ category: "Sopa", dish: "Sopa de legumes" },
			{ category: "Carne", dish: "Frango & arroz" },
		],
	});
	const card = buildMealsCard({
		dateIso,
		sasLunch: null,
		sasDinner: null,
		multirest: menu,
	});
	assert.doesNotMatch(JSON.stringify(card), /Sobremesas|Maçã/);
	const dessertOnly = multirest.replace(
		/<tr><th>(?:Carne|Sopa):<\/th>[\s\S]*?<\/tr>/g,
		"",
	);
	assert.equal(parseMultirestMenu(dessertOnly, dateIso), null);
	assert.equal(parseMultirestMenu(multirest, "2026-12-22"), null);
	assert.equal(parseMultirestMenu(multirest, "2026-12-27"), null);
	assert.throws(() =>
		parseMultirestMenu("<html>Unexpected error</html>", dateIso),
	);
	assert.throws(() =>
		parseMultirestMenu(multirest.replaceAll("<th>", "<td>"), dateIso),
	);
});

test("Lisbon summer, winter and DST transition dates", () => {
	for (const [instant, iso, hour] of [
		["2026-03-28T10:30:00Z", "2026-03-28", 10],
		["2026-03-29T09:30:00Z", "2026-03-29", 10],
		["2026-10-24T09:30:00Z", "2026-10-24", 10],
		["2026-10-25T10:30:00Z", "2026-10-25", 10],
		["2026-06-30T23:30:00Z", "2026-07-01", 0],
	])
		assert.deepEqual(lisbonNow(new Date(instant)), { iso, hour, minute: 30 });
});

test("ISO weeks use week-years across calendar boundaries", () => {
	assert.deepEqual(isoWeekOf("2027-01-01"), { week: 53, year: 2026 });
	assert.deepEqual(isoWeekOf("2024-12-30"), { week: 1, year: 2025 });
	assert.deepEqual(isoWeekOf("2027-01-04"), { week: 1, year: 2027 });
});

test("both providers use abort signals, including a stalled body", async (t) => {
	// Use a short real abort timer, avoiding an eight-second test wait.
	t.mock.method(AbortSignal, "timeout", (ms) => {
		assert.equal(ms, 8000);
		const controller = new AbortController();
		setTimeout(() => controller.abort(new Error("timeout")), 5);
		return controller.signal;
	});
	t.mock.method(globalThis, "fetch", async (_url, { signal }) => ({
		ok: true,
		text: () =>
			new Promise((_resolve, reject) =>
				signal.addEventListener("abort", () => reject(signal.reason), {
					once: true,
				}),
			),
	}));
	await Promise.all([
		assert.rejects(fetchSasMenu(dateIso, "LUNCH"), /timeout/),
		assert.rejects(fetchMultirestMenu(dateIso), /timeout/),
	]);
});

test("parallel requests preserve partial results and distinguish HTTP and parser failures", async (t) => {
	t.mock.method(globalThis, "fetch", async (url) => {
		if (url.includes("period=LUNCH")) return new Response(sas);
		if (url.includes("period=DINNER"))
			return new Response("error", { status: 503 });
		return new Response("unexpected markup");
	});
	const result = await fetchTodayMenus(dateIso);
	assert.equal(result.sasLunch?.source, "sas");
	assert.equal(result.sasDinner, "error");
	assert.equal(result.multirest, "error");
	const message = JSON.stringify(buildMealsCard(result));
	assert.match(message, /Frango &amp; arroz/);
	assert.match(message, /Couldn&#39;t fetch the menu/);
});

test("meal categories share the same emoji labels across restaurant providers", () => {
	const card = JSON.stringify(
		buildMealsCard({
			dateIso,
			sasLunch: {
				source: "sas",
				dateIso,
				dishes: [
					{ category: "Sopa", dish: "Soup dish" },
					{ category: "Carne", dish: "Meat dish" },
					{ category: "Pescado", dish: "Fish dish" },
					{ category: "Vegetariano", dish: "Vegetarian dish" },
					{ category: "Hortícola", dish: "Vegetable dish" },
					{ category: "Dieta", dish: "Diet dish" },
				],
			},
			sasDinner: null,
			multirest: {
				source: "multirest",
				dateIso,
				dishes: [
					{ category: "Sopa", dish: "Another soup" },
					{ category: "Carne", dish: "Another meat" },
					{ category: "Peixe", dish: "Another fish" },
					{ category: "Vegetariano", dish: "Another vegetarian" },
					{ category: "Dieta", dish: "Another diet" },
				],
			},
		}),
	);
	for (const row of [
		"🍲 Soup",
		"🥩 Meat",
		"🐟 Fish",
		"🌱 Vegetarian",
		"🥬 Vegetables",
		"🥗 Diet",
	])
		assert.ok(card.includes(`<b>${row}:</b>`), `missing row label ${row}`);
	assert.equal((card.match(/<b>🐟 Fish:<\/b>/g) ?? []).length, 2);
});

test("message rendering escapes card HTML, text formatting and links and shows unavailable periods", () => {
	const input = {
		dateIso,
		sasLunch: {
			source: "sas",
			dateIso,
			dishes: [
				{
					category: "<b>*Carne*</b>",
					dish: '<a href="https://evil.example">_click_</a> & `code` <img> https://evil.example',
				},
			],
		},
		sasDinner: null,
		multirest: "error",
	};
	const card = JSON.stringify(buildMealsCard(input));
	assert.match(card, /&lt;b&gt;/);
	assert.match(card, /&amp;/);
	assert.doesNotMatch(card, /<a|<img|https:\/\//);
	assert.match(card, /<b>🍽️ &lt;b&gt;\*Carne\*&lt;\/b&gt;:<\/b>/);
	assert.match(card, /Menu not yet published/);
	assert.match(card, /Couldn&#39;t fetch the menu/);
	const unpublished = { ...input, sasLunch: null, multirest: null };
	const failed = { ...input, sasLunch: "error", sasDinner: "error" };
	assert.equal(hasPublishedMenu(input), true);
	assert.equal(hasPublishedMenu(unpublished), false);
	assert.match(
		JSON.stringify(buildMealsCard(unpublished)),
		/Menus not yet published/,
	);
	assert.match(
		JSON.stringify(buildMealsCard(failed)),
		/Couldn&#39;t fetch the menus/,
	);
});

test("oversized provider text is bounded without hiding other meal sections", () => {
	const giantDish = { category: "<".repeat(1_000), dish: "&".repeat(10_000) };
	const giantMenu = {
		source: "sas",
		dateIso,
		dishes: Array.from({ length: 1_000 }, () => giantDish),
	};
	const message = buildMealsCard({
		dateIso,
		sasLunch: giantMenu,
		sasDinner: giantMenu,
		multirest: {
			source: "multirest",
			dateIso,
			dishes: [{ category: "Sopa", dish: "Sopa de legumes" }],
		},
	});
	const body = JSON.stringify(message);
	assert.ok(new TextEncoder().encode(body).length < 32_000);
	assert.match(body, /More dishes/);
	assert.match(body, /<b>🍲 Soup:<\/b> Sopa de legumes/);
});

test("scheduled menu poll renders lunch actions while /food remains poll-free", () => {
	const scheduled = buildMealsCard(
		{ dateIso, sasLunch: null, sasDinner: null, multirest: null },
		{ space: "spaces/FOOD123" },
	);
	const body = JSON.stringify(scheduled);
	assert.match(body, /🍴 Quem almoça hoje\?/);
	assert.match(body, /Bar de Minas \(0\)/);
	assert.match(body, /Cantina FEUP \(0\)/);
	assert.match(body, /Cancelar voto/);
	assert.equal(scheduled.cardsV2[0].card.sections.length, 2);
	const command = JSON.stringify(
		buildMealsCard({
			dateIso,
			sasLunch: null,
			sasDinner: null,
			multirest: null,
		}),
	);
	assert.doesNotMatch(command, /lunchVote|Quem almoça hoje/);
});
