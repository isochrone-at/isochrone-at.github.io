# Version 3 changes (baseline: SPEC.md, then SPEC2.md)

Goal: match more of isochrone.ch. Three independent parts, each done by a
different person. Touch ONLY the files of your part.

- Part A: `build/convert.py`, output in `site/data/`
- Part B: `site/router.js`, `site/worker.js`, `test/*.mjs`
- Part C: `site/index.html`, `site/style.css`, `site/app.js`

Time unit TU = 10 s everywhere. 24 h = 8640 TU.

## A. Converter

### A1. Any calendar date (replaces the three sample days)
- Remove the three sample days and `trip_days.bin`. Delete `--dates`-style logic.
- Date range: `date_start` = earliest `start_date` over all feeds' calendar.txt
  (and calendar_dates.txt dates), `date_end` = latest; cap `n_days` at 400.
  Day index d = days since `date_start`.
- A *service* is one (feed, service_id). Compute for each service the set of
  day indexes it runs on (calendar.txt weekdays within start/end, then
  calendar_dates.txt exception_type 1 adds, 2 removes).
- Deduplicate services with identical day sets across all feeds. Service
  index is uint16 (assert < 65536).
- Keep every trip whose service runs on at least one day.
- `trip_service.bin`: uint16 per trip (same trip order as the other trip_* files).
- `service_days.bin`: uint8, `n_services * W` bytes with `W = ceil(n_days/8)`;
  service s runs on day d iff `byte[s*W + (d>>3)] & (1 << (d&7))`.
- Where the old code used "sample day 0" (`days & 1`: station weights, rail
  geometry in lines.json), use the reference date 2027-01-19 (a Tuesday).
- meta.json: remove `dates` and `day_labels`; add `"date_start": "YYYY-MM-DD"`,
  `"n_days"`, `"n_services"`, `"reference_date": "2027-01-19"`.

### A2. Eight transport modes (replaces the four groups)
`trip_mode.bin` uint8 per trip, from routes.txt `route_type`:

| id | name | GTFS route_type |
|---|---|---|
| 0 | tram | 0, 900-999 |
| 1 | subway | 1, 400-499 |
| 2 | rail | 2, 100-199 |
| 3 | bus | 3, 200-299, 700-899 |
| 4 | ferry | 4, 1000-1299 |
| 5 | lift (cable car, gondola) | 5, 6, 1300-1399 |
| 6 | funicular | 7, 1400-1499 |
| 7 | other | anything else |

meta.json: `"modes": ["tram","subway","rail","bus","ferry","lift","funicular","other"]`.
Rail geometry / anything that tested `mode == 1` for rail must now test `mode == 2`.

### A3. Platforms
- stops.txt `platform_code` (may be missing or empty) per stop.
- A pattern is now the sequence of (station, platform, flags): include the
  platform in the pattern dedup key.
- `pat_plat.bin`: uint16 parallel to `pat_stop.bin`: index into
  `platform_names.json` (JSON array of strings, index 0 = "").

### A4. Output
- Regenerate everything with
  `python3 build/convert.py --gtfs data/gtfs --out site/data` and remove
  `site/data/trip_days.bin`. `pack.json` must contain every `*.bin` (base64) as now.
- Print the totals line and file sizes as now. No warnings expected.
- Checks to run and report: number of trips, services, n_days, date_start;
  trips running on 2027-01-19 (expect about 142,000), on 2027-01-23 (about
  96,000), on 2027-01-24 (about 79,000); count of trips per mode; number of
  platform names; size of pack.json (must stay below 30,000,000 bytes; if it
  does not, report it, do not drop data silently).

## B. Router and worker

Data format changes: see A (`trip_service`, `service_days`, `pat_plat`,
`platform_names.json`, 8 modes, meta.date_start/n_days). `trip_days` is gone.
Add the new files to the worker's loading list (`trip_service`,
`service_days`, `pat_plat` as binaries; `platform_names.json` as JSON).

