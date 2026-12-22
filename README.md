# nibot

NI Bot for NIAEFEUP: a Cloudflare Worker that fronts a Google Chat app (slash
commands) and runs scheduled jobs.

## Getting started

- `direnv allow`, if you're using nix-direnv
- `nix develop` or `nix-shell`, to start a development shell (Node.js 24)
- `npm ci`
- `npm run dev` (runs `wrangler dev --test-scheduled`)

Run `npm run check`, `npm run typecheck` and `npm test` before submitting changes.
Tests use local HTML fixtures, mocked network requests and a fake federated
credential binding.

- [Architecture and adding commands](docs/architecture.md)
- [Google Cloud and Cloudflare setup](docs/deployment.md)

## Commands

| Command     | What it does                                 |
| ----------- | -------------------------------------------- |
| `/help`     | Lists the available commands                 |
| `/flutter`  | Runs the Flutter version check now           |
| `/food`     | Shows today's canteen menus                  |
| `/schedule` | Creates a neet event _(not implemented yet)_ |

The command registry in `src/commands/registry.ts` drives dispatch and `/help`.
Each command owns its ID, description and execution logic. Google Chat requires
matching command IDs in its app configuration.

Run `npm run --silent commands:config` to generate the Google Chat command
configuration from the registry. See the [architecture guide](docs/architecture.md)
for the workflow to add and register a command.

## Scheduled jobs

| Cron (UTC)      | Job                                                       |
| --------------- | --------------------------------------------------------- |
| `0 */6 * * *`   | Flutter release check (posts only on a new stable release) |
| `30 9,10 * * *` | Daily menu at 10:30 Europe/Lisbon                          |

The meals trigger fires at 09:30 and 10:30 UTC. Lisbon is UTC+1 in summer and
UTC+0 in winter. The handler uses the scheduled event timestamp to select the
10:30 local run, even if execution starts late. The existing KV keys
`meals_last_sent_date` and `flutter_last_notified_version` are updated after a
successful delivery. Stable Chat API request IDs also guard against duplicate
messages during retries or overlapping executions.

## Google Chat authentication

NI Bot verifies inbound Google Workspace add-on events through Google's ID token
verification endpoint and responds synchronously. For scheduled notifications, the
Worker uses Cloudflare's `GOOGLE_CHAT` federated credential binding and the Google
Chat API `spaces.messages.create` endpoint with the `chat.bot` scope. The service
account identity is obtained through Workload Identity Federation (WIF); no
service account key or OAuth token is stored in the repository or Worker secrets.

| Worker binding / variable | Purpose                                      |
| ------------------------- | -------------------------------------------- |
| `GOOGLE_CHAT`             | Federated Google Cloud credential binding    |
| `APPSTATE`                | KV notification state                        |
| `UNI_SPACE_ID`            | Destination ID for Flutter notifications     |
| `MEALS_SPACE_ID`          | Destination ID for daily menus               |
| `MEALS_DEV_FORCE`         | Local-only: `1` bypasses the Lisbon time gate |

See the [deployment guide](docs/deployment.md) for the concrete project, IAM and
Cloudflare configuration. The binding is typed in the generated
`worker-configuration.d.ts`; deployment variables are typed in `src/env.d.ts`.

## Menus

`/food` and the daily post scrape two providers that have no API:

- **Cantina FEUP** — `https://sas.up.pt/ementas/menu.php` (campus 2, establishment
  5), lunch and dinner, Monday to Sunday.
- **Bar de Minas** — `http://multirest.eu/meals.php?institution=3`, lunch only,
  current week, Monday to Friday. On 22 December 2026, both `multirest.eu` and
  `www.multirest.eu` failed HTTPS hostname certificate validation; HTTP returned
  the expected menu. HTTP provides no transport integrity. Switch to HTTPS when
  the provider fixes its certificate; never disable TLS verification.

The three menu requests run in parallel with an eight-second timeout each.
The Portuguese output distinguishes unpublished menus from provider and parsing
errors and retains available menus. The daily job stays quiet when no menu is
published. External content is escaped for cards and neutralized for Chat text.

## Testing scheduled jobs locally

Copy `.dev.vars.example` to `.dev.vars` for local test space IDs and set
`MEALS_DEV_FORCE="1"` to bypass the time gate. Start the Worker with `npm run dev`.

```sh
curl --get --data-urlencode 'cron=30 9,10 * * *' http://localhost:8787/__scheduled
curl --get --data-urlencode 'cron=0 */6 * * *' http://localhost:8787/__scheduled
```

Cloudflare's federated credentials require a deployed Worker identity. Local
scheduled invocations exercise the handlers but cannot deliver authenticated
messages. The automated tests inject a fake binding and verify the full message
and KV path without contacting Google Chat. Use a staged deployment with a
separate trust policy for live testing; see the [deployment guide](docs/deployment.md).
