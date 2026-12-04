import {
  ALTERNATIVE_CAVEAT, ALTERNATIVE_SITE_CAUTION, alternativeDistance, nearestAlternative, VERDICT,
  buildIndex, checkPoint, DISCLAIMER, DRONE_SITE_PARKS, SOURCES, STADIUM_RADIUS_M,
} from './core/index.js';
import {
  CEILING_BANDS, ceilingBandFilter, dateOnly, firstSymbolLayerId, formatPointHash, nominatimUrl,
  geolocationMessage, legendGroups, searchInput, sheetState, parseNominatimResults, parsePoint, parsePointHash, provenanceView, sourceLabel, stadiumCircles, targetZoom, verdictView,
} from './view.js';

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

function renderVerdict(result, searchAlternatives) {
  const view = verdictView(result);
  const panel = byId('result');
  panel.dataset.verdict = view.verdict;
  panel.dataset.summary = view.summary.status;
  const peek = byId('peek');
  peek.textContent = view.summary.title;
  peek.dataset.summary = view.summary.status;
  const detail = element('p', view.summary.detail);
  detail.className = 'summary-detail';
  panel.replaceChildren(element('h2', view.summary.title), detail);

  const next = element('section');
  next.className = 'verdict-dimension';
  const actions = element('ul');
  const nearestOutput = element('div');
  for (const action of view.nextActions) {
    const item = element('li');
    if (action.kind === 'nearest') {
      const button = element('button', action.label);
      button.type = 'button';
      button.addEventListener('click', () => searchAlternatives(button, nearestOutput));
      item.append(button);
    } else if (action.url) {
      item.append(link(action.label, action.url));
    } else {
      item.append(action.label);
    }
    if (action === view.nextActions[0]) {
      const first = element('ul');
      first.className = 'first-action';
      first.append(item);
      const firstStep = element('section');
      firstStep.className = 'first-step';
      firstStep.append(element('h3', 'Next step'), first);
      panel.append(firstStep);
    } else {
      actions.append(item);
    }
  }
  next.append(actions);
  if (view.verdict === VERDICT.CHECK && view.summary.status !== 'outside') {
    const button = element('button', 'Find a nearby spot');
    button.type = 'button';
    button.addEventListener('click', () => searchAlternatives(button, nearestOutput));
    next.append(button);
  }
  next.append(nearestOutput);
  panel.append(next);
  const details = element('div');
  details.className = 'full-detail';
  panel.append(details);
  for (const block of view.blocks) {
    const section = element('section');
    section.className = 'verdict-dimension';
    section.append(element('h3', block.label), element('strong', block.title),
      ...block.lines.map(line => element('p', line)));
    details.append(section);
  }
  details.append(element('p', `County: ${view.county}`));

  for (const rule of view.rules) {
    const article = element('article');
    if (rule.place) article.append(element('h3', rule.place));
    article.append(element('p', rule.summary));
    if (rule.quote) article.append(element('blockquote', rule.quote));
    if (rule.alternative) article.append(element('p', rule.alternative));
    for (const source of rule.sources ?? (rule.source ? [rule.source] : [])) {
      const citation = element('p');
      citation.append(link(sourceLabel(source), source.url));
      article.append(citation);
    }
    if (rule.id === 'local.park' && rule.link) article.append(link('Park website', rule.link));
    details.append(article);
  }

  if (view.boundaries.length) details.append(element('h3', 'Nearby restricted boundaries'), list(view.boundaries));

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
  details.append(airspace, element('h3', 'What PennFly did not check'), list(view.notChecked));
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
  const pittsburgh = ['==', ['coalesce', ['get', 'ORG_CODE'], ''], 'LRP'];
  const projectName = ['coalesce', ['get', 'name'], ['get', 'FEATURENAME'], ''];
  const blueMarsh = ['all', ['!', ['has', 'PROPERTYIDCODE']],
    ['>=', ['index-of', 'BLUE MARSH', ['upcase', projectName]], 0]];
  const corpsProhibited = ['any', pittsburgh, blueMarsh];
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
    { id: 'local-parks', name: 'Local parks', source: 'local_parks', colors: ['#9a5d08'] },
    { id: 'usace', name: 'Army Corps of Engineers land', sources: ['usace_sites', 'usace_fee_parcels', 'usace_padus'],
      colors: ['#8d224f', '#a16a00'], filters: [corpsProhibited, ['!', corpsProhibited]],
      keys: ['Pittsburgh District and Blue Marsh Lake', 'Other Corps land'] },
    { id: 'usace-structures', name: 'Corps locks and dams', source: 'usace_structures', colors: ['#a41e2e'], opacity: 0.7 },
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

const overlaySources = overlay => overlay.sources ?? [overlay.source];
const overlayLayerId = (overlay, source, index) =>
  `pennfly-${overlay.id}-${overlay.source ? '' : `${source}-`}${index}`;

function addOverlays(map, overlays, data, manifest, beforeId) {
  for (const source of new Set(overlays.flatMap(overlaySources))) {
    map.addSource(`pennfly-${source}`, {
      type: 'geojson',
      data: source === 'faa_stadiums' ? stadiumCircles(data[source], STADIUM_RADIUS_M) : data[source],
      attribution: manifest.layers[source].attribution,
    });
  }

  for (const overlay of overlays) {
    for (const source of overlaySources(overlay)) {
      overlay.colors.forEach((color, index) => {
        map.addLayer({
          id: overlayLayerId(overlay, source, index),
          source: `pennfly-${source}`,
          type: overlay.outline ? 'line' : 'fill',
          // MapLibre rejects `filter: undefined`, so only set it when the overlay has one.
          ...(overlay.filters?.[index] ? { filter: overlay.filters[index] } : {}),
          layout: { visibility: overlay.input.checked ? 'visible' : 'none' },
          paint: overlay.outline ? { 'line-color': color, 'line-width': 1 } : {
            'fill-color': color,
            'fill-opacity': overlay.opacity ?? 0.4,
            'fill-outline-color': color,
          },
        }, beforeId);
      });
    }
  }
}

const legendMeanings = {
  forests: ['Rules apply'],
  'nps-units': ['Confirm who manages the parcel', 'Don’t launch'],
  'game-lands': ['Don’t launch'],
  parks: ['Don’t launch', 'Check designated-site rules'],
  'wild-natural': ['Don’t launch'],
  'nps-fee': ['Don’t launch'],
  usace: ['Don’t launch', 'Permission needed'],
  'usace-structures': ['Don’t launch'],
  'local-parks': ['Permission needed'],
  uasfm: CEILING_BANDS.map(band => `LAANC ceiling ${band.label}`),
  controlled: ['FAA authorization needed'],
  nsufr: ['Don’t fly'],
  'nsufr-part-time': ['Check active hours'],
  'restricted-sua': ['Check the controlling agency’s schedule'],
  stadiums: ['Check current stadium restrictions'],
  'county-lines': ['County boundaries'],
};

function addControls(map, overlays) {
  for (const group of legendGroups(overlays)) {
    if (!group.layers.length) continue;
    const section = element('fieldset');
    section.append(element('legend', group.title));
    for (const overlay of group.layers) {
      const label = element('label');
      const input = element('input');
      input.type = 'checkbox';
      input.checked = !overlay.hidden;
      overlay.input = input;
      input.addEventListener('change', () => {
        for (const source of overlaySources(overlay)) {
          overlay.colors.forEach((_, index) => {
            const id = overlayLayerId(overlay, source, index);
            if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', input.checked ? 'visible' : 'none');
          });
        }
      });
      const legend = element('ul');
      overlay.colors.forEach((color, index) => {
        const swatch = element('span');
        swatch.className = 'swatch';
        swatch.style.setProperty('--swatch', color);
        swatch.classList.toggle('outline', Boolean(overlay.outline));
        swatch.setAttribute('aria-hidden', 'true');
        const meaning = legendMeanings[overlay.id][index] ?? legendMeanings[overlay.id][0];
        const key = overlay.id !== 'uasfm' && overlay.keys?.[index];
        const item = element('li');
        item.append(swatch, key ? `${key} · ${meaning}` : meaning);
        legend.append(item);
      });
      label.append(input, overlay.name);
      section.append(label, legend);
    }
    layersPanel.append(section);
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

async function createMap(runCheck, rulesReady, initialLines) {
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

  const beforeId = firstSymbolLayerId(style);
  // Style data is available before basemap tiles finish loading.
  const styleReady = new Promise(resolve => {
    if (map.getStyle()?.layers) resolve();
    else map.once('styledata', resolve);
  });
  Promise.all([styleReady, rulesReady]).then(([, { data, manifest, index }]) => {
    if (!index) return;
    const overlays = makeOverlays(index)
      .map(overlay => ({ ...overlay, sources: overlaySources(overlay).filter(source => data[source]) }))
      .filter(overlay => overlay.sources.length);
    addControls(map, overlays);
    addOverlays(map, overlays, data, manifest, beforeId);
    map.addSource('pennfly-alternatives', { type: 'geojson', data: initialLines() });
    map.addLayer({
      id: 'pennfly-alternatives', source: 'pennfly-alternatives', type: 'line',
      paint: { 'line-color': '#17352f', 'line-width': 3, 'line-dasharray': [2, 2] },
    }, beforeId);
  }).catch(console.error);

  map.on('error', event => {
    if (basemapNotice.hidden && !event.sourceId?.startsWith('pennfly-')) basemapNotice.hidden = false;
  });
  return map;
}

function alternativeLines(point, alternatives) {
  return {
    type: 'FeatureCollection',
    features: alternatives.map(({ lat, lon }) => ({
      type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: [[point.lon, point.lat], [lon, lat]] },
    })),
  };
}

function searchAlternatives(index, point, runCheck, drawLines, button, output) {
  button.disabled = true;
  output.replaceChildren(element('p', 'Searching…'));
  // Let the browser paint before the synchronous search.
  setTimeout(() => {
    if (!output.isConnected) return;
    output.replaceChildren();
    const { ok, not_restricted, searched_m } = nearestAlternative(index, point);
    for (const [label, spot] of [
      ['Nearest spot with no mapped restrictions', ok],
      ["Nearest spot that isn't restricted", not_restricted],
    ]) {
      const line = element('p', `${label}: ${spot ? alternativeDistance(spot) : `none found within ${searched_m / 1000} km`}`);
      if (spot) {
        const check = link('Check this spot', formatPointHash(spot));
        check.addEventListener('click', event => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          runCheck(spot);
        });
        line.append(' · ', check);
      }
      output.append(line);
      if (spot) {
        const note = spot.result.verdict === VERDICT.OK
          ? ALTERNATIVE_CAVEAT : `${spot.result.headline} ${ALTERNATIVE_SITE_CAUTION}`;
        output.append(element('p', note));
      }
    }
    drawLines(alternativeLines(point, [...new Set([ok, not_restricted].filter(Boolean))]));
  }, 30);
}

function enableAddressSearch(runCheck) {
  const form = byId('address-search');
  const input = byId('address');
  const submit = byId('address-submit');
  const results = byId('address-results');
  const message = byId('address-status');
  let lastRequest = -Infinity;
  let pending = false;
  submit.disabled = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const { point, query } = searchInput(input.value);
    if (!point && (!query || pending || performance.now() - lastRequest < 1000)) return;
    results.replaceChildren();
    results.hidden = true;
    if (point) {
      message.textContent = '';
      runCheck(point);
      return;
    }
    const connectionMessage = 'Address search needs a connection. Coordinates and map taps still work offline.';
    if (!navigator.onLine) {
      message.textContent = connectionMessage;
      return;
    }
    lastRequest = performance.now();
    pending = true;
    submit.disabled = true;
    message.textContent = 'Searching…';
    try {
      const matches = parseNominatimResults(await readJson(nominatimUrl(query), {
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(10000),
      }));
      for (const match of matches) {
        const choice = element('button', match.label);
        choice.type = 'button';
        choice.addEventListener('click', () => {
          input.focus();
          results.hidden = true;
          message.textContent = '';
          runCheck(match);
        });
        const item = element('li');
        item.append(choice);
        results.append(item);
      }
      results.hidden = !matches.length;
      message.textContent = matches.length ? '' : 'No matches. Try just the place name or street address, without the town.';
    } catch {
      message.textContent = connectionMessage;
    } finally {
      pending = false;
      submit.disabled = false;
    }
  });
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

