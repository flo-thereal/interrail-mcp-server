# Interrail MCP server

[![CI](https://github.com/flo-thereal/interrail-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/flo-thereal/interrail-mcp-server/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@flo-thereal/interrail-mcp-server.svg)](https://www.npmjs.com/package/@flo-thereal/interrail-mcp-server)

Lets AI assistants look up trains across Europe and check whether an Interrail pass is valid on them.

![Zürich to Milan: the train at 09:05 needs no reservation, the one at 09:33 costs 17 euros extra](docs/demo.gif)

I built it to plan my own Interrail trip. It uses the timetable of [interrail.com](https://www.interrail.com/en/plan-your-trip/interrail-timetable), but it isn't an official product.

## Install

You need Node.js 20 or newer. For Claude Code:

```bash
claude mcp add interrail -- npx -y @flo-thereal/interrail-mcp-server
```

For Cursor and most other apps, add this to the MCP settings:

```json
{
  "mcpServers": {
    "interrail": {
      "command": "npx",
      "args": ["-y", "@flo-thereal/interrail-mcp-server"]
    }
  }
}
```

Then ask something like "Find a train from Vienna to Venice next Tuesday morning. Is it covered by my Interrail pass?"

## Tools

| Tool | What it does |
|---|---|
| `search_stations` | finds stations and their IDs |
| `find_journeys` | finds trains between two stations |
| `check_pass_validity` | says whether the pass is valid, and which trains need a reservation |
| `get_pass_pricing` | current pass prices by age and class |
| `convert_currency` | converts money with today's rate |

Good to know:

- **Times are local time at each station**, both what you ask for and what you get back.
- **`passValid` can be `null`.** That means the timetable doesn't say. Look the train up before you travel, a wrong "yes" can get you a fine.
- **It doesn't know your own pass.** You have to count your travel days yourself, and remember the limit of one journey out of and one back into your home country.
- **Pass prices** come live from interrail.com. If that fails, you get a fixed table from 2026 and the answer says so.

## Development

```bash
npm install
npm test          # offline, with recorded answers
npm run build
npm run probe     # asks the real services whether they still answer the same way
```

`src/mcp-server.ts` has the five tools, `src/pass-check.ts` decides whether a pass is valid.

To release, raise the version in `package.json` and create a GitHub release with the same tag. GitHub Actions publishes it to npm.

## Questions and bugs

Open an [issue](https://github.com/flo-thereal/interrail-mcp-server/issues).

## License

MIT
