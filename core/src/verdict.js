import { GROUND_STATUS as GROUND, NO_STATE_RULE, RULE_FOR_LAYER, VERDICT } from './rules.js';

export const LAND_LAYERS = [...Object.keys(RULE_FOR_LAYER), 'counties'];
export const REQUIRED_FAA_LAYERS = ['faa_class_airspace', 'faa_uasfm', 'faa_nsufr', 'faa_sua'];

export const AIRSPACE_STATUS = Object.freeze({
  RESTRICTED: 'restricted',
  AUTHORIZATION_REQUIRED: 'authorization_required',
  CONDITIONAL: 'conditional',
  NO_MAPPED_RESTRICTION: 'no_mapped_restriction',
  UNKNOWN: 'unknown',
});

const AIR = AIRSPACE_STATUS;

export function groundAssessment(layers, rules, near, inPA) {
  const fromRules = (status, title) => {
    const matches = rules.filter(rule => rule.ground_status === status);
    if (matches.length) return {
      status, title, detail: [...new Set(matches.map(rule => rule.summary))].join(' '),
      places: [...new Set(matches.map(rule => rule.place))],
    };
  };

  if (!inPA) return {
    status: GROUND.OUTSIDE_COVERAGE, title: 'Outside Pennsylvania',
    detail: 'PennFly covers launch points in Pennsylvania.', places: [],
  };

  const missing = LAND_LAYERS.filter(layer => !Object.hasOwn(layers, layer));
  return fromRules(GROUND.PROHIBITED, 'Launching not allowed') ??
    fromRules(GROUND.PERMISSION_REQUIRED, 'Permission needed') ??
    // A restricted boundary within the buffer outranks "no mapped restriction" and "allowed with conditions":
    // the data is not survey-grade, so the point may be inside it.
    (near.length ? {
      status: GROUND.UNCERTAIN, title: near[0].rule_id === 'local.park' ? 'Near a local park boundary' : 'Near a restricted boundary',
      detail: boundaryDetail(near[0]), places: [near[0].place],
    } : null) ??
    (missing.length ? {
      status: GROUND.UNKNOWN, title: 'Ground rules unknown',
      detail: `Missing ground layers: ${missing.join(', ')}.`, places: [],
    } : null) ??
    fromRules(GROUND.CONDITIONS_APPLY, 'Allowed with conditions') ?? {
      status: GROUND.NO_MAPPED_RESTRICTION, title: 'No mapped ground restriction',
      detail: NO_STATE_RULE.summary, places: [NO_STATE_RULE.id],
    };
}

function boundaryDetail({ distance_m, place }) {
  return `This point is ${distance_m} m from ${place}. Boundaries are approximate.`;
}

export function airspaceAssessment(missing, rules, near, inPA) {
  const restriction = rules.find(rule => rule.verdict === VERDICT.RESTRICTED);
  const authorization = rules.find(rule => rule.id === 'faa.controlled');
  const conditional = rules.find(rule => rule.verdict === VERDICT.CHECK);
  const boundary = near[0];
  const nearby = boundary ? ` ${boundaryDetail(boundary)}` : '';
  if (restriction) return {
    status: AIR.RESTRICTED, title: 'Restricted airspace', detail: restriction.summary,
  };
  if (authorization) return {
    status: AIR.AUTHORIZATION_REQUIRED, title: 'FAA authorization needed', detail: authorization.summary + nearby,
  };
  if (!inPA || missing.length) return {
    status: AIR.UNKNOWN, title: 'Airspace not checked',
    detail: (inPA ? `Missing FAA layers: ${missing.join(', ')}.` : 'This point is outside PennFly’s coverage.') +
      nearby + (conditional ? ` ${conditional.summary}` : ''),
  };
  if (boundary || conditional) return {
    status: AIR.CONDITIONAL, title: boundary && !conditional ? 'Near restricted airspace' : 'Time-dependent restriction',
    detail: [boundary && boundaryDetail(boundary), conditional?.summary].filter(Boolean).join(' '),
  };
  return {
    status: AIR.NO_MAPPED_RESTRICTION, title: 'No mapped airspace restriction',
    detail: 'Class G at the surface. No FAA authorization needed at or below 400 ft unless a TFR is active. PennFly cannot see TFRs.',
  };
}

export function liveAssessment(manifest, now) {
  const data_built = manifest?.built_at ?? null;
  const airac_effective = manifest?.airac_effective ?? null;
  const airac_next = manifest?.airac_next ?? null;
  const stale = now >= Date.parse(airac_next) || now - Date.parse(data_built) > 35 * 86400_000;
  const notes = [
    'Temporary flight restrictions are not checked: check tfr.faa.gov or B4UFLY before every flight.',
    'Weather is not checked.',
  ];
  if (stale) notes.push(airac_next && now >= Date.parse(airac_next)
    ? `This data may be out of date: the FAA's chart cycle changed on ${airac_next}.`
    : 'This data may be out of date: it was built more than 35 days ago.');
  return { tfr: 'not_checked', weather: 'not_checked', data_built, airac_effective, airac_next, stale, notes };
}

