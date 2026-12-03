// Pure domain logic for USGS Earthquake Catalog (FDSN) and USGS NWIS Water Services APIs.
import type { FetchText } from './types.js';

export const REPO = 'usgs-earthquakes-water-hazards-mcp';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export const EQ_API_BASE = 'https://earthquake.usgs.gov/fdsnws/event/1/query';
export const EQ_FEED_BASE = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary';
export const NWIS_IV_BASE = 'https://waterservices.usgs.gov/nwis/iv/';
export const NWIS_SITE_BASE = 'https://waterservices.usgs.gov/nwis/site/';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface GeoJsonFeature {
  id?: string;
  properties?: Record<string, any>;
  geometry?: { type?: string; coordinates?: number[] };
}

function isoFromMs(ms: unknown): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function mapEarthquake(f: GeoJsonFeature) {
  const p = f.properties ?? {};
  const coords = Array.isArray(f.geometry?.coordinates) ? f.geometry.coordinates : [];
  return {
    id: f.id ?? null,
    magnitude: typeof p.mag === 'number' ? p.mag : null,
    mag_type: p.magType ?? null,
    place: p.place ?? null,
    time_utc: isoFromMs(p.time),
    updated_utc: isoFromMs(p.updated),
    longitude: typeof coords[0] === 'number' ? coords[0] : null,
    latitude: typeof coords[1] === 'number' ? coords[1] : null,
    depth_km: typeof coords[2] === 'number' ? coords[2] : null,
    alert: p.alert ?? null,
    tsunami: Boolean(p.tsunami),
    significance: typeof p.sig === 'number' ? p.sig : null,
    felt_reports: typeof p.felt === 'number' ? p.felt : null,
    status: p.status ?? null,
    url: p.url ?? null,
  };
}

function validateDateStr(val: string | undefined, label: string): string | undefined {
  if (val === undefined) return undefined;
  const s = val.trim();
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?Z?)?$/.test(s)) {
    throw new InputError(`${label} must be YYYY-MM-DD or ISO-8601 UTC timestamp.`);
  }
  return s;
}

export async function searchEarthquakes(
  fetchText: FetchText,
  args: {
    min_magnitude?: number;
    max_magnitude?: number;
    start_time?: string;
    end_time?: string;
    latitude?: number;
    longitude?: number;
    max_radius_km?: number;
    alert_level?: 'green' | 'yellow' | 'orange' | 'red';
    order_by?: 'time' | 'time-asc' | 'magnitude' | 'magnitude-asc';
    limit?: number;
  } = {}
) {
  const params = new URLSearchParams({ format: 'geojson' });
  const limit = Math.min(Math.max(Math.trunc(args.limit ?? 15), 1), 100);
  params.set('limit', String(limit));
  if (args.min_magnitude !== undefined) params.set('minmagnitude', String(args.min_magnitude));
  if (args.max_magnitude !== undefined) params.set('maxmagnitude', String(args.max_magnitude));
  const st = validateDateStr(args.start_time, 'start_time');
  const et = validateDateStr(args.end_time, 'end_time');
  if (st) params.set('starttime', st);
  if (et) params.set('endtime', et);
  if (args.latitude !== undefined || args.longitude !== undefined) {
    if (args.latitude === undefined || args.longitude === undefined) {
      throw new InputError('Both latitude and longitude are required for radius search.');
    }
    params.set('latitude', String(args.latitude));
    params.set('longitude', String(args.longitude));
    params.set('maxradiuskm', String(args.max_radius_km ?? 250));
  }
  if (args.alert_level) params.set('alertlevel', args.alert_level);
  if (args.order_by) params.set('orderby', args.order_by);

  const url = `${EQ_API_BASE}?${params.toString()}`;
  const raw = JSON.parse(await fetchText(url, { cacheTtl: 180 }));
  const features: GeoJsonFeature[] = Array.isArray(raw.features) ? raw.features : [];
  const events = features.map(mapEarthquake);
  const maxMag = events.reduce((m, e) => (e.magnitude !== null && e.magnitude > m ? e.magnitude : m), -Infinity);
  const summary =
    events.length === 0
      ? 'No USGS earthquake events matched the requested criteria.'
      : `Found ${events.length} USGS earthquake event(s). Largest magnitude is M${Number.isFinite(maxMag) ? maxMag : 'N/A'} (${events[0].place ?? 'unknown location'}).`;

  return {
    summary,
    count: events.length,
    source_url: url,
    generated_utc: isoFromMs(raw.metadata?.generated),
    events,
  };
}