const layout = document.querySelector('main');
const sheet = byId('sheet');
const sheetContent = byId('sheet-content');
const handle = byId('sheet-toggle');
const mobile = matchMedia('(width < 760px) or (height < 500px)');
const side = matchMedia('(height < 500px) and (orientation: landscape)');
const settings = byId('settings');
let map;
let marker;
let selection;

function positionMarker(recenter = false) {
  if (!map || !selection) return;
  const { lat, lon } = selection.point;
  const coordinates = [lon, Math.max(-85.05, Math.min(85.05, lat))];
  marker ??= new maplibregl.Marker({ color: '#17352f' });
  marker.setLngLat(coordinates).addTo(map);
  map.resize();
  // The map container ends at the sheet edge, so its center is always in the visible map.
  map.jumpTo({ center: coordinates, zoom: recenter ? targetZoom(map.getZoom()) : map.getZoom() });
}

function setSheet(state) {
  if (!mobile.matches) state = 'full';
  if (state === layout.dataset.sheet) return;
  if (state === 'collapsed' && sheetContent.contains(document.activeElement)) handle.focus();
  if (state === 'half' && document.activeElement.closest('.full-detail')) handle.focus();
  layout.dataset.sheet = state;
  handle.setAttribute('aria-expanded', String(state !== 'collapsed'));
  handle.setAttribute('aria-label', state === 'full' ? 'Collapse result panel' : 'Expand result panel');
  positionMarker();
}

