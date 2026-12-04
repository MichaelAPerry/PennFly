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

export function verdictView(result) {
  return {
    label: result.label,
    verdict: result.verdict,
    headline: result.headline,
    county: result.county ?? 'Unavailable',
    rules: result.rules.map(rule => ({
      ...rule,
      citation: rule.source ? sourceLabel(rule.source) : null,
    })),
    boundaries: result.near_boundaries.map(({ distance_m, place }) => `${distance_m} m from ${place}`),
    airspace: { label: 'Airspace not checked yet', url: result.airspace.b4ufly },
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
    url: layer.landing_page,
    attribution: layer.attribution,
  }));
}
