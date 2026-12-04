export function firstSymbolLayerId(style) {
  return style.layers.find(layer => layer.type === 'symbol')?.id;
}

export function targetZoom(current) {
  return Math.max(current, 11);
}

export function parsePoint(value) {
  const match = value.match(/^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*$/);
  if (!match) return null;

  const lat = Number(match[1]);
  const lon = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

export function dateOnly(value) {
  return value?.slice(0, 10) || 'not published';
}

export function sourceLabel(source) {
  return `${source.agency} · ${source.title} · Verified ${source.verified}`;
}

const STATUS_SYMBOL = {
  dont_launch: '✕', prohibited: '✕', restricted: '✕',
  permission: '!', permission_required: '!', authorization_required: '!',
  conditions: '!', conditions_apply: '!', conditional: '!',
  unverified: '?', uncertain: '?', unknown: '?',
};

function assessmentView({ status, title, detail }) {
  return { status, title: `${STATUS_SYMBOL[status] ?? '–'} ${title}`, detail };
}

export function verdictView(result) {
  return {
    label: result.label,
    verdict: result.verdict,
    headline: result.headline,
    summary: assessmentView(result.summary),
    blocks: [
      ...[['Ground', result.ground], ['Airspace', result.airspace]].map(([label, assessment]) => ({
        label, title: assessmentView(assessment).title, lines: [assessment.detail],
      })),
      {
        label: 'Live conditions', title: '? TFRs and weather not checked',
        lines: [
          ...result.live.notes.slice(0, 2),
          result.live.data_built ? `Data built ${dateOnly(result.live.data_built)} UTC` : 'Data build date unavailable.',
          ...result.live.notes.slice(2),
        ],
      },
    ],
    nextActions: result.summary.next_actions,
    county: result.county ?? 'Unavailable',
    rules: result.rules.map(rule => ({
      ...rule,
      citation: rule.source ? sourceLabel(rule.source) : null,
    })),
    boundaries: result.near_boundaries.map(({ distance_m, place }) => `${distance_m} m from ${place}`),
    airspace: airspaceView(result.airspace),
    notChecked: result.not_checked,
  };
}

export function provenanceView(manifest) {
  return Object.values(manifest.layers).map(layer => ({
    title: layer.title,
    agency: layer.agency,
    dataset: layer.dataset,
    edited: dateOnly(layer.upstream_last_edit),
    fetched: dateOnly(layer.fetched_at),
    url: layer.landing_page ?? layer.url,
    ...airacFields(layer),
    attribution: layer.attribution,
  }));
}

function airacFields(layer) {
  return layer.airac_effective ? {
    airac: `AIRAC effective ${layer.airac_effective} · Next ${layer.airac_next}`,
    ...(layer.map_eff_max ? { mapEffective: `Latest facility map effective date ${layer.map_eff_max}` } : {}),
  } : {};
}

export function airspaceView(airspace) {
  const { class_at_surface: category, controlled, facility, laanc, note, airac, links, checked } = airspace;
  const lines = [];
  if (!checked) lines.push('FAA coverage is incomplete or unavailable for this point.');
  if (facility?.names.length || facility?.icao.length) {
    lines.push([facility.names.join(', '), facility.icao.join(', ')].filter(Boolean).join(' · '));
  }
  if (laanc?.ceiling_ft != null) lines.push(`UAS Facility Map ceiling: ${laanc.ceiling_ft} ft AGL`);
  if (laanc?.map_effective) lines.push(`Facility map effective ${laanc.map_effective}`);
  for (const airport of laanc?.airports || []) {
    const name = [airport.name, airport.icao || airport.faaid].filter(Boolean).join(' · ');
    lines.push(`${name} · LAANC ${airport.laanc ? 'available' : 'unavailable'}`);
  }
  if (airac?.effective) lines.push(`AIRAC effective ${airac.effective} · Next ${airac.next}`);
  if (note) lines.push(note);
  for (const area of airspace.overhead || []) {
    lines.push(`Special use airspace: ${area.NAME} (${area.TYPE_CODE})`);
  }
  return {
    label: category ? `Class ${category} at the surface` : controlled ? 'Controlled airspace' : 'Airspace unavailable',
    lines,
    links: links ? [
      ['Get LAANC authorization (FAA-approved providers)', links.laanc_providers],
      ['FAA DroneZone', links.dronezone],
      ['B4UFLY', links.b4ufly],
      ['Current TFRs', links.tfr],
    ] : [],
  };
}

export const CEILING_BANDS = [
  { max: 0, label: '0 ft', color: '#761328' },
  { max: 100, label: '1–100 ft', color: '#dd741b' },
  { max: 399, label: '101–399 ft', color: '#e4c52e' },
  { max: 400, label: '400 ft', color: '#a6d884' },
];

export function ceilingBandFilter(index) {
  const ceiling = ['get', 'CEILING'];
  const min = index ? CEILING_BANDS[index - 1].max + 1 : 0;
  return ['all', ['>=', ceiling, min], ['<=', ceiling, CEILING_BANDS[index].max]];
}

export function stadiumCircles(collection, radiusM) {
  const radians = Math.PI / 180;
  const distance = radiusM / 6_371_008.8;
  return {
    type: 'FeatureCollection',
    features: collection.features.map(({ geometry, properties }) => {
      const [lon, lat] = geometry.coordinates.map(degrees => degrees * radians);
      const ring = Array.from({ length: 64 }, (_, index) => {
        const bearing = -index * 2 * Math.PI / 64;
        const y = Math.asin(Math.sin(lat) * Math.cos(distance) +
          Math.cos(lat) * Math.sin(distance) * Math.cos(bearing));
        const x = lon + Math.atan2(Math.sin(bearing) * Math.sin(distance) * Math.cos(lat),
          Math.cos(distance) - Math.sin(lat) * Math.sin(y));
        return [x / radians, y / radians];
      });
      ring.push(ring[0]);
      return { type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [ring] } };
    }),
  };
}

