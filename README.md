# NI Bot

NI Bot is the NIAEFEUP helper in Google Chat. It brings everyday campus
information and quick actions into the spaces where the community already
talks.

## What it can do

- **`/food`** — see today's menus from Cantina FEUP and Bar de Minas. The daily
  menu post also includes a lunch poll.
- **`/birthdays`** — see today's birthday list when the member sync has supplied
  a snapshot. Scheduled birthday greetings are currently disabled.
- **`/help`** — see the available commands.
- **Daily updates** — NI Bot posts the menus and, when configured, birthday
  greetings to their respective Google Chat spaces.

Add NI Bot to a Google Chat space and use the slash commands there. Menu data is
read from the providers' public menu pages. Birthday data comes from NIAEFEUP's
member sync; the bot receives only the data needed to display the list and
greeting.

## Project

NI Bot runs as a Cloudflare Worker and connects to Google Chat. It is maintained
by [NIFEUP](https://nifeup.com/). For setup, contribution and operational
details, see [CONTRIBUTING.md](CONTRIBUTING.md) and the [documentation index](docs/README.md).
