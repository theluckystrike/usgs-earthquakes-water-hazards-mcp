import { describe, expect, it } from 'vitest';
import {
  getEarthquakeDetails,
  getSignificantEarthquakes,
  getStreamflowGauge,
  InputError,
  searchEarthquakes,
  searchStateWaterSites,
} from '../src/core.js';
import { normalizeProtocolVersion } from '../src/worker.js';
import { TOOL_INFO } from '../src/tools.js';
import type { FetchText } from '../src/types.js';

const EQ_LIST = JSON.stringify({
  metadata: { generated: 1733184000000, count: 2 },
  features: [
    {
      id: 'us7000abc1',
      properties: {
        mag: 5.8,
        magType: 'mww',
        place: '42 km E of Sendai, Japan',
        time: 1733180000000,
        updated: 1733183000000,
        alert: 'green',
        tsunami: 0,
        sig: 518,
        felt: 22,
        status: 'reviewed',
        url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000abc1',
      },
      geometry: { type: 'Point', coordinates: [141.35, 38.26, 35.2] },
    },
    {
      id: 'us7000abc2',
      properties: {
        mag: 4.9,
        magType: 'mb',
        place: '10 km NW of Hualien, Taiwan',
        time: 1733170000000,
        updated: 1733172000000,
        alert: null,
        tsunami: 0,
        sig: 369,
        felt: null,
        status: 'reviewed',
        url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000abc2',
      },
      geometry: { type: 'Point', coordinates: [121.55, 24.05, 18.0] },
    },
  ],
});

const EQ_DETAIL = JSON.stringify({
  id: 'us7000abc1',
  properties: {
    mag: 5.8,
    magType: 'mww',
    place: '42 km E of Sendai, Japan',
    time: 1733180000000,
    updated: 1733183000000,
    alert: 'green',
    tsunami: 1,
    sig: 518,
    felt: 22,
    mmi: 4.5,
    cdi: 4.1,
    rms: 0.72,
    gap: 38,
    net: 'us',
    types: ',origin,shakemap,losspager,',
    products: { origin: [{}], shakemap: [{}], losspager: [{}] },
    status: 'reviewed',
    url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000abc1',
  },
  geometry: { type: 'Point', coordinates: [141.35, 38.26, 35.2] },
});

const NWIS_IV = JSON.stringify({
  value: {
    timeSeries: [
      {
        sourceInfo: {
          siteName: 'POTOMAC RIVER NEAR WASH, DC LITTLE FALLS PUMP STA',
          siteCode: [{ value: '01646500' }],
          geoLocation: { geogLocation: { latitude: 38.94977778, longitude: -77.12763889 } },
        },
        variable: {
          variableCode: [{ value: '00060' }],
          variableName: 'Streamflow, ft&#179;/s',
          unit: { unitCode: 'ft3/s' },
        },
        values: [
          {
            value: [
              { value: '4120', qualifiers: ['P'], dateTime: '2026-12-03T00:00:00.000-05:00' },
              { value: '4250', qualifiers: ['P'], dateTime: '2026-12-03T00:15:00.000-05:00' },
            ],
          },
        ],
      },
    ],
  },
});

const NWIS_RDB = `# USGS surface-water sites\nagency_cd\tsite_no\tstation_nm\tsite_tp_cd\tdec_lat_va\tdec_long_va\thuc_cd\n5s\t15s\t50s\t7s\t16s\t16s\t16s\nUSGS\t01646500\tPOTOMAC RIVER NEAR WASH, DC\tST\t38.9498\t-77.1276\t02070008\nUSGS\t01594440\tPATUXENT RIVER NEAR BOWIE, MD\tST\t38.9559\t-76.6933\t02060006\n`;

const mockFetch: FetchText = async (url) => {
  if (url.includes('eventid=us7000abc1')) return EQ_DETAIL;
  if (url.includes('significant_')) return EQ_LIST;
  if (url.includes('fdsnws/event/1/query')) return EQ_LIST;
  if (url.includes('waterservices.usgs.gov/nwis/iv/')) return NWIS_IV;
  if (url.includes('waterservices.usgs.gov/nwis/site/')) return NWIS_RDB;
  throw new Error(`Unexpected URL: ${url}`);
};

describe('usgs-earthquakes-water-hazards-mcp', () => {
  it('registers all 5 expected tools', () => {
    expect(TOOL_INFO.map((t) => t.name)).toEqual([
      'search_earthquakes',
      'get_significant_earthquakes',
      'get_earthquake_details',
      'get_streamflow_gauge',
      'search_state_water_sites',
    ]);
  });

  it('searchEarthquakes returns mapped GeoJSON events and query params', async () => {
    const res = await searchEarthquakes(mockFetch, {
      min_magnitude: 4.5,
      start_time: '2026-12-01',
      latitude: 38.2,
      longitude: 141.3,
      max_radius_km: 300,
    });
    expect(res.count).toBe(2);
    expect(res.events[0].magnitude).toBe(5.8);
    expect(res.events[0].depth_km).toBe(35.2);
    expect(res.source_url).toContain('minmagnitude=4.5');
    expect(res.source_url).toContain('maxradiuskm=300');
  });

  it('searchEarthquakes rejects partial coordinates', async () => {
    await expect(searchEarthquakes(mockFetch, { latitude: 38.2 })).rejects.toThrow(InputError);
  });

  it('searchEarthquakes rejects invalid start_time', async () => {
    await expect(searchEarthquakes(mockFetch, { start_time: '12/01/2026' })).rejects.toThrow(InputError);
  });

  it('getSignificantEarthquakes returns significant feed for week', async () => {
    const res = await getSignificantEarthquakes(mockFetch, { period: 'week', limit: 1 });
    expect(res.period).toBe('week');
    expect(res.count).toBe(1);
    expect(res.total_available).toBe(2);
    expect(res.source_url).toContain('significant_week.geojson');
  });

  it('getEarthquakeDetails extracts MMI, CDI, and product keys', async () => {
    const res = await getEarthquakeDetails(mockFetch, { event_id: 'us7000abc1' });
    expect(res.event.mmi).toBe(4.5);
    expect(res.event.tsunami).toBe(true);
    expect(res.event.available_products).toEqual(['origin', 'shakemap', 'losspager']);
  });

  it('getEarthquakeDetails rejects invalid event_id', async () => {
    await expect(getEarthquakeDetails(mockFetch, { event_id: '!' })).rejects.toThrow(InputError);
  });

  it('getStreamflowGauge parses latest NWIS instantaneous value', async () => {
    const res = await getStreamflowGauge(mockFetch, { site_ids: '01646500', period: 'PT6H' });
    expect(res.series_count).toBe(1);
    expect(res.readings[0].latest_value).toBe(4250);
    expect(res.readings[0].unit).toBe('ft3/s');
    expect(res.source_url).toContain('period=PT6H');
  });

  it('getStreamflowGauge rejects non-numeric site_ids', async () => {
    await expect(getStreamflowGauge(mockFetch, { site_ids: 'POTOMAC' })).rejects.toThrow(InputError);
  });

  it('searchStateWaterSites parses USGS RDB format and filters by query', async () => {
    const res = await searchStateWaterSites(mockFetch, { state_code: 'md', query: 'Potomac' });
    expect(res.state_code).toBe('MD');
    expect(res.count).toBe(1);
    expect(res.sites[0].site_id).toBe('01646500');
  });

  it('searchStateWaterSites rejects invalid state_code', async () => {
    await expect(searchStateWaterSites(mockFetch, { state_code: 'Maryland' })).rejects.toThrow(InputError);
  });

  it('normalizeProtocolVersion clamps 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });
});
