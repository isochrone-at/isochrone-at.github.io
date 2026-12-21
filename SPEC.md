# Austria public-transport isochrone map — build spec

Static site. No server-side code. Everything is computed in the browser from
compact timetable files produced once by a Python script.

```
build/convert.py      GTFS zips -> site/data/*   (Python 3.12, stdlib + numpy only)
site/index.html       page
site/style.css
site/router.js        routing core, no DOM, works in a Web Worker AND in node
site/worker.js        Web Worker: loads data, answers queries using router.js
site/app.js           UI + map
site/data/            output of convert.py
test/test_router.mjs  node test of router.js against site/data
```

Time unit everywhere in the data files and router: **TU = 10 seconds** (integer).
All binary files are raw little-endian typed arrays, no header.

## 1. Input

`data/gtfs/*.zip`: nine GTFS feeds (one rail feed `*_gtfs_evu_*`, eight regional).
CSV files are UTF-8 **with BOM**, all fields double-quoted. Read with `csv` module
straight from the zip (`zipfile` + `io.TextIOWrapper(encoding="utf-8-sig")`); do
not extract to disk. stop_times.txt files are large (up to 360 MB, 4M rows):
stream them, do not hold raw rows in memory.
Ignore shapes.txt except as stated in 2.6. Ignore pathways/levels.

Stop IDs are globally consistent across feeds, e.g. `at:49:1349:0:12`
(country:region:station:area:platform); foreign ones like `ch:23016:20302:0:2`.
trip_id / service_id / route_id / shape_id are only unique **within one feed**.

## 2. convert.py

CLI: `python3 build/convert.py --gtfs data/gtfs --out site/data
      [--dates 20270119,20270123,20270124]` (default = those three: a Tuesday,
a Saturday, a Sunday; labels "Weekday", "Saturday", "Sunday"). Day index d = 0,1,2.

### 2.1 Services
A service is active on a date per calendar.txt (weekday flag and
start_date<=date<=end_date) modified by calendar_dates.txt (exception_type 1 adds,
2 removes). A trip is kept if its service is active on at least one of the dates;
`trip_days` = bitmask (bit d set if active on date d).

### 2.2 Stations
Only stops referenced by kept trips' stop_times are used. Station key = first
three ':'-separated parts of stop_id (`at:49:1349`); if the id has fewer than
three parts, the whole id. All stops with the same key merge into one station:
lat/lon = mean of member stops, name = most common stop_name among members.
Stations are numbered 0..N-1 sorted by (lat, lon) descending lat (any stable
order is fine). N must be < 65536 (assert).

### 2.3 Trips, patterns, timings
For each kept trip, sort its stop_times by integer stop_sequence. Map stops to
stations. If consecutive rows map to the same station, merge them (arrival of the
first, departure of the last, pickup allowed if any allows, drop-off allowed if
any allows). Drop trips with fewer than 2 stations after merging.
Times "HH:MM:SS" (HH may be >= 24) -> seconds -> TU by rounding to nearest. If a
time is empty, linearly interpolate between neighbours with times. Enforce
non-decreasing times along the trip (clamp).

- **pattern** = tuple of (station, flags) along the trip; flags bit0 = boarding
  NOT allowed here (pickup_type == 1), bit1 = alighting NOT allowed here
  (drop_off_type == 1). Deduplicate patterns globally.
- **timing** = tuple of (arr_i - start, dep_i - start) for every stop i, where
  start = departure at first stop. Deduplicate timings globally. Offsets must fit
  uint16 (assert; drop the trip with a warning if not).
- **mode** from routes.route_type: 0 tram/metro/light rail = types 0,1,5,12,
  400-499, 900-999; 1 rail = 2, 100-199; 2 bus = 3, 11, 200-299, 700-899;
  3 other (ferry, cable car, gondola, funicular, anything else).
- Duplicate trips (same pattern, timing, start, on overlapping days — the rail
  feed and regional feeds can overlap) are merged, OR-ing trip_days.

Sort trips by start time.

### 2.4 Footpaths and change times
- `st_change` (uint8, TU): minimum time to change vehicles inside a station.
  From transfers.txt rows with transfer_type 2 whose from/to stops belong to the
  same station: median of min_transfer_time (seconds) over those rows, clamped
  to [60, 600] s; default 120 s when the station has no such row.
