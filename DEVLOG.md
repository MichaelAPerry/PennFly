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
