// The published rules PennFly surfaces, each tied to its authoritative source.
// Wording paraphrases the source closely; the `quote` field is verbatim where one exists.
// Verified against the cited pages on 2026-12-03. Re-verify when a source changes.

export const VERDICT = Object.freeze({ OK: 'ok', CHECK: 'check', RESTRICTED: 'restricted' });
export const VERDICT_RANK = { ok: 0, check: 1, restricted: 2 };
export const VERDICT_LABEL = { ok: 'No mapped restrictions', check: 'Check carefully', restricted: 'Restricted' };

export const GROUND_STATUS = Object.freeze({
  PROHIBITED: 'prohibited',
  PERMISSION_REQUIRED: 'permission_required',
  UNCERTAIN: 'uncertain',
  UNKNOWN: 'unknown',
  CONDITIONS_APPLY: 'conditions_apply',
  NO_MAPPED_RESTRICTION: 'no_mapped_restriction',
  PERMITTED: 'permitted',
  OUTSIDE_COVERAGE: 'outside_coverage',
});

export const SOURCES = {
  pgc_135_41: {
    agency: 'Pennsylvania Game Commission',
    title: '58 Pa. Code § 135.41(c)(23), State game lands',
    url: 'https://www.pacodeandbulletin.gov/Display/pacode?file=/secure/pacode/data/058/chapter135/s135.41.html',
    verified: '2026-12-03',
  },
  dcnr_parks_uas: {
    agency: 'PA DCNR, Bureau of State Parks',
    title: 'Unmanned Aerial Systems (UAS) and Drones Use',
    url: 'https://www.pa.gov/agencies/dcnr/recreation/where-to-go/state-parks/rules-and-regulations/unmanned-aerial-systems-and-drones',
    verified: '2026-12-03',
  },
  dcnr_forest_uas: {
    agency: 'PA DCNR, Bureau of Forestry',
    title: 'Operations of Unmanned Aircraft Systems (UAS) on State Forest lands',
    url: 'https://elibrary.dcnr.pa.gov/GetDocument?docId=3411385&DocName=Drone%20Policy.pdf',
    verified: '2026-12-03',
  },
  nps_uas: {
    agency: 'National Park Service',
    title: 'Unmanned Aircraft in the National Parks (Policy Memorandum 14-05, 36 CFR 1.5)',
    url: 'https://www.nps.gov/articles/unmanned-aircraft-in-the-national-parks.htm',
    verified: '2026-12-03',
  },
  usace_cfr: {
    agency: 'U.S. Army Corps of Engineers',
    title: '36 CFR 327.4 Aircraft',
    url: 'https://www.ecfr.gov/current/title-36/chapter-III/part-327/section-327.4',
    verified: '2026-12-04',
  },
  usace_lrp: {
    agency: 'USACE Pittsburgh District',
    title: 'UAS Information and Third-Party Flight Request (form dated March 2025)',
    url: 'https://geospatial-lrp.usace.army.mil/uas.html',
    verified: '2026-12-04',
  },
  usace_nab: {
    agency: 'USACE Baltimore District',
    title: 'Policy for Operations of Unmanned Aircraft Systems (UAS) at Corps Operations Division Project Lands, 21 March 2022',
    url: 'https://www.nab.usace.army.mil/Portals/63/NAB%20Policy%20for%20Operation%20of%20Unmanned%20Aircraft%20Systems-%20March%2021%202022.pdf',
    verified: '2026-12-04',
  },
  usace_blue_marsh: {
    agency: 'USACE Blue Marsh Lake',
    title: 'Blue Marsh Lake project page post, 6 June 2019',
    url: 'https://www.facebook.com/bluemarshlake/posts/attention-park-visitors-just-a-reminder-that-blue-marsh-lake-is-a-no-drone-zone/10161926339425494/',
    verified: '2026-12-04',
  },
  local_parks: {
    agency: 'DCNR',
    title: 'Local Parks (Bureau of Recreation and Conservation)',
    url: 'https://www.gis.dcnr.pa.gov/agsprod/rest/services/BRC/LocalParks/MapServer/1',
    verified: '2026-12-04',
  },
  faa_nsufr: {
    agency: 'FAA',
    title: 'Critical Infrastructure and Public Venues (National Security UAS Flight Restrictions)',
    url: 'https://www.faa.gov/uas/critical_infrastructure',
    verified: '2026-12-03',
  },
  faa_laanc: {
    agency: 'FAA',
    title: 'LAANC',
    url: 'https://www.faa.gov/uas/getting_started/laanc',
    verified: '2026-12-03',
  },
  faa_sua: {
    agency: 'FAA',
    title: 'Airspace Restrictions (Restricted or Special Use Airspace)',
    url: 'https://www.faa.gov/uas/getting_started/where_can_i_fly/airspace_restrictions',
    verified: '2026-12-03',
  },
  faa_stadium: {
    agency: 'FAA',
    title: 'Airspace Restrictions (Stadiums and Sporting Events)',
    url: 'https://www.faa.gov/uas/getting_started/where_can_i_fly/airspace_restrictions',
    verified: '2026-12-03',
  },
  faa_b4ufly: {
    agency: 'FAA',
    title: 'B4UFLY and LAANC',
    url: 'https://www.faa.gov/uas/getting_started/b4ufly',
    verified: '2026-12-03',
  },
};

