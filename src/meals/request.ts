/** All menu requests run in parallel, leaving time for Chat's 30s deadline. */
export const MENU_TIMEOUT_MS = 8_000;

export async function fetchMenuHtml(
	url: string,
	signal?: AbortSignal,
): Promise<string> {
	const timeout = AbortSignal.timeout(MENU_TIMEOUT_MS);
	const res = await fetch(url, {
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	if (!res.ok) throw new Error(`Menu request failed: ${res.status}`);
	return res.text();
}