### B1. router.prepareDay(day)
`day` is now a day index (days since meta.date_start). The connection list
for a day must contain, sorted by departure time as now:
1. trips running on `day`, times as stored;
2. trips running on `day-1`, all times minus 8640, keeping only connections
   whose shifted departure is >= 0 (trips that started the previous evening;
   a trip may thus be boardable only from a middle stop);
3. trips running on `day+1`, all times plus 8640, keeping only connections
   whose shifted departure is <= 12240 (34 h).
Each (trip, shift) is its own dense trip for boarding purposes. Out-of-range
days simply contribute nothing. Times stay uint16. Cache the two most recently
prepared days (diff mode switches between two). `modes` is now an 8-bit mask
(default 255); per-trip mode ids 0..7.

### B2. Worker messages (final API; Part C codes against this)
From the worker:
- `{type:"progress", loaded, total}`
- `{type:"ready", meta, lat, lon, weight, names}` as now (meta now has
  date_start, n_days, modes).
- `{type:"result", id, dur, rides, dep, dur2, ms}`: as now; `dur2` is a
  Uint16Array(N) of best travel times for `compareDay`, or null.
- `{type:"journey", id, ok, legs, depart, arrival}`: legs
  `{type:"walk"|"ride", fromName, toName, dep, arr, line, mode, fromPlatform,
  toPlatform, nStops, path}`; `mode` 0..7 for rides, -1 for walks; platforms
  are strings ("" if unknown, always "" for walks); `nStops` = number of stops
  ridden (>= 1) for rides, 0 for walks.
- `{type:"error", id?, message}`
To the worker:
- `{type:"query", id, day, compareDay, lat, lon, depart, window, step,
  maxDuration, maxRides, modes, optimize}`:
  - `optimize: "duration"` (default): as now, best duration over departures in
    `[depart, depart+window]`.
  - `optimize: "arrival"`: one earliest-arrival run leaving at `depart`;
    `dur[s] = arrival - depart`, `dep[s] = depart`. `window` ignored.
  - `compareDay`: a day index or -1/undefined. If >= 0 run the same query for
    that day too and return its durations as `dur2`.
- `{type:"journey", id, day, lat, lon, depart, maxDuration, maxRides, modes, target}` as now.

### B3. Tests
Update `test/synthetic.mjs` and `test/test_router.mjs` to the new data format
(day index for 2027-01-19 computed from meta.date_start) and keep all their
existing checks passing. Add: a check that a query at 23:30 on 2027-01-19 from
"Wien Hauptbahnhof" reaches at least one station with a connection departing
after 24:00 (i.e. overnight/next-day handling works), and that
`optimize:"arrival"` semantics equal `earliestArrival`.

## C. Page

Keep everything that works now (pin drag, search, click-for-connection card,
route drawing, revealJourney, Scotty link, Mercator-aligned grid, border and
rail background, basemap tile probe, credits line, About popover, phone
layout). The grid/row functions (`mercatorY`, `rowAt`, `createGrid`) must keep
their behaviour. Change/add the following. Every user-visible string goes
through a small `t(key)` dictionary with English and German; language from
URL `lang`, else saved choice, else browser language (de* -> German).

### C1. Panel layout (like isochrone.ch)
Header row: About button (i), title, language switch (EN/DE), theme switch
(system/light/dark).
1. From: search field with a "locate me" button inside (navigator.geolocation;
   on error or denial show a short status message; never throw).
2. Row of three fields: date (`<input type=date>`, min/max from
   meta.date_start and n_days; default = today if inside the range, else
   meta.reference_date), time (`<input type=time>`), window in minutes
   (number, 0..240, step 15, default 60).
3. Timeline: a horizontal bar from 04:00 to 04:00 next day with hour ticks
   and labels; a highlighted band from depart to depart+window. Dragging the
   band's left handle or the band itself changes the departure time (snap
   5 min); dragging the right handle changes the window (snap 15 min).
   Pointer events (mouse and touch). Above it the text "at HH:MM, depart
   within N min". Times between 00:00 and 03:59 mean after midnight of the
   chosen date (depart TU = minutes*6 + 8640).
