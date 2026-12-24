import type { ChatTextMessage } from "../../chat/message";
import { createThreadReply, updateChatMessage } from "../../chat/post";
import { lisbonNow } from "../../shared/dates";
import { buildMealsCard } from "./message";
import { fetchTodayMenus } from "./service";

export type LunchLocation = "bar" | "cantina";
type State = {
	date: string;
	space: string;
	original?: string;
	thread?: string;
	votes: Record<string, { name: string; location: LunchLocation }>;
	summary?: string;
};

function safePollId(date: string, space: string) {
	return `${date}:${space}`;
}
function count(state: State) {
	return ["bar", "cantina"].map(
		(location) =>
			Object.values(state.votes).filter((vote) => vote.location === location)
				.length,
	) as [number, number];
}
function summaryText(state: State): ChatTextMessage {
	const users = Object.values(state.votes);
	const bar = users
		.filter((user) => user.location === "bar")
		.map((user) => user.name)
		.sort((a, b) => a.localeCompare(b, "pt-PT"));
	const cantina = users
		.filter((user) => user.location === "cantina")
		.map((user) => user.name)
		.sort((a, b) => a.localeCompare(b, "pt-PT"));
	const list = (names: string[]) => (names.length ? names.join(", ") : "—");
	return {
		markupSyntax: "MARKUP_SYNTAX_CHAT",
		text: `🍴 Quem almoça hoje?\nBar de Minas (${bar.length}): ${list(bar)}\nCantina FEUP (${cantina.length}): ${list(cantina)}`,
	};
}

export class LunchPoll implements Rpc.DurableObjectBranded {
	declare [Rpc.__DURABLE_OBJECT_BRAND]: never;
	private readonly ctx: DurableObjectState;
	private readonly env: Env;
	private state: State | null = null;
	private tail: Promise<unknown> = Promise.resolve();
	constructor(ctx: DurableObjectState, env: Env) {
		this.ctx = ctx;
		this.env = env;
	}
	async fetch(request: Request): Promise<Response> {
		const previous = this.tail;
		let release!: () => void;
		this.tail = new Promise<void>((resolve) => {
			release = resolve;
		});
		await previous;
		try {
			return await this.handle(request);
		} finally {
			release();
		}
	}
	private async handle(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (request.method === "POST" && url.pathname === "/init") {
			const input = (await request.json()) as {
				date: string;
				space: string;
				original: string;
				thread: string;
			};
			const current = await this.load();
			current.date = input.date;
			current.space = input.space;
			current.original = input.original;
			current.thread = input.thread;
			await this.save(current);
			return Response.json({ counts: count(current) });
		}
		if (request.method !== "POST" || url.pathname !== "/vote")
			return new Response("Not found", { status: 404 });
		const input = (await request.json()) as {
			date: string;
			space: string;
			user: string;
			displayName: string;
			location: string;
		};
		const state = await this.load();
		if (
			input.date !== state.date ||
			input.space !== state.space ||
			!state.original ||
			!state.thread ||
			lisbonNow().iso !== state.date
		)
			return new Response("Poll expired", { status: 409 });
		if (input.location === "cancel") delete state.votes[input.user];
		else if (input.location === "bar" || input.location === "cantina")
			state.votes[input.user] = {
				name: input.displayName || input.user,
				location: input.location,
			};
		else return new Response("Invalid vote", { status: 400 });
		await this.save(state);
		const menus = await fetchTodayMenus(state.date);
		const card = buildMealsCard(menus, {
			space: state.space,
			counts: count(state),
		});
		const updated = await updateChatMessage(this.env, state.original, card);
		let summaryOk = false;
		if (state.summary)
			summaryOk =
				(await updateChatMessage(this.env, state.summary, summaryText(state)))
					?.name === state.summary;
		else {
			const reply = await createThreadReply(
				this.env,
				state.space,
				state.thread,
				summaryText(state),
				`lunch-summary-${state.date}-${encodeURIComponent(state.space)}`,
			);
			if (reply?.name) {
				state.summary = reply.name;
				await this.save(state);
				summaryOk = true;
			}
		}
		return Response.json({
			counts: count(state),
			delivered: Boolean(updated) && summaryOk,
		});
	}
	async alarm(): Promise<void> {
		await this.ctx.storage.deleteAll();
		this.state = null;
	}
	private async load(): Promise<State> {
		if (this.state) return this.state;
		this.state = (await this.ctx.storage.get<State>("poll")) ?? {
			date: "",
			space: "",
			votes: {},
		};
		return this.state;
	}
	private async save(state: State) {
		this.state = state;
		await this.ctx.storage.put("poll", state);
		if (this.ctx.storage.setAlarm)
			await this.ctx.storage.setAlarm(Date.now() + 24 * 60 * 60 * 1_000);
	}
}

export async function initializeLunchPoll(
	polls: LunchPollNamespace | undefined,
	date: string,
	space: string,
	original?: string,
	thread?: string,
) {
	if (!original || !thread || !polls) return;
	const id = polls.idFromName(safePollId(date, space));
	await polls.get(id).fetch("https://lunch-poll/init", {
		method: "POST",
		body: JSON.stringify({ date, space, original, thread }),
	});
}

export async function castLunchVote(
	polls: LunchPollNamespace | undefined,
	input: {
		date: string;
		space: string;
		user: string;
		displayName: string;
		location: string;
	},
) {
	if (!polls) return false;
	const id = polls.idFromName(safePollId(input.date, input.space));
	const response = await polls
		.get(id)
		.fetch("https://lunch-poll/vote", {
			method: "POST",
			body: JSON.stringify(input),
		});
	return response.ok;
}