- Footpaths between different stations whose straight-line distance is <= 400 m:
  duration TU = ceil(dist_m * 1.3 / 1.25 m/s / 10) + 6 (i.e. walking 4.5 km/h
  with detour factor 1.3 plus 60 s). Symmetric. Use a lat/lon grid hash to find
  neighbours (do not do N^2). CSR layout: `foot_off` (uint32, N+1), `foot_to`
  (uint16), `foot_dur` (uint8).

### 2.5 Output files in site/data/
| file | dtype | length | meaning |
|---|---|---|---|
| st_lat.bin, st_lon.bin | float32 | N | station coordinates |
| st_change.bin | uint8 | N | in-station change time, TU |
| st_names.json | JSON array of N strings | | |
| st_weight.bin | uint16 | N | number of trip departures at the station on day 0, capped at 65535 (used to rank search results / labels) |
| pat_off.bin | uint32 | P+1 | CSR offsets into pat_stop / pat_flag |
| pat_stop.bin | uint16 | sum | station index |
| pat_flag.bin | uint8 | sum | flags (2.3) |
| tim_off.bin | uint32 | T+1 | CSR offsets into tim_arr / tim_dep |
| tim_arr.bin, tim_dep.bin | uint16 | sum | offsets from trip start, TU |
| trip_pat.bin, trip_tim.bin | uint32 | R | pattern / timing index per trip |
| trip_start.bin | uint16 | R | departure at first stop, TU since midnight (may exceed 8640) |
| trip_days.bin, trip_mode.bin | uint8 | R | |
| foot_off.bin, foot_to.bin, foot_dur.bin | | | 2.4 |
| lines.json | see 2.6 | | background rail lines |
| meta.json | | | see below |

meta.json: `{"tu_seconds":10,"dates":["2027-01-19",...],"day_labels":["Weekday","Saturday","Sunday"],
"n_stations":N,"n_patterns":P,"n_timings":T,"n_trips":R,"n_pattern_stops":..,
"n_timing_stops":..,"n_foot":..,"generated":"<ISO date>","source":"Mobilitätsverbünde Österreich OG - data.mobilitaetsverbuende.at",
"feeds":[zip file names],"bbox":[minlon,minlat,maxlon,maxlat] of stations inside lon 9.3..17.3, lat 46.2..49.1}`

Invariant: for a pattern/timing pair used by a trip the two have the same length.

### 2.6 lines.json (background map)
Purpose: draw the rail network as map background. For every distinct pattern used
by a **mode 1 (rail)** trip active on day 0, take consecutive station pairs
(a,b); collect the set of undirected pairs. Output
`{"rail":[[lon_a,lat_a,lon_b,lat_b],...]}` with coordinates rounded to 4
decimals, straight segments between stations (do NOT read shapes.txt — too big).
Skip pairs more than 150 km apart.

### 2.7 Reporting
Print per-feed and total counts (stations, patterns, timings, trips per day,
footpaths) and output file sizes. Runtime target: under 10 minutes, under 8 GB RAM.

## 3. router.js

Plain ES module, no dependencies, no DOM, no fetch. Exports:

```js
// buffers: {name: ArrayBuffer} for every .bin file (key = file name without .bin),
// meta: parsed meta.json
export function createRouter(buffers, meta)   // -> router
router.nStations, router.lat, router.lon (Float32Array), router.weight
router.prepareDay(day)        // builds + caches the connection arrays for day 0..2
router.nearby(lat, lon, maxMeters) // -> [{station, meters}] straight-line, uses a grid index
router.earliestArrival({day, sources, depart, maxDuration, maxRides, modes})
   // sources: [{station, offset}]  offset = TU needed to reach the station from the origin
   // depart: TU since midnight; maxDuration: TU; maxRides: integer 1..8 or 0 = unlimited
   // modes: bitmask of allowed modes (bit m = mode m allowed), 15 = all
   // -> Int32Array(N) arrival time TU at each station (2^30 = unreachable)
router.bestDuration({day, sources, depart, window, step, maxDuration, maxRides, modes})
   // runs earliestArrival for depart, depart+step, ... <= depart+window
   // -> {dur: Uint16Array(N) minimal (arrival - departure) in TU, 65535 = unreachable,
   //     rides: Uint8Array(N) number of vehicles used on that best journey (255 unknown/unreachable)}
```