export async function getSignificantEarthquakes(
  fetchText: FetchText,
  args: { period?: 'hour' | 'day' | 'week' | 'month'; limit?: number } = {}
) {
  const period = args.period ?? 'month';
  if (!['hour', 'day', 'week', 'month'].includes(period)) {
    throw new InputError('period must be one of hour, day, week, or month.');
  }
  const limit = Math.min(Math.max(Math.trunc(args.limit ?? 20), 1), 100);
  const url = `${EQ_FEED_BASE}/significant_${period}.geojson`;
  const raw = JSON.parse(await fetchText(url, { cacheTtl: 180 }));
  const features: GeoJsonFeature[] = Array.isArray(raw.features) ? raw.features : [];
  const events = features.slice(0, limit).map(mapEarthquake);
  const summary =
    events.length === 0
      ? `No significant USGS earthquakes reported in the past ${period}.`
      : `Retrieved ${events.length} of ${features.length} significant USGS earthquake(s) for the past ${period}. Top event: M${events[0].magnitude ?? 'N/A'} ${events[0].place ?? ''}.`;

  return {
    summary,
    period,
    total_available: features.length,
    count: events.length,
    source_url: url,
    generated_utc: isoFromMs(raw.metadata?.generated),
    events,
  };
}

export async function getEarthquakeDetails(fetchText: FetchText, args: { event_id: string }) {
  const id = args.event_id?.trim();
  if (!id || !/^[a-zA-Z0-9_-]{3,40}$/.test(id)) {
    throw new InputError('event_id must be a valid USGS event identifier (e.g. "us7000n1a2").');
  }
  const url = `${EQ_API_BASE}?format=geojson&eventid=${encodeURIComponent(id)}`;
  const raw = JSON.parse(await fetchText(url, { cacheTtl: 600 }));
  const p = raw.properties ?? {};
  const base = mapEarthquake(raw);
  const products = p.products && typeof p.products === 'object' ? Object.keys(p.products) : [];
  const summary = `USGS event ${base.id ?? id}: M${base.magnitude ?? 'N/A'} ${base.place ?? 'unknown location'} at depth ${base.depth_km ?? 'N/A'} km (alert: ${base.alert ?? 'none'}, tsunami flag: ${base.tsunami}).`;

  return {
    summary,
    source_url: url,
    event: {
      ...base,
      mmi: typeof p.mmi === 'number' ? p.mmi : null,
      cdi: typeof p.cdi === 'number' ? p.cdi : null,
      rms: typeof p.rms === 'number' ? p.rms : null,
      gap: typeof p.gap === 'number' ? p.gap : null,
      net: p.net ?? null,
      types: typeof p.types === 'string' ? p.types.split(',').filter(Boolean) : [],
      available_products: products,
    },
  };
}

export async function getStreamflowGauge(
  fetchText: FetchText,
  args: { site_ids: string | string[]; parameter_codes?: string[]; period?: string }
) {
  const rawSites = Array.isArray(args.site_ids) ? args.site_ids : args.site_ids.split(',');
  const sites = rawSites.map((s) => s.trim()).filter(Boolean);
  if (sites.length === 0 || sites.length > 20) {
    throw new InputError('Provide between 1 and 20 USGS site numbers (e.g. "01646500").');
  }
  for (const s of sites) {
    if (!/^\d{5,15}$/.test(s)) {
      throw new InputError(`Invalid USGS site number "${s}". Expected 5 to 15 digits.`);
    }
  }
  const paramCodes = (args.parameter_codes && args.parameter_codes.length > 0 ? args.parameter_codes : ['00060', '00065']).map((c) =>
    c.trim()
  );
  const period = args.period?.trim();
  if (period && !/^P(\d+D|T\d+H)$/.test(period)) {
    throw new InputError('period must be an ISO-8601 duration like "PT6H" or "P1D".');
  }

  const params = new URLSearchParams({
    format: 'json',
    sites: sites.join(','),
    parameterCd: paramCodes.join(','),
  });
  if (period) params.set('period', period);

  const url = `${NWIS_IV_BASE}?${params.toString()}`;
  const raw = JSON.parse(await fetchText(url, { cacheTtl: 300 }));
  const series: any[] = Array.isArray(raw?.value?.timeSeries) ? raw.value.timeSeries : [];
  const readings = series.map((ts) => {
    const info = ts.sourceInfo ?? {};
    const siteCode = info.siteCode?.[0]?.value ?? null;
    const geo = info.geoLocation?.geogLocation ?? {};
    const variable = ts.variable ?? {};
    const varCode = variable.variableCode?.[0]?.value ?? null;
    const vals: any[] = ts.values?.[0]?.value ?? [];
    const latest = vals.length > 0 ? vals[vals.length - 1] : null;
    const numericVal = latest?.value !== undefined ? Number(latest.value) : null;
    return {
      site_id: siteCode,
      site_name: info.siteName ?? null,
      latitude: typeof geo.latitude === 'number' ? geo.latitude : null,
      longitude: typeof geo.longitude === 'number' ? geo.longitude : null,
      parameter_code: varCode,
      variable_name: variable.variableName ?? null,
      unit: variable.unit?.unitCode ?? null,
      latest_value: numericVal !== null && Number.isFinite(numericVal) ? numericVal : null,
      latest_time: latest?.dateTime ?? null,
      qualifiers: Array.isArray(latest?.qualifiers) ? latest.qualifiers : [],
      observation_count: vals.length,
    };
  });

  const summary =
    readings.length === 0
      ? `No active NWIS instantaneous readings found for site(s) ${sites.join(', ')}.`
      : `Retrieved ${readings.length} USGS NWIS gauge series across site(s) ${sites.join(', ')}. First reading: ${readings[0].site_name ?? readings[0].site_id} = ${readings[0].latest_value ?? 'N/A'} ${readings[0].unit ?? ''}.`;

  return {
    summary,
    sites_requested: sites,
    parameter_codes: paramCodes,
    series_count: readings.length,
    source_url: url,
    readings,
  };
}

