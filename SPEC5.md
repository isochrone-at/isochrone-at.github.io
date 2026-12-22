# Version 5: neighbouring-country feeds (Bavaria strip, South Tyrol)

Goal: `build/convert.py` additionally reads "extra" GTFS feeds of neighbouring
regions, clips them, merges their stations with the stations already known
from the Austrian feeds, and drops trips that the Austrian feeds already
contain. Output format (site/data/*.bin, json) is UNCHANGED; the router and the
page are not touched.

## Command line
    python3 build/convert.py --gtfs data/gtfs --out site/data \
        --extra de:data/gtfs-ext/de/germany_free.zip \
        --extra sta:data/gtfs-ext/sta/sta.zip
`--extra KIND:PATH` is repeatable, processed in the order given, always AFTER
all Austrian archives (`--gtfs`). Without `--extra` the output must be
byte-identical to today's (except meta.generated).

The calendar range (date_start, n_days) is computed from the Austrian archives
ONLY. Extra feeds' services are masked into that range (reuse service_masks).

## Feed facts (verified)
`de` (gtfs.de, whole Germany, 1.5 GB stop_times.txt, 2.1 M trips — must be streamed, never buffered whole):
- stops.txt columns: stop_name,parent_station,stop_id,stop_lat,stop_lon,location_type. Opaque ids ("85sv"). Platforms have parent_station = id of a location_type=1 row. No platform_code.
- trips.txt columns: route_id,service_id,trip_id only (no trip_short_name).
- stop_times.txt: trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type; stop_sequence is 0,1,2,... consecutive; pickup/drop_off may be empty (= allowed).
- routes.txt route_type in 0,1,2,3,4,6,7.
`sta` (South Tyrol): standard GTFS, quoted, BOM, stop ids like "it:22021:2706:0:2319" and "at:47:1187:1:30250" (same id scheme as the Austrian feeds, so station_key() already gives matching keys); stop names are Italian; translations.txt (table_name,field_name,language,translation,record_id) has German names (language "de", table "stops", field "stop_name", record_id = stop_id). Use the German translation as the stop name when present.

## Clipping (kind `de` only)
Keep a stop only if it lies within 125 km of the Austrian border or inside
Austria. Compute with the Austria rings from the borders input
(make_borders(args.borders)["austria"], flat [lon,lat,...] rings): distance
from the stop to the nearest border vertex/segment (an equirectangular
approximation with a spatial pre-filter is fine; must handle ~680 k stops in
well under a minute — e.g. first reject by bounding box of Austria grown by
1.8 degrees, then compute against the simplified ring). Kind `sta`: keep all stops.

stop_times rows whose stop is not kept are skipped (they do NOT invalidate the
trip, unlike the Austrian feeds). A trip is split wherever its kept rows are
not consecutive in stop_sequence (gap > 1, kind `de`); each run of >= 2 kept
rows becomes its own trip. Only create per-trip buffers for trips that have at
least one kept row (do not pre-create 2.1 M lists).

## Station identity
Kind `de`: provisional station key = "de~" + (parent_station or stop_id).
Then merge with stations already present (stations used by trips kept so far;
compute their coordinates as the mean of their member stops, as the final
aggregation does): a provisional station (centroid of its kept member stops,
name = most common member name) is mapped onto an existing station when
- distance <= 600 m and normalised names are equal, or
- distance <= 150 m and one normalised name's token set contains the other's.
Choose the nearest candidate. Normalisation: lower-case; replace
"hauptbahnhof"->"hbf", "bahnhof"->"bf"; drop text in parentheses; replace
punctuation by spaces; drop the tokens "bf", "bahnhof" only if other tokens
remain; collapse spaces. ("Salzburg Hauptbahnhof" == "Salzburg Hbf".)
Kind `sta`: station key = station_key(stop_id) (matches Austrian keys directly).

For a station key that already existed before the extra feed was read, the
extra feed's member stops must NOT be added to the station's members (so name,
coordinates, extent and change times of existing stations do not change).
New stations get members, names and coordinates from the extra feed as usual.
Unmerged neighbours within 400 m are linked by the existing footpath step.
Print how many provisional stations were merged and how many are new.

## Duplicate trips
After mapping, an extra-feed trip (run) T with stations s_0..s_k and days mask D is
compared with the trips kept so far (Austrian feeds and earlier extra feeds):
an existing trip E "covers" T if for EVERY station s_i of T, E visits s_i (in
the same order) with |dep_E - dep_T| <= 6 TU or |arr_E - arr_T| <= 6 TU
(1 TU = 10 s; use absolute times start+offset). Covered days C = OR of the
day masks of all covering trips. T is kept with days D & ~C; if that is empty
T is dropped. (If any station of T did not exist before this feed, T cannot be
covered: keep it unchanged, cheaply.)
Implement with an index built once per extra feed over the existing trips,
restricted to the stations that occur both in existing trips and in this
feed: station key -> list of (time, trip uid) or bucketed by minute; candidate
set = matches at s_0, intersected station by station.
Print per extra feed: trips read, kept, dropped as duplicates, kept with reduced days.
The existing exact dedup (same pattern, timing, start -> union of days) stays.

## Everything else
- Train display names: as today (trip_short_name for rail if present, else route short/long name).
- transfers.txt of extra feeds: ignore.
- Rail line geometry (make_rail_lines / lines.json): Austrian archives only, unchanged.
- meta.json: "feeds" lists Austrian archives then the extra files; add
  "extra_sources": list of {"kind", "file", "last_day"} where last_day is the
  last calendar day (YYYY-MM-DD) on which that feed has any kept trip; keep
  "bbox" as today (the 9.3-17.3 / 46.2-49.1 box).
- Asserts n_stations < 65536, route names < 65536 stay; if the station count
  would exceed 65535 stop with a clear error message that says how many.
- Per-feed statistics print as for the other feeds.

## Amendment: more than 65,535 stations
The full run yields 73,770 stations, so station indexes no longer fit uint16.
- Converter: when n_stations > 65535 write `pat_stop.bin` and `foot_to.bin`
  as little-endian uint32 instead of uint16 (uint16 otherwise, as today), and
  put `"station_index_bytes": 2 or 4` into meta.json. Remove the hard error;
  assert n_stations < 2**31. write_pack and anything else that reads these
  two files back must follow.
- Router (site/router.js): read pat_stop and foot_to as Uint16Array or
  Uint32Array. Decide from the data itself, not only from meta (tests build
  buffers without meta): e.g. pat_stop byteLength / (last value of pat_off)
  gives the element size; foot_to likewise with foot_off. Every internal
  array that holds a STATION index (depStation, arrStation, predecessor /
  parent station arrays, queues...) must be able to hold values > 65535 (use
  Uint32Array/Int32Array). Arrays holding TIMES, durations, sequences stay
  uint16. Check counting sorts with 65536 buckets: they are fine only if they
  bucket by time, not by station.
- site/worker.js and site/app.js: check for any Uint16Array / 65535-based
  assumption about station indexes or station counts and fix it (65535 as the
  UNREACHABLE duration value is fine and stays).
- test/synthetic.mjs: add a variant (or parameter) that runs the same
  comparison with uint32 pat_stop/foot_to buffers and station indexes above
  65535 present (e.g. 70,000 stations of which few are used), still 0 mismatches.

## Amendment 2: generic extra feeds (Czechia, Slovakia, later Hungary, Slovenia)
New syntax: `--extra NAME:PATH[:MODE]`. NAME is any short lower-case id.
`de` and `sta` keep their current behaviour exactly (de = MODE strip with the
consecutive-sequence gap rule, sta = MODE all with station_key ids and German
translations). Any OTHER name is a generic feed:
- Station key = NAME + "~" + (parent_station or stop_id). Stop names as given.
- MODE (default `strip`):
  - `strip`: keep stops within 125 km of the Austrian border or inside Austria (same test as de).
  - `all`: keep every stop inside the box lon 5.0..25.0, lat 43.0..53.6.
  - `railall`: keep a stop if it is inside that box AND served by at least one
    rail trip (route_mode(route_type) == 2) of this feed, or if it passes the
    `strip` test. (Needs a pre-pass over trips.txt + stop_times.txt to collect
    rail-served stop ids.)
- Trips: rows at stops that are not kept are skipped; a trip is split into
  runs wherever kept rows are not adjacent IN THE TRIP'S FULL ORDER by
  stop_sequence (sequences need not be consecutive integers, and the file need
  not be sorted): determine adjacency from the rank of each row among ALL rows
  of the trip. Do this in two passes or equivalent so that memory stays
  bounded (only buffer trips that have at least one kept row; for those keep
  the sequence numbers of skipped rows too, cheaply). Each run with >= 2 rows is a trip.
- Station merging with existing stations, the "existing stations keep their
  members" rule, duplicate-trip removal, statistics, meta.extra_sources: exactly
  as for de (the code already has the name rules incl. rank by exact name; the
  looser "share a name word of >= 4 letters within 200 m with a non-'at:'
  station" rule that is currently limited to sta must apply to all generic feeds too).
- Extended route types occur (102, 103, 105, 106 rail; 701, 704, 714, 800 bus; 900 tram; 202 coach; 1701): route_mode() already maps them.

## Amendment 3: stitch through trains that the feeds cut at the border
Problem: a cross-border train is often in two feeds, each with only its own
side, e.g. "RJ 256" Wien Hbf -> Břeclav (Austrian feed, arr 8:04) and "RJ 256"
Břeclav -> Praha hl.n. (Czech feed, dep 8:12). The router then shows a change
and would miss the train when the border stop is shorter than the change time.

After ALL feeds are read (Austrian and extra) and before stations/patterns are
written, stitch: trips A and B are joined when
- both are rail (mode 2);
- the LAST station of A is the FIRST station of B (same merged station key);
- B departs there between A's arrival and A's arrival + 90 TU (15 min), in absolute times;
- their train numbers are equal: the last whitespace-separated token of the
  display name that consists of digits, compared as integers ("RJ 256" ==
  "RJ 256" == "256"; names without a numeric token never match);
- no station occurs in both A and B apart from that junction;
- they share at least one service day.
Result for the shared days C: one new trip = A's stops followed by B's stops,
the junction appearing once with A's arrival, B's departure, A's platform (or
B's if A has none), pickup/drop-off flags allowed (0); display name: A's if it
contains a letter, else B's; mode 2. A keeps days(A) & ~C and B keeps days(B)
& ~C; a trip left without days is removed. Repeat passes (max 4) so chains of
three pieces are joined. The trip store is keyed by (pattern, timing, start)
with interned patterns/timings/services: reuse the existing interning helpers,
keep the invariants (uint16 offsets: if the stitched trip's offsets exceed
65535 TU, do not stitch that pair), and make sure patterns/timings that are no
longer referenced do not break anything (leaving them unreferenced is fine).
Use an index by first station to stay fast (hundreds of thousands of trips).
Print: number of stitched pairs, trips removed, and up to 15 examples
("RJ 256: Wien Hauptbahnhof 7:10 -> Břeclav 8:04/8:12 -> Praha hl.n. 11:23").
Without --extra the output must not change (Austrian feeds alone: stitching
may still apply between Austrian feeds only if it finds pairs; print the count,
and if it is not 0 list them in the final report).

## Amendment 4: strip width per feed, more than 65,535 services

- `--extra NAME:PATH:MODE:KM` sets the width of the border strip for that feed
  (modes `strip` and `railall`); without `KM` it stays 125 km. Switzerland and
  Liechtenstein use `ch:…:railall:50`: every railway station, and all local
  transport within 50 km of the Austrian border (all of Liechtenstein).
- `trip_service.bin` holds four bytes per trip once there are more than 65,535
  distinct service-day sets, otherwise two as before. The router tells them apart
  by comparing the file's length with `trip_start.bin` (always two bytes per trip).
