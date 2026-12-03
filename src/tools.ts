// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getEarthquakeDetails,
  getSignificantEarthquakes,
  getStreamflowGauge,
  InputError,
  REPO,
  searchEarthquakes,
  searchStateWaterSites,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'usgs-earthquakes-water-hazards',
  metaDescription:
    'Live USGS earthquake catalog, significant seismic alerts, event details, and real-time NWIS streamflow river gauges over MCP.',
  intro:
    'Live USGS earthquake catalog, significant seismic events, and real-time NWIS streamflow and river stage gauges for catastrophe risk and infrastructure monitoring.',
};

export const TOOL_INFO = [
  {
    name: 'search_earthquakes',
    blurb: 'Search the USGS FDSN earthquake catalog by magnitude, time window, coordinates, radius, and PAGER alert level.',
  },
  {
    name: 'get_significant_earthquakes',
    blurb: 'Fetch the USGS significant earthquakes summary feed for the past hour, day, week, or month.',
  },
  {
    name: 'get_earthquake_details',
    blurb: 'Retrieve detailed seismic metrics, shaking intensity (MMI/CDI), and available USGS products for a specific event ID.',
  },
  {
    name: 'get_streamflow_gauge',
    blurb: 'Fetch live USGS NWIS instantaneous river discharge (ft3/s) and gage height (ft) readings for one or more site IDs.',
  },
  {
    name: 'search_state_water_sites',
    blurb: 'Find active USGS real-time stream gauge stations in any US state with optional river or station name filtering.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream USGS API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'search_earthquakes',
    {
      title: 'Search USGS earthquake catalog',
      description:
        'Query the USGS FDSN earthquake catalog by magnitude range, date window, geographic radius, PAGER alert level, and sort order.',
      inputSchema: {
        min_magnitude: z.number().min(-2).max(10).optional().describe('Minimum earthquake magnitude (e.g. 4.5).'),
        max_magnitude: z.number().min(-2).max(10).optional().describe('Maximum earthquake magnitude.'),
        start_time: z.string().optional().describe('Start date/time in YYYY-MM-DD or ISO-8601 UTC format.'),
        end_time: z.string().optional().describe('End date/time in YYYY-MM-DD or ISO-8601 UTC format.'),
        latitude: z.number().min(-90).max(90).optional().describe('Center latitude for radius search.'),
        longitude: z.number().min(-180).max(180).optional().describe('Center longitude for radius search.'),
        max_radius_km: z.number().positive().max(20001).optional().describe('Search radius in km (default 250 when lat/lon given).'),
        alert_level: z.enum(['green', 'yellow', 'orange', 'red']).optional().describe('USGS PAGER alert level filter.'),
        order_by: z.enum(['time', 'time-asc', 'magnitude', 'magnitude-asc']).optional().describe('Sort order (default "time").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum events to return (1-100, default 15).'),
      },
      annotations: { title: 'Search USGS earthquake catalog', ...RO },
    },
    wrap((a: any) => searchEarthquakes(fetchText, a))
  );

  server.registerTool(
    'get_significant_earthquakes',
    {
      title: 'Get significant USGS earthquakes',
      description:
        'Retrieve the USGS significant earthquake summary feed (combining magnitude, PAGER alert, and felt reports) for the past hour, day, week, or month.',
      inputSchema: {
        period: z.enum(['hour', 'day', 'week', 'month']).optional().describe('Feed window: hour, day, week, or month (default "month").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum events to return (default 20).'),
      },
      annotations: { title: 'Get significant USGS earthquakes', ...RO },
    },
    wrap((a: any) => getSignificantEarthquakes(fetchText, a))
  );

  server.registerTool(
    'get_earthquake_details',
    {
      title: 'Get USGS earthquake event details',
      description:
        'Fetch detailed GeoJSON metadata, shaking intensity (MMI/CDI), RMS, azimuthal gap, and USGS product list for a single earthquake event ID.',
      inputSchema: {
        event_id: z.string().min(3).max(40).describe('USGS earthquake event identifier (e.g. "us7000n1a2").'),
      },
      annotations: { title: 'Get USGS earthquake event details', ...RO },
    },
    wrap((a: any) => getEarthquakeDetails(fetchText, a))
  );

  server.registerTool(
    'get_streamflow_gauge',
    {
      title: 'Get USGS NWIS streamflow gauge readings',
      description:
        'Fetch live instantaneous streamflow discharge (00060, ft3/s), gage height (00065, ft), or water temperature (00010, C) from USGS NWIS for one or more site numbers.',
      inputSchema: {
        site_ids: z
          .union([z.string(), z.array(z.string())])
          .describe('Single USGS site number, comma-separated string, or array of site numbers (e.g. "01646500" for Potomac River).'),
        parameter_codes: z
          .array(z.string())
          .optional()
          .describe('Optional USGS parameter codes (default ["00060", "00065"] for discharge and gage height).'),
        period: z.string().optional().describe('Optional ISO-8601 lookback duration such as "PT6H" or "P1D".'),
      },
      annotations: { title: 'Get USGS NWIS streamflow gauge readings', ...RO },
    },
    wrap((a: any) => getStreamflowGauge(fetchText, a))
  );

  server.registerTool(
    'search_state_water_sites',
    {
      title: 'Search active USGS stream gauge sites by state',
      description:
        'List active USGS real-time stream gauge stations in a US state or territory, with optional substring filter on river or station name.',
      inputSchema: {
        state_code: z.string().length(2).describe('2-letter US state or territory code (e.g. "CA", "TX", "MD").'),
        query: z.string().optional().describe('Optional filter matched against station name or site number (e.g. "Potomac").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum stations to return (default 25).'),
      },
      annotations: { title: 'Search active USGS stream gauge sites by state', ...RO },
    },
    wrap((a: any) => searchStateWaterSites(fetchText, a))
  );

  return server;
}
