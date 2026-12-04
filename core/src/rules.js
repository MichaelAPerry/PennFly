// The published rules PennFly surfaces, each tied to its authoritative source.
// Wording paraphrases the source closely; the `quote` field is verbatim where one exists.
// Verified against the cited pages on 2026-12-03. Re-verify when a source changes.

export const VERDICT = Object.freeze({ OK: 'ok', CHECK: 'check', RESTRICTED: 'restricted' });
export const VERDICT_RANK = { ok: 0, check: 1, restricted: 2 };
export const VERDICT_LABEL = { ok: 'Launch OK', check: 'Check carefully', restricted: 'Restricted' };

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

/** Turn one matched feature into the rule it triggers. */
export const RULE_FOR_LAYER = {
  game_lands: sgl,
  state_parks: park,
  state_forests: forest,
};

/** Shown when no state-land rule applies. */
export const NO_STATE_RULE = {
  id: 'none.state_land',
  verdict: VERDICT.OK,
  layer: null,
  place: null,
  summary:
    'No Pennsylvania state game land, state park or state forest launch rule applies at this spot. You still need the ' +
    'landowner\'s permission, must follow any local ordinance, and must follow FAA airspace rules.',
  quote: null,
  alternative: null,
  source: null,
};

export const DISCLAIMER =
  'Not legal advice. Verify before you fly. PennFly shows published rules from the agencies cited; boundaries are not ' +
  'survey-grade, rules change, and posted signs and officers on site take precedence. For airspace authorization use ' +
  'the FAA\'s official channels (B4UFLY, an approved LAANC provider, or FAA DroneZone).';

/** Things Phase 1 does not check. Always returned so no caller can show a verdict without them. */
export const NOT_CHECKED = [
  'FAA airspace class, UAS Facility Map ceilings and LAANC (planned: Phase 3). Check B4UFLY before every flight.',
  'Temporary Flight Restrictions (TFRs) and National Security UAS Flight Restrictions. Check tfr.faa.gov and B4UFLY.',
  'Federal land (for example National Park Service units, which generally prohibit launching, landing or operating drones under 36 CFR 1.5 closures), county and municipal parks, and local ordinances.',
  'Private property: you need the landowner\'s permission to launch.',
];
