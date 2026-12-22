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
| Workload identity pool | `nibot-workers` |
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
gcloud iam workload-identity-pools create nibot-workers \
  --project="$GCP_PROJECT_ID" --location=global \
  --display-name='NI Bot Cloudflare Workers'

gcloud iam workload-identity-pools providers create-oidc cloudflare \
  --project="$GCP_PROJECT_ID" --location=global \
  --workload-identity-pool=nibot-workers \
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
  --member="principal://iam.googleapis.com/projects/$GCP_PROJECT_NUMBER/locations/global/workloadIdentityPools/nibot-workers/subject/worker:$CF_WORKER_ID"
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
`https://nibot.niaefeup.pt/chat/events`.

The Google-managed add-on service account shown under Connection settings is
used for inbound request verification. The `nibot-chat` service account created
above is used for outbound messages on behalf of the same Chat app project.

Add NI Bot to the meals destination space in Google Chat. Obtain its space ID
from the resource name `spaces/<SPACE_ID>` or its Chat URL. The active slash
command IDs are `/help` = 1 and `/food` = 2.

For existing installations, update **Google Chat API → Configuration → Commands**
when deploying this change. Remove `/flutter` (old ID 2) if present, remove
`/schedule` (old ID 3), and change `/food` from ID 4 to ID 2. If the console does
not allow editing an ID, delete and re-add the command. Remove or update any
starter prompts referencing removed commands. Keep `/help` at ID 1.

Remove any old `/flutter` registration before deploying the Worker, since ID 2
now dispatches `/food`. Coordinate the `/food` ID change with deployment to
minimize the interval when the old registration cannot invoke the new handler.
The registry generator in [architecture.md](architecture.md#generate-a-google-chat-configuration-fragment)
exports the complete current set of commands for later synchronization.

## 4. Configure and deploy Cloudflare

The following binding is already in `wrangler.jsonc` and will be created on
`nibot` by Wrangler during deployment.

```json
{
  "federated_credentials": [
    {
      "binding": "GOOGLE_CHAT",
      "provider": "gcp",
      "workload_identity_provider": "projects/528130578805/locations/global/workloadIdentityPools/nibot-workers/providers/cloudflare",
      "service_account": "nibot-chat@nifeup-nibot.iam.gserviceaccount.com",
      "scopes": ["https://www.googleapis.com/auth/chat.bot"]
    }
  ]
}
```

Keep the existing production Worker name and route. The Worker no longer needs
the `APPSTATE` KV binding. Google Chat deduplicates message creation by the
stable per-date request ID sent with each scheduled post, so no notification
state is stored in KV. Set `MEALS_SPACE_ID` to the meals space ID (omit the `spaces/` prefix). This
Worker variable can be set as a Wrangler secret, which preserves it across
later deployments.

The next deployment removes the `APPSTATE` binding from the Worker. Cloudflare
keeps the existing KV namespace as a separate resource; after confirming the
new Worker is healthy, you can delete that unused namespace in the Cloudflare
dashboard if you want to clean it up. No namespace data is needed by this code.

```sh
npm ci
npm run check
npm run typecheck
npm test
npx wrangler secret put MEALS_SPACE_ID
npx wrangler deploy --dry-run
npm run deploy
```

The `secret put` and final deployment commands modify the Cloudflare environment;
run these only when ready to deploy the reviewed changes. The Worker binding
replaces `CHAT_SERVICE_ACCOUNT_JSON`, so no key secret is required. Do not set
`MEALS_DEV_FORCE` in production. Verify the only cron expression in the Worker configuration is
`30 9,10 * * *` in UTC. The previous Flutter cron is retired.

## 5. Verify delivery and clean up

- Invoke `/help` and `/food` in Google Chat. Verify that the Bot
  responds within the interaction deadline, using its current endpoint.
- Observe the next 10:30 Lisbon meal run in Cloudflare Worker logs. Ensure the
  message appears with NI Bot as its sender and the HTML-formatted card renders,
  matching the `/food` interaction card.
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