4. Max duration slider 30 min..6 h (default 2 h).
5. Optimize: segmented control Duration | Arrival (-> query `optimize`).
   In Arrival mode the window field and band are disabled.
6. Tabs: Filters | Map | Diff.
   - Filters: Max transfers slider 0..5 plus "any" at the right end (default
     any). transfers n -> `maxRides = n+1`; any -> 0. Transport modes: seven
     icon toggle buttons (inline SVG or text glyphs, with aria-label and
     title): tram, subway, rail, bus, ferry, lift, funicular. Mode 7 (other)
     is always included. A dot on the Filters tab when any filter is active.
   - Map: Resolution slider (300, 500, 750, 1000, 1500, 2500 m) with an Auto
     switch (default auto, as now). Colours: Duration | Transfers. Viz:
     Squares | Dots (dots: draw each reachable cell as a filled circle on a
     canvas with 8 px per cell; if that canvas would exceed 4096 px on a
     side, use squares). Background: Plain | Map | Grey | Aerial, tile
     variants of basemap.at:
     `https://mapsneu.wien.gv.at/basemap/{layer}/normal/google3857/{z}/{y}/{x}.{ext}`
     with (geolandbasemap, png), (bmapgrau, png), (bmaporthofoto30cm, jpeg).
     If the existing tile probe fails (no remote images allowed), only Plain
     is enabled and the others are shown disabled with a title explaining it.
     Default: Map when tiles load, else Plain.
   - Diff: explanatory sentence, an enable switch, the active date (read
     only) and a "compare to" date input (default active date + 7 days). When
     enabled the query carries `compareDay`; cells are coloured by
     `dur2 - dur` on a diverging scale (faster on the compare date = one hue,
     slower = another, +-60 min saturates; reachable on only one date = two
     distinct solid colours); the legend switches accordingly.
7. Legend: stepped colour bands (not a continuous gradient) with labels 0,
   30 min, 1 h, ... up to the max duration.

### C2. Map interaction (like isochrone.ch)
- Hovering a reachable cell (mouse only) shows the connection for that cell
  live: send a journey request (throttle: at most one in flight; when it
  returns, send the latest pending hover target if it changed), draw the
  route line and show the connection card in "preview" state at the top
  right. Leaving reachable cells clears the preview.
- Clicking pins the connection: the card stays until closed or until the
  next click; while pinned, hovering does not replace it.
- Card header: "N stops reachable in T" where N = number of reachable
  stations whose position falls in the clicked cell (at least 1) and T = the
  cell's time; then the legs with times, line badge (coloured by mode),
  platform chips ("Pl. 4") when not empty, walk legs, and the Scotty button.
- Colours for the eight modes in `:root`.

### C3. URL state
Keep the URL in sync with `history.replaceState` (no reload) and read it on
load. Parameters (omit when default): `lat`, `lon` (5 decimals), `date`
(YYYY-MM-DD), `time` (minutes since midnight of the chosen date, 0..1439),
`window`, `max` (minutes), `optimize`, `transfers`, `excludedModes`
(dash-separated mode ids, as isochrone.ch), `res`, `colors`, `viz`, `bg`,
`theme`, `lang`, `diff` (compare date). Wrap all `history`/`localStorage`
use in try/catch (the page also runs inside a sandboxed frame).

### C4. Theme
Dark (isochrone.ch-like: very dark blue-green panels, teal accent, light
text), light (the current look) and system. All colours as custom properties
on `:root` / `[data-theme=dark]`; canvas colours are re-read and the overlay,
border background and legend re-rendered when the theme changes. In dark
theme with the Grey background, darken the tiles with a CSS filter on the
tile pane.

### C5. Intro dialog
On first visit (flag in localStorage, try/catch) a small dialog with three
steps (choose start, set time, explore) and an "Explore the map" button.
The About (i) button reopens it; the data-source credit and licence info
that is in the About popover now moves into this dialog as well, and the
exact credit line stays visible on the map at all times.

### Out of scope
Minimum-altitude filter, country switch, French.
