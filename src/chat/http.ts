import { handleChatEvent } from "./events";
import { verifyChatRequest } from "./verify";

/** Authenticates Google Workspace add-on events before dispatching them. */
export async function handleChatRequest(
	req: Request,
	env: Env,
	ctx?: ExecutionContext,
): Promise<Response> {
	if (!(await verifyChatRequest(req))) {
		return new Response("Unauthorized", { status: 401 });
	}
	const event = await req.json().catch(() => null);
	const action = await handleChatEvent(
		event,
		env,
		(
			ctx?.exports as unknown as
				| { LunchPoll?: LunchPollNamespace }
				| undefined
		)?.LunchPoll,
	);
	return Response.json(action);
}
