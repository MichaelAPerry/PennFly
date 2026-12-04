# PennFly handoff

## NOW (2026-12-04)
- Live: https://michaelaperry.github.io/PennFly/ (GitHub Pages via Actions, rebuilt on push and every Monday).
  Done: land rules (PGC, DCNR, NPS), FAA airspace + LAANC, nearest alternative, address search, share links,
  MCP server (mcp/). Tests: ingest pytest, core, web, mcp (`npm test` in each).
- Repos: GitHub MichaelAPerry/PennFly (remote `origin`; DeepSeek box keys off it) and Forgejo
  obsidian-order/PennFly (remote `forgejo`). Commits use the GitHub noreply email (repo-local config).
  Feature branches + PRs; Claude merges after review (Michael, 2026-12-03), then pushes main to Forgejo.
- Workers (Michael, 2026-12-03): public repo, Codex and DeepSeek do most implementation; Claude leads, reviews,
  does legal/data research and browser checks. Codex usage: read rate_limits in ~/.codex/sessions logs.
- Direction (Michael, 2026-12-04, from Codex's redesign brief, discussed): help people find somewhere to fly.
  Order agreed:
  0. Baseline browser audit (screenshots, download size, time to usable).
  1. Verdict model: separate ground permission / airspace / live conditions; "nothing mapped" is never
     "permitted"; replace "Launch OK".
  2. Redesign: three-state bottom sheet, search in header, legend, identity (keystone), outdoor contrast.
  3. Data: USACE lands/waters, PFBC properties + launches, DCNR local parks (as ownership info), the six DCNR
     drone sites as verified sites. Claude verifies law/endpoints first.
  4. "Find somewhere to fly" on real destinations, agency registry, copyable permission-request template.
  5. Installable PWA, regional offline downloads, preflight checklist, saved locations (local, exportable).
  Deferred until after 4: cached offline basemaps, flight-area polygons, a separate waterway mode.
- Municipal (Michael, 2026-12-04, reverses 2026-12-03): add DCNR local parks as ownership info; § 305 stays as
  context, never claim an ordinance is enforceable or void. Municipal boundaries stay out.
- Tagline: "Find somewhere to fly" (Michael, 2026-12-04: "the one you all landed on"; Claude, Codex and DeepSeek
  each put a variant of it first). Not "Know before you launch" (too close to the FAA's "Know Before You Fly").
- Test places (western PA, verify each before encoding): Blue Spruce Park, Yellow Creek SP, Hemlock Lake, Two Lick
  Reservoir, Keystone Lake, Rosston and Templeton boat launches, Cowanshannock Creek access, Armstrong Trail,
  Mahoning Creek Lake + outflow, Crooked Creek Lake + outflow, Raystown Lake, Marsh Run (Indiana Borough).
- Step 3a done (PR, 2026-12-04): Corps land (REMIS cwldm Site + fee parcels; LRP = Don't launch, NAB = ask the
  project office, others = ask, policy unverified) and DCNR local parks (ask the park owner). Raystown Lake is NOT
  in the Corps service: get it from PAD-US next. Corps land leased to state parks: Part 327 still applies
  (327.1(c),(e)), so Beltzville SP = Permission needed. Data is now 5.0 MB gzip (step 5 regional loading).
  Next in step 3: Raystown via PAD-US, PFBC properties/launches, the six DCNR flying sites, the 13 test places,
  Philadelphia District policy.
- Step 3b implementation (Codex, offline): adds Corps lock and dam zones and PAD-US land for Raystown,
  Beltzville, Blue Marsh, Francis E. Walter and Prompton. Structures outrank overlapping rules for the same
  project. Blue Marsh land is prohibited under its posted policy. The western PA sample produced 23 structure
  zones with the current sites, and both reported Allegheny L&D 3 points return “Don't launch here.”
  Statewide ingest and the known-point updates are pending review. PFBC properties and launches and the six
  DCNR flying sites are still pending.
- Research 2026-12-04 (Claude) for the rest of step 3:
  - PFBC: access areas are points in PA DEP eMapPA (https://gis.dep.pa.gov/depgisprd/rest/services/emappa/eMapPA_External/MapServer/126,
    fields ACC_NAME, OWNER, OWNERSHIP, WATERBODY, RAMP, PARKING...). 58 Pa. Code Ch. 53 (Commission Property,
    read 2026-12-04) has no aircraft/drone provision. So PFBC access areas = ownership info + "follow posted rules",
    never "allowed". Good "find somewhere to fly" candidates (step 4), especially for kayakers.
  - DCNR six flying-site parks confirmed on pa.gov (read 2026-12-04): Beltzville, Benjamin Rush, Hillman,
    Lackawanna, Prompton, Tuscarora. "Only the designated flying site within each park is open to UAS use";
    operators "need to contact the park office". No site locations published. Benjamin Rush: "A large area devoted
    to flying radio controlled model airplanes". Park offices: Beltzville 610-377-0045 beltzvillesp@pa.gov;
    Benjamin Rush 215-639-4538 neshaminysp@pa.gov; Lackawanna 570-945-3239; Tuscarora 570-467-2404
    tuscarorasp@pa.gov. Try OSM sport=model_aerodrome inside each park (Overpass was 502ing).
  - Beltzville and Prompton parks sit on Corps (Philadelphia District) land; Blue Marsh project posts
    "NO DRONE ZONE" (Facebook 2019). Raystown Facebook (2021) cites 36 CFR 327.4.
  - Corps structures: REMIS polygons mostly miss lock chambers and dams in the river (Michael spotted L&D 3).
    Fix in step 3b with OSM dam/lock lines buffered. Overpass is flaky: keep a committed snapshot fallback.
- USACE (Michael, 2026-12-04: Allegheny locks missing). Verified so far: 36 CFR 327.4(b) "The operation of aircraft on
  project lands at locations other than those designated by the District Commander is prohibited" (LII, 65 FR 6899);
  Corps Lakes Gateway (corpslakes.erdc.dren.mil/employees/uas/uas.cfm, read 2026-12-04): "The operation of aircraft,
  including UAS, at USACE project locations other than those designed by the District Commander is prohibited. This
  includes the UAS operation for hobby, recreational, and/or commercial purposes." Pittsburgh District (Facebook
  2021-12-22): can't fly "over our locks, dams or reservoirs unless you adhere to specific policy guidance";
  approval via geospatial-lrp.usace.army.mil/uas.html (DoD cert chain; Michael sent the page and both forms
  2026-12-04). Page: "If you would like to operate an Unmanned Aircraft System (UAS; i.e. drone) on any of the USACE
  properties within the Pittsburgh District, you will need to fill out the following forms" and email them; only two
  forms: Contractor (ENG 3062) and Third-Party (form date MAR2025). Third-Party form: for "an entity not associated
  with USACE and not a USACE Contractor ... requesting to operate aircraft on USACE government property for commercial
  purposes", to Geospatial.LRP@usace.army.mil; needs Part 107, a drone on the DIU Blue UAS list (no DJI), APL 95-1-1
  compliance, indemnity. No recreational path. So Pittsburgh District Corps property = "Don't launch" for hobbyists;
  mention the commercial route only as info.
- USACE Baltimore District (NAB policy letter, CENAB-OPF, 21 Mar 2022, sent by Michael 2026-12-04): 6.a "Operation
  Project Managers at Jennings Randolph, Raystown, Susquehanna River and Tioga-Hammond and Cowanesque Lakes are
  delegated the authority to determine the specific locations and/or specific conditions on or above their USACE water
  resources development project where the public can safely operate UAS" (daytime; night = District Commander).
  6.b "UAS are prohibited from flying over any USACE projects, except over lands designated by the District Commander,
  or Operations Project Manager." 6.c "UAS shall not be operated within 500 feet of operational areas" (dams,
  hydropower plants, admin/maintenance buildings, visitor centers, support facilities) unless approved; also 500 ft
  of dams/sensitive security locations. 6.f applies to recreational/hobby and commercial. POC Flood Risk Management
  Branch 410-962-4370. 5.a: HQ counsel agrees UAS are covered by 36 CFR 327.4. So NAB Corps land = permission needed
  from the project office (named projects) and 500 ft around operational structures = don't launch. Check whether
  Raystown etc. publish designated areas. Philadelphia District (Blue Marsh, Beltzville, F.E. Walter, Prompton,
  Jadwin) still unresearched. Not an FAA
  zone: locks are absent from the FAA NSUFR layer. Wording: Corps rule on project land/water, get Corps approval;
  never call it an FAA ban. Step 3 first item: locks/dams + Corps lakes footprints (find a geometry source).
