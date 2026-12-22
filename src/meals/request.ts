/** All menu requests run in parallel, leaving time for Chat's 30s deadline. */
export const MENU_TIMEOUT_MS = 8_000;

export async function fetchMenuHtml(url: string): Promise<string> {
	const res = await fetch(url, {
		signal: AbortSignal.timeout(MENU_TIMEOUT_MS),
	});
	if (!res.ok) throw new Error(`Menu request failed: ${res.status}`);
	return res.text();
}
