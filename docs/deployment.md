# Deploy NI Bot with keyless Google Chat authentication

The production Worker runs in Cloudflare and posts scheduled messages through
the Google Chat API as NI Bot. Cloudflare's federated credential binding uses
Workload Identity Federation and impersonates a dedicated service account in the
Chat app's Google Cloud project. Service account keys stay disabled.

The `federated_credentials` binding is a Cloudflare Workers beta feature.
This repository uses Wrangler 4.177.0 or later within major version 4, with the
resolved version pinned in `package-lock.json`. The binding and Google Cloud
provider configuration are described in [Cloudflare's Google Cloud integration
guide](https://developers.cloudflare.com/workers/configuration/federated-credentials/google-cloud/).

## 1. Gather the values

The repository's `wrangler.jsonc` already specifies these non-secret values.

| Item | Value |
| --- | --- |
| Google Cloud project ID | `nifeup-nibot` |
| Google Cloud project number | `528130578805` |
| Service account ID | `nibot-chat` |
| Service account email | `nibot-chat@nifeup-nibot.iam.gserviceaccount.com` |
| Workload identity pool | `ni-bot-workers` |
| OIDC provider ID | `cloudflare` |
| Cloudflare Worker name | `nibot` |
| Federated binding | `GOOGLE_CHAT` |
| OAuth scope | `https://www.googleapis.com/auth/chat.bot` |

In the Cloudflare dashboard, find the 32-character account ID of the account
that owns `nibot`. Obtain the immutable Worker ID from the
[Cloudflare Worker identity lookup instructions](https://developers.cloudflare.com/workers/configuration/federated-credentials/oidc-identity/#find-your-account-id-and-worker-id).
The Worker ID is different from the Worker name and version ID.

For example, with a Cloudflare API token permitted to read Workers scripts and
`jq` installed, use the following read-only Bash commands. Enter the token at
the prompt; it is only needed for the lookup and is never a Worker secret.

```bash
read -rp 'Cloudflare account ID: ' CF_ACCOUNT_ID
read -rsp 'Cloudflare API token (Workers read): ' CF_LOOKUP_TOKEN
printf '\n'
CF_WORKER_ID=$(curl --fail-with-body --silent --show-error \
  "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/workers/workers/nibot" \
  --header "Authorization: Bearer $CF_LOOKUP_TOKEN" | jq -er '.result.id')
unset CF_LOOKUP_TOKEN
printf 'Worker ID: %s\n' "$CF_WORKER_ID"
```

Keep `CF_ACCOUNT_ID` and `CF_WORKER_ID` set in the terminal for the next steps.
If you already know the IDs, set them directly in Bash instead.

## 2. Configure Google Cloud

Sign in to `gcloud` as a user authorized to enable APIs, create a service
account and configure Workload Identity Federation in the project.
Run the following commands, each with the specified project so they cannot affect
another project due to your default gcloud configuration.

```bash
gcloud auth login
GCP_PROJECT_ID=nifeup-nibot
GCP_PROJECT_NUMBER=$(gcloud projects describe "$GCP_PROJECT_ID" --format='value(projectNumber)')
printf 'Project number: %s\n' "$GCP_PROJECT_NUMBER"
```

The printed project number must be `528130578805`, which matches the Chat app
connection service account and the committed federated binding. Correct the
provider path in `wrangler.jsonc` if the project number differs.

### Enable APIs and create the service account

```bash
gcloud services enable chat.googleapis.com iam.googleapis.com \
  sts.googleapis.com iamcredentials.googleapis.com \
  --project="$GCP_PROJECT_ID"

gcloud iam service-accounts create nibot-chat \
  --display-name='NI Bot Chat delivery' --project="$GCP_PROJECT_ID"
```

If the service account already exists, use it. It needs no project-wide IAM
roles for Chat messages. NI Bot must be a member of the destination Chat space.
Do not create a service account key or enable domain-wide delegation. The Chat
API `chat.bot` scope supports app authentication and does not require separate
Workspace administrator consent. See [Google's app authentication
guide](https://developers.google.com/workspace/chat/authenticate-authorize-chat-app).

### Create the identity pool and OIDC provider

```bash
gcloud iam workload-identity-pools create ni-bot-workers \
  --project="$GCP_PROJECT_ID" --location=global \
  --display-name='NI Bot Cloudflare Workers'

gcloud iam workload-identity-pools providers create-oidc cloudflare \
  --project="$GCP_PROJECT_ID" --location=global \
  --workload-identity-pool=ni-bot-workers \
  --display-name='NI Bot Cloudflare federated credentials' \
  --issuer-uri="https://oidc.cloudflare.com/accounts/$CF_ACCOUNT_ID/federated" \
  --attribute-mapping='google.subject=assertion.sub' \
  --attribute-condition="assertion.sub == 'worker:$CF_WORKER_ID' && assertion.execution == 'deployed'"
```

The provider uses Google's default audience for the provider resource path.
Keep the `/federated` issuer suffix and exact deployed-Worker condition. This
restricts trust to the configured Worker, including when a new version of that
Worker is deployed. The production provider rejects previews.

### Grant the Worker access to the service account

```bash
gcloud iam service-accounts add-iam-policy-binding \
  "nibot-chat@$GCP_PROJECT_ID.iam.gserviceaccount.com" \
  --project="$GCP_PROJECT_ID" \
  --role=roles/iam.workloadIdentityUser \
  --member="principal://iam.googleapis.com/projects/$GCP_PROJECT_NUMBER/locations/global/workloadIdentityPools/ni-bot-workers/subject/worker:$CF_WORKER_ID"
```

The binding is on the dedicated service account. Cloudflare exchanges its
Worker identity for a short-lived access token for this account, with the
configured `chat.bot` scope. If an organization policy blocks identity pools or
these IAM grants, ask the project or organization administrator for the specific
federated identity access. Key creation can remain blocked.

## 3. Verify Google Chat app configuration

Under **APIs & Services → Google Chat API → Configuration**, confirm that NI Bot
is active, supports groups/spaces as required, and is configured as a Google
Workspace add-on with the existing HTTPS interaction endpoint
`https://nibot.nifeup.com/chat/events`.

During the custom-domain migration, both `nibot.nifeup.com` and
`nibot.niaefeup.pt` are configured as Worker custom domains in `wrangler.jsonc`.
Deploy with both routes, verify the new hostname is active, then update the
Google Chat API common HTTP endpoint and the Apps Script birthday snapshot
URL. The Worker verifies the exact token audience against the request URL and
the two explicit allowed endpoints. After both integrations work on the new
hostname, remove the legacy route and its allowed audience in a later deployment.

The Google-managed add-on service account shown under Connection settings is
used for inbound request verification. The `nibot-chat` service account created
above is used for outbound messages on behalf of the same Chat app project.

Add NI Bot to the meals destination space in Google Chat. Create a separate
`aniversários` space and add NI Bot there too. Obtain each space ID from the
resource name `spaces/<SPACE_ID>` or its Chat URL. The active slash command IDs
are `/help` = 1, `/food` = 2 and `/birthdays` = 3.

For existing installations, update **Google Chat API → Configuration → Commands**
when deploying this change. Remove `/flutter` (old ID 2) if present, remove
`/schedule` (old ID 3), and change `/food` from ID 4 to ID 2. If the console does
not allow editing an ID, delete and re-add the command. Remove or update any
starter prompts referencing removed commands. Keep `/help` at ID 1.

Remove any old `/flutter` registration before deploying the Worker, since ID 2
now dispatches `/food`. Coordinate the `/food` ID change with deployment to
minimize the interval when the old registration cannot invoke the new handler.
Add `/birthdays` with ID 3 in the same Google Chat API command configuration.
The registry generator in [architecture.md](architecture.md#generate-a-google-chat-configuration-fragment)
exports the complete current set of commands for later synchronization.

## 4. Configure and deploy Cloudflare

The `LUNCH_POLLS` Durable Object binding and the `v1-lunch-polls` SQLite class
migration are declared in `wrangler.jsonc`. The first deployment with this
configuration creates the Durable Object class; no KV namespace or secret is
needed. Keep the migration tag in later releases and use a new tag for future
class migrations. The existing `GOOGLE_CHAT` keyless binding handles both menu
message edits and the summary reply. Do not deploy this change until the Chat
app configuration subscribes to card click (`CARD_CLICKED`) events and delivers
them to the existing `/chat/events` endpoint.

After deploying, run the scheduled job in the meals space and verify that the
card shows the three lunch poll buttons, a click changes its count, and one
thread reply lists the voters. `/food` should still show menus without buttons.
No slash command registration changes are required.

The following binding is already in `wrangler.jsonc` and will be created on
`nibot` by Wrangler during deployment.

```json
{
  "federated_credentials": [
    {
      "binding": "GOOGLE_CHAT",
      "provider": "gcp",
      "workload_identity_provider": "projects/528130578805/locations/global/workloadIdentityPools/ni-bot-workers/providers/cloudflare",
      "service_account": "nibot-chat@nifeup-nibot.iam.gserviceaccount.com",
      "scopes": ["https://www.googleapis.com/auth/chat.bot"]
    }
  ]
}
```

Keep the existing production Worker name and route. `wrangler.jsonc` declares
the `NIBOT_BIRTHDAYS_STATE` KV binding without an ID, so Wrangler will provision the
namespace on first deployment and write its ID back into the local config. The
auto-generated namespace title includes the Worker name. After deployment,
rename its dashboard title to `NIBOT_BIRTHDAYS_STATE` if you want that exact
display name. The code uses the `NIBOT_BIRTHDAYS_STATE` binding. This KV
stores the daily snapshot and per-person successful-delivery markers.

Configure these values in the Cloudflare dashboard under the Worker’s **Settings
→ Variables and Secrets**:

- `MEALS_SPACE_ID`: meals destination space ID (omit `spaces/`).
- `BIRTHDAYS_SPACE_ID`: `aniversários` destination space ID (omit `spaces/`).
- `BIRTHDAYS_FEATURE`: plain-text variable (`1` enables scheduled birthday
  announcements, `0` or unset disables them). The command and snapshot endpoint
  remain available in either case.
- `BIRTHDAYS_HMAC_SECRET`: a high-entropy secret, also stored in the Apps Script
  project’s Script Properties when the sender is added. Do not commit it.

`keep_vars: true` is set in `wrangler.jsonc` so dashboard-configured plain-text
variables such as `BIRTHDAYS_SPACE_ID` survive later Wrangler deployments.
Wrangler secrets are preserved by deploys as well.

The Apps Script snapshot endpoint is `POST /internal/birthdays/snapshot`. It
accepts only signed payloads, and this Worker does not need Google Sheets API
access. See [birthday integration](birthdays.md) for the contract and the
separate Apps Script change that remains to be made after the Worker is
verified.

```sh
npm ci
npm run check
npm run typecheck
npm test
npx wrangler secret put MEALS_SPACE_ID
npx wrangler secret put BIRTHDAYS_HMAC_SECRET
npx wrangler deploy --dry-run
npm run deploy
```

The `secret put` and final deployment commands modify the Cloudflare environment;
run these only when ready to deploy the reviewed changes. The first deployment
also creates the KV namespace automatically. Commit the generated namespace ID
that Wrangler writes back to `wrangler.jsonc` so later deployments keep targeting
the same KV. `BIRTHDAYS_SPACE_ID`
can be a plain Worker variable; the HMAC signing secret must be a secret. The
Worker binding replaces `CHAT_SERVICE_ACCOUNT_JSON`, so no key secret is
required. Do not set `MEALS_DEV_FORCE` or `BIRTHDAYS_DEV_FORCE` in production.
The configured cron expressions are `30 9,10 * * *` for 10:30 Lisbon meals and
`0 8-11 * * *` for 09:00 Lisbon birthdays with recovery at 10:00 and 11:00; job handlers select the correct
occurrence through daylight-saving changes.

### Automated production deployment

`.github/workflows/ci.yml` validates command metadata on every push and pull
request. `.github/workflows/deploy.yml` runs the full checks for pushes to
`main` (or a manual dispatch), deploys the Worker, then updates the Google Chat
app command list from `src/commands/registry.ts`.

Before enabling this workflow, configure these GitHub Actions secrets:

- `CLOUDFLARE_API_TOKEN`: a token scoped to the account that owns `nibot`, with
  permission to edit and deploy Workers.
- `GCP_WORKLOAD_IDENTITY_PROVIDER`: the full resource name of a Google Cloud
  Workload Identity Federation OIDC provider trusted for this GitHub repository.
- `GCP_SERVICE_ACCOUNT`: the email of the service account impersonated by that
  provider.

Configure the Google provider to trust `https://token.actions.githubusercontent.com`
and restrict its attribute condition to this repository and the `main` ref.
Grant the resulting GitHub principal permission to impersonate the service
account. Enable `gsuiteaddons.googleapis.com`, and grant that service account
permission to update the Chat app configuration in `nifeup-nibot`. Keep the
Cloudflare deployment token and Google identity scoped to this repository's
production deployment. The existing `ni-bot-workers` provider is for Cloudflare
Worker federation and is not the GitHub Actions identity provider.

The workflow deploys the Worker first and syncs commands immediately afterward.
If the Google update fails, the Actions deployment is marked failed and can be
rerun; the Worker deployment itself may already have succeeded.

## 5. Verify delivery and clean up

- Invoke `/help` and `/food` in Google Chat. Verify that the Bot
  responds within the interaction deadline, using its current endpoint.
- Observe the next 10:30 Lisbon meal run in Cloudflare Worker logs. Ensure the
  message appears with NI Bot as its sender and the HTML-formatted card renders,
  matching the `/food` interaction card.
- After the Apps Script sender is configured, verify `/birthdays` displays the
  cached snapshot and that the 09:00 Lisbon cron creates one mention per person.
- In failure logs, a federation error indicates the trust provider, the Worker
  identity or service account grant should be checked. A Chat API `403` can also
  mean the app lacks membership in the destination space. A failed delivery
  can be retried with the same date-based request ID; Google Chat returns the
  already-created message if the first request succeeded but its response was
  lost.
- After confirming the new scheduled delivery, delete the unused legacy incoming
  webhooks from Chat and remove obsolete Worker secrets if present:
  `UNI_SPACE_ID`, `UNI_WEBHOOK`, `MEALS_WEBHOOK`, and
  `CHAT_SERVICE_ACCOUNT_JSON`. Use
  `npx wrangler secret delete <NAME>` for each existing obsolete secret.

## Local and staged testing

The binding has no local OIDC signer. `npm test` injects a fake binding and
checks request construction, stable request IDs, HTTP failures and federation
exceptions. `npm run dev` can exercise the local Worker
but cannot send real federated messages.

For live testing before deploying to production, use a separate deployed
staging Worker or Cloudflare Preview with a separate IAM trust provider and
service account in the same Chat app project, plus dedicated test spaces. The
immutable staging Worker ID or exact preview identity must match its own trust
condition; production trust deliberately rejects staging and preview identities.
See [Cloudflare's preview and local testing guide](https://developers.cloudflare.com/workers/configuration/federated-credentials/oidc-identity/#previews).