/** The six parks DCNR lists as having a designated UAS flying site (names as in the DCNR boundary layer). */
export const DRONE_SITE_PARKS = Object.freeze([
  'Beltzville State Park',
  'Benjamin Rush State Park',
  'Hillman State Park',
  'Lackawanna State Park',
  'Prompton State Park',
  'Tuscarora State Park',
]);

const sgl = (p) => ({
  id: 'pgc.state_game_lands',
  ground_status: GROUND_STATUS.PROHIBITED,
  verdict: VERDICT.RESTRICTED,
  layer: 'game_lands',
  place: `State Game Lands #${p.sgl}`,
  summary:
    `Inside State Game Lands #${p.sgl}. The Game Commission prohibits operating, controlling, retrieving or ` +
    'launching an unmanned aerial vehicle of any size on or from State game lands, unless the Director has given written permission.',
  quote:
    'Operate, control, retrieve or launch an unmanned aerial vehicle of any size, design or specification on or from lands or waters designated as State game lands.',
  alternative: 'Do not launch here. Move off game lands, onto land where you have the owner\'s permission.',
  source: SOURCES.pgc_135_41,
});

const park = (p) => {
  const name = p.PARK_NAME || 'a state park';
  if (DRONE_SITE_PARKS.includes(p.PARK_NAME)) {
    return {
      id: 'dcnr.state_park.flying_site_park',
      ground_status: GROUND_STATUS.CONDITIONS_APPLY,
      verdict: VERDICT.CHECK,
      layer: 'state_parks',
      place: name,
      summary:
        `Inside ${name}, one of six state parks with a designated drone flying site. Only that flying site is open to ` +
        'drones; the rest of the park is not. Contact the park office before you fly.',
      quote: 'Only the designated flying site within each park is open to UAS use.',
      alternative: `Launch only from ${name}'s designated flying site, after checking with the park office.`,
      link: p.WEBLINK || null,
      source: SOURCES.dcnr_parks_uas,
    };
  }
  return {
    id: 'dcnr.state_park',
    ground_status: GROUND_STATUS.PROHIBITED,
    verdict: VERDICT.RESTRICTED,
    layer: 'state_parks',
    place: name,
    summary:
      `Inside ${name}. DCNR restricts drone use at every state park location except the designated flying sites in six parks ` +
      `(${DRONE_SITE_PARKS.map((n) => n.replace(' State Park', '')).join(', ')}).`,
    quote: 'The use of drones or other UAS is restricted at all other Bureau of State Park locations.',
    alternative: 'Do not launch here. Use one of the six designated state park flying sites, or land where you have the owner\'s permission.',
    link: p.WEBLINK || null,
    source: SOURCES.dcnr_parks_uas,
  };
};

