/** Shared shapes for the daily menu feature. */

/** Meal periods exposed by the SAS menu page. */
export type MealPeriod = "LUNCH" | "DINNER";

/** Which provider a `DayMenu` came from. */
export type MealSource = "sas" | "multirest";

/** One line of a menu, e.g. `Sopa` → `Sopa de ervilhas e curgete`. */
export interface Dish {
	category: string;
	dish: string;
}

/** A single day of one provider's menu. */
export interface DayMenu {
	source: MealSource;
	/** Day the menu belongs to, as `YYYY-MM-DD` (Europe/Lisbon). */
	dateIso: string;
	dishes: Dish[];
	/** Only Multirest publishes these. */
	desserts?: string[];
}

/** Null means unpublished; a failure is reported separately. */
export type MenuResult = DayMenu | null | "error";

/** All independently available meal periods for one Lisbon calendar date. */
export interface DailyMenus {
	dateIso: string;
	sasLunch: MenuResult;
	sasDinner: MenuResult;
	multirest: MenuResult;
}
