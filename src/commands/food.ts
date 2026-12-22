import { buildTodayMealsMessage } from "../meals/service";
import { lisbonNow } from "../time";
import type { Command } from "./types";

export const foodCommand: Command = {
	id: 4,
	name: "/food",
	description: "A ementa de hoje (Cantina FEUP + Bar de Minas)",
	errorMessage: "⚠️ Não consegui obter as ementas agora - tenta mais tarde.",
	async execute({ signal }) {
		return { text: await buildTodayMealsMessage(lisbonNow().iso, signal) };
	},
};
