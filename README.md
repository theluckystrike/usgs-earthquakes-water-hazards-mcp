# usgs-earthquakes-water-hazards-mcp

Live USGS earthquake catalog lookups, significant seismic event feeds, event details, and real-time NWIS streamflow and river stage gauges over Model Context Protocol (MCP). Catastrophe risk analysts, insurers, and infrastructure teams can monitor seismic and hydrologic hazards with zero API keys and zero sign-up. It works right away.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://usgs-earthquakes-water-hazards-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `search_earthquakes` | Search the USGS FDSN earthquake catalog by magnitude, date window, coordinates, radius, and PAGER alert level |
| `get_significant_earthquakes` | Fetch the USGS significant earthquake summary feed for the past hour, day, week, or month |
| `get_earthquake_details` | Retrieve full seismic metadata, shaking intensity (MMI and CDI), and available USGS products for an event ID |
| `get_streamflow_gauge` | Pull live USGS NWIS instantaneous river discharge (ft3/s) and gage height (ft) for one or more site numbers |
| `search_state_water_sites` | Find active USGS real-time stream gauge stations in any US state with optional river name filtering |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "usgs-earthquakes-water-hazards": {
      "url": "https://usgs-earthquakes-water-hazards-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request queries `earthquake.usgs.gov` or `waterservices.usgs.gov` with an explicit `User-Agent` header and automatic retry on transient network or 5xx errors. Cloudflare edge caching applies only to HTTP 2xx responses, so upstream faults don't persist in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` down to the SDK version cleanly.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.usgs-earthquakes-water-hazards-mcp) with hosted commercial servers and priority endpoints.