- Open: stadium TFR wording not confirmed against faa.gov (page loads by script).

## Decisions
- Core is dependency-free JS (runs in browser and Node); ingest is Python (shapely/pyproj/requests via uv).
- Plain GeoJSON in data/dist (~15 MB). Lighter load: PMTiles for drawing, regional query data for checks (step 5).
- State forests are NOT a default ban (brief was wrong): DCNR policy allows recreational flying; Wild/Natural
  Areas restricted; general forest = "check carefully". Proposed WNAs = check.
- The six flying-site parks are "check carefully" park-wide until site geometry is curated (DCNR publishes none).
- Points within 50 m of a restricted boundary are never "Launch OK".
- Game lands from PGC's AGOL layer (PGC's MapServer 18 returns 0 features; PASDA 86 is 2023).
- License MIT (Michael's standing practice).

- NPS rule: federal fee tract = restricted; other parcels inside a unit that has tract data = check (inholding);
  a unit with no tract data (DEWA) = restricted whole-unit. Source: nps.gov "Unmanned Aircraft in the National
  Parks" (PM 14-05 "still in force", page updated 2025-05-22). The PM PDF itself 404s; eCFR blocked automated fetch.
- The DeepSeek box has no network: it writes code + unit tests; Claude runs ingest and known-point checks.
- Work goes on feature branches; Claude merges PennFly PRs after review.
- NPS public (state/city-owned) tracts = check, with "don't launch unless the park confirms" wording. Phase 3's
  national-security layer will make Independence Mall restricted.
