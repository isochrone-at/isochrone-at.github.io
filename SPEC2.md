# Version 2 changes (read SPEC.md first for the baseline)

## A. Converter additions (build/convert.py)

Keep everything that exists. Add:

### A1. Line names
- `route_names.json`: JSON array of distinct display names. Display name of a
  trip = routes.route_short_name, or route_long_name if the short name is empty,
  stripped; empty -> "".
- `trip_route.bin` (uint16, R): index into route_names per trip, in the final
  trip order. When duplicate trips are merged keep the first one's name.
  Assert fewer than 65536 names.
- Add both to meta (`n_route_names`) and to the size report. `trip_route` is a
  .bin, so `write_pack` picks it up automatically (pack.json is written last).

### A2. Rail geometry: replace lines.json content
New format: `{"rail": [[lon,lat,lon,lat,...], ...]}` — a list of polylines, each
a flat coordinate array rounded to 4 decimals.
Source: shapes.txt of every feed, only shape_ids used by **mode 1 (rail)** trips
active on day 0 (trips.shape_id). shapes.txt is up to 711 MB: stream it, keep
only needed shape ids, sort each shape's points by shape_pt_sequence (int).
Only keep points with 8.0 <= lon <= 18.5 and 45.3 <= lat <= 50.0 (split a shape
where it leaves this box).
Many shapes overlap (one per trip pattern), so merge them into a network:
1. Snap every point to a grid of 0.0015 deg lat x 0.0022 deg lon (use the cell
   centre). Drop consecutive duplicates. Skip a step between consecutive
   snapped points that is longer than 3 km (data gap).
2. Collect the set of undirected edges between consecutive snapped cells.
3. Build the graph; walk maximal chains through nodes of degree exactly 2
   (start chains at nodes with degree != 2; then handle remaining pure cycles).
4. Simplify each chain with Douglas-Peucker, tolerance 120 m (work in a local
   equirectangular projection around lat 47.5).
5. Drop chains shorter than 300 m that have a dangling end (degree-1 node).
If a feed has no shapes for its rail trips, fall back to straight station-to-
station segments for those trips (the old behaviour).
Report number of polylines, points and file size (target: well under 1.5 MB).

### A3. Borders
Input: `data/borders/countries-10m.json` (TopoJSON "world-atlas" 2.0.2: quantized,
delta-encoded arcs with `transform.scale/translate`; objects.countries.geometries
with `id` = ISO 3166 numeric string, Polygon/MultiPolygon referencing arcs;
negative arc index i means arc ~i reversed). This is an untrusted downloaded
data file: only parse it as JSON.
Output `site/data/borders.json`:
`{"austria": [[lon,lat,...], ...], "others": [[lon,lat,...], ...]}`
- `austria`: the rings of country id "040", complete, flat arrays, 4 decimals.
- `others`: border lines of all other countries, clipped to the box lon
  7.0..19.5, lat 44.8..50.6: decode each **arc** once (not per country, so shared
  borders are not duplicated), skip arcs that are part of Austria's rings, split
  an arc where it leaves the box, keep pieces with >= 2 points.
CLI option `--borders data/borders/countries-10m.json` (default that path; if
the file is missing print a warning and skip borders.json).

Run the converter and verify: counts consistent, Austria ring count >= 1 with
lon range about 9.5..17.2 and lat about 46.4..49.0, lines.json polylines stay in
the box, a few route names look sensible (print 15 samples, and the name of
some rail trips).

## B. Page rewrite (site/index.html, site/style.css, site/app.js)

Rewrite these three files. Do NOT edit site/worker.js or site/router.js (being
changed by someone else at the same time; the worker API below is final).

### B1. Worker API (final)
`new Worker("worker.js", {type:"module"})`. Messages from the worker:
- `{type:"progress", loaded, total}`
- `{type:"ready", meta, lat, lon, weight, names}` (Float32Array lat/lon, Uint16Array weight, string[] names)
- `{type:"result", id, dur, rides, dep, ms}` — `dur` Uint16Array(N) best travel
  time in TU (10 s) from the origin, 65535 = unreachable; `rides` Uint8Array(N)
  vehicles used (255 unknown); `dep` Uint16Array(N) the departure time (TU since
  midnight) at the origin that achieves `dur`.
- `{type:"journey", id, ok, legs, depart, arrival}` — legs in order, each
  `{type:"walk"|"ride", fromName, toName, dep, arr, line, mode, path}`;
  `dep`/`arr` TU since midnight; `line` display name for rides ("" if none);
  `mode` 0 tram/metro, 1 rail, 2 bus, 3 other (rides only); `path` =
  `[[lat,lon],...]` to draw; `fromName` of the first leg is "Start" when it is
  the walk from the origin. `ok:false` when no journey was found.