const forest = (p) => {
  const sf = p.SF_Name ? `${p.SF_Name} State Forest` : 'State Forest land';
  const wna = p.WnaType || 'None';
  if (wna === 'Wild Area' || wna === 'Natural Area') {
    const area = p.WnaName && p.WnaName !== 'NA' ? p.WnaName : `a designated ${wna}`;
    return {
      id: 'dcnr.state_forest.wild_natural_area',
      ground_status: GROUND_STATUS.PROHIBITED,
      verdict: VERDICT.RESTRICTED,
      layer: 'state_forests',
      place: `${area} (${sf})`,
      summary:
        `Inside ${area} in ${sf}. DCNR treats drones as motorized equipment and mechanical transport, which cannot take off ` +
        'from, land in, or be operated from designated Natural and Wild Areas. DCNR also asks pilots not to fly over them.',
      quote:
        'they cannot take off from, land in, or be operated from designated Natural and Wild Areas, or areas otherwise posted as closed.',
      alternative: `Do not launch here. Move outside the ${wna} boundary onto general ${sf} land, and contact the forest district office.`,
      source: SOURCES.dcnr_forest_uas,
    };
  }
  const proposed = wna.includes('Proposed') ? ` This parcel is a proposed ${wna.replace(' (Proposed)', '')}; treat it as closed until the district office says otherwise.` : '';
  return {
    id: 'dcnr.state_forest',
    ground_status: GROUND_STATUS.CONDITIONS_APPLY,
    verdict: VERDICT.CHECK,
    layer: 'state_forests',
    place: `${sf}${p.DistrictName ? `, ${p.DistrictName} district` : ''}`,
    summary:
      `On ${sf} land. DCNR guidelines allow recreational drone flying on general state forest land, but not in areas posted ` +
      'as closed or near campgrounds, trailheads and visitor centers, and they recommend checking with the forest district ' +
      'office first. Commercial flights need a written Commercial Activities Agreement from DCNR.' + proposed,
    quote:
      'It is recommended that individuals wishing to fly their UAS for recreational purposes contact the forest district office to verify whether any local restrictions are in place before flying their UAS.',
    alternative: null,
    source: SOURCES.dcnr_forest_uas,
  };
};

const npsUnitName = (p, index) => {
  const code = p.UNIT_CODE || p.ALPHA;
  return p.UNIT_NAME || index?.nps?.unitNames?.[code] || code || 'a National Park Service unit';
};

const npsRestricted = (name, layer, note = '') => ({
  id: 'nps.federal_land',
  ground_status: GROUND_STATUS.PROHIBITED,
  verdict: VERDICT.RESTRICTED,
  layer,
  place: name,
  summary:
    `Inside ${name}. The National Park Service prohibits launching, landing or operating unmanned aircraft on lands and waters ` +
    'it administers (NPS Policy Memorandum 14-05, under 36 CFR 1.5), unless the superintendent approves in writing.' + note,
  quote:
    'This action applies to the launching, landing, and operation of uncrewed aircraft on lands and waters administered by the NPS.',
  alternative: 'Do not launch here. Move outside the park onto land where you have the owner\'s permission.',
  source: SOURCES.nps_uas,
});

const npsInholding = (name, layer) => ({
  id: 'nps.inholding',
  ground_status: GROUND_STATUS.PERMISSION_REQUIRED,
  verdict: VERDICT.CHECK,
  layer,
  place: name,
  summary:
    `Inside the ${name} boundary, but this parcel may not be NPS-owned. NPS bans drones on land and water it administers; ` +
    'private land needs the owner\'s permission. Contact the park.',
  quote: null,
  alternative: null,
  source: SOURCES.nps_uas,
});

const npsBoundary = (p, index) => {
  const name = npsUnitName(p, index);
  const code = p.UNIT_CODE || p.ALPHA;
  if (index?.nps?.unitsWithTracts?.has(code)) return npsInholding(name, 'nps_boundaries');
  return npsRestricted(
    name,
    'nps_boundaries',
    ' The park does not publish ownership data for this unit, so PennFly treats the whole unit as NPS land.',
  );
};

const npsTract = (p, index) => {
  const name = npsUnitName(p, index);
  const status = p.STATUS ?? p.Status ?? p.status;
  const interest = p.Interest ?? p.INTEREST ?? p.interest;
  const fee = status === 'Federal' && interest === 'Federal Land (Fee)';
  if (fee) return npsRestricted(name, 'nps_tracts');
  if (status === 'Public') return npsPublicTract(name);
  return npsInholding(name, 'nps_tracts');
};

