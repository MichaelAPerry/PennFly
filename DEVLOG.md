# DEVLOG

## 2026-12-03 Phase 1
- Route: Claude Code native (Opus), work Michael assigned directly. DeepSeek not used: repo is not in
  approved-repos. web-fetch agents read the Pa. Code, DCNR park and forest pages for rule verification.
- Verified endpoints live; found PGC MapServer empty, used PGC AGOL layer. Read DCNR forest UAS policy PDF:
  corrected the brief's "state forests default ban".
- Built ingest (320 SGL, 125 parks, 660 forest parcels, 67 counties; 124 geometries repaired) and core with 28
  node tests (unit + 14 real known points) and 5 pytest tests. All pass.

## 2026-12-03 NPS layer (branch feat/nps-layer)
- Route: DeepSeek (boxed, deepseek-v4.1-flash-free) wrote ingest + rules + unit tests from Claude's brief; the box
  has no network, so Claude ran the live ingest (19 units, 1,808 tracts) and added known points. Claude review:
  dropped stray .pytest_cache files, tightened tract count bounds to measured +/-30%, added a separate
  'nps.public_tract' rule (Independence Hall is city-owned but NPS-administered; DeepSeek's version called it a
  private-style inholding), and dropped the unit-wide inholding fallback when a tract matches. 42 node + 6 pytest pass.

## 2026-12-03 Phase 2 web map (branch feat/web-map, on top of feat/nps-layer)
- Route: Codex (`codex exec -s workspace-write`, scratch copy, ~40k + 18k tokens; weekly usage 11% at start).
  Built web/ (MapLibre 5.24, vendored; OpenFreeMap basemap; click/coordinates/geolocation checks; verdict panel
  with quotes and source links; disclaimer always on screen; provenance panel; service worker for offline land
  checks) and .github/workflows/pages.yml (ingest + all tests gate the Pages deploy).
- Claude review in a real browser (Playwright docker image, desktop + phone): found overlays half-missing and the
  basemap never loading (style-swap race). Sent a fix round to Codex (fetch style first, add overlays once). Then
  found the last bug myself: `filter: undefined` made MapLibre reject the game lands and county layers; fixed in
  app.js. Also made core's test script a glob (`node --test test/` fails on Node 22/24). 6 web + 42 core + 6 pytest pass.
- Known cost: the site loads ~17 MB of GeoJSON on first visit. Next optimization: simplified display tiles
  (PMTiles) with full-precision data only for the point check.

## 2026-12-03 Phase 3 FAA airspace (branch feat/airspace)
- Route: Codex (scratch copy with real FAA samples, ~64k tokens). Built FAA ingest (6 layers, PA bbox filter,
  clipping, point layer for stadiums, AIRAC stamp), core/src/airspace.js (NSUFR, part-time NSUFR, restricted SUA,
  controlled airspace + UASFM/LAANC, stadium 3 NM), web airspace box and FAA layers. 12 + 52 + 10 tests.
- Claude review: reverted Codex's change that hid FAA layers from the known-point tests; known points now match a
  place's rule anywhere in the list and also check airspace class and LAANC ceiling; added 10 real airspace points
  (PHL, MDT, UNV, Beaver Stadium, Letterkenny, Allenwood, R-5802B, PNC Park, Independence Mall). Fixed ingest 404
  (long query URLs: queries now POST), added 1 m outline simplification (dataset 35 MB -> 15 MB), swapped an
  unverified sua.faa.gov source for a verified FAA page, bumped workflow actions to Node 24 majors (setup-uv pinned
  v10.4.2: no floating major tag), raised fetch retries to 6. 13 pytest + 62 core + 10 web pass; browser-checked.
- Gray rectangle on the phone-size map in screenshots: a headless Chromium full-viewport screenshot artifact, not
  a page bug (the canvas pixels are correct and clipped screenshots are clean). Michael confirmed the map works on
  his phone (2026-12-03). For phone visual checks, use clipped screenshots.

