import { bindings, defineConfig, exports, triggers } from "cf/config";

export default defineConfig({
	worker: {
		name: "nibot",
		compatibilityDate: "2025-11-25",
		entrypoint: "src/index.ts",
		workersDev: false,
		previewUrls: false,
		observability: {
			enabled: true,
			headSamplingRate: 1,
			redactQueryString: false,
			logs: {
				enabled: true,
				headSamplingRate: 1,
				invocationLogs: true,
				persist: true,
			},
			traces: {
				enabled: false,
				headSamplingRate: 1,
				persist: true,
			},
		},
		domains: ["nibot.nifeup.com", "nibot.niaefeup.pt"],
		triggers: [
			triggers.scheduled({ schedule: "30 9,10 * * *" }),
			triggers.scheduled({ schedule: "0 8-11 * * *" }),
		],
		env: {
			BIRTHDAYS_STATE: bindings.kv({
				id: "0d3ef53f1a844431b5b4b9054c10d5ba",
			}),
			BIRTHDAYS_FEATURE: bindings.text("0"),
			BIRTHDAYS_HMAC_SECRET: bindings.secret(),
			BIRTHDAYS_SPACE_ID: bindings.secret(),
			GOOGLE_CHAT: bindings.federatedCredential({
				provider: "gcp",
				workloadIdentityProvider:
					"projects/528130578805/locations/global/workloadIdentityPools/ni-bot-workers/providers/cloudflare",
				serviceAccount: "nibot-chat@nifeup-nibot.iam.gserviceaccount.com",
				scopes: ["https://www.googleapis.com/auth/chat.bot"],
			}),
			MEALS_SPACE_ID: bindings.secret(),
		},
		exports: {
			LunchPoll: exports.durableObject({ storage: "sqlite" }),
		},
	},
});
