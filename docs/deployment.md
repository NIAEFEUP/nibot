# Deployment and configuration

This document describes the production configuration in Cloudflare, Google
Cloud and Google Chat, alongside the local configuration in this repository.
Secret values are never stored here.

## Runtime

| Setting | Configured value or purpose |
| --- | --- |
| Worker | `nibot`, entry point `src/index.ts` |
| Compatibility date | `2025-11-25` |
| Domain | `nibot.nifeup.com` (custom domain) |
| Worker subdomain and preview URLs | Disabled |
| Observability | Enabled; logs enabled and persisted, 100% head sampling; traces disabled |
| Usage model | Standard |
| Birthday announcements | `BIRTHDAYS_FEATURE=0` |
| Cron triggers | `30 9,10 * * *`, `0 8-11 * * *` (UTC) |
| KV | `BIRTHDAYS_STATE` in source config |
| Durable Object | Exported SQLite class `LunchPoll`, migration tag `v1-lunch-polls` |

The deployed Worker binds `BIRTHDAYS_STATE` to KV namespace
`0d3ef53f1a844431b5b4b9054c10d5ba`. Its `LunchPoll` Durable Object namespace
is `abb4038e9d3e4d62808e07de66dbe44f`. The Durable Object migration tag is
`v1-lunch-polls`.

HTTP entry points are `POST /chat/events` for Google Chat, `POST
/internal/birthdays/snapshot` for signed birthday snapshots, and `GET /` for a
plain-text status page with local cron trigger hints. Other paths return 404.
Chat event tokens must have the exact request URL as audience. Only
`https://nibot.nifeup.com/chat/events` is accepted.

The meals job posts at 10:30 Europe/Lisbon. The birthday job first runs at
09:00 Lisbon and has 10:00 and 11:00 recovery runs. Handlers account for
daylight-saving time using the scheduled event timestamp. Check each cron
against its feature's Lisbon time gate before changing it.

## Google Chat and Google Cloud

The active app in project `nifeup-nibot` (`528130578805`) has endpoint
`https://nibot.nifeup.com/chat/events`, multiuser spaces enabled, and these
slash command registrations:

| Command | ID |
| --- | ---: |
| `/help` | 1 |
| `/food` | 2 |
| `/birthdays` | 3 |

The `chat.googleapis.com`, `gsuiteaddons.googleapis.com`, `iam.googleapis.com`,
`iamcredentials.googleapis.com` and `sts.googleapis.com` APIs are enabled in
the project. Service account
`nibot-chat@nifeup-nibot.iam.gserviceaccount.com` is active. The Chat app must
be a member of both destination spaces.

`cloudflare.config.ts` binds `GOOGLE_CHAT` to that service account through Google
Workload Identity Federation, with scope
`https://www.googleapis.com/auth/chat.bot`. The active provider is
`projects/528130578805/locations/global/workloadIdentityPools/ni-bot-workers/providers/cloudflare`.
Its issuer is Cloudflare account
`52d22ed664e31a094229250acd87ccfb`; it maps `google.subject` from `assertion.sub`
and admits only the deployed Worker identity
`worker:f9fefed165564d03a2ea675e72b22c8b` with `assertion.execution ==
'deployed'`. The service account policy grants
`roles/iam.workloadIdentityUser` to that Worker identity and to the repository
principal set for `NIAEFEUP/nibot`. The repository grant permits
GitHub-originated federation if configured separately. The production Chat
configuration API requires Google user credentials. CI validates the generated
command configuration without authenticating to Google Cloud.

Inbound Chat requests are verified against Google-signed identity tokens and
the explicit endpoint audiences in `src/chat/verify.ts`. Birthday snapshots
use a separate HMAC shared secret; see the [snapshot contract](birthdays.md).

## Worker variables and bindings

| Name | Type | Use |
| --- | --- | --- |
| `GOOGLE_CHAT` | Federated credential binding | Short-lived Google Chat API credentials; declared in `cloudflare.config.ts` |
| `BIRTHDAYS_STATE` | KV binding | Snapshot cache and per-person successful delivery markers |
| `LunchPoll` | Durable Object export | Serialize lunch poll votes and card updates through `ctx.exports` |
| `MEALS_SPACE_ID` | Secret text | Destination space ID for menus, without `spaces/` |
| `BIRTHDAYS_SPACE_ID` | Secret text | Destination space ID for birthdays, without `spaces/` |
| `BIRTHDAYS_FEATURE` | Plain-text variable | Currently `0`; scheduled birthday posts are disabled |
| `BIRTHDAYS_HMAC_SECRET` | Secret | HMAC key shared with the Apps Script sender |
| `MEALS_DEV_FORCE` | Local-only variable | `1` bypasses menu job's Lisbon-time gate |
| `BIRTHDAYS_DEV_FORCE` | Local-only variable | `1` bypasses birthday job's time gate |

The deployed space IDs are configured as secrets and are not documented here.
The birthday feature flag is explicit in the source config so deploys retain
its current disabled value. The birthday snapshot endpoint and `/birthdays` command remain
available while scheduled birthday posting is disabled. Never set either
`*_DEV_FORCE` variable in production. Cloudflare's preview base configuration
also declares a `MEALS_WEBHOOK` secret; it is not a binding in the production
Worker version.

## Deploy and CLI status

Cloudflare `cf` is the project CLI for local development, type generation,
builds, deployment and remote inspection. `BIRTHDAYS_FEATURE=0` is declared
explicitly in the config. Secret values remain managed separately and are not
in source control.

Authenticate `cf` for the Cloudflare account and `gcloud` as a Google user with
permission to read and update the Chat app configuration in `nifeup-nibot`.
Then run:

```sh
npm ci
npm run check
npm run typecheck
npm test
npm run deploy:production
```

`npm run deploy:production` publishes the Cloudflare Worker with `cf` and then syncs the
Google Chat command registry. The sync compares the generated commands with
the live configuration and verifies the command list after any update. If the
sync fails after publishing, run `npm run commands:sync` from the same commit
to retry. Use `npm run commands:sync -- --check` to compare with production
without writing. Keep the deployed KV namespace ID and Durable Object
migration tag in `cloudflare.config.ts`.

Configure secret values in Cloudflare Worker settings or with the authenticated
Cloudflare CLI. `cf deploy` does not put plaintext secret values in the config.

The active space IDs are secret text; keep their values in protected Cloudflare
configuration, not commits. `BIRTHDAYS_FEATURE` is a plain-text variable set to
`0`. The external Apps Script sender is configured separately.

## Useful read-only inspection

Use explicit project arguments: the local `gcloud` default may refer to a
different project.

```sh
gcloud projects describe nifeup-nibot --format='yaml(projectId,projectNumber,lifecycleState)'
gcloud beta workspace-add-ons chat-app-config describe --project=nifeup-nibot
gcloud iam workload-identity-pools providers describe cloudflare \
  --workload-identity-pool=ni-bot-workers --location=global \
  --project=nifeup-nibot
gcloud iam service-accounts get-iam-policy \
  nibot-chat@nifeup-nibot.iam.gserviceaccount.com --project=nifeup-nibot
```

Cloudflare inspection uses `cf`:

```sh
cf workers get nibot
cf workers versions get latest --worker nibot
cf workers deployments list --worker nibot
```

The version response reports binding names and types without revealing secret
values. `cf workers get` shows the Worker domains, Durable Object references,
observability and preview settings. Deployment history records version IDs,
source and rollout percentage.