export async function searchStateWaterSites(
  fetchText: FetchText,
  args: { state_code: string; query?: string; limit?: number }
) {
  const st = args.state_code?.trim().toUpperCase();
  if (!st || !/^[A-Z]{2}$/.test(st)) {
    throw new InputError('state_code must be a 2-letter US state or territory code (e.g. "CA", "TX", "MD").');
  }
  const limit = Math.min(Math.max(Math.trunc(args.limit ?? 25), 1), 100);
  const params = new URLSearchParams({
    format: 'rdb',
    stateCd: st,
    siteType: 'ST',
    siteStatus: 'active',
    hasDataTypeCd: 'iv',
  });
  const url = `${NWIS_SITE_BASE}?${params.toString()}`;
  const text = await fetchText(url, { cacheTtl: 3600, accept: 'text/plain,*/*' });
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  if (lines.length < 3) {
    return {
      summary: `No active USGS stream gauge sites found in ${st}.`,
      state_code: st,
      total_matched: 0,
      count: 0,
      source_url: url,
      sites: [],
    };
  }
  const headers = lines[0].split('\t');
  const idx = (name: string) => headers.indexOf(name);
  const iSite = idx('site_no');
  const iName = idx('station_nm');
  const iLat = idx('dec_lat_va');
  const iLon = idx('dec_long_va');
  const iHuc = idx('huc_cd');

  const needle = args.query?.trim().toLowerCase();
  const parsed: Array<{
    site_id: string;
    station_name: string;
    latitude: number | null;
    longitude: number | null;
    huc_code: string | null;
  }> = [];

  for (let i = 2; i < lines.length; i++) {
    const cols = lines[i].split('\t');
    const siteId = cols[iSite]?.trim();
    const name = cols[iName]?.trim();
    if (!siteId || !name) continue;
    if (needle && !name.toLowerCase().includes(needle) && !siteId.includes(needle)) continue;
    const lat = iLat >= 0 && cols[iLat] ? Number(cols[iLat]) : NaN;
    const lon = iLon >= 0 && cols[iLon] ? Number(cols[iLon]) : NaN;
    parsed.push({
      site_id: siteId,
      station_name: name,
      latitude: Number.isFinite(lat) ? lat : null,
      longitude: Number.isFinite(lon) ? lon : null,
      huc_code: iHuc >= 0 && cols[iHuc] ? cols[iHuc].trim() : null,
    });
  }

  const sliced = parsed.slice(0, limit);
  const summary =
    sliced.length === 0
      ? `No active USGS stream gauges in ${st} matched${needle ? ` "${args.query}"` : ''}.`
      : `Found ${parsed.length} active USGS stream gauge site(s) in ${st}${needle ? ` matching "${args.query}"` : ''}, returning ${sliced.length}.`;

  return {
    summary,
    state_code: st,
    query: args.query ?? null,
    total_matched: parsed.length,
    count: sliced.length,
    source_url: url,
    sites: sliced,
  };
}
