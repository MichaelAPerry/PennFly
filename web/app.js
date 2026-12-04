import { buildIndex, checkPoint, DISCLAIMER, DRONE_SITE_PARKS, SOURCES, STADIUM_RADIUS_M } from './core/index.js';
import { CEILING_BANDS, ceilingBandFilter, stadiumCircles, dateOnly, firstSymbolLayerId, parsePoint, provenanceView, sourceLabel, targetZoom, verdictView } from './view.js';

const byId = id => document.getElementById(id);
const status = byId('status');
const pointInput = byId('point');
const layersPanel = byId('layers');

function element(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

function link(label, url) {
  const node = element('a', label);
  node.href = url;
  return node;
}

function list(lines) {
  const node = element('ul');
  node.append(...lines.map(line => element('li', line)));
  return node;
}

function renderVerdict(result) {
  const view = verdictView(result);
  const panel = byId('result');
  panel.dataset.verdict = view.verdict;
  panel.replaceChildren(
    element('h2', view.label),
    element('p', view.headline),
    element('p', `County: ${view.county}`),
  );

  for (const rule of view.rules) {
    const article = element('article');
    if (rule.place) article.append(element('h3', rule.place));
    article.append(element('p', rule.summary));
    if (rule.quote) article.append(element('blockquote', rule.quote));
    if (rule.alternative) article.append(element('p', rule.alternative));
    if (rule.source) article.append(link(rule.citation, rule.source.url));
    panel.append(article);
  }

  if (view.boundaries.length) panel.append(element('h3', 'Nearby restricted boundaries'), list(view.boundaries));

  const airspace = element('div');
  airspace.className = 'airspace';
  airspace.append(element('strong', view.airspace.label));
  for (const line of view.airspace.lines) airspace.append(element('p', line));
  const channels = element('ul');
  for (const [label, url] of view.airspace.links) {
    const item = element('li');
    item.append(link(label, url));
    channels.append(item);
  }
  airspace.append(channels);
  panel.append(airspace, element('h3', 'What PennFly did not check'), list(view.notChecked));
}

function renderProvenance(manifest) {
  const panel = byId('provenance');
  for (const layer of provenanceView(manifest)) {
    const citation = element('section');
    const title = element('h3');
    title.append(link(layer.title, layer.url));
    citation.append(
      title,
      element('p', layer.agency),
      element('p', layer.dataset),
      element('p', `Upstream edit: ${layer.edited} · Fetched: ${layer.fetched}`),
      element('p', layer.attribution),
    );
    if (layer.airac) citation.append(element('p', layer.airac));
    if (layer.mapEffective) citation.append(element('p', layer.mapEffective));
    panel.append(citation);
  }

  const rules = element('ul');
  for (const source of Object.values(SOURCES)) {
    const item = element('li');
    item.append(link(sourceLabel(source), source.url));
    rules.append(item);
  }
  panel.append(element('h3', 'Rule sources'), rules);
}

const contains = (property, values) => ['in', ['get', property], ['literal', values]];
const wildNatural = contains('WnaType', ['Wild Area', 'Natural Area']);
const flyingSitePark = contains('PARK_NAME', DRONE_SITE_PARKS);

function makeOverlays(index) {
  const unitWithTracts = contains('UNIT_CODE', [...index.nps.unitsWithTracts]);
  const classes = ['B', 'C', 'D', 'E'];
  const surfaceFloor = max => ['all',
    ['==', ['get', 'LOWER_CODE'], 'SFC'],
    ['>=', ['to-number', ['get', 'LOWER_VAL'], -1], 0],
    ['<=', ['to-number', ['get', 'LOWER_VAL'], -1], max],
    ['!=', ['get', 'LOWER_VAL'], null],
    ['!=', ['get', 'LOWER_VAL'], ''],
  ];
  return [
    { id: 'forests', name: 'State Forests (general)', source: 'state_forests', colors: ['#cb8a19'], filters: [['!', wildNatural]] },
    { id: 'nps-units', name: 'NPS units', source: 'nps_boundaries', colors: ['#9a5d08', '#8d224f'], filters: [unitWithTracts, ['!', unitWithTracts]], keys: ['With tract data', 'Without tract data'] },
    { id: 'game-lands', name: 'State Game Lands', source: 'game_lands', colors: ['#b52432'] },
    { id: 'parks', name: 'State Parks', source: 'state_parks', colors: ['#dd584a', '#a16a00'], filters: [['!', flyingSitePark], flyingSitePark], keys: ['Other parks', 'Parks with a designated flying site'] },
    { id: 'wild-natural', name: 'Wild / Natural Areas', source: 'state_forests', colors: ['#a12e65'], filters: [wildNatural] },
    { id: 'nps-fee', name: 'NPS federal fee tracts', source: 'nps_tracts', colors: ['#701d32'], filters: [
      ['all',
        ['==', ['coalesce', ['get', 'STATUS'], ['get', 'Status'], ['get', 'status']], 'Federal'],
        ['==', ['coalesce', ['get', 'Interest'], ['get', 'INTEREST'], ['get', 'interest']], 'Federal Land (Fee)'],
      ],
    ] },
    { id: 'uasfm', name: 'UAS Facility Map ceilings', source: 'faa_uasfm', hidden: true,
      colors: CEILING_BANDS.map(band => band.color), keys: CEILING_BANDS.map(band => band.label),
      filters: CEILING_BANDS.map((_, index) => ceilingBandFilter(index)) },
    { id: 'controlled', name: 'Controlled airspace at the surface', source: 'faa_class_airspace', outline: true, hidden: true,
      colors: ['#3461ae', '#aa3a87', '#137fa8', '#80549a'], keys: classes.map(c => `Class ${c}`),
      filters: classes.map(c => ['all', ['==', ['get', 'CLASS'], c], surfaceFloor(0)]) },
    { id: 'nsufr', name: 'National Security UAS Flight Restrictions', source: 'faa_nsufr', colors: ['#ac1525'] },
    { id: 'nsufr-part-time', name: 'Part-time national security restrictions', source: 'faa_nsufr_part_time', colors: ['#b93333'] },
    { id: 'restricted-sua', name: 'Restricted special use airspace', source: 'faa_sua', outline: true, colors: ['#682a94'],
      filters: [['all', ['==', ['get', 'TYPE_CODE'], 'R'], surfaceFloor(400)]] },
    { id: 'stadiums', name: 'Stadiums (3 NM)', source: 'faa_stadiums', outline: true, hidden: true, colors: ['#ce6231'] },
    { id: 'county-lines', name: 'Counties', source: 'counties', colors: ['#40524c'], outline: true, hidden: true },
  ];
}

function addOverlays(map, overlays, data, manifest, beforeId) {
  for (const source of new Set(overlays.map(overlay => overlay.source))) {
    map.addSource(`pennfly-${source}`, {
      type: 'geojson',
      data: source === 'faa_stadiums' ? stadiumCircles(data[source], STADIUM_RADIUS_M) : data[source],
      attribution: manifest.layers[source].attribution,
    });
  }

  for (const overlay of overlays) {
    overlay.colors.forEach((color, index) => {
      map.addLayer({
        id: `pennfly-${overlay.id}-${index}`,
        source: `pennfly-${overlay.source}`,
        type: overlay.outline ? 'line' : 'fill',
        // MapLibre rejects `filter: undefined`, so only set it when the overlay has one.
        ...(overlay.filters?.[index] ? { filter: overlay.filters[index] } : {}),
        layout: { visibility: overlay.input.checked ? 'visible' : 'none' },
        paint: overlay.outline ? { 'line-color': color, 'line-width': 1 } : {
          'fill-color': color,
          'fill-opacity': 0.4,
          'fill-outline-color': color,
        },
      }, beforeId);
    });
  }
}

function addControls(map, overlays) {
  for (const overlay of overlays) {
    const label = element('label');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = !overlay.hidden;
    overlay.input = input;
    input.addEventListener('change', () => {
      overlay.colors.forEach((_, index) => {
        const id = `pennfly-${overlay.id}-${index}`;
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', input.checked ? 'visible' : 'none');
      });
    });

    const swatch = color => {
      const node = element('span');
      node.className = 'swatch';
      node.style.borderColor = color;
      if (!overlay.outline) node.style.backgroundColor = `${color}66`;
      node.setAttribute('aria-hidden', 'true');
      return node;
    };
    label.append(input);
    if (!overlay.keys) label.append(swatch(overlay.colors[0]));
    label.append(overlay.name);
    layersPanel.append(label);
    if (overlay.keys) {
      const legend = element('ul');
      overlay.keys.forEach((key, index) => {
        const item = element('li');
        item.append(swatch(overlay.colors[index]), key);
        legend.append(item);
      });
      layersPanel.append(legend);
    }
  }
}

async function fetchBasemapStyle() {
  if (!navigator.onLine) return null;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  try {
    return await readJson('https://tiles.openfreemap.org/styles/liberty', { signal: controller.signal });
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function createMap(data, manifest, index, runCheck) {
  const plain = {
    version: 8,
    sources: {},
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e2e7dc' } }],
  };
  const basemapStyle = await fetchBasemapStyle();
  const style = basemapStyle ?? plain;
  const basemapNotice = byId('basemap');
  basemapNotice.hidden = Boolean(basemapStyle);

  const map = new maplibregl.Map({
    container: 'map',
    style,
    center: [-77.6, 40.9],
    zoom: 7,
    renderWorldCopies: false,
    attributionControl: false,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.on('click', ({ lngLat }) => runCheck({ lat: lngLat.lat, lon: lngLat.wrap().lng }, false));

  const overlays = makeOverlays(index).filter(overlay => data[overlay.source]);
  addControls(map, overlays);
  const beforeId = firstSymbolLayerId(style);
  map.once('load', () => addOverlays(map, overlays, data, manifest, beforeId));

  map.on('error', event => {
    if (basemapNotice.hidden && !event.sourceId?.startsWith('pennfly-')) basemapNotice.hidden = false;
  });
  return map;
}

async function readJson(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error(`Could not load ${path} (HTTP ${response.status})`);
  return response.json();
}

async function prepareOffline() {
  const offline = byId('offline');
  if (!('serviceWorker' in navigator)) {
    offline.textContent = 'Offline storage is unavailable in this browser.';
    return;
  }
  offline.textContent = 'Saving map data for offline use…';
  const registration = await navigator.serviceWorker.register('./sw.js');
  const worker = registration.installing;
  if (worker) {
    await new Promise((resolve, reject) => {
      function onStateChange() {
        if (worker.state === 'redundant') reject(new Error('Offline cache installation failed'));
        if (['installed', 'activated'].includes(worker.state)) resolve();
      }
      worker.addEventListener('statechange', onStateChange);
      onStateChange();
    });
  }
  await navigator.serviceWorker.ready;
  offline.textContent = 'Point checks available offline.';
}

async function start() {
  byId('disclaimer').textContent = DISCLAIMER;
  byId('desktop-disclaimer').textContent = DISCLAIMER;
  const manifest = await readJson('./data/manifest.json');
  const dataDate = `Data built ${dateOnly(manifest.built_at)} UTC`;
  byId('data-date').textContent = dataDate;
  byId('desktop-data-date').textContent = dataDate;
  renderProvenance(manifest);

  const data = Object.fromEntries(await Promise.all(
    Object.entries(manifest.layers).map(async ([name, layer]) => [name, await readJson(`./data/${layer.file}`)]),
  ));
  const index = buildIndex(data, manifest);

  let map;
  let marker;
  function runCheck(point, recenter = true) {
    pointInput.value = `${point.lat.toFixed(6)}, ${point.lon.toFixed(6)}`;
    renderVerdict(checkPoint(point, index));
    if (map) {
      const coordinates = [point.lon, Math.max(-85.05, Math.min(85.05, point.lat))];
      marker ??= new maplibregl.Marker({ color: '#17352f' });
      marker.setLngLat(coordinates).addTo(map);
      if (recenter) map.jumpTo({ center: coordinates, zoom: targetZoom(map.getZoom()) });
    }
    status.textContent = map ? '' : 'Map unavailable. Coordinates and location still work.';
  }

  try {
    map = await createMap(data, manifest, index, runCheck);
  } catch (error) {
    console.error(error);
    document.querySelector('.map-tools details').hidden = true;
  }

  status.textContent = map ? 'Click the map or enter coordinates to check a launch point.' :
    'Map unavailable. Enter coordinates or use your location.';

  byId('coordinates').addEventListener('submit', event => {
    event.preventDefault();
    const point = parsePoint(pointInput.value);
    if (point) runCheck(point);
    else {
      status.textContent = 'Enter latitude (−90 to 90), then longitude (−180 to 180), separated by a comma.';
      pointInput.focus();
    }
  });

  byId('locate').addEventListener('click', () => {
    if (!navigator.geolocation) {
      status.textContent = 'Location is unavailable. Enter coordinates to check a point.';
      return;
    }
    status.textContent = 'Finding your location…';
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => runCheck({ lat: coords.latitude, lon: coords.longitude }),
      error => { status.textContent = `Could not get your location. ${error.message}`; },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
}

byId('coordinates').addEventListener('submit', event => event.preventDefault());
byId('agency-credits').addEventListener('click', () => { byId('sources').open = true; });
start().catch(error => {
  console.error(error);
  status.textContent = 'PennFly data could not be loaded. Reload to try again.';
});
prepareOffline().catch(error => {
  console.error(error);
  byId('offline').textContent = 'Offline storage could not be prepared.';
});