mobile.addEventListener('change', () => setSheet(selection ? 'half' : 'collapsed'));
side.addEventListener('change', () => positionMarker());
new ResizeObserver(() => map?.resize()).observe(byId('map'));

let drag;
let dragged = false;
handle.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  dragged = false;
  drag = { id: event.pointerId, y: event.clientY };
  handle.setPointerCapture(event.pointerId);
});
handle.addEventListener('pointercancel', () => { drag = undefined; });
handle.addEventListener('pointerup', event => {
  if (drag?.id !== event.pointerId) return;
  const distance = drag.y - event.clientY;
  drag = undefined;
  dragged = Math.abs(distance) >= 12;
  if (!dragged) return;
  const state = layout.dataset.sheet;
  const sizes = side.matches ? [72, innerHeight * .45, innerHeight * .9] :
    ['collapsed', 'half', 'full'].map(candidate => {
      layout.dataset.sheet = candidate;
      return sheet.offsetHeight;
    });
  layout.dataset.sheet = state;
  setSheet(sheetState(state, 'snap', distance, sizes));
});
handle.addEventListener('click', event => {
  if (!event.detail || !dragged) setSheet(sheetState(layout.dataset.sheet, 'next'));
  dragged = false;
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !settings.open && mobile.matches) setSheet(sheetState(layout.dataset.sheet, 'escape'));
});