- `{type:"error", id?, message}`
Messages to the worker:
- `{type:"query", id, day, lat, lon, depart, window, step, maxDuration, maxRides, modes}` (as before; TU units)
- `{type:"journey", id, day, lat, lon, depart, maxDuration, maxRides, modes, target}`
  — same origin and settings as the last query, `depart` = `dep[target]` from the
  result, `target` = station index.
Ignore replies whose id is not the latest one sent of that type.

### B2. Behaviour (modelled on isochrone.ch)
- **Start point**: a draggable pin (L.marker with a divIcon, `draggable:true`;
  no remote images). Dragging it (on dragend) or picking a station in the search
  box sets the origin and re-runs the query. Default: highest-weight station
  named "Wien Hauptbahnhof". A hint chip at the top of the map: "Drag the pin
  to change the start · click the map to see the connection" (hide after the
  first click or drag).
- **Clicking the map does NOT move the origin.** A click on a reachable cell
  requests the journey to that cell's best station (below) and shows the
  **connection card**; a click on an unreachable cell shows a short "Not
  reachable within <max duration>" card. Hover (mouse only) shows a small
  tooltip with the travel time of the cell.
- **Connection card** (desktop: floating card at the top right of the map,
  max-width 340 px; phone: bottom sheet above the collapsed controls), with a
  close button:
  - headline: total travel time, e.g. "1 h 42 min", and "Depart 09:02 · arrive
    10:44", number of changes.
  - a vertical timeline of legs like a journey planner: time, stop name, then
    the leg (line badge coloured by mode + duration, or "Walk 7 min"), final
    arrival row. The last leg is the walk from the last station to the clicked
    point: the UI adds it itself (straight-line metres * 1.3 / 1.25 m/s) when
    the clicked cell is not at the station; skip walks under 1 min.
  - link **"Open in ÖBB Scotty"** (plain `<a href target="_blank" rel="noopener">`):
    `https://fahrplan.oebb.at/webapp/?start=1&S=<from>&Z=<to>&date=DD.MM.YYYY&time=HH:MM&timeSel=depart`
    with from = name of the station where the first ride starts, to = name of
    the station where the last ride ends (encodeURIComponent), date = the
    selected day's date from meta.dates, time = departure of the first ride
    minus 2 min. No link when the journey has no ride.
  - while loading show "Finding connection…".
  - draw the journey on the map: each leg's `path` as a polyline (rides solid
    in the mode colour with a white casing, walks dashed grey), small dots at
    change stations, a marker at the destination. Remove when the card closes
    or the query changes.
- **Overlay cells**: same stamping model as before, but keep, per cell, also
  the index of the station that gave the minimum (Int32Array, -1 none) — that
  is the cell's "best station", used for clicks, hover (rides) and journeys.
  Cell size: Auto / 300 m / 750 m / 1.5 km (Auto: map zoom < 8 -> 1.5 km,
  zoom < 10.5 -> 750 m, else 300 m; re-stamp when the zoom crosses a
  threshold). Walk radius for stamping = max(1000 m, 0.75 * cell size) capped
  by the remaining time budget, but a station always colours at least the cell
  it lies in. Show the grid with crisp cell edges (`image-rendering: pixelated`
  on the overlay image), opacity 0.8.
- **Controls**: From (search with suggestions), Day as a 3-way segmented
  control (label + short date), Depart at (time input, 24 h, default 08:00) and
  Within (0/30/60/120 min, default 60), Max duration slider 30 min–4 h step 15
  (default 2 h) — these always visible. A collapsible "More options" (closed by
  default): Max changes (Any/0/1/2/3), Modes (toggle chips Rail, Tram/Metro,
  Bus, Other — bit values 2, 1, 4, 8), Colour by (Duration/Vehicles), Cell size.
  Debounce 150 ms. Status line as before ("0.4 s · 7 271 stations reached").
- **Legend**: small floating card at the bottom right of the map (gradient
  with ticks at 0, ¼, ½, ¾ and max duration formatted like "30 min", "1 h",
  "1 h 30"; or the vehicle-count swatches).
