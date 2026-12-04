#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import {
  ALTERNATIVE_CAVEAT, ALTERNATIVE_SITE_CAUTION, alternativeDistance,
  checkPoint, DISCLAIMER, nearestAlternative, VERDICT,
} from '../core/src/index.js';
import { loadIndex } from '../core/src/node.js';

const { values } = parseArgs({ options: { data: { type: 'string' } } });
const dataPath = values.data ?? process.env.PENNFLY_DATA ?? fileURLToPath(new URL('../data/dist/', import.meta.url));
const index = loadIndex(dataPath);
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const guidance = 'Pennsylvania drone compliance aid. Not legal advice — verify before you fly. PennFly never grants authorization. Check current TFRs.';
const coordinates = {
  lat: { type: 'number', minimum: -90, maximum: 90 },
  lon: { type: 'number', minimum: -180, maximum: 180 },
};

const tools = [
  {
    name: 'check_launch_point',
    description: `Check published launch and airspace restrictions for a point. ${guidance}`,
    inputSchema: { type: 'object', properties: coordinates, required: ['lat', 'lon'], additionalProperties: false },
  },
  {
    name: 'nearest_alternative',
    description: `Find nearby points with no restriction found or requiring further checks. ${guidance}`,
    inputSchema: {
      type: 'object',
      properties: { ...coordinates, max_km: { type: 'number', exclusiveMinimum: 0, maximum: 10, default: 10 } },
      required: ['lat', 'lon'], additionalProperties: false,
    },
  },
];

function textResult(text, structuredContent) {
  return {
    content: [{ type: 'text', text }],
    ...(structuredContent ? { structuredContent } : {}),
  };
}

function citation({ agency, title, url, verified }) {
  return `${agency} · ${title} · ${url} · Verified ${verified}`;
}

function describeCheck(result) {
  const { summary, ground, airspace, live, rules, near_boundaries, not_checked, data } = result;
  const { class_at_surface, controlled, checked, facility, laanc, airac, links } = airspace;
  const surface = class_at_surface ? `Class ${class_at_surface} at the surface` :
    controlled ? 'Controlled airspace' : 'Surface class unavailable';
  return [
    summary.title, summary.detail,
    '', 'Ground', ground.title, ground.detail,
    '', 'Airspace', airspace.title, airspace.detail,
    '', 'Live conditions', ...live.notes, `Data built: ${live.data_built ?? 'unavailable'}`,
    '', 'Next steps', ...summary.next_actions.map(({ label, url }) => url ? `- ${label} · ${url}` : `- ${label}`),
    '', result.headline, `County: ${result.county}`,
    ...rules.flatMap(rule => [
      `${rule.place ? `${rule.place} — ` : ''}${rule.summary}`,
      ...(rule.sources ?? (rule.source ? [rule.source] : [])).map(citation),
      ...(rule.alternative ? [rule.alternative] : []),
    ]),
    '', surface,
    ...(!checked ? ['FAA coverage is incomplete.'] : []),
    ...facility.names, ...facility.icao,
    ...(laanc?.ceiling_ft != null ? [`UAS Facility Map / LAANC ceiling: ${laanc.ceiling_ft} ft AGL`] : []),
    ...(laanc?.map_effective ? [`Facility map effective: ${laanc.map_effective}`] : []),
    ...(laanc?.airports ?? []).map(a => `${a.name || a.icao || a.faaid} · LAANC ${a.laanc ? 'available' : 'unavailable'}`),
    ...(airspace.note ? [airspace.note] : []),
    ...airspace.overhead.map(area => `Special use airspace: ${area.NAME} (${area.TYPE_CODE})`),
    ...[
      ['LAANC', links.laanc], ['FAA-approved LAANC providers', links.laanc_providers],
      ['FAA DroneZone', links.dronezone], ['B4UFLY', links.b4ufly], ['Current TFRs', links.tfr],
    ].map(([label, url]) => `${label}: ${url}`),
    '', ...near_boundaries.map(b => `Nearby restricted boundary: ${b.distance_m} m from ${b.place}. ${citation(b.source)}`),
    'What PennFly did not check', ...not_checked.map(item => `- ${item}`),
    '', `AIRAC effective ${airac.effective ?? 'unavailable'} · Next ${airac.next ?? 'unavailable'}`,
    ...Object.values(data ?? {}).map(layer =>
      `${layer.dataset} · Fetched ${layer.fetched_at ?? 'unavailable'} · Upstream edit ${layer.upstream_last_edit ?? 'unpublished'}`),
    '', 'Not legal advice — verify before you fly', result.disclaimer,
  ].join('\n');
}

