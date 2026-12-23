# Birthday integration

## Data flow

The existing Apps Script daily sync can prepare a birthday snapshot after its
member sync finishes. It filters the Directory sheet by birthday in column I
(day and month) and membership status in column J (`Recruit` or `Active Member`).
It resolves the Workspace email in column M to a numeric Google Directory user
ID, then sends a signed snapshot to the Worker. Only the display name, an opaque
stable key, and the numeric Chat user ID are sent; the full birthday and email
are not sent to Cloudflare.

The Worker validates the signed request and stores the snapshot in
`NIBOT_BIRTHDAYS_STATE`. At 09:00 Europe/Lisbon, the Worker cron reads that date’s
snapshot and sends one plain-text Google Chat API message per person. Messages
use the numeric user ID in `<users/{id}>`; if the Apps Script cannot resolve an
ID, the Worker safely falls back to the display name. `/birthdays` reads the
same snapshot and responds synchronously with a card. Successful sends get a
per-person KV marker, so a rerun skips messages already confirmed by Google
Chat. Stable Chat API request IDs cover a delivery whose response is lost.

The birthday job runs from `0 8-11 * * *` in UTC. Cloudflare Cron Triggers are
UTC-based. The first delivery attempt is at 09:00 Lisbon (08:00 UTC in summer,
09:00 UTC in winter). Recovery runs at 10:00 and 11:00 Lisbon process late
snapshots and retry failed deliveries. Successful deliveries are skipped.
Messages are sent sequentially, with at least 1.1 seconds between API calls.
HTTP 429 responses are retried twice with exponential backoff; explicit mention
validation errors fall back to the display name.

## Snapshot request

Send `POST https://nibot.niaefeup.pt/internal/birthdays/snapshot` with
`Content-Type: application/json` and these headers:

```text
X-Nibot-Timestamp: <Unix timestamp in seconds>
X-Nibot-Signature: <lowercase hex HMAC-SHA256>
```

The signature is HMAC-SHA256 over the UTF-8 bytes of
`<timestamp>.<exact request body>`, using `BIRTHDAYS_HMAC_SECRET`. Requests with
timestamps more than five minutes from Worker time are rejected. The request
body is limited to 64 KB.

```json
{
  "dateIso": "2026-12-22",
  "people": [
    {
      "key": "member-opaque-id",
      "name": "Alex Example",
      "chatUserId": "123456789012345678901"
    },
    {
      "key": "member-opaque-id-2",
      "name": "Sam Example",
      "chatUserId": null
    }
  ]
}
```

`dateIso` is the birthday date in `Europe/Lisbon`; the sender should use the
spreadsheet or script timezone, not UTC. `key` must be stable for the member but
must not contain an email or other identifying detail. `chatUserId` is the
numeric Google Workspace Directory user ID, or `null` when lookup fails. Apps
Script sends only birthday data. The Worker owns the Portuguese phrase bank and
chooses a stable pseudo-random phrase per date and member, so retries keep the
same text. Announcements follow the format `Parabéns, @person! <phrase>... Tem
um feliz aniversário! ❤️`.

The Worker returns JSON (`accepted: true`) with HTTP `200` for a valid snapshot,
`401` for missing, expired or invalid signatures, and `400` for invalid payloads.
It does not accept a spreadsheet ID or query Google Sheets.

## Apps Script sender (not installed yet)

The Apps Script project has not been edited or saved for this integration. After
the Worker endpoint is deployed and verified with local fixtures, add the
snapshot sender to the existing daily flow. Store the same high-entropy secret
used by the Worker in Apps Script **Project Settings → Script Properties**;
never add it to source files.

Birthday phrases live in the Worker feature code. Add or edit phrases in its
`BIRTHDAY_PHRASES` list; Apps Script does not select or send them.

Use the project’s existing Advanced Google Service `AdminDirectory` to resolve
column M email to the user’s numeric `id`. If that lookup fails, send `null` for
`chatUserId`, and the Worker will use the name from the appropriate display-name
column. Use an opaque stable key such as a hashed member ID, not the email.

## Manual configuration

- Create the Google Chat space `aniversários`, add NI Bot, and set
  `BIRTHDAYS_SPACE_ID` in the Worker to the ID without the `spaces/` prefix.
- Set the plain-text `BIRTHDAYS_FEATURE` variable in the Worker dashboard to
  `1` to enable scheduled announcements or `0` to disable them. If unset, the
  scheduled announcements are disabled. `/birthdays` and the snapshot endpoint
  continue to work regardless of this setting.
- Set `BIRTHDAYS_HMAC_SECRET` as a Cloudflare Worker secret and as an Apps Script
  Script Property with the same value.
- The Worker binding and desired namespace title are `NIBOT_BIRTHDAYS_STATE`.
  The first Wrangler deployment creates the namespace automatically and writes
  its ID into `wrangler.jsonc`; commit that ID for subsequent deployments.
  Wrangler may prefix the namespace display title with the Worker name; rename
  the title in Cloudflare if you want it to be exactly `NIBOT_BIRTHDAYS_STATE`.
- Register `/birthdays` as command ID `3` in Google Chat API configuration.
- Do not set `BIRTHDAYS_DEV_FORCE` in production.

`npm test` covers HMAC validation, snapshot storage, mention and fallback
formatting, delivery markers, failed delivery retry behavior and Lisbon daylight
saving transitions. No live Apps Script or Cloudflare environment is changed by
these tests.
