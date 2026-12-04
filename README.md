# PennFly

**Can I legally launch a drone from this exact spot in Pennsylvania, and if not, why?**

> **Not legal advice. Verify before you fly.** PennFly shows rules the agencies have published, with a link to
> each one. The boundaries are not survey-grade, rules change, and posted signs and officers on site take
> precedence. PennFly never grants or simulates airspace authorization; use the FAA's channels for that
> ([B4UFLY](https://www.faa.gov/uas/getting_started/b4ufly), an approved LAANC provider, or
> [FAA DroneZone](https://faadronezone-access.faa.gov/)).

Airspace apps are good at airspace. In Pennsylvania the rule that catches most people is about the ground you
take off from: State Game Lands ban drones outright, most state parks do too, and parts of the state forests are
closed to them. PennFly checks a point against those land boundaries and published FAA airspace data, then shows ground rules, airspace, live-condition checks and a summary with the applicable sources.

I wrote the spec and made the calls; Claude Code did most of the build.

## Status

| Phase | What | State |
|---|---|---|
| 1 | Ingest game lands, parks, forests, NPS units and tracts, counties; point-query core with tests | **Done** |
| 2 | Web map, click-to-check, disclaimers, sources in the UI | **Done** |
| 3 | FAA airspace, UAS Facility Map ceilings, national-security restrictions, LAANC links | **Done** |
| 4 | Nearest alternatives with distances, directions and launch-site caveats | **Done** |
| 4 | Address search and shareable point links | **Done** |
| 4 | MCP server for point checks and nearby alternatives | **Done** |
| 4 | Weekly data rebuilds | **Done** |

## What the verdicts mean

| Ground status | What PennFly found |
|---|---|
| **Launching not allowed** | A State Game Land, most state parks, a state forest Wild or Natural Area, National Park Service land, mapped Pittsburgh District Corps land, Blue Marsh Lake, or a mapped Corps lock or dam zone. |
| **Permission needed** | An NPS public tract or possible inholding where you need to confirm who administers the parcel and get permission, a local park whose owner you should contact, or other mapped Corps land, such as Raystown Lake. |
| **Near a restricted boundary / Near a local park boundary** | Within 50 m of a mapped restricted parcel or local park. The boundaries are approximate. |
| **Ground rules unknown** | A required ground layer is missing. |
| **Allowed with conditions** | General state forest land or a state park with a designated flying site. Check with the forest district or park office. The six flying sites themselves are currently unmapped. |
| **No mapped ground restriction** | The loaded land layers show no applicable rule. |
| **Permitted** | Reserved for future verified flying sites. |
| **Outside Pennsylvania** | Beyond PennFly's coverage. |

| Rule | Ground status | What to check |
|---|---|---|
| `usace.structure` | **Launching not allowed** | Mapped Corps locks and dams and their immediate surroundings. PennFly buffers OpenStreetMap lines by 30 m, or 152 m for Baltimore District dams. |
| `usace.blue_marsh` | **Launching not allowed** | Blue Marsh Lake project land. The project posts a no-drone rule. |
| `usace.lrp` | **Launching not allowed** | Pittsburgh District Corps project land. The district accepts flight requests from commercial operators who meet its Part 107 and Blue UAS requirements. |
| `usace.nab` | **Permission needed** | Baltimore District Corps project land. Ask the project office about designated areas and restrictions around operational facilities. |
| `usace.other` | **Permission needed** | Other Corps districts. Ask the project office which areas the district designates. |
| `local.park` | **Permission needed** | Local parks listed by DCNR. Ask the park owner before flying. |

| Airspace status | What PennFly found |
|---|---|
| **Restricted airspace** | An active national security UAS restriction or a low restricted special use area. Check the controlling agency's schedule for special use airspace. |
| **FAA authorization needed** | Controlled airspace at the surface or a UAS Facility Map cell. A ceiling of 0 ft requires a request through FAA DroneZone. |
| **Time-dependent restriction** | A part-time national security restriction outside its active window, a stadium warning, or a nearby restricted airspace boundary. |
| **No mapped airspace restriction** | Class G at the surface with the required FAA layers available. Check current TFRs. |
| **Airspace not checked** | Required FAA data is missing or the point is outside coverage. |

The summary gives the first applicable title in this order.

| Summary title | When it applies |
|---|---|
| **Outside Pennsylvania** | The point is outside coverage. |
| **Don't launch here** | Launching is prohibited on the ground or the airspace is restricted. |
| **Permission needed** | You need ground permission or FAA authorization. |
| **Not confirmed** | The ground is near a restricted boundary, or ground rules or airspace are unknown. |
| **Rules apply here** | Ground conditions or a conditional airspace restriction apply. |
| **No mapped restrictions** | Neither loaded set of layers shows an applicable restriction. |

“No mapped restriction” describes what the available maps show. Your spot could be private land, an Army Corps
lake, or other property PennFly has no data for. You still need the landowner's permission. PennFly shows the
data build date and warns when it may be stale. Check live TFRs and weather before every flight.

## Layout

```
data/sources.json   every upstream layer: endpoint, agency, license, attribution (read by ingest and the UI)
data/dist/          built layers + manifest.json (git-ignored; made by the ingest)
ingest/             Python: fetch -> EPSG:4326 -> repair/validate -> data/dist
core/               JavaScript, no dependencies: checkPoint(point, index) -> verdict, rules, sources, caveats
web/                Static map with point checks and layer toggles
mcp/                Local stdio server for MCP clients
```

The core is plain JavaScript so the same code runs in the browser (offline, from static files) and in Node.

## Setup

You need [uv](https://docs.astral.sh/uv/) and Node 20 or later.

```sh
cd ingest && uv sync && uv run python -m pennfly_ingest.build   # writes land and FAA layers to data/dist
cd ../core && npm test                                          # unit tests + known real places
node src/cli.js 40.77395 -77.97193                              # SGL 176: restricted
```

The ingest is safe to rerun. It replaces each layer only after it passes validation (geometry repaired or
rejected, everything inside Pennsylvania, feature counts within expected bounds).

### Web map

Build `data/dist` using the setup steps above. From the repository root, build and serve the site:

```sh
(cd web && npm install && npm run build)
python3 -m http.server -d web/dist 8765
```

Open [the local map](http://localhost:8765). Once the map reports that point checks are available
offline, the boundaries and launch checks are saved in the browser. OpenFreeMap needs a connection.
GitHub Pages deploys the static build after the ingest and tests pass.

### Check a spot

Tap the map, use the location button, or enter a place, address, or latitude and longitude in the
header search. The map can open while the rules data loads. A point selected during loading is checked
once the layer requests finish. On a phone, the result opens in the panel. Use its handle button to
open the full result and see the ground rules, airspace, live-condition checks and sources. The header
menu has the layer legend, data sources and a separate coordinates form.

Address searches use OpenStreetMap Nominatim and send the search text to OpenStreetMap when you submit
the form. Coordinates, map taps and the location button run the check locally. Copy the page URL to
share the checked point.

## MCP

The local MCP server gives clients the same point checks and nearby alternatives as the map.
After building the data, follow the [MCP setup instructions](mcp/README.md) for Claude Code
and other clients.

## Where the data came from, and when

GitHub Pages rebuilds the data every Monday at 06:17 UTC and on every change pushed to
`main`. FAA layers can change between AIRAC cycles. The UAS Facility Maps and national
security zones both had mid-cycle edits in December 2026. PennFly uses the live FAA link
for TFRs, which are never stored. [Current TFRs](https://tfr.faa.gov/)

Sources were checked on 2026-12-03 and 2026-12-04. `data/dist/manifest.json` records the fetch time, feature count, SHA-256
and upstream edit date of each build, and the UI will show them.

| Layer | Agency | Source | Upstream edit (2026-12-03 build) |
|---|---|---|---|
| State Game Lands | Pennsylvania Game Commission | [PGC ArcGIS Online feature service](https://pa-geo-data-pennmap.hub.arcgis.com/datasets/PAGame::state-game-lands-boundaries) (320 parcels) | 2026-11-13 |
| State Parks | PA DCNR, Bureau of State Parks | [DCNR Parks/State_Parks MapServer layer 9](https://newdata-dcnr.opendata.arcgis.com/datasets/DCNR::pennsylvania-state-park-boundaries) (125 parcels; also PASDA 114) | not published |
| State Forests, Wild and Natural Areas | PA DCNR, Bureau of Forestry | DCNR BOF/State_Forests MapServer layer 4 (660 Bureau of Forestry parcels, 27 Wild Areas, 82 Natural Areas) | 2026-11-17 |
| Counties | PennDOT | PennDOT Open Data county boundary (67) | not published |
| National Park Service units and tracts | National Park Service, Land Resources Division | [NPS Land Resources Division Boundary and Tract Data Service](https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer) (19 units, 1,808 tracts; Delaware Water Gap and Middle Delaware publish no tracts) | 2026-10-16 |
| USACE project sites | U.S. Army Corps of Engineers | [Civil Works Land Data, Site (layer 5)](https://geospatial.sec.usace.army.mil/server/rest/services/REMIS/cwldm/FeatureServer/5) | Sampled 2026-12-04 |
| USACE fee-owned parcels | U.S. Army Corps of Engineers | [Civil Works Land Data, Land Parcel Area (layer 4)](https://geospatial.sec.usace.army.mil/server/rest/services/REMIS/cwldm/FeatureServer/4) | Sampled 2026-12-04 |
| Corps lands from PAD-US | USGS Gap Analysis Project | [PAD-US 4.1 Federal Fee Managers Authoritative](https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/Federal_Fee_Managers_Authoritative_PADUS/FeatureServer/0), filtered to Corps-managed land in PA | Five features in the supplied sample |
| Corps locks and dams | OpenStreetMap contributors and U.S. Army Corps of Engineers | [OpenStreetMap (ODbL 1.0)](https://www.openstreetmap.org/copyright), with project matches from Civil Works Land Data and PAD-US | Build date in the manifest |
| Local parks | PA DCNR, Bureau of Recreation and Conservation | [Local Parks (layer 1)](https://www.gis.dcnr.pa.gov/agsprod/rest/services/BRC/LocalParks/MapServer/1) | Sampled 2026-12-04 |
| Class B/C/D/E airspace | FAA AIS | [Class_Airspace](https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Class_Airspace/FeatureServer/0) | 2026-10-29 (232 shapes) |
| UAS Facility Maps | FAA AIS | [FAA_UAS_FacilityMap_Data](https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/FAA_UAS_FacilityMap_Data/FeatureServer/0) | 2026-12-04 (13,271 grid cells) |
| National security UAS restrictions | FAA AIS | [DoD_Mar_13](https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/DoD_Mar_13/FeatureServer/0) | 2026-12-02 (49 zones) |
| Part-time national security UAS restrictions | FAA AIS | [Part_Time_National_Security_UAS_Flight_Restrictions](https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Part_Time_National_Security_UAS_Flight_Restrictions/FeatureServer/0) | 2026-11-26 (none active in PA) |
| Special use airspace | FAA AIS | [Special_Use_Airspace](https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Special_Use_Airspace/FeatureServer/0) | 2026-10-29 (9 areas) |
| Stadium points | FAA AIS | [Stadiums](https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Stadiums/FeatureServer/0) | 2026-10-29 (6 stadiums) |

Notes on the sources:
- FAA AIS layers are public domain and queried within the Pennsylvania bounding box. The manifest records the
  28-day AIRAC cycle at build time and the latest published UAS Facility Map effective date. On 2026-12-03
  the AIRAC effective date is 2026-11-26 and the next date is 2026-12-24.
- PGC's own MapServer (`pgcmaps.pa.gov/.../NEW_PUBLIC/MapServer/18`, linked from the older ArcGIS item) returned
  zero features when I tested it, and PASDA dataset 86 is the January 2023 vintage. The PGC-owned ArcGIS Online
  layer is the current one, edited November 2026.
- PGC's terms require citing the Game Commission and describing changes. PennFly reprojects to WGS84, repairs
  invalid rings with shapely `make_valid` (97 of 320 parcels needed it) and drops unused fields. Nothing else
  changes.
- DCNR's data is for "demonstration, education, planning, and monitoring" and isn't survey-grade, which is one
  reason for the 50 m boundary buffer.
- Every polygon outline is simplified by about 1 m (shapely, topology preserved) so the web map stays small: the
  FAA airspace layer drops from about 11 MB to 2 MB. That is far finer than any source's accuracy.
- NPS boundaries and tracts cross into NJ, NY, DE and MD, and the NPS `STATE` field is not reliably `PA` (DEWA is
  `NJ-PA`, UPDE is `NY-PA`, APPA is `ME TO GA 4/`). PennFly selects the 19 Pennsylvania units by unit code and clips
  each geometry to its Pennsylvania bounding box before validation. Federal fee tracts are restricted; other
  parcels inside a unit that publishes tract data are treated as possible inholdings; a unit with no tract data is
  treated as NPS land across its whole boundary.

- PAD-US covers Raystown, Beltzville, Blue Marsh, Francis E. Walter and Prompton. Corps land coverage
  uses project sites and federal fee land.

Rules, checked 2026-12-03 and 2026-12-04:
- PGC: [58 Pa. Code § 135.41](https://www.pacodeandbulletin.gov/Display/pacode?file=/secure/pacode/data/058/chapter135/s135.41.html)
- DCNR state parks: [Unmanned Aerial Systems (UAS) and Drones Use](https://www.pa.gov/agencies/dcnr/recreation/where-to-go/state-parks/rules-and-regulations/unmanned-aerial-systems-and-drones)
- DCNR state forests: [Operations of UAS on State Forest lands (PDF)](https://elibrary.dcnr.pa.gov/GetDocument?docId=3411385&DocName=Drone%20Policy.pdf)
- FAA national security restrictions: [Critical Infrastructure and Public Venues](https://www.faa.gov/uas/critical_infrastructure)
- FAA LAANC: [LAANC](https://www.faa.gov/uas/getting_started/laanc) (page updated 2026-11-23)
- FAA stadiums and restricted airspace: [Airspace Restrictions](https://www.faa.gov/uas/getting_started/where_can_i_fly/airspace_restrictions). The 3 NM / about-an-hour stadium window is the FAA's standard sporting-event TFR; the page's detail text loads by script and wasn't read word for word, so treat the live TFR list as the authority.
- NPS: [Unmanned Aircraft in the National Parks](https://www.nps.gov/articles/unmanned-aircraft-in-the-national-parks.htm) (Policy Memorandum 14-05, 36 CFR 1.5)
- U.S. Army Corps of Engineers (2026-12-04) [36 CFR 327.4 Aircraft](https://www.ecfr.gov/current/title-36/chapter-III/part-327/section-327.4), [Pittsburgh District UAS information and request form](https://geospatial-lrp.usace.army.mil/uas.html), and [Baltimore District UAS policy, 21 March 2022](https://www.nab.usace.army.mil/Portals/63/NAB%20Policy%20for%20Operation%20of%20Unmanned%20Aircraft%20Systems-%20March%2021%202022.pdf).

## What PennFly doesn't check (yet)

- Temporary Flight Restrictions (TFRs). Check [current TFRs](https://tfr.faa.gov/) or B4UFLY before every flight.
- Other federal land (for example military installations and lands managed by other federal agencies), parks missing from the DCNR data, and local ordinances.
- Where exactly the six state-park flying sites are. DCNR doesn't publish their geometry, so those parks say
  "Allowed with conditions" across the whole park.
- Private land: you need the owner's permission.

## License

Code: MIT. Data belongs to the agencies listed above and keeps their terms and credit.