## 2026-12-03 Municipal data: decided against
- Looked at PennDOT municipal boundaries (2,567) and DCNR local parks (6,461). 53 Pa.C.S. § 305 (Act 78 of 2018)
  bars municipalities from regulating drone ownership or operation unless a statute allows it, so local
  ordinances can't change a verdict. Michael: the layers "don't really add anything". Codex run stopped before
  any output; nothing merged. Not-checked list still tells users about private property and local permits.

## 2026-12-03 Phase 4 (branch feat/phase4)
- Route: Codex (scratch copy, offline, ~62k tokens). Built core/src/grid.js (uniform 0.05 deg spatial index,
  checked identical to brute force on 350 points), core/src/nearest.js (ring search, 100 m steps to 10 km: nearest
  "no restriction found" and nearest "not restricted" spots, shared caveat text), web nearest-spot button with
  dashed lines, Nominatim address search (submit only, 1 req/s, privacy note, not cached), shareable #lat,lon
  links, dependency-free stdio MCP server (mcp/: check_launch_point, nearest_alternative), weekly Monday rebuild.
- Claude review: rounded share-link and MCP coordinates to 6 decimals, painted "Searching…" before the synchronous
  search, moved the button under the headline (it was below the not-checked list on phones), better empty-search
  hint (Nominatim finds "Beaver Stadium" but not "Beaver Stadium, State College": it is in College Township).
  Census geocoder rejected: no CORS. 13 pytest + 68 core + 15 web + 1 MCP pass; browser-checked desktop and phone
  (share link, nearest 0.13-0.19 s at Letterkenny, check-this-spot, live address search); MCP smoke-tested over stdio.
