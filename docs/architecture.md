# Architecture

NI Bot is a Cloudflare Worker that serves a Google Chat app. Its HTTP handler
verifies Google-signed Chat events and routes slash commands; its scheduled
handler runs registered jobs. Outbound messages use Cloudflare's Google Cloud
federated credential binding.

```mermaid
flowchart LR
  Chat[Google Chat] -->|signed event| Worker[Cloudflare Worker]
  Worker --> Commands[/help · /food · /birthdays]
  Worker --> Jobs[Scheduled jobs]
  Food[Menu providers] --> Commands
  Food --> Jobs
  AppsScript[Member sync Apps Script] -->|signed snapshot| KV[Birthday KV]
  KV --> Birthday[Birthday command and job]
  Commands --> Chat
  Jobs --> ChatAPI[Google Chat API]
  Birthday --> ChatAPI
  Poll[LunchPoll Durable Object] --> Chat
```

## Features

- Commands are registered in `src/commands/registry.ts`; their implementations
  live under `src/features/`. The same registry powers dispatch, `/help`, and
  `npm run --silent commands:config`.
- Scheduled jobs are registered in `src/jobs/registry.ts`; their UTC cron
  expressions are declared in `cloudflare.config.ts`. Job logic uses the scheduled
  event timestamp and `Europe/Lisbon` to handle daylight saving time.
- `/food` and the daily menu post share provider, aggregation and card-rendering
  code. The scheduled card has a lunch poll backed by a date- and space-scoped
  `LunchPoll` Durable Object.
- Birthday snapshots are stored in the `BIRTHDAYS_STATE` KV namespace.
  `/birthdays` reads the daily snapshot; scheduled greetings use per-person
  delivery markers. See the [birthday contract](birthdays.md).
- Dynamic card text is escaped by the shared HTML helper. Birthday messages use
  plain text so Chat can render user mentions.

## Important paths

| Path | Role |
| --- | --- |
| `src/index.ts` | Worker HTTP and scheduled entry points |
| `src/chat/` | Google Chat event verification, cards and API requests |
| `src/commands/`, `src/jobs/` | Registries and shared dispatch |
| `src/features/food/` | Menu providers, command, scheduled post and poll |
| `src/features/birthdays/` | Snapshot ingress, command, delivery and storage |
| `cloudflare.config.ts` | Worker domains, bindings, cron triggers and migrations |
| `src/env.d.ts` | Application environment binding types |

## Add a slash command

1. Implement a `Command` in a feature folder and add it to
   `src/commands/registry.ts`. Choose an unused numeric ID from 1 to 1000 and a
   unique slash command name; Google limits names and descriptions to 50
   characters.
2. Generate the current app command fragment with
   `npm run --silent commands:config`, then coordinate registration in Google
   Chat API → Configuration → Commands. IDs in Chat must match the registry.
3. Run `npm run check`, `npm run typecheck` and `npm test`.

The current IDs are `/help` = 1, `/food` = 2 and `/birthdays` = 3.

## Add a scheduled job

1. Implement a `ScheduledJob` in its feature folder and add it to
   `src/jobs/registry.ts`.
2. Add its UTC expression to `cloudflare.config.ts`. Use the supplied scheduled time
   for date and local-time decisions. Use `sendScheduledNotification` for
   idempotent Chat message creation.
3. Add or update tests using a fake credential binding. `npm run dev` also
   exposes local cron test endpoints, but local federation cannot send real
   authenticated messages.

See [deployment](deployment.md) for runtime bindings and live configuration.
