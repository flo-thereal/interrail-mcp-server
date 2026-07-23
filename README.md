# Interrail MCP Server

An [MCP](https://modelcontextprotocol.io/) server for planning Interrail/Eurail trips with AI assistants. It wraps the same timetable backend used by [interrail.com/timetable](https://www.interrail.com/en/plan-your-trip/interrail-timetable) and adds pass pricing, reservation checks, and currency conversion.

**Disclaimer:** This is an unofficial client for the Eurail timetable API. It is not affiliated with or endorsed by Eurail/Interrail. Use at your own discretion.

## Tools

| Tool | Description |
|------|-------------|
| `search_stations` | Search European stations and get UIC IDs |
| `find_journeys` | Find train connections between two stations |
| `check_pass_validity` | Check reservation requirements and estimated costs per leg |
| `get_pass_pricing` | Look up Interrail pass prices by age and class |
| `convert_currency` | Convert amounts between European currencies |

See [TOOLS_SPEC.md](TOOLS_SPEC.md) for detailed schemas and behavior.

## Install

```bash
npm install -g @flo-thereal/interrail-mcp-server
```

Or run without installing:

```bash
npx -y @flo-thereal/interrail-mcp-server
```

Requires Node.js 20+.

## MCP configuration

### Cursor

Add to `.cursor/mcp.json`:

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

### Claude Code

Add to `.mcp.json`:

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

### OpenCode

Add to `opencode.json`:

```json
{
  "mcp": {
    "interrail": {
      "type": "local",
      "command": ["npx", "-y", "@flo-thereal/interrail-mcp-server"],
      "enabled": true
    }
  }
}
```

## Typical workflow

1. `search_stations` — resolve city/station names to UIC IDs
2. `find_journeys` — get connection options with times and train names
3. `check_pass_validity` — see which legs need reservations and estimated costs
4. `get_pass_pricing` — compare pass options for your age/class
5. `convert_currency` — budget in local currencies

## Development

```bash
git clone https://github.com/flo-thereal/interrail-mcp-server.git
cd interrail-mcp-server
npm install
npm run build
npm start
```

## License

MIT