// State- or city-owned land inside a park. Some of it is administered by NPS (Independence Hall is city-owned),
// where the NPS ban applies; some is ordinary state land the park boundary crosses (much of the Appalachian Trail).
const npsPublicTract = (name) => ({
  id: 'nps.public_tract',
  ground_status: GROUND_STATUS.PERMISSION_REQUIRED,
  verdict: VERDICT.CHECK,
  layer: 'nps_tracts',
  place: name,
  summary:
    `Inside ${name}, on land owned by a state or local government. Some parcels like this are administered by the ` +
    'National Park Service, and the NPS drone ban applies there. Do not launch unless the park confirms this parcel is not NPS-administered.',
  quote:
    'This action applies to the launching, landing, and operation of uncrewed aircraft on lands and waters administered by the NPS.',
  alternative: 'Ask the park before launching, or move outside the park boundary.',
  source: SOURCES.nps_uas,
});

// The service mixes "TIOGA-HAMMOND LAKES" with "Crooked Creek Lake"; show all-caps names in title case.
const titleCase = (name) => name && name === name.toUpperCase()
  ? name.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()) : name;

const corpsQuote = 'The operation of aircraft on project lands at locations other than those designated by the District Commander is prohibited.';
const nabQuote = 'UAS are prohibited from flying over any USACE projects, except over lands designated by the District Commander, or Operations Project Manager.';
const corpsContact = 'Ask the Corps project office';
const corps = (p, layer) => {
  const projectCode = p.project_code || p.PROPERTYIDCODE?.split('-')[0];
  // Fee parcels carry only a lot letter or a project code (e.g. "AL4"), so name them generically.
  const place = layer === 'usace_fee_parcels'
    ? `Corps project land${projectCode ? ` (${projectCode})` : ''}`
    : titleCase(p.name || p.FEATURENAME || p.Unit_Nm) || 'Corps project land';
  const common = { layer, place, quote: corpsQuote, source: SOURCES.usace_cfr, alternative: null };
  if (layer !== 'usace_fee_parcels' && /\bblue marsh\b/i.test(place)) return {
    ...common,
    id: 'usace.blue_marsh',
    place: 'Blue Marsh Lake',
    ground_status: GROUND_STATUS.PROHIBITED,
    verdict: VERDICT.RESTRICTED,
    summary: "Blue Marsh Lake (Army Corps of Engineers, Philadelphia District): the project posts the lake as a no-drone zone. Don't launch here.",
    quote: 'Just a reminder that Blue Marsh Lake is a NO DRONE ZONE. Drone use is prohibited on park property',
    source: SOURCES.usace_blue_marsh,
    sources: [SOURCES.usace_blue_marsh, SOURCES.usace_cfr],
  };
  if (p.ORG_CODE === 'LRP') return {
    ...common,
    id: 'usace.lrp',
    ground_status: GROUND_STATUS.PROHIBITED,
    verdict: VERDICT.RESTRICTED,
    summary: `${place} is U.S. Army Corps of Engineers property (Pittsburgh District), where federal rules prohibit flying drones except where the District designates. The Pittsburgh District accepts flight requests only from commercial operators (FAA Part 107 pilots flying a drone on the Defense Department's Blue UAS list). Don't launch here.`,
    sources: [SOURCES.usace_cfr, SOURCES.usace_lrp],
  };
  const permission = {
    ...common,
    ground_status: GROUND_STATUS.PERMISSION_REQUIRED,
    verdict: VERDICT.CHECK,
    next_action: { label: corpsContact, kind: 'contact', url: SOURCES.usace_cfr.url },
  };
  if (p.ORG_CODE === 'NAB') return {
    ...permission,
    id: 'usace.nab',
    summary: `${place}: U.S. Army Corps of Engineers project (Baltimore District). Drones are prohibited here except in areas the project's Operations Project Manager designates, and never within 500 feet of dams, powerhouses, offices or visitor centers without approval. Ask the project office before you fly.`,
    quote: nabQuote,
    source: SOURCES.usace_nab,
    sources: [SOURCES.usace_nab, SOURCES.usace_cfr],
    next_action: { label: corpsContact, kind: 'contact', url: SOURCES.usace_nab.url },
  };
  return {
    ...permission,
    id: 'usace.other',
    summary: `${place}: U.S. Army Corps of Engineers project. Federal rules prohibit operating drones on Corps project land except where the District designates. PennFly has not verified this district's drone policy: ask the project office before you fly.`,
  };
};

