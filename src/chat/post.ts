/** Message body accepted by spaces.messages.create with app authentication. */
export interface ChatPayload {
	text: string;
	cardsV2?: unknown[];
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CHAT_SCOPE = "https://www.googleapis.com/auth/chat.bot";
const REQUEST_TIMEOUT_MS = 10_000;

interface ServiceAccount {
	client_email: string;
	private_key: string;
}

function base64Url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

async function getAccessToken(credentials: string): Promise<string> {
	const account = JSON.parse(credentials) as ServiceAccount;
	const pem = account.private_key.replace(
		/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,
		"",
	);
	const key = await crypto.subtle.importKey(
		"pkcs8",
		Uint8Array.from(atob(pem), (char) => char.charCodeAt(0)),
		{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
		false,
		["sign"],
	);
	const now = Math.floor(Date.now() / 1000);
	const encoder = new TextEncoder();
	const header = base64Url(
		encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })),
	);
	const claims = base64Url(
		encoder.encode(
			JSON.stringify({
				iss: account.client_email,
				scope: CHAT_SCOPE,
				aud: TOKEN_URL,
				iat: now,
				exp: now + 3600,
			}),
		),
	);
	const unsigned = `${header}.${claims}`;
	const signature = await crypto.subtle.sign(
		"RSASSA-PKCS1-v1_5",
		key,
		encoder.encode(unsigned),
	);
	const res = await fetch(TOKEN_URL, {
		method: "POST",
		body: new URLSearchParams({
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion: `${unsigned}.${base64Url(new Uint8Array(signature))}`,
		}),
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	});
	if (!res.ok) throw new Error(`OAuth token request returned ${res.status}`);
	const token = (await res.json()) as { access_token?: string };
	if (!token.access_token)
		throw new Error("OAuth response missing access token");
	return token.access_token;
}

/** Sends as NI Bot. A stable request ID also deduplicates concurrent deliveries. */
export async function postToSpace(
	env: Env,
	spaceId: string,
	payload: ChatPayload | string,
	requestId: string,
): Promise<boolean> {
	if (
		!spaceId ||
		!/^[A-Za-z0-9_-]+$/.test(spaceId) ||
		!env.CHAT_SERVICE_ACCOUNT_JSON
	) {
		console.error(
			"Chat space ID or service account credentials missing or invalid",
		);
		return false;
	}

	try {
		const token = await getAccessToken(env.CHAT_SERVICE_ACCOUNT_JSON);
		const url = new URL(
			`https://chat.googleapis.com/v1/spaces/${spaceId}/messages`,
		);
		url.searchParams.set("requestId", requestId);
		const res = await fetch(url, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(
				typeof payload === "string" ? { text: payload } : payload,
			),
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		if (!res.ok) {
			console.error(`Chat message creation returned ${res.status}`);
			return false;
		}
		return true;
	} catch {
		// Avoid logging credentials, assertions, access tokens or response bodies.
		console.error("Chat authentication or message delivery failed");
		return false;
	}
}