function describeAlternative(label, spot, searched_m) {
  if (!spot) return `${label}: none found within ${searched_m / 1000} km.`;
  const note = spot.result.verdict === VERDICT.OK ?
    ALTERNATIVE_CAVEAT : `${spot.result.headline} ${ALTERNATIVE_SITE_CAUTION}`;
  return `${label}: ${alternativeDistance(spot)} (${spot.lat.toFixed(6)}, ${spot.lon.toFixed(6)})\n${note}`;
}

function callTool({ name, arguments: args } = {}) {
  const schema = tools.find(tool => tool.name === name)?.inputSchema;
  if (!schema) return { ...textResult('Unknown tool.'), isError: true };
  if (!args || typeof args !== 'object' || Array.isArray(args) ||
      Object.keys(args).some(key => !Object.hasOwn(schema.properties, key))) {
    return { ...textResult('Supply the tool’s coordinate arguments.'), isError: true };
  }
  const { lat, lon, max_km = 10 } = args;
  if (![lat, lon].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180 ||
      !Number.isFinite(max_km) || max_km <= 0 || max_km > 10) {
    return { ...textResult('Supply finite latitude and longitude within their valid ranges and, if provided, a max_km greater than 0 and at most 10.'), isError: true };
  }
  const point = { lat, lon };
  const now = Date.now();
  const result = checkPoint(point, index, { now });
  const outside = result.summary.status === 'outside';
  if (name === 'check_launch_point') {
    const response = textResult(describeCheck(result), result);
    return outside ? { ...response, isError: true } : response;
  }
  if (outside) return { ...textResult(result.headline), isError: true };

  const alternatives = nearestAlternative(index, point, { maxM: max_km * 1000, now });
  const { ok, not_restricted, searched_m } = alternatives;
  return textResult([
    describeAlternative('Nearest spot with no mapped restrictions', ok, searched_m),
    describeAlternative("Nearest spot that isn't restricted", not_restricted, searched_m),
    guidance, `Current TFRs: ${result.airspace.links.tfr}`, DISCLAIMER,
  ].join('\n\n'), alternatives);
}

const send = message => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const sendError = (id, code, message) => send({ id, error: { code, message } });

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    sendError(null, -32700, 'Parse error');
    continue;
  }

  const { id, method, params } = request ?? {};
  if (request?.jsonrpc !== '2.0' || typeof method !== 'string' ||
      (id !== undefined && typeof id !== 'string' && !Number.isFinite(id))) {
    sendError(null, -32600, 'Invalid Request');
    continue;
  }
  if (id === undefined) continue;
  if (params !== undefined && (!params || typeof params !== 'object' || Array.isArray(params))) {
    sendError(id, -32602, 'Invalid params');
    continue;
  }

  try {
    let result;
    switch (method) {
      case 'initialize':
        result = { protocolVersion: '2025-06-18', serverInfo: { name: 'pennfly', version }, capabilities: { tools: {} } };
        break;
      case 'tools/list':
        result = { tools };
        break;
      case 'tools/call':
        result = callTool(params);
        break;
      case 'ping':
        result = {};
        break;
      default:
        sendError(id, -32601, 'Method not found');
        continue;
    }
    send({ id, result });
  } catch (error) {
    console.error(error);
    sendError(id, -32603, 'Internal error');
  }
}
