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

| Command      | ID | What it does                        |
| ------------ | -- | ----------------------------------- |
| `/help`      | 1  | Lists the available commands        |
| `/food`      | 2  | Shows today's canteen menus         |
| `/birthdays` | 3  | Shows today's birthday snapshot     |

The command registry in `src/commands/registry.ts` drives dispatch and `/help`.
Each command lives in its feature directory under `src/features/` and owns its
ID, description and execution logic. Google Chat requires
matching command IDs in its app configuration.

Run `npm run commands:validate` to validate the Google Chat command registrations
in the registry. Production deployment syncs the generated configuration to the
Google Chat app after deploying the Worker. See the
[architecture guide](docs/architecture.md) for the workflow to add a command.

## Scheduled jobs

| Cron (UTC)      | Job                              |
| --------------- | -------------------------------- |
| `30 9,10 * * *` | Daily menu at 10:30 Europe/Lisbon |
| `0 8-11 * * *`   | Birthday posts at 09:00 Europe/Lisbon |

The meals trigger fires at 09:30 and 10:30 UTC; the birthday triggers fire at
hourly from 08:00 through 11:00 UTC. Cloudflare cron schedules are UTC-based.
Each job uses the original scheduled event timestamp to select the correct Lisbon
time. Birthdays first post at 09:00 local time, with recovery at 10:00 and 11:00
for late snapshots or failed deliveries. Confirmed deliveries are skipped.
Scheduled posts use stable request IDs for API-level deduplication.

## Message format

Commands and menu messages use Google Chat Cards v2 with HTML-capable text
paragraphs and plain-text fallbacks. `/food` and its daily notification share
the same menu presentation. Birthday announcements use plain text so Chat can
render real user mentions. Dynamic card content is escaped by the `html`
template helper in `src/chat/cards.ts`; birthday plain text neutralizes Chat
formatting characters.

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
| `MEALS_SPACE_ID`          | Destination ID for daily menus               |
| `NIBOT_BIRTHDAYS_STATE`   | KV cache for snapshots and per-person delivery markers |
| `BIRTHDAYS_SPACE_ID`      | Destination ID for birthday announcements    |
| `BIRTHDAYS_FEATURE`       | `1` enables scheduled announcements; `0` or unset disables them |
| `BIRTHDAYS_HMAC_SECRET`   | Shared secret for signed Apps Script snapshots |
| `MEALS_DEV_FORCE`         | Local-only: `1` bypasses the Lisbon time gate |
| `BIRTHDAYS_DEV_FORCE`     | Local-only: `1` bypasses the birthday time gate |

See the [deployment guide](docs/deployment.md) for the concrete project, IAM and
Cloudflare configuration. The binding is typed in the generated
`worker-configuration.d.ts`; deployment variables are typed in `src/env.d.ts`.

See [birthday integration](docs/birthdays.md) for the signed Apps Script
snapshot contract. The live Apps Script project has not been changed.

## Menus

`/food` and the daily post scrape two providers that have no API:

- **Cantina FEUP** — `https://sas.up.pt/ementas/menu.php` (campus 2, establishment
  5), lunch and dinner, Monday to Sunday.
- **Bar de Minas** — `http://multirest.eu/meals.php?institution=3`, lunch only,
  current week, Monday to Friday; desserts are excluded. On 22 December 2026,
  both `multirest.eu` and `www.multirest.eu` failed HTTPS hostname certificate
  validation; HTTP returned
  the expected menu. HTTP provides no transport integrity. Switch to HTTPS when
  the provider fixes its certificate; never disable TLS verification.

The three menu requests run in parallel with an eight-second timeout each.
The Portuguese output distinguishes unpublished menus from provider and parsing
errors and retains available menus. The daily job stays quiet when no menu is
published. Scraped content is escaped and neutralized so it cannot create HTML
formatting or unwanted links.

## Testing scheduled jobs locally

Copy `.dev.vars.example` to `.dev.vars` for a local test space ID and set
`MEALS_DEV_FORCE="1"` to bypass the time gate. Start the Worker with `npm run dev`.

```sh
curl --get --data-urlencode 'cron=30 9,10 * * *' http://localhost:8787/__scheduled
curl --get --data-urlencode 'cron=0 8-11 * * *' http://localhost:8787/__scheduled
```

Cloudflare's federated credentials require a deployed Worker identity. Local
scheduled invocations exercise the handlers but cannot deliver authenticated
messages. The automated tests inject a fake binding and verify the full message
path without contacting Google Chat. Use a staged deployment with a
separate trust policy for live testing; see the [deployment guide](docs/deployment.md).
