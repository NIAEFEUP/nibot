# Birthday integration

## Flow and status

An external NIAEFEUP Apps Script member sync is intended to send a daily
snapshot to `POST /internal/birthdays/snapshot`. The Worker verifies the
signature, stores the snapshot in `BIRTHDAYS_STATE`, and serves it through
`/birthdays`. When `BIRTHDAYS_FEATURE=1`, scheduled jobs post greetings to the
configured birthday space. Successful delivery markers prevent duplicate
greetings; failed deliveries can be retried by later scheduled runs.

**The Apps Script sender is not installed yet.** The Worker endpoint and
consumer are implemented, but birthday data will not arrive until the existing
member sync is updated. See [deployment](deployment.md) for Worker settings.

## Request contract

Send HTTPS POST to:

```text
https://nibot.nifeup.com/internal/birthdays/snapshot
```

Headers:

```text
Content-Type: application/json
X-Nibot-Timestamp: <Unix timestamp in seconds>
X-Nibot-Signature: <lowercase hex HMAC-SHA256>
```

The signature is HMAC-SHA256 of the UTF-8 bytes of `<timestamp>.<exact body>`,
using the shared `BIRTHDAYS_HMAC_SECRET`. Requests more than five minutes from
Worker time are rejected. The body limit is 64 KB.

```json
{
  "dateIso": "2026-12-22",
  "people": [
    { "key": "opaque-stable-member-key", "name": "Alex Example", "chatUserId": "123456789012345678901" },
    { "key": "another-opaque-key", "name": "Sam Example", "chatUserId": null }
  ]
}
```

`dateIso` is the birthday date in `Europe/Lisbon`. `key` must be stable but must
not include an email or other identifying detail. `chatUserId` is the numeric
Google Directory user ID or `null`; the Worker then falls back to the supplied
name. Do not send spreadsheet IDs, email addresses or full birthdays.

Valid requests return HTTP 200 with `{"accepted":true}`. Invalid signatures
return 401; invalid payloads return 400. The Worker chooses a stable Portuguese
greeting phrase for each person and date.

## Apps Script work still required

After deploying and verifying the Worker integration:

1. Add a sender after the existing daily member sync has completed. Filter the
   Directory sheet by birthday day/month and eligible membership status.
2. Resolve email through the existing `AdminDirectory` service to a numeric
   user ID. Send `null` when lookup fails, and send an opaque stable member key
   rather than email.
3. Store the same high-entropy secret as the Worker in Apps Script Project
   Settings → Script Properties. Sign the exact serialized body as described
   above. Never put the secret in source control.

The bot sends birthday messages sequentially with rate limiting and retries
HTTP 429 responses. The scheduled job's first run is 09:00 Lisbon, with later
runs for recovery. See the [deployment guide](deployment.md) for cron details.