### 3.1 Connections
`prepareDay(day)` expands every trip with bit `day` set into connections
(dep_station, arr_station, dep_time, arr_time, trip, flags) for each consecutive
stop pair, into typed arrays (Uint16 stations, Uint16 times in TU, Uint32 trip
index (dense per day), Uint8 flags: bit0 = cannot board at dep station, bit1 =
cannot alight at arr station), sorted by dep_time ascending (counting sort over
TU; within equal dep_time keep trip order so a trip's connections stay in
sequence). Also Uint8 mode per dense trip. Keep an index `firstConnAt[t]` = first
connection with dep_time >= t for binary-search-free start.

### 3.2 Connection Scan Algorithm
Standard CSA with minimum change times:
- `A[s]` earliest arrival at s; `B[s]` earliest time one can board a vehicle at s.
  Init from sources: A = B = depart + offset.
- Scan connections from firstConnAt[min source time] while dep_time <= depart + maxDuration.
- Skip connections whose trip mode is not allowed.
- A connection is usable if its trip is already boarded (`onTrip[trip]`), or
  boarding is allowed (flag bit0 clear) and `B[dep_station] <= dep_time`.
- If usable: mark trip boarded. If alighting allowed (bit1 clear) and arr_time
  improves A[arr_station]: set A[arr] = arr_time, B[arr] = min(B[arr], arr_time +
  change[arr]); relax footpaths: for each (q, d): t = arr_time + d; if t < A[q]:
  A[q] = t; B[q] = min(B[q], t).
- Before scanning, relax footpaths from the sources once.
- Arrivals later than depart + maxDuration count as unreachable.

`maxRides > 0`: limit the number of vehicles boarded. Implement with per-ride-count
labels: arrays A_k, B_k for k = 0..maxRides rides used, `tripRides[trip]` = minimal
ride count with which the trip was boarded (boarding from label k gives k+1; keep
the minimum as the scan proceeds, a trip already boarded with j rides can be
re-boarded later with fewer). Result A[s] = min over k. Walking between stations
does not count as a ride. `rides` in bestDuration = smallest k achieving the best
duration (for unlimited mode track ride counts alongside A in the single-label
scan: ride count of the journey that set A[s]).

Performance target in node: prepareDay < 3 s; one earliestArrival with
maxDuration 3 h < 60 ms for unlimited rides.

### 3.3 test/test_router.mjs
Loads site/data with fs, creates the router, and prints day-0 results, departing
08:00, from the station whose name is exactly "Wien Hauptbahnhof" (if several,
the one with largest weight) to the best-weight stations named "Linz/Donau
Hauptbahnhof", "Salzburg Hauptbahnhof", "Graz Hauptbahnhof", "Innsbruck
Hauptbahnhof", "St. Pölten Hauptbahnhof", "Klagenfurt Hauptbahnhof" (match by
prefix if the exact name differs; print the matched names): earliest arrival
from a single 08:00 departure and best duration within a 60-min window (step 1
min). Also print timings of prepareDay and a query, and a brute-force check:
for 3 random source stations compare earliestArrival (unlimited rides) against a
simple independent re-implementation that uses plain JS arrays and no index
tricks; report mismatches. Exit code 1 on mismatch.

## 4. Page (index.html, style.css, app.js, worker.js)

Runs as a static site and inside a sandboxed Claude artifact, so:
- No network requests except: the page's own files by **relative path**, and
  Leaflet 1.9.4 JS+CSS from cdnjs.cloudflare.com. No map tiles, no remote
  images, no fonts from elsewhere, no `alert/confirm/prompt`, no downloads, no
  geolocation, no service worker. Do not use Leaflet's default marker icons
  (they are remote images): use L.circleMarker / divIcon.
- Plain scripts / ES modules, no bundler, no framework.
- `new Worker("worker.js", {type:"module"})`.