- Not done: PMTiles/lighter first load (needs tippecanoe, not in Codex's sandbox).

## 2026-12-04 Baseline audit and step 1: verdict model (branch feat/verdict-model)
- Baseline (live site, Playwright; phone/tablet throttled to ~1.6 Mbps, 150 ms): download 3.2-3.7 MB (Pages
  gzips the 15 MB of GeoJSON); map and checks usable at 16-18 s on throttled phone sizes, 0.9 s desktop: the map
  waits for all data before drawing. Panels cover 45-47% of a phone screen before any check; phone landscape
  gets the desktop layout, the footer takes ~30% and the verdict is off-screen. axe WCAG A/AA: 0 violations at
  all sizes. Search is the 8th tab stop. Geolocation denial shows the raw browser error.
- Step 1 route: Codex (~92k tokens). core/src/verdict.js: result.ground (prohibited / permission_required /
  uncertain / unknown / conditions_apply / no_mapped_restriction / permitted reserved / outside_coverage),
  result.airspace.status (restricted / authorization_required / conditional / no_mapped_restriction / unknown),
  result.live (TFRs and weather not checked, data dates, stale flag), result.summary (title, detail, next actions).
  "Launch OK" is gone; verdict enum kept for compatibility. Missing land or FAA layers give unknown, never
  no_mapped (tested over 300 real points with each land layer removed).
- Claude review: a restricted boundary within 50 m now makes ground "uncertain" even on conditions land (a
  general state forest beside a Wild Area showed "Allowed with conditions"); near a permanent FAA restriction
  says "Near restricted airspace", not "Time-dependent"; the no-mapped summary line says "That is not
  permission"; added a real no-mapped point (Penns Valley farmland). 13 + 75 + 15 + 1 tests pass; browser-checked.

## 2026-12-04 Redesign step 2 (branch feat/redesign)
- Route: Codex. Added the PennFly keystone and tagline, moved search into the header, and put the
  verdict first with a three-state phone sheet and a side panel in short landscape layouts.
- Map startup and rules downloads run in parallel. Overlays are added together once downloads
  settle. A selected point gets a marker as soon as the map exists and waits for the verdict until
  all layer requests have settled. Offline precaching starts after the rules downloads.
- Kept the disclaimer in view and moved the grouped legend, source metadata and advanced
  coordinates form into the menu. Added the favicon to the build and service worker precache.
- Core, web and MCP tests and the static build passed. Chromium could not start in the offline
  sandbox because the system NSS/NSPR libraries are missing.
- Claude review + Playwright (5 viewports, ~1.6 Mbps throttle on phones/tablet): map visible in 6.8 s
  (was 16–18 s); a tap during loading shows "Checking… (rules data still loading)" and answers once all
  layers load; verdict and first action visible at half sheet (45% of a portrait phone); disclaimer
  visible in every sheet state; search is tab stop 2 (was 8); friendly denied-location text; axe 0
  violations; SGL 176 / Beaver Stadium / farmland / Rothrock answers unchanged on phone and desktop.
- Follow-ups: core gives "Get the landowner's permission" for state forest (conditions_apply), where DCNR
  policy already allows flying; the next-step list lost its heading on desktop.

## 2026-12-04 Step 3a (branch feat/usace-local-parks)

- Route: Codex. Added USACE project sites and fee-owned parcels, plus DCNR local park polygons. DCNR's
  layer has no owner or manager field. Corps parcels use the project code when no named site matches.
- Added district-specific Corps rules, local park owner guidance, default-visible overlays, provenance and
  missing-layer checks. Corps easements and Raystown Lake remain outside the mapped coverage.
- Fixed the conditions next action, restored the Next step heading and marked layer downloads high priority.
- Offline ingest tests, core, web and MCP tests, and the static build passed. The current dist predates the new
  layers. Live ingest and known-point updates are pending. Chromium is missing NSS/NSPR libraries here.
- Claude review: real ingest (usace_sites 53, usace_fee_parcels 3,403, local_parks 6,461; total data 5.0 MB gzip,
  was 3.0: local parks 1.2 MB; regional loading in step 5 is the fix). Corps place names: fee parcels read "Corps
  project land (AL4)", all-caps names title-cased, LRP summary leads with the reason. Beltzville State Park now
  "Permission needed": it is on Corps (Philadelphia District) land and 36 CFR 327.1(c),(e) keep Part 327 in force on
  outgranted land. New known points: Allegheny L&D 2 and 4, Crooked Creek and Mahoning Creek lakes (Don't launch),
  Tioga-Hammond (Permission needed), Schenley Park and Blue Spruce Park (local park). 15 + 90 + 20 + 1 tests pass;
  browser-checked phone and desktop, axe 0.

## 2026-12-04 Step 3b (branch feat/corps-structures)

- Route was Codex in the scratch copy. Added six-tile Overpass ingest with project matching
  and 30 m buffers for lock and dam ways. Baltimore District dam and weir ways use 152 m. Added PAD-US project
  land, the Blue Marsh Lake rule, project rule deduplication and a default-visible structures overlay with ODbL
  attribution in Sources.
- The offline ingest built 5 PAD-US features and 23 structure zones from the supplied samples and current
  Corps sites. Both reported Allegheny L&D 3 points returned “Don't launch here.” Pytest, core, web and MCP
  tests and the static build passed. Statewide ingest and updated known points are pending review.
- Claude review: Codex's 1.5 km proximity rule pulled in non-Corps dams (Cheswick ash pond, Robena slurry dams,
  Lake Lynn hydro, Palmer Dam). Now a dam must be within 100 m of Corps land (sites, PAD-US, fee parcels), a lock
  within 250 m, any non-Corps operator tag drops it, and Lake Lynn is excluded by id. A way's own name wins when it
  contains a nearby project's name (Point Marion Dam). Overpass failures fall back to the committed snapshot
  data/snapshots/osm_corps_structure_ways.json (ODbL), refreshed on each good fetch; manifest marks from_snapshot.
  Test fixtures moved into ingest/tests/fixtures. Real build: 39 zones; new known points on the L&D 3 lock chamber
  and dam, L&D 4 dam, Montgomery, Point Marion, Raystown Dam and land, Blue Marsh, F.E. Walter; Prompton SP now
  Permission needed. 21 + 102 + 20 + 1 tests pass; browser-checked, axe 0.

