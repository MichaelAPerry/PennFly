# PennFly handoff

## NOW (2026-12-03)
- Phase 1 done: ingest (ingest/), point-query core + tests (core/), source registry (data/sources.json), README.
  `cd ingest && uv run python -m pennfly_ingest.build`, then `cd core && npm test` (28 pass; 5 pytest in ingest).
- Next: Phase 2 web map in web/ (MapLibre, static, loads data/dist, click-to-check panel, disclaimer, provenance
  from manifest.json). Decide how data/dist gets to GitHub Pages (CI runs the ingest, or commit a simplified build).
- Public on GitHub: https://github.com/MichaelAPerry/PennFly (main = Phase 1, 850aec9). Commits use the GitHub
  noreply email (repo-local git config). Forgejo: push-to-create refused; waiting on Michael to create
  michael/PennFly, then `git push forgejo main` (remote already added).
- Michael 2026-12-03: public repo, so DeepSeek and Codex do the lion's share of the work. NPS layer comes BEFORE
  Phase 3 airspace. DeepSeek brief ready (Claude's scratchpad, brief-nps.md); waiting on Michael to add the repo to
  approved-repos.

## Decisions
- Core is dependency-free JS (runs in browser and Node); ingest is Python (shapely/pyproj/requests via uv).
- Plain GeoJSON in data/dist for now (~14 MB). PMTiles/FlatGeobuf when the web map needs it.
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
- Work after main goes on feature branches; Michael merges.