### 4.1 worker.js
On start: fetch `data/meta.json`, all .bin files and st_names.json (relative
URLs, in parallel), post progress messages `{type:"progress", loaded, total}`,
create the router, post `{type:"ready", meta, lat, lon, weight, names}`.
Message `{type:"query", id, day, lat, lon, depart, window, step, maxDuration,
maxRides, modes}`: sources = stations within 1200 m straight line of (lat, lon),
offset = walk time (below). Runs bestDuration and replies `{type:"result", id,
dur, rides, ms}` (transfer the buffers). A newer query supersedes an older one
(ignore stale ids in the UI).

Walking model (shared constant in one place): straight-line metres * 1.3 / 1.25
m/s, in TU, rounded up.

### 4.2 Map and overlay
Leaflet map, `preferCanvas: true`, no tile layer, plain background colour,
bounds fitted to meta.bbox, minZoom 6, maxZoom 14. Background layers drawn from
data: rail segments from data/lines.json as thin grey lines; labels (divIcon
text) for the highest-weight stations, de-cluttered by zoom (roughly the top 12
at zoom <= 7, more as you zoom in; skip a label if another shown label is within
~60 px).

Isochrone overlay: a raster. Build a fixed lat/lon grid over meta.bbox padded by
0.05 deg, cell size 250 m (compute cell size in degrees separately for lat and
lon at the bbox centre latitude). For every station with dur != 65535 and
remaining budget (maxDuration - dur) > 0, stamp a disc: for every cell whose
centre is within walk radius r = min(1000 m, remaining budget converted to
straight-line metres), cellTime = min(cellTime, dur + walkTU(distance)). Also
stamp the origin itself with dur 0 (direct walking, radius up to 1500 m).
Colour each cell by travel time with a continuous perceptual ramp (short =
warm/bright, long = cool/dark, e.g. a hand-written 8-stop viridis-like or
"turbo"-like table, interpolated), alpha ~0.75, unreachable = transparent.
Render to an offscreen canvas (one pixel per cell), and show it with
`L.imageOverlay(canvas.toDataURL(), bounds)` (replace URL on update;
`image-rendering: pixelated` is NOT wanted — let it smooth). Grid rows are
equally spaced in latitude; that small Mercator mismatch is acceptable.

Alternative colouring mode "Rides": colour cells by number of vehicles on the
best journey to the stamping station (1,2,3,4,5+ as distinct colours; walking
only = grey).

### 4.3 Controls (a compact panel; collapsible on narrow screens)
- **From**: text search over station names (case/diacritic-insensitive
  substring, ranked by weight, max 8 suggestions) — or click anywhere on the map.
  The origin is shown as a circleMarker. Default origin: the highest-weight
  station matching "Wien Hauptbahnhof".
- **Day**: Weekday / Saturday / Sunday (from meta.day_labels, with the date).
- **Depart at** (time input, default 08:00) and **within** (0, 30, 60, 120 min;
  default 60) — "best journey leaving in this window". Step: 2 min when window
  <= 60 else 5 min; window 0 = single departure.
- **Max duration**: 30 min … 4 h slider, step 15 min, default 2 h.
- **Max changes**: Any, 0, 1, 2, 3 (maxRides = changes + 1; Any = 0).
- **Modes**: checkboxes Rail, Tram/Metro, Bus, Other (all on).
- **Colour by**: Duration / Rides.
- A legend for the current colouring, a status line ("Computing…", "1.2 s ·
  14 380 stations reached"), and a loading bar while data loads.
- Hover/click on the map (not dragging): small tooltip with the travel time of
  that cell ("1 h 12 min, 2 vehicles") — and clicking sets a new origin only via
  the search box or by **double click / long-press**? No: keep it simple —
  **single click sets the origin**, hover shows the tooltip.
- Any control change re-runs the query (debounced 150 ms).
- Footer, always visible: `Data source: Mobilitätsverbünde Österreich OG -
  data.mobilitaetsverbuende.at` plus "Timetable of <dates>. Straight-line
  walking at 4.5 km/h; times are estimates."
- State that must survive a reload is not required.

### 4.4 Look
Clean, light theme, system font stack, works at 380 px width (panel becomes a
bottom sheet with a toggle) and on desktop (panel top-left, max 320 px wide).
Give the page a `<title>` "Austria transit isochrones" and
`<meta name="viewport" content="width=device-width, initial-scale=1">`.
