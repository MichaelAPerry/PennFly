# PennFly handoff

## NOW (2026-12-03)
- Phase 1 done: ingest (ingest/), point-query core + tests (core/), source registry (data/sources.json), README.
  `cd ingest && uv run python -m pennfly_ingest.build`, then `cd core && npm test` (28 pass; 5 pytest in ingest).
- Next: Phase 2 web map in web/ (MapLibre, static, loads data/dist, click-to-check panel, disclaimer, provenance
  from manifest.json). Decide how data/dist gets to GitHub Pages (CI runs the ingest, or commit a simplified build).
- Repo is local only: git init'd, no remote yet. Not on Forgejo, not in ~/.config/agents/approved-repos (so no
  DeepSeek route until Michael adds it).

## Decisions
- Core is dependency-free JS (runs in browser and Node); ingest is Python (shapely/pyproj/requests via uv).
- Plain GeoJSON in data/dist for now (~14 MB). PMTiles/FlatGeobuf when the web map needs it.
- State forests are NOT a default ban (brief was wrong): DCNR policy allows recreational flying; Wild/Natural
  Areas restricted; general forest = "check carefully". Proposed WNAs = check.
- The six flying-site parks are "check carefully" park-wide until site geometry is curated (DCNR publishes none).
- Points within 50 m of a restricted boundary are never "Launch OK".
- Game lands from PGC's AGOL layer (PGC's MapServer 18 returns 0 features; PASDA 86 is 2023).
- License MIT (Michael's standing practice).

## Open questions for Michael
- Push to Forgejo as michael/PennFly? Add to approved-repos for DeepSeek?
- Add NPS units (federal) as a layer before or after Phase 3 airspace?