function summaryDetail(details) {
  return details.map(detail => {
    // Skip a location-only opening when the next sentence explains the actual rule.
    const [first, second] = detail.split(/(?<=\.)(?<!\b[A-Z]\.[A-Z]\.)\s+(?=[A-Z])/);
    const sentence = second && /^(Inside .+|On .+ land)\.$/.test(first) && !first.includes(',') &&
      !first.includes(' but ') ? `${first.slice(0, -1)} — ${second}` : first;
    return sentence.replace(/\.$/, '');
  }).join(' and ') + '.';
}

export function summarize(ground, airspace, rules) {
  const g = ground.status;
  const a = airspace.status;
  const next_actions = [];
  function add(label, kind, url = null) {
    if (!next_actions.some(action => action.kind === kind && action.url === url)) {
      next_actions.push({ label, url, kind });
    }
  }

  let status, title, detail;
  if (g === GROUND.OUTSIDE_COVERAGE) {
    [status, title, detail] = ['outside', ground.title, ground.detail];
  } else if (g === GROUND.PROHIBITED || a === AIR.RESTRICTED) {
    status = 'dont_launch';
    title = "Don't launch here";
    const deciding = rules.filter(rule => rule.verdict === VERDICT.RESTRICTED);
    detail = summaryDetail([...new Set(deciding.map(rule => rule.summary))]);
    add('Find a nearby spot', 'nearest');
    const landRule = deciding.find(rule => rule.ground_status === GROUND.PROHIBITED);
    const airRule = deciding.find(rule => !rule.ground_status);
    for (const rule of [landRule, airRule].filter(Boolean)) {
      add(rule.source.agency, 'source', rule.source.url);
    }
  } else if (g === GROUND.PERMISSION_REQUIRED || a === AIR.AUTHORIZATION_REQUIRED) {
    status = 'permission';
    title = 'Permission needed';
    const landRules = rules.filter(rule => rule.ground_status === GROUND.PERMISSION_REQUIRED);
    detail = summaryDetail([
      ...(a === AIR.AUTHORIZATION_REQUIRED ? [airspace.detail] : []),
      ...new Set(landRules.map(rule => rule.next_action ? `${rule.place} — ${rule.next_action.label}.` : `Contact the park before launching at ${rule.place}.`)),
    ]);
    if (a === AIR.AUTHORIZATION_REQUIRED) {
      if (airspace.laanc?.ceiling_ft === 0) {
        add('Request authorization in FAA DroneZone', 'laanc', airspace.links.dronezone);
      } else {
        add('Get LAANC authorization', 'laanc', airspace.links.laanc_providers);
      }
    }
    for (const rule of landRules) {
      const action = rule.next_action;
      add(action?.label ?? 'Contact the park before launching', action?.kind ?? 'source',
        action ? action.url : rule.source.url);
    }
  } else if ([GROUND.UNCERTAIN, GROUND.UNKNOWN].includes(g) || a === AIR.UNKNOWN) {
    status = 'unverified';
    title = 'Not confirmed';
    detail = summaryDetail([
      ...([GROUND.UNCERTAIN, GROUND.UNKNOWN].includes(g) ? [ground.detail] : []),
      ...(a === AIR.UNKNOWN ? [airspace.detail] : []),
    ]);
  } else if (g === GROUND.CONDITIONS_APPLY || a === AIR.CONDITIONAL) {
    status = 'conditions';
    title = 'Rules apply here';
    detail = summaryDetail([
      ...(g === GROUND.CONDITIONS_APPLY ? [ground.detail] : []),
      ...(a === AIR.CONDITIONAL ? [airspace.detail] : []),
    ]);
    const landRule = rules.find(rule => rule.ground_status === GROUND.CONDITIONS_APPLY);
    if (landRule) add('Read the rules for this land', 'source', landRule.source.url);
  } else if (g === GROUND.NO_MAPPED_RESTRICTION && a === AIR.NO_MAPPED_RESTRICTION) {
    status = 'no_mapped';
    title = 'No mapped restrictions';
    detail = "PennFly found no mapped ground or airspace restriction here. That is not permission: get the landowner's OK and check TFRs before you fly.";
  } else {
    [status, title, detail] = ['unverified', 'Not confirmed', summaryDetail([ground.detail, airspace.detail])];
  }
  if (status === 'no_mapped') add("Get the landowner's permission", 'landowner');
  add('Check current TFRs', 'tfr', airspace.links.tfr);
  return { status, title, detail, next_actions };
}
