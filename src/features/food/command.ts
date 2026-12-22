import type { Command } from "../../commands/types";
import { lisbonNow } from "../../shared/dates";
import { buildMealsCard } from "./message";
import { fetchTodayMenus } from "./service";

export const foodCommand: Command = {
	id: 2,
	name: "/food",
	description: "A ementa de hoje (Cantina FEUP + Bar de Minas)",
	errorTitle: "Ementas indisponíveis",
	errorMessage: "Não consegui obter as ementas agora. Tenta mais tarde.",
	async execute({ signal }) {
		return buildMealsCard(await fetchTodayMenus(lisbonNow().iso, signal));
	},
};
