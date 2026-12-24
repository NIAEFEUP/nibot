# Contributing to NI Bot

Thanks for helping improve NI Bot. This guide covers the local setup and the
checks used by the project. Deployment and integration details are in the
[docs index](docs/README.md).

## Set up

Requirements: Node.js 24 and npm. The Nix development shell provides these
tools; otherwise install Node.js 24 yourself.

```sh
nix develop       # or: nix-shell
npm ci
npm run dev
```

`cf dev` serves the Worker at `http://localhost:8787`. A plain `GET /` reports
the available local scheduled-job trigger URLs. For local scheduled menu
testing, copy `.dev.vars.example` to `.dev.vars`, set a test `MEALS_SPACE_ID`,
and set `MEALS_DEV_FORCE="1"` to bypass the Lisbon time gate. Then run:

```sh
curl --get --data-urlencode 'cron=30 9,10 * * *' http://localhost:8787/__scheduled
```

Local scheduled requests exercise job logic, but cannot use the production
Google credentials. Tests use a fake credential binding and local HTML fixtures.
Birthday delivery additionally needs a signed snapshot; see
[birthday integration](docs/birthdays.md).

## Before opening a change

Run the project checks:

```sh
npm run check
npm run typecheck
npm test
```

Keep command IDs aligned between the code registry and the Google Chat app
configuration. Add scheduled jobs to both the job registry and the cron list in
`cloudflare.config.ts`. See [architecture and extension points](docs/architecture.md).

## Documentation

- [Architecture and features](docs/architecture.md)
- [Deployment and configuration](docs/deployment.md)
- [Birthday snapshot contract](docs/birthdays.md)
- [Documentation index](docs/README.md)
