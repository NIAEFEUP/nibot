# NI Bot architecture

NI Bot is a Cloudflare Worker and Google Workspace add-on for Google Chat. The
Worker receives signed interactions at `/chat/events` and cron events from
Cloudflare. Commands and jobs belong to their feature directories, and the
shared dispatchers handle the mechanics of receiving and executing them.

```mermaid
flowchart TD
  Chat[Google Chat] -->|Signed interaction| HTTP[Chat HTTP handler]
  HTTP --> Verify[Verify Google identity token]
  Verify --> Events[Chat event handler]
  Events --> Commands[Command registry and dispatcher]
  Commands --> Features[Feature commands]
  Cron[Cloudflare cron event] --> Jobs[Job registry and dispatcher]
  Jobs --> FeatureJob[Feature scheduled job]
  AppsScript[Apps Script daily snapshot] -->|Signed HMAC JSON| Snapshot[/internal/birthdays/snapshot]
  Snapshot --> KV[NIBOT_BIRTHDAYS_STATE KV]
  KV --> BirthdayJob[09:00 Lisbon birthday job]
  KV --> BirthdayCommand[/birthdays command]
  BirthdayJob --> ChatAPI[Google Chat API]
  Features --> FoodService[Food service and providers]
  FeatureJob --> Notification[Shared notification delivery]
  Notification --> ChatAPI[Google Chat API]
  Events --> LunchPoll[Date and space scoped LunchPoll Durable Object]
  LunchPoll --> ChatAPI
  Notification --> FoodService
  FoodService --> Card[Shared HTML card renderer]
  Features --> Card
  Card --> Reply[Synchronous createMessageAction]
  Card --> Send[Authenticated Chat API]
  Reply --> Chat
  Send -->|GOOGLE_CHAT federated binding| Chat
```

## Source layout

```text
src/
├── index.ts                   # Worker entry points and local status page
├── env.d.ts                   # Deployment variable types
├── chat/                      # Google Chat protocol and card rendering
│   ├── http.ts                # Authenticated HTTP requests
│   ├── verify.ts              # Verify Google-signed inbound requests
│   ├── events.ts              # Normalize Workspace add-on events
│   ├── message.ts             # Cards v2 payload and synchronous action
│   ├── cards.ts               # Card layout and safe HTML interpolation
│   └── post.ts                # Scheduled, authenticated API delivery
├── commands/                  # Command infrastructure
│   ├── types.ts               # Metadata and execution context
│   ├── registry.ts            # Registrations and validation
│   └── dispatch.ts            # Lookup, timeout and error handling
├── jobs/                      # Scheduled-job infrastructure
│   ├── types.ts               # Job metadata and scheduled context
│   ├── registry.ts            # Registered cron handlers
│   ├── dispatch.ts            # Match triggers and execute jobs
│   └── notifications.ts       # Idempotent scheduled delivery
├── features/                  # Feature logic, grouped by responsibility
│   ├── help/command.ts
│   ├── birthdays/
│   │   ├── command.ts         # /birthdays reads today's cached snapshot
│   │   ├── job.ts             # 09:00 Lisbon post and delivery markers
│   │   ├── ingress.ts         # Signed Apps Script snapshot endpoint
│   │   ├── service.ts         # KV snapshot, phrases and Chat mentions
│   │   └── types.ts
│   └── food/
│       ├── command.ts         # /food entry point
│       ├── job.ts             # Daily notification and Lisbon time gate
│       ├── service.ts         # Parallel menu lookup and aggregation
│       ├── message.ts         # Shared menu card
│       ├── types.ts           # Menu and provider result types
│       └── providers/         # SAS and Multirest scrapers and HTTP timeout
└── shared/                    # Reusable, independent utilities
    ├── dates.ts               # Lisbon time and ISO calendar dates
    └── html.ts                # Scraped HTML decoding and HTML escaping
```

The command and job infrastructure imports features only through its registry.
Feature commands depend on their services and shared card renderer. A feature
can expose both a command and a scheduled job while reusing its lookup and
presentation logic, as `features/food/` demonstrates.

## Commands and messages

