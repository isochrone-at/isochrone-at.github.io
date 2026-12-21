# isochrone-at

Public-transport travel-time map for Austria. Static site: the timetable is
converted once to compact binary files and all routing runs in the browser.

- `build/convert.py` turns the GTFS feeds into `site/data/`:
  `python3 build/convert.py --gtfs data/gtfs --out site/data`
- `site/` is the complete website (serve it with any static file server).
- `test/` holds the router checks (`node test/synthetic.mjs`, `node test/test_router.mjs`).

The GTFS feeds are not in this repository. Download them from
https://data.mobilitaetsverbuende.at into `data/gtfs/`.

Data source: Mobilitätsverbünde Österreich OG - data.mobilitaetsverbuende.at

The converted timetable files in `site/data/` are derived from that data and
are subject to the "Datenlizenz Mobilitätsverbünde Österreich"; see
[DATA_LICENSE.md](DATA_LICENSE.md) for source, licence, changes and disclaimer.
