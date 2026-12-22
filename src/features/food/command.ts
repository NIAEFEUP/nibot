import type { Command } from "../../commands/types";
import { lisbonNow } from "../../shared/dates";
import { buildMealsCard } from "./message";
import { fetchTodayMenus } from "./service";

export const foodCommand: Command = {
	id: 2,
	name: "/food",
	description: "🍽️ Today's menus at FEUP",
	errorTitle: "Menus Unavailable",
	errorMessage: "Couldn't fetch the menus now. Please try again later.",
	async execute({ signal }) {
		return buildMealsCard(await fetchTodayMenus(lisbonNow().iso, signal));
	},
};