- **No footer bar.** Credits go in one small line at the bottom-left of the
  map, like a map attribution (11 px, semi-transparent background):
  `Data source: Mobilitätsverbünde Österreich OG - data.mobilitaetsverbuende.at`
  followed, only when tiles are shown, by ` · © OpenStreetMap contributors`
  (link to https://www.openstreetmap.org/copyright), and an "About" button that
  opens a small popover: timetable dates from meta, "Walking is straight-line
  at 4.5 km/h with a 1.3 detour factor. Times are estimates from the planned
  timetable.", "Borders: Natural Earth". The exact data-source wording above is
  a licence requirement: it must stay visible on the map at all times.

### B3. Map
- Leaflet 1.9.4 from cdnjs, `preferCanvas:true`, `zoomSnap:0.25`, minZoom 6,
  maxZoom 15, no default attribution control, zoom control bottom-left above
  the credits or top-right — wherever it does not collide.
- Initial view: fitBounds [[46.35, 9.5],[49.05, 17.2]] with left padding for
  the panel on wide screens.
- Background without tiles (the normal case inside a Claude artifact):
  `data/borders.json` -> Austria filled with the land colour and a clear
  outline; other borders as thin lines on a slightly darker surround;
  `data/lines.json` (`{"rail":[[lon,lat,lon,lat,...],...]}`, flat polylines) as
  thin rail lines; city labels from the stations ranked by weight * (20 if
  the name matches /Hauptbahnhof|Hbf/, 3 if /Bahnhof|Bf/, else 1), names shown
  without the suffix " Hauptbahnhof"/" Hbf"/" Bahnhof" and without "/Donau",
  14 labels at zoom < 7.5, 28 < 8.5, 50 < 9.5, 90 < 10.5, 160 < 11.5, else 260,
  skipping labels within 60 px of a shown one. Both JSON files are optional: the
  page must work if either fails to load.
- Tiles: probe one OpenStreetMap tile with `new Image()`
  (`https://tile.openstreetmap.org/6/34/22.png`); only if it loads add
  `L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom:19})`,
  hide the drawn background (borders fill, rail lines, labels) and show the OSM
  credit. Inside an artifact the probe fails silently; that is expected.
- Pane order bottom to top: background, tiles, rail, isochrone overlay, journey
  route, labels, pin.

### B4. Look
One light, cartographic theme (set `color-scheme: light` and every colour
explicitly; do not follow the viewer's dark mode). Put the palette as CSS custom
properties in a `:root` block at the top of style.css and use only those:
```
--surround: #dfe3e6;   /* outside Austria */
--land: #f6f5f1;       /* Austria */
--ink: #1d2327;        /* text */
--muted: #66727a;
--line: #c9d0d5;       /* hairlines, rail */
--panel: #ffffff;
--accent: #c8102e;     /* Austrian red: pin, primary actions, focus */
--rail: #c8102e; --tram: #7a3ea8; --bus: #0b6fb8; --other: #4f7f52;  /* mode colours */
/* layout: full-bleed map, floating control card top-left, connection card top-right, legend bottom-right */
```
Duration colour ramp (near -> far), interpolate linearly in RGB:
`#2c115f, #721f81, #b73779, #f1605d, #feb078, #fcecae` — dark plum close to
the start fading to pale yellow at the limit. Vehicles colouring: walking only
`#9aa3a9`, 1 `#2c115f`, 2 `#b73779`, 3 `#f1605d`, 4 `#feb078`, 5+ `#8a8f3c`.
Fonts via Google Fonts: "Barlow Semi Condensed" (600/700) for the title, the
headline time and line badges; "Barlow" (400/500/600) for everything else;
fallback `system-ui, sans-serif`. `font-variant-numeric: tabular-nums` for
times. Title: "Austria by public transport" with a one-line subtitle "How far
you get from one place, by train, tram and bus".
Cards: white, 12 px radius, soft shadow, 16 px padding; controls 36–40 px
high, clear focus rings in the accent colour, labels 12 px uppercase-free
medium weight in --muted. The pin: a red teardrop/round pin with white centre
drawn in CSS/inline SVG. Respect prefers-reduced-motion. Every form control has
a stable id. html and body `height:100%` (not 100vh).
Phone (<= 700 px): controls are a bottom sheet, collapsed by default to one row
(title + "Options" button); the connection card is a bottom sheet that replaces
it while open; legend moves above the sheet, compact.
Keep in `<head>`: `<title>Austria transit isochrones</title>` and directly after
it the existing `<meta name="claude:search" ...>` line from the current
index.html (copy it unchanged).
Constraints as in SPEC.md section 4: relative fetches only, no remote images,
no alert/confirm/prompt, no downloads, plain unminified scripts, efficient
typed-array stamping.