Command replies and menu notifications use a typed `ChatPayload` containing
Cards v2 sections, HTML `textParagraph` widgets and a plain-text `fallbackText`.
Birthday announcements use plain text so Google Chat can render real mentions.
Each card has a clear title, an optional subtitle and organized sections. Google's
[card text formatting documentation](https://developers.google.com/workspace/chat/format-messages#format-text-that-appears-in-cards)
lists the supported subset of HTML, including bold, italics, line breaks and
links. Use these tags in the static portions of the `html` template helper.
Interpolate external or dynamic text through this helper so HTML metacharacters
are escaped and unintended automatic hyperlinks are disabled. Only static,
trusted links belong in markup. Keep fallback text and section headings plain.

Interaction responses are returned as `createMessageAction` in the originating
space. Proactive notifications use Workload Identity Federation and the Chat API
to send as NI Bot. See [deployment and authentication](deployment.md) for the
trust configuration.

The scheduled food card adds lunch voting buttons. `/food` uses the same menu
renderer without poll controls. Votes are keyed by authenticated Chat user
resource name in a `LunchPoll` Durable Object named for the Lisbon date and
space. The object serializes changes, refreshes the scheduled card, and keeps a
single reply in the menu message thread current. The poll rejects cards from a
previous Lisbon day or a different space. The Durable Object expires its saved
voter data after 24 hours.

The dispatcher supplies a common `CommandContext` with normalized argument text,
optional Google Chat resource names, environment bindings, command metadata for
help, and an abort signal. Each command receives a 20-second execution deadline
after inbound verification, which has a five-second timeout. Forward the signal
when calling external APIs and check it before performing side effects. Features
can specify localized `errorTitle` and `errorMessage` values for the shared
error card.

### Add a command

1. Create a feature directory under `src/features/` with a `command.ts` file.
   Add a service, message renderer or provider directory inside the feature when
   its behavior warrants separate files. Choose a unique command name and unused
   numeric ID in the range 1–1000. Keep names and descriptions within Google's
   50-character limits. The current IDs are `/help` = 1, `/food` = 2 and
   `/birthdays` = 3.

   ```ts
   import { createCardMessage, html } from "../../chat/cards";
   import type { Command } from "../../commands/types";

   export const pingCommand: Command = {
       id: 3,
       name: "/ping",
       description: "Check whether NI Bot is online",
       execute() {
           return createCardMessage({
               id: "ping",
               title: "Connection status",
               fallbackText: "NI Bot is online.",
               sections: [{ paragraphs: [html`<b>Online</b><br>Pong!`] }],
           });
       },
   };
   ```

2. Import it into `src/commands/registry.ts` and add it to the `commands` array.
   The registry drives `/help`, the dispatch lookup and the configuration
   generator.
3. Keep the command ID, name and description in the registry. CI validates the
   registrations, and the production deployment workflow syncs them to the
   Google Chat app after deploying the Worker. Preserve existing IDs. Google's
   [command registration guide](https://developers.google.com/workspace/chat/commands)
   explains the registration model.
4. Run `npm run check`, `npm run typecheck` and `npm test`.

### Generate a Google Chat configuration fragment

Generate the full list of current command registrations from the code:

```sh
npm run --silent commands:config
```

The output is an `interactiveFeatureConfig.appCommands` list using the Google
Workspace add-ons API schema. If you choose to apply it using gcloud, review the
list before updating it. The list is replaced in full and the rest of the app
configuration is preserved by the partial update.

```sh
npm run --silent commands:config > /tmp/nibot-commands.json
gcloud beta workspace-add-ons chat-app-config describe --project=nifeup-nibot
gcloud beta workspace-add-ons chat-app-config update \
  --project=nifeup-nibot --config-file=/tmp/nibot-commands.json
```

The production workflow runs this generator and update after a successful
deployment to `main`. For local/manual use, the CLI workflow requires
`gsuiteaddons.googleapis.com`, a supported version of gcloud, and an
authenticated identity with app configuration permissions. It updates the live
app immediately. See Google's
[configuration guide](https://developers.google.com/workspace/chat/configure-chat-api).

## Scheduled jobs

Each feature's `job.ts` exports a `ScheduledJob` with a name, cron expression,
and `execute` method. The scheduler resolves matching cron expressions from the
job registry and supplies the environment and original scheduled event time.
Jobs sharing a trigger execute independently and all unexpected failures are
reported. Unknown cron expressions are logged.

For scheduled messages, use `sendScheduledNotification` from
`src/jobs/notifications.ts`. It accepts a destination space ID, a stable API
request ID and a lazy message preparation function. It skips absent messages
and sends through the Chat binding. Google Chat makes message creation
idempotent when repeated requests use the same request ID, so scheduled
notifications do not need KV state. The feature owns its schedule policy and
message contents. The birthday feature uses the same Chat API delivery helper
for plain-text messages because Google Chat mentions are supported in text.

### Add a job

1. Define a `ScheduledJob` in the feature directory. Use its `scheduledTime`
   rather than the system clock for time gates and date-based request IDs.
2. Add it to the `scheduledJobs` array in `src/jobs/registry.ts` and include its
   UTC cron expression in `wrangler.jsonc`. These are checked against each other
   by the tests. Multiple jobs can share a cron expression.
3. For proactive messages, call `sendScheduledNotification` and build the same
   `ChatPayload` used for interaction replies. Use a stable request ID for each
   logical occurrence. Return `null` from preparation when there is no message
   to send.
4. Exercise the job with the test endpoints listed on the local status page or
   with a mocked federated binding in tests.

The daily menu job runs only at 10:30 Lisbon time across daylight saving changes.
The birthday job first runs at 09:00 Lisbon time, with recovery at 10:00 and
11:00, from the signed snapshot Apps Script cached in `NIBOT_BIRTHDAYS_STATE`. Delivery markers are written per member only
after the Chat API confirms the message. The `/birthdays` command reads that same
date-specific cache. The existing Apps Script is not part of this repository and
must be updated separately after the Worker integration is verified.