export function formatPointHash({ lat, lon }) {
  return `#${+lat.toFixed(6)},${+lon.toFixed(6)}`;
}

export function parsePointHash(hash) {
  return hash.startsWith('#') ? parsePoint(hash.slice(1).replace(/^p=/, '')) : null;
}

export function nominatimUrl(query) {
  const params = new URLSearchParams({
    format: 'jsonv2', limit: '5', countrycodes: 'us',
    viewbox: '-80.52,42.27,-74.69,39.72', bounded: '1', q: query.trim(),
  });
  return `https://nominatim.openstreetmap.org/search?${params}`;
}

export function parseNominatimResults(data) {
  if (!Array.isArray(data)) throw new TypeError('Expected Nominatim results.');
  return data.flatMap(item => {
    if (typeof item?.lat !== 'string' || typeof item.lon !== 'string' ||
        typeof item.display_name !== 'string' || !item.display_name.trim()) return [];
    const point = parsePoint(`${item.lat},${item.lon}`);
    return point ? [{ ...point, label: item.display_name }] : [];
  }).slice(0, 5);
}

export function searchInput(value) {
  const point = parsePoint(value);
  return point ? { point } : { query: value.trim() };
}

const SHEET_STATES = ['collapsed', 'half', 'full'];

export function sheetState(state, action, distance = 0, sizes = []) {
  const current = SHEET_STATES.indexOf(state);
  switch (action) {
    case 'next': return SHEET_STATES[(current + 1) % SHEET_STATES.length];
    case 'prev': return SHEET_STATES[Math.max(0, current - 1)];
    case 'escape': return 'collapsed';
    case 'snap': {
      const target = sizes[current] + distance;
      return SHEET_STATES[sizes.reduce((nearest, size, index) =>
        Math.abs(size - target) < Math.abs(sizes[nearest] - target) ? index : nearest, current)];
    }
    default: return state;
  }
}

export function geolocationMessage(code) {
  return code === 1
    ? 'Location is off for this site. Allow it in your browser settings, or search for a place.'
    : "Couldn't get your location. Try again, or search for a place.";
}

const LAND_OVERLAYS = new Set(['forests', 'nps-units', 'game-lands', 'parks', 'wild-natural', 'nps-fee', 'usace', 'usace-structures', 'local-parks', 'county-lines']);

export function legendGroups(overlays) {
  return [
    { title: 'Land', layers: overlays.filter(overlay => LAND_OVERLAYS.has(overlay.id)) },
    { title: 'Airspace', layers: overlays.filter(overlay => !LAND_OVERLAYS.has(overlay.id)) },
  ];
}