function openMenu(event, section) {
  event.preventDefault();
  const trigger = event.currentTarget;
  settings.showModal();
  if (section) {
    const details = byId(section);
    details.open = true;
    details.querySelector('summary').focus();
  }
  settings.addEventListener('close', () => trigger.focus(), { once: true });
}

byId('menu').addEventListener('click', openMenu);
for (const id of ['agency-credits', 'result-sources']) {
  byId(id).addEventListener('click', event => openMenu(event, 'sources'));
}
byId('sheet-disclaimer').addEventListener('click', event => openMenu(event, 'about'));

async function loadRules() {
  const manifest = await readJson('./data/manifest.json');
  byId('data-date').textContent = `Data built ${dateOnly(manifest.built_at)} UTC`;
  renderProvenance(manifest);

  let loaded = 0;
  const entries = Object.entries(manifest.layers);
  const progress = () => {
    status.textContent = selection
      ? `Checking… (rules data still loading) · ${loaded} of ${entries.length}`
      : `Loading rules data… ${loaded} of ${entries.length}`;
  };
  progress();
  const results = await Promise.allSettled(entries.map(async ([name, layer]) => {
    const collection = await readJson(`./data/${layer.file}`, { priority: 'high' });
    loaded += 1;
    progress();
    return [name, collection];
  }));
  const data = Object.fromEntries(results.flatMap(result => {
    if (result.status === 'fulfilled') return [result.value];
    console.error(result.reason);
    return [];
  }));
  if (!loaded) throw new Error('No rules layers loaded');
  return { data, manifest, index: buildIndex(data, manifest), incomplete: loaded !== entries.length };
}