const corpsStructure = p => {
  const place = titleCase(p.name) || 'Corps structure';
  const nab = p.ORG_CODE === 'NAB';
  const source = nab ? SOURCES.usace_nab : SOURCES.usace_cfr;
  const sources = nab ? [source, SOURCES.usace_cfr] : [source];
  if (p.ORG_CODE === 'LRP') sources.push(SOURCES.usace_lrp);
  return {
    id: 'usace.structure',
    layer: 'usace_structures',
    place,
    ground_status: GROUND_STATUS.PROHIBITED,
    verdict: VERDICT.RESTRICTED,
    summary: `${place} is an Army Corps of Engineers ${p.kind || 'dam'}, where the Corps prohibits drone operation except where it designates. Don't launch here or from the water and land right around it, and don't fly over the lock or dam.` +
      (nab ? ' The Baltimore District bars drones within 500 feet of its dams without approval.' : ''),
    quote: nab ? nabQuote : corpsQuote,
    alternative: 'Structure outline from OpenStreetMap, buffered; not survey-grade.',
    source,
    sources,
  };
};

const localPark = (p) => {
  const place = p.PARK_NAME || 'Local park';
  const location = [p.PARK_TYPE, p.PREMISE_MUNICIPALITY].filter(Boolean).join(', ');
  const link = /^https?:\/\/\S+$/i.test(p.URL?.trim()) ? p.URL.trim() : null;
  return {
    id: 'local.park',
    layer: 'local_parks',
    ground_status: GROUND_STATUS.PERMISSION_REQUIRED,
    verdict: VERDICT.CHECK,
    place,
    summary: `${place}${location ? ` (${location})` : ''}: a local park listed by DCNR. The park's owner decides whether drones may launch on its property. Ask the park owner before you fly.`,
    quote: null,
    alternative: null,
    link,
    source: SOURCES.local_parks,
    next_action: { label: 'Ask the park owner before you fly', kind: 'contact', url: link },
  };
};

/** Turn one matched feature into the rule it triggers. */
export const RULE_FOR_LAYER = {
  usace_structures: corpsStructure,
  game_lands: sgl,
  state_parks: park,
  state_forests: forest,
  nps_boundaries: npsBoundary,
  nps_tracts: npsTract,
  usace_sites: p => corps(p, 'usace_sites'),
  usace_padus: p => corps(p, 'usace_padus'),
  usace_fee_parcels: p => corps(p, 'usace_fee_parcels'),
  local_parks: localPark,
};

/** Shown when no mapped land rule applies. */
export const NO_STATE_RULE = {
  id: 'none.state_land',
  ground_status: GROUND_STATUS.NO_MAPPED_RESTRICTION,
  verdict: VERDICT.OK,
  layer: null,
  place: null,
  summary:
    "PennFly found no mapped land rule here. That is not permission: this may be private land or land PennFly has no data for. You need the landowner's permission.",
  quote: null,
  alternative: null,
  source: null,
};

export const DISCLAIMER =
  'Not legal advice. Verify before you fly. PennFly shows published rules from the agencies cited; boundaries are not ' +
  'survey-grade, rules change, and posted signs and officers on site take precedence. For airspace authorization use ' +
  'the FAA\'s official channels (B4UFLY, an approved LAANC provider, or FAA DroneZone).';

/** Things PennFly does not check. Always returned so no caller can show a verdict without them. */
export const NOT_CHECKED = [
  'Temporary Flight Restrictions (TFRs): check tfr.faa.gov or B4UFLY before every flight',
  'Other federal land (for example military installations), parks missing from DCNR data, and local ordinances.',
  'Private property: you need the landowner\'s permission to launch.',
];

export const ALTERNATIVE_SITE_CAUTION = "It may be private property, water, a road or otherwise unsuitable: you still need the landowner's permission and a safe launch site.";
export const ALTERNATIVE_CAVEAT = `PennFly found no mapped ground or airspace restriction at this spot. ${ALTERNATIVE_SITE_CAUTION}`;
