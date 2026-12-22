# NI Bot architecture

NI Bot is a Cloudflare Worker and Google Workspace add-on for Google Chat. It
receives interaction events at `/chat/events` and runs separate scheduled jobs.

```mermaid
flowchart TD
  Chat[Google Chat] -->|Signed interaction| HTTP[Worker HTTP entry point]
  HTTP --> Verify[Verify Google identity token]
  Verify --> Events[Chat event handler]
  Events --> Dispatch[Command dispatcher]
  Registry[Command registry] --> Dispatch
  Dispatch --> Commands[Command implementations]
  Commands --> Services[Flutter and menu services]
  Commands --> Message[Shared Chat message]
  Message --> Reply[Synchronous createMessageAction]
  Reply --> Chat
  Cron[Cloudflare cron event] --> Jobs[Scheduled jobs]
  Jobs --> Services
  Jobs --> KV[APPSTATE KV]
  Jobs --> Message
  Jobs --> Sender[postToSpace]
  Sender --> Binding[GOOGLE_CHAT federated binding]
  Binding -->|App-authenticated API request| Chat
```

## Source layout

| Location | Responsibility |
| --- | --- |
| `src/index.ts` | HTTP and cron entry points |
| `src/chat/verify.ts` | Verify Google-signed inbound requests |
| `src/chat/events.ts` | Parse Workspace add-on event payloads |
| `src/chat/message.ts` | Shared text/card payload and synchronous response envelope |
| `src/chat/post.ts` | Scheduled Chat API delivery via `GOOGLE_CHAT` |
| `src/commands/types.ts` | Command metadata and execution context |
| `src/commands/registry.ts` | Explicit registration and unique command IDs |
| `src/commands/dispatch.ts` | Lookup, argument normalization, timeout and error handling |
| `src/commands/*.ts` | Behavior of individual commands |
| `src/flutter/status.ts`, `src/version-fetcher.ts` | Flutter status lookup and message construction |
| `src/meals/` | Provider requests, parsing, aggregation and message rendering |
| `src/cron/` | Scheduling, notification policy and successful-delivery deduplication |
| `src/database.ts` | KV access |

Both slash commands and scheduled notifications build `ChatPayload` with a
`text` field and optional `cardsV2`. Interaction replies use the add-on
`createMessageAction` in the space where the command was issued. Scheduled posts
use the Chat API, through Workload Identity Federation, to send messages as NI
Bot. See [deployment and authentication](deployment.md) for the trust setup.

The dispatcher supplies a common `CommandContext` with normalized argument text,
optional Google Chat resource names for the user, space and thread, environment
bindings, command metadata for discovery, and an abort signal. Commands receive
a 20-second execution budget after the inbound verification step, which has a
five-second request timeout. Use the context's `signal` in external requests
and check it before performing side effects. External providers also use their
own eight-second timeouts. Errors and timeouts are handled by the dispatcher;
commands can specify a localized `errorMessage`.

Meal and Flutter lookups are reusable services. The scheduled jobs own time
checks, destination space selection, and notification state. The `/flutter`
command deliberately marks the current release as notified, matching its
existing behavior. `/food` reports current menu availability without modifying
the daily notification state. KV state for scheduled delivery is written after a
successful Chat API response. Stable Chat request IDs add another layer of
retry and concurrent-delivery deduplication.

## Add a command

1. Add a file to `src/commands/` exporting a `Command`. Pick an unused numeric ID
   between 1 and 1000 and a unique slash command name. Keep the name and
   description within Google's 50-character limits.

   ```ts
   import type { Command } from "./types";

   export const pingCommand: Command = {
       id: 5,
       name: "/ping",
       description: "Check whether NI Bot is online",
       execute() {
           return { text: "Pong! 🏓" };
       },
   };
   ```

2. Import it and add it to the `commands` array in `registry.ts`. The registry
   drives `/help`, the dispatch lookup and the configuration generator.
3. Run `npm run --silent commands:config` to see the Google Chat app commands.
4. Register the new ID, name and description in **Google Chat API → Configuration
   → Commands** as a slash command. Deploy the implementation and update the Chat
   configuration together so the IDs match. Preserve the existing IDs. Google's
   [command registration guide](https://developers.google.com/workspace/chat/commands)
   explains the console workflow.
5. Run `npm run check`, `npm run typecheck` and `npm test`. Add focused tests for
   feature behavior as needed.

### Generate a Google Chat configuration fragment

Use the registry to generate a JSON fragment without any API calls:

```sh
npm run --silent commands:config
```

The output is an `interactiveFeatureConfig.appCommands` list using the Google
Workspace add-ons API schema. If you choose to apply it using gcloud, review the
list before updating it. The list is replaced in full and the rest of the app
configuration is preserved by the partial update. Existing app settings such as
visibility, endpoints and avatar remain managed through Google Cloud.

```sh
npm run --silent commands:config > /tmp/nibot-commands.json
gcloud beta workspace-add-ons chat-app-config describe --project=nifeup-nibot
gcloud beta workspace-add-ons chat-app-config update \
  --project=nifeup-nibot --config-file=/tmp/nibot-commands.json
```

The optional CLI workflow requires `gsuiteaddons.googleapis.com`, a supported
version of gcloud, and an authenticated human with app configuration permissions.
It updates the live app immediately. See Google's
[configuration guide](https://developers.google.com/workspace/chat/configure-chat-api).