async function start() {
  byId('disclaimer').textContent = DISCLAIMER;
  setSheet('collapsed');
  let rules;
  let lines = alternativeLines(null, []);
  function drawLines(data) {
    lines = data;
    map?.getSource('pennfly-alternatives')?.setData(lines);
  }

  function showResult() {
    const result = checkPoint(selection.point, rules.index);
    renderVerdict(result, (button, output) =>
      searchAlternatives(rules.index, result.point, runCheck, drawLines, button, output));
    sheetContent.scrollTop = 0;
    status.textContent = rules.incomplete ? 'Some rules data could not be loaded.' : '';
  }

  function runCheck(point, recenter = true) {
    selection = { point, recenter };
    pointInput.value = `${point.lat.toFixed(6)}, ${point.lon.toFixed(6)}`;
    const hash = formatPointHash(point);
    if (location.hash !== hash) history.replaceState(null, '', hash);
    drawLines(alternativeLines(null, []));
    setSheet('half');
    if (rules?.index) {
      showResult();
    } else if (!rules) {
      status.textContent = 'Checking… (rules data still loading)';
    }
    positionMarker(recenter);
  }

  enableAddressSearch(runCheck);
  const checkHash = () => {
    const point = parsePointHash(location.hash);
    if (point) runCheck(point);
  };
  window.addEventListener('hashchange', checkHash);
  checkHash();

  byId('coordinates').addEventListener('submit', event => {
    event.preventDefault();
    const point = parsePoint(pointInput.value);
    if (point) {
      byId('coordinate-status').textContent = '';
      settings.close();
      runCheck(point);
    } else {
      byId('coordinate-status').textContent = 'Enter latitude (−90 to 90), then longitude (−180 to 180), separated by a comma.';
      pointInput.focus();
    }
  });

  byId('locate').addEventListener('click', () => {
    const message = byId('address-status');
    const onError = error => { message.textContent = geolocationMessage(error?.code); };
    if (!navigator.geolocation) {
      onError();
      return;
    }
    message.textContent = 'Finding your location…';
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      message.textContent = '';
      runCheck({ lat: coords.latitude, lon: coords.longitude });
    }, onError, { enableHighAccuracy: true, timeout: 10000 });
  });

  const rulesReady = loadRules().then(loaded => {
    rules = loaded;
    if (selection) showResult();
    else status.textContent = rules.incomplete ? 'Some rules data could not be loaded.' : '';
    prepareOffline().catch(error => {
      console.error(error);
      byId('offline').textContent = 'Offline storage could not be prepared.';
    });
    return rules;
  }).catch(error => {
    console.error(error);
    status.textContent = 'PennFly data could not be loaded. Reload to try again.';
    rules = {};
    return rules;
  });

  try {
    map = await createMap(runCheck, rulesReady, () => lines);
    positionMarker(selection?.recenter);
  } catch (error) {
    console.error(error);
    byId('basemap').hidden = false;
  }
}

start();
