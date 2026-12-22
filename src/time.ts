/**
 * Date helpers for the meals feature.
 *
 * Cloudflare cron triggers fire in UTC, but the menu is "today" in Porto, so we
 * always reason about the current instant in Europe/Lisbon.
 */

const TIMEZONE = "Europe/Lisbon";

const PT_MONTHS = [
	"janeiro",
	"fevereiro",
	"março",
	"abril",
	"maio",
	"junho",
	"julho",
	"agosto",
	"setembro",
	"outubro",
	"novembro",
	"dezembro",
];

const PT_WEEKDAYS_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

export interface LisbonNow {
	/** Local date as `YYYY-MM-DD`. */
	iso: string;
	/** Local hour, 0-23. */
	hour: number;
	/** Local minute, 0-59. */
	minute: number;
}

interface DateParts {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
}

function partsIn(date: Date, timeZone: string): DateParts {
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hour12: false,
	}).formatToParts(date);

	const get = (type: Intl.DateTimeFormatPartTypes) =>
		Number(parts.find((p) => p.type === type)?.value ?? "0");

	return {
		year: get("year"),
		month: get("month"),
		day: get("day"),
		hour: get("hour") % 24,
		minute: get("minute"),
		second: get("second"),
	};
}

function pad(value: number): string {
	return String(value).padStart(2, "0");
}

/** Current instant as seen in Europe/Lisbon. */
export function lisbonNow(now: Date = new Date()): LisbonNow {
	const p = partsIn(now, TIMEZONE);
	return {
		iso: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
		hour: p.hour,
		minute: p.minute,
	};
}

/**
 * ISO-8601 week number and week-year for a `YYYY-MM-DD` calendar date.
 *
 * The week-year can differ from the calendar year around New Year
 * (2027-01-01 belongs to week 53 of 2026), which is exactly what the SAS
 * `week`/`year` query params expect.
 */
export function isoWeekOf(isoDate: string): { week: number; year: number } {
	const [year, month, day] = isoDate.split("-").map(Number);
	// Work in UTC so the local timezone of the runtime never shifts the date.
	const date = new Date(Date.UTC(year, month - 1, day));

	// Thursday of the current week determines the ISO week-year.
	const dayOfWeek = date.getUTCDay() || 7;
	date.setUTCDate(date.getUTCDate() + 4 - dayOfWeek);

	const weekYear = date.getUTCFullYear();
	const yearStart = Date.UTC(weekYear, 0, 1);
	const week = Math.ceil(((date.getTime() - yearStart) / 86_400_000 + 1) / 7);

	return { week, year: weekYear };
}

/** Formats `YYYY-MM-DD` as `seg, 30 nov`. */
export function formatPtShortDate(isoDate: string): string {
	const [year, month, day] = isoDate.split("-").map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));
	return `${PT_WEEKDAYS_SHORT[date.getUTCDay()]}, ${day} ${PT_MONTHS[
		month - 1
	].slice(0, 3)}`;
}

/** Month number (1-12) from a Portuguese month name, or `null`. */
export function ptMonthNumber(name: string): number | null {
	const normalized = name
		.trim()
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "");
	const index = PT_MONTHS.findIndex(
		(m) => m.normalize("NFD").replace(/[\u0300-\u036f]/g, "") === normalized,
	);
	return index === -1 ? null : index + 1;
}

const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	ordf: "ª",
	ordm: "º",
	ndash: "–",
	mdash: "—",
	hellip: "…",
};

/** Decodes the handful of HTML entities that show up in the menu markup. */
export function decodeEntities(text: string): string {
	return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, code) => {
		const entity = String(code);
		if (entity.startsWith("#x") || entity.startsWith("#X")) {
			return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
		}
		if (entity.startsWith("#")) {
			return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
		}
		return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
	});
}

/** Strips tags, decodes entities and collapses whitespace. */
export function toPlainText(html: string): string {
	return decodeEntities(html.replace(/<[^>]*>/g, " "))
		.replace(/\s+/g, " ")
		.trim();
}
