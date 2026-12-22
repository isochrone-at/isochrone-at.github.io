#!/usr/bin/env python3
"""Convert the Austrian GTFS feeds into the compact static-site data files."""

from __future__ import annotations

import argparse
import bisect
import csv
import io
import json
import math
import re
import statistics
import sys
import time
import zipfile
from array import array
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np

REFERENCE_DATE = "20270119"
REPORT_DATES = ("20270119", "20270123", "20270124")
MODE_NAMES = ["tram", "subway", "rail", "bus", "ferry", "lift", "funicular", "other"]
WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday",
            "friday", "saturday", "sunday")
SOURCE = "Mobilitätsverbünde Österreich OG - data.mobilitaetsverbuende.at"


def station_key(stop_id: str) -> str:
    parts = stop_id.split(":")
    # Swiss ids look like ch:1:sloid:<station>:<area>:<platform>
    n = 4 if len(parts) >= 4 and parts[2] == "sloid" else 3
    return ":".join(parts[:n]) if len(parts) >= n else stop_id


def time_tu(value: str) -> int | None:
    if not value:
        return None
    h, m, s = value.split(":")
    seconds = (int(h) * 60 + int(m)) * 60 + int(s)
    return (seconds + 5) // 10


def route_mode(value: str) -> int:
    try:
        kind = int(value)
    except (TypeError, ValueError):
        return 7
    if kind == 0 or 900 <= kind <= 999:
        return 0
    if kind == 1 or 400 <= kind <= 499:
        return 1
    if kind == 2 or 100 <= kind <= 199:
        return 2
    if kind == 3 or 200 <= kind <= 299 or 700 <= kind <= 899:
        return 3
    if kind == 4 or 1000 <= kind <= 1299:
        return 4
    if kind in (5, 6) or 1300 <= kind <= 1399:
        return 5
    if kind == 7 or 1400 <= kind <= 1499:
        return 6
    return 7


def parse_date(value: str) -> datetime:
    return datetime.strptime(value, "%Y%m%d")


def read_csv(zf: zipfile.ZipFile, name: str):
    """Stream a UTF-8-with-BOM CSV directly from an archive."""
    try:
        raw = zf.open(name)
    except KeyError:
        return None
    text = io.TextIOWrapper(raw, encoding="utf-8-sig", newline="")
    return text, csv.DictReader(text)


def calendar_range(zf: zipfile.ZipFile):
    """Return the first and last dates covered by either calendar file."""
    first = last = None
    opened = read_csv(zf, "calendar.txt")
    if opened is not None:
        text, rows = opened
        with text:
            for row in rows:
                start = parse_date(row["start_date"])
                end = parse_date(row["end_date"])
                first = start if first is None else min(first, start)
                last = end if last is None else max(last, end)
    opened = read_csv(zf, "calendar_dates.txt")
    if opened is not None:
        text, rows = opened
        with text:
            for row in rows:
                date = parse_date(row["date"])
                first = date if first is None else min(first, date)
                last = date if last is None else max(last, date)
    return first, last


def service_masks(zf: zipfile.ZipFile, date_start: datetime, n_days: int) -> dict[str, int]:
    """Map each feed-local service ID to a bit set of global day indexes."""
    masks: dict[str, int] = {}
    date_end = date_start + timedelta(days=n_days - 1)
    opened = read_csv(zf, "calendar.txt")
    if opened is not None:
        text, rows = opened
        with text:
            for row in rows:
                start = max(date_start, parse_date(row["start_date"]))
                end = min(date_end, parse_date(row["end_date"]))
                mask = 0
                for d in range(max(0, (end - start).days + 1)):
                    weekday = WEEKDAYS[(start.weekday() + d) % 7]
                    if row.get(weekday, "0") == "1":
                        mask |= 1 << ((start - date_start).days + d)
                masks[row["service_id"]] = mask
    first_date = date_start.strftime("%Y%m%d")
    last_date = date_end.strftime("%Y%m%d")
    opened = read_csv(zf, "calendar_dates.txt")
    if opened is not None:
        text, rows = opened
        with text:
            for row in rows:
                date = row["date"]
                if not (first_date <= date <= last_date):
                    continue
                service = row["service_id"]
                bit = 1 << (parse_date(date) - date_start).days
                if row["exception_type"] == "1":
                    masks[service] = masks.get(service, 0) | bit
                elif row["exception_type"] == "2":
                    masks[service] = masks.get(service, 0) & ~bit
    return masks


def interpolate(values: list[int | None]) -> list[int] | None:
    known = [i for i, value in enumerate(values) if value is not None]
    if not known:
        return None
    result = values.copy()
    first, last = known[0], known[-1]
    for i in range(first):
        result[i] = values[first]
    for i in range(last + 1, len(values)):
        result[i] = values[last]
    for left, right in zip(known, known[1:]):
        a, b = values[left], values[right]
        span = right - left
        for i in range(left + 1, right):
            result[i] = int(a + (b - a) * (i - left) / span + 0.5)
    return result  # type: ignore[return-value]


def build_pattern_timing(raw_rows, local_keys, local_platforms):
    """Return the station/platform pattern, relative timing, and departure, or None."""
    raw_rows.sort(key=lambda row: row[0])
    merged = []
    for _seq, stop, arr, dep, flags in raw_rows:
        key = local_keys[stop]
        platform = local_platforms[stop]
        if merged and merged[-1][0] == key:
            old = merged[-1]
            # Arrival of the first row, departure of the last. A flag denies
            # pickup/alighting only if every merged row denies it.
            old[3] = dep
            old[4] &= flags
        else:
            merged.append([key, platform, arr, dep, flags])
    if len(merged) < 2:
        return None
    arrivals = interpolate([row[2] for row in merged])
    departures = interpolate([row[3] for row in merged])
    if arrivals is None or departures is None:
        return None
    previous = 0
    for i in range(len(merged)):
        arrivals[i] = max(arrivals[i], previous)
        departures[i] = max(departures[i], arrivals[i], previous)
        previous = departures[i]
    start = departures[0]
    arrivals[0] = start  # a dwell at the first stop must not give a negative offset
    if start < 0 or start > 65535:
        return "start_overflow"
    timing = tuple((arrivals[i] - start, departures[i] - start)
                   for i in range(len(merged)))
    if any(a < 0 or d < 0 or a > 65535 or d > 65535 for a, d in timing):
        return "offset_overflow"
    pattern = tuple((row[0], row[1], row[4]) for row in merged)
    return pattern, timing, start


def haversine_m(lat1, lon1, lat2, lon2):
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = phi2 - phi1
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 6371008.8 * 2 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1 - a)))


def normalise_station_name(name):
    """Normalise names for cross-feed station matching (SPEC5)."""
    name = name.lower().replace("hauptbahnhof", "hbf").replace("bahnhof", "bf")
    name = re.sub(r"\([^)]*\)", " ", name)
    tokens = re.sub(r"[\W_]+", " ", name, flags=re.UNICODE).split()
    filtered = [token for token in tokens if token not in ("bf", "bahnhof")]
    if filtered:
        tokens = filtered
    return " ".join(tokens)


class BorderDistance:
    """Fast equirectangular distance-to-border queries for the DE clip."""

    LIMIT_M = 125000.0
    CELL_M = 50000.0

    def __init__(self, flat_rings, limit_km=None):
        if limit_km is not None:
            self.LIMIT_M = limit_km * 1000.0
        cos_lat = math.cos(math.radians(47.5))
        self.cos_lat = cos_lat
        self.rings = [[(ring[i], ring[i + 1])
                       for i in range(0, len(ring) - 1, 2)] for ring in flat_rings]
        self.simplified = [simplify_chain(ring) for ring in self.rings]
        self.lons = [point[0] for ring in self.rings for point in ring]
        self.lats = [point[1] for ring in self.rings for point in ring]
        self.bbox = (min(self.lons) - 1.8, min(self.lats) - 1.8,
                     max(self.lons) + 1.8, max(self.lats) + 1.8)
        self.grid = defaultdict(list)
        self.segments = []
        for ring in self.simplified:
            for a, b in zip(ring, ring[1:]):
                ax = math.radians(a[0]) * EARTH_M * cos_lat
                ay = math.radians(a[1]) * EARTH_M
                bx = math.radians(b[0]) * EARTH_M * cos_lat
                by = math.radians(b[1]) * EARTH_M
                index = len(self.segments)
                self.segments.append((ax, ay, bx, by))
                for ix in range(math.floor(min(ax, bx) / self.CELL_M),
                                math.floor(max(ax, bx) / self.CELL_M) + 1):
                    for iy in range(math.floor(min(ay, by) / self.CELL_M),
                                    math.floor(max(ay, by) / self.CELL_M) + 1):
                        self.grid[(ix, iy)].append(index)
        # Union the 9x9 neighbourhoods once, rather than doing 81 dictionary/
        # set operations for each of Germany's roughly 680,000 stops.
        radius = math.ceil(self.LIMIT_M / self.CELL_M) + 1
        segment_cells = list(self.grid)
        query_cells = set()
        for ix, iy in segment_cells:
            for dx in range(-radius, radius + 1):
                for dy in range(-radius, radius + 1):
                    query_cells.add((ix + dx, iy + dy))
        nearby = {}
        for ix, iy in query_cells:
            indexes = set()
            for dx in range(-radius, radius + 1):
                for dy in range(-radius, radius + 1):
                    indexes.update(self.grid.get((ix + dx, iy + dy), ()))
            nearby[(ix, iy)] = tuple(indexes)
        self.grid = nearby

    def contains(self, lon, lat):
        inside = False
        for ring in self.rings:
            for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
                if (y1 > lat) != (y2 > lat):
                    crossing = (x2 - x1) * (lat - y1) / (y2 - y1) + x1
                    if lon < crossing:
                        inside = not inside
        return inside

    def within_limit(self, lon, lat):
        """True within 125 km of a (simplified) border segment or inside Austria."""
        if not self.lons:
            return False
        min_lon, min_lat, max_lon, max_lat = self.bbox
        if not (min_lon <= lon <= max_lon and min_lat <= lat <= max_lat):
            return False
        x = math.radians(lon) * EARTH_M * self.cos_lat
        y = math.radians(lat) * EARTH_M
        ix, iy = math.floor(x / self.CELL_M), math.floor(y / self.CELL_M)
        indexes = self.grid.get((ix, iy))
        if not indexes:
            return self.contains(lon, lat)
        best2 = math.inf
        for index in indexes:
            ax, ay, bx, by = self.segments[index]
            sx, sy = bx - ax, by - ay
            length2 = sx * sx + sy * sy
            if length2:
                t = max(0.0, min(1.0, ((x - ax) * sx + (y - ay) * sy) / length2))
            else:
                t = 0.0
            distance2 = (x - ax - t * sx) ** 2 + (y - ay - t * sy) ** 2
            if distance2 < best2:
                best2 = distance2
        return best2 <= self.LIMIT_M * self.LIMIT_M or self.contains(lon, lat)


def make_footpaths(coords):
    """Return undirected footpath pairs using a roughly 400 m grid hash."""
    cell_degrees = 400.0 / 111320.0
    grid = defaultdict(list)
    cells = []
    for i, (lat, lon) in enumerate(coords):
        cell = (math.floor(lat / cell_degrees), math.floor(lon / cell_degrees))
        cells.append(cell)
        grid[cell].append(i)
    pairs = []
    for i, (lat, lon) in enumerate(coords):
        x, y = cells[i]
        # Extra cells handle longitude cells being narrower than 400 m and
        # stations lying exactly on cell boundaries.
        for dx in range(-2, 3):
            for dy in range(-2, 3):
                for j in grid.get((x + dx, y + dy), ()):
                    if j <= i:
                        continue
                    lat2, lon2 = coords[j]
                    distance = haversine_m(lat, lon, lat2, lon2)
                    if distance <= 400.0:
                        duration = math.ceil(distance * 1.3 / 1.25 / 10) + 6
                        if duration > 255:
                            raise AssertionError("footpath duration exceeds uint8")
                        pairs.append((i, j, duration))
    return pairs


def write_array(path: Path, dtype, values):
    array = np.asarray(values, dtype=np.dtype(dtype).newbyteorder("<"))
    array.tofile(path)
    return array


SNAP_LAT = 0.0015
SNAP_LON = 0.0022
EARTH_M = 6371008.8


def snapped_cell(lon, lat):
    """Encode an in-bounds snapped cell as one compact integer."""
    return (math.floor(lat / SNAP_LAT) << 32) | math.floor(lon / SNAP_LON)


def cell_coordinates(cell):
    ix = cell & 0xffffffff
    iy = cell >> 32
    return (ix + 0.5) * SNAP_LON, (iy + 0.5) * SNAP_LAT


def simplify_chain(points, tolerance=120.0):
    """Douglas-Peucker in an equirectangular projection centred at 47.5 deg."""
    if len(points) <= 2:
        return points
    cos_lat = math.cos(math.radians(47.5))
    projected = [(math.radians(lon) * EARTH_M * cos_lat,
                  math.radians(lat) * EARTH_M) for lon, lat in points]
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        if last <= first + 1:
            continue
        ax, ay = projected[first]
        bx, by = projected[last]
        dx, dy = bx - ax, by - ay
        length2 = dx * dx + dy * dy
        best_distance = -1.0
        best_index = first
        for i in range(first + 1, last):
            px, py = projected[i]
            if length2:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length2))
                qx, qy = ax + t * dx, ay + t * dy
            else:
                qx, qy = ax, ay
            distance = math.hypot(px - qx, py - qy)
            if distance > best_distance:
                best_distance = distance
                best_index = i
        if best_distance > tolerance:
            keep[best_index] = True
            stack.append((first, best_index))
            stack.append((best_index, last))
    return [point for point, retained in zip(points, keep) if retained]


def chains_from_edges(edges):
    """Walk maximal degree-two chains, then any remaining pure cycles."""
    adjacency = defaultdict(set)
    for a, b in edges:
        adjacency[a].add(b)
        adjacency[b].add(a)
    used = set()

    def edge_key(a, b):
        return (a, b) if a < b else (b, a)

    def walk(start, following):
        path = [start, following]
        used.add(edge_key(start, following))
        previous, current = start, following
        while current != start and len(adjacency[current]) == 2:
            following = next(node for node in adjacency[current] if node != previous)
            key = edge_key(current, following)
            if key in used:
                break
            used.add(key)
            path.append(following)
            previous, current = current, following
        return path

    chains = []
    for start in sorted(adjacency):
        if len(adjacency[start]) == 2:
            continue
        for following in sorted(adjacency[start]):
            if edge_key(start, following) not in used:
                chains.append(walk(start, following))
    for a, b in sorted(edges):
        if edge_key(a, b) not in used:
            chains.append(walk(a, b))
    return chains, adjacency


def clip_segment_to_box(lon_a, lat_a, lon_b, lat_b):
    """Liang-Barsky clip to the same bounds used for shape points."""
    dx, dy = lon_b - lon_a, lat_b - lat_a
    lower, upper = 0.0, 1.0
    for p, q in ((-dx, lon_a - 8.0), (dx, 18.5 - lon_a),
                 (-dy, lat_a - 45.3), (dy, 50.0 - lat_a)):
        if p == 0.0:
            if q < 0.0:
                return None
            continue
        ratio = q / p
        if p < 0.0:
            lower = max(lower, ratio)
        else:
            upper = min(upper, ratio)
        if lower > upper:
            return None
    first = (lon_a + lower * dx, lat_a + lower * dy)
    last = (lon_a + upper * dx, lat_a + upper * dy)
    return None if first == last else (*first, *last)


def make_rail_lines(requirements, coords, station_index, pattern_values):
    """Build one snapped, simplified network plus straight fallbacks."""
    edges = set()
    fallback_patterns = set()
    for archive, shape_patterns, unshaped_patterns in requirements:
        if not shape_patterns and not unshaped_patterns:
            continue
        fallback_patterns.update(unshaped_patterns)
        if not shape_patterns:
            continue
        print(f"\nReading rail shapes from {archive.name}", flush=True)
        # Each value is a flat double array of sequence, lon, lat. Outside-box
        # rows are NaN sentinels, retaining sequence breaks without coordinates.
        shape_points = {}
        found_shapes = set()
        with zipfile.ZipFile(archive) as zf:
            opened = read_csv(zf, "shapes.txt")
            if opened is not None:
                text, rows = opened
                with text:
                    for n, row in enumerate(rows, 1):
                        shape_id = row.get("shape_id", "")
                        if shape_id not in shape_patterns:
                            continue
                        try:
                            sequence = int(row["shape_pt_sequence"])
                            lon = float(row["shape_pt_lon"])
                            lat = float(row["shape_pt_lat"])
                        except (TypeError, ValueError):
                            continue
                        values = shape_points.get(shape_id)
                        if values is None:
                            values = array("d")
                            shape_points[shape_id] = values
                        found_shapes.add(shape_id)
                        if 8.0 <= lon <= 18.5 and 45.3 <= lat <= 50.0:
                            values.extend((sequence, lon, lat))
                        else:
                            values.extend((sequence, math.nan, math.nan))
                        if n % 1000000 == 0:
                            print(f"  {n:,} shapes rows", flush=True)
        for shape_id in set(shape_patterns) - found_shapes:
            fallback_patterns.update(shape_patterns[shape_id])
        for shape_id, values in shape_points.items():
            points = np.frombuffer(values, dtype=np.float64).reshape(-1, 3)
            points = points[np.argsort(points[:, 0], kind="stable")]
            previous = None
            for _sequence, lon, lat in points:
                if math.isnan(lon):
                    previous = None
                    continue
                cell = snapped_cell(lon, lat)
                if cell == previous:
                    continue
                if previous is not None:
                    lon_a, lat_a = cell_coordinates(previous)
                    lon_b, lat_b = cell_coordinates(cell)
                    if haversine_m(lat_a, lon_a, lat_b, lon_b) <= 3000.0:
                        edge = (previous, cell) if previous < cell else (cell, previous)
                        edges.add(edge)
                previous = cell
        del shape_points

    chains, adjacency = chains_from_edges(edges)
    rail = []
    cos_lat = math.cos(math.radians(47.5))
    for chain in chains:
        points = [cell_coordinates(cell) for cell in chain]
        projected = [(math.radians(lon) * EARTH_M * cos_lat,
                      math.radians(lat) * EARTH_M) for lon, lat in points]
        length = sum(math.dist(a, b) for a, b in zip(projected, projected[1:]))
        dangling = (len(adjacency[chain[0]]) == 1 or len(adjacency[chain[-1]]) == 1)
        if length < 300.0 and dangling:
            continue
        simplified = simplify_chain(points)
        rail.append([round(value, 4) for lon, lat in simplified for value in (lon, lat)])

    # Old station-to-station geometry is retained only for rail trips without
    # corresponding shape rows in their feed.
    rail_pairs = set()
    for pidx in fallback_patterns:
        indexes = [station_index[key] for key, _platform, _flags in pattern_values[pidx]]
        for a, b in zip(indexes, indexes[1:]):
            pair = (a, b) if a < b else (b, a)
            rail_pairs.add(pair)
    for a, b in sorted(rail_pairs):
        lat_a, lon_a = coords[a]
        lat_b, lon_b = coords[b]
        if haversine_m(lat_a, lon_a, lat_b, lon_b) <= 150000:
            clipped = clip_segment_to_box(lon_a, lat_a, lon_b, lat_b)
            if clipped is not None:
                rail.append([round(value, 4) for value in clipped])
    return {"rail": rail}


def topology_rings(geometry):
    if geometry.get("type") == "Polygon":
        return geometry.get("arcs", [])
    if geometry.get("type") == "MultiPolygon":
        return [ring for polygon in geometry.get("arcs", []) for ring in polygon]
    return []


def stitch_ring(references, arcs):
    points = []
    for reference in references:
        arc = arcs[~reference] if reference < 0 else arcs[reference]
        part = arc[::-1] if reference < 0 else arc
        if points and part and points[-1] == part[0]:
            part = part[1:]
        points.extend(part)
    return points


def make_borders(path):
    """Decode world-atlas TopoJSON and clip non-Austrian arcs."""
    with path.open(encoding="utf-8") as handle:
        topology = json.load(handle)
    scale = topology["transform"]["scale"]
    translate = topology["transform"]["translate"]
    arcs = []
    for encoded in topology["arcs"]:
        x = y = 0
        points = []
        for dx, dy in encoded:
            x += dx
            y += dy
            points.append((x * scale[0] + translate[0],
                           y * scale[1] + translate[1]))
        arcs.append(points)

    geometries = topology["objects"]["countries"]["geometries"]
    austria_geometries = [g for g in geometries if g.get("id") == "040"]
    austria_references = [ring for geometry in austria_geometries
                          for ring in topology_rings(geometry)]
    austria_arc_ids = {~ref if ref < 0 else ref for ring in austria_references
                       for ref in ring}
    austria = []
    for references in austria_references:
        ring = stitch_ring(references, arcs)
        austria.append([round(value, 4) for lon, lat in ring for value in (lon, lat)])

    others = []
    for arc_id, points in enumerate(arcs):
        if arc_id in austria_arc_ids:
            continue
        piece = []
        for lon, lat in points:
            if 7.0 <= lon <= 19.5 and 44.8 <= lat <= 50.6:
                piece.extend((lon, lat))
            else:
                if len(piece) >= 4:
                    others.append([round(value, 4) for value in piece])
                piece = []
        if len(piece) >= 4:
            others.append([round(value, 4) for value in piece])
    return {"austria": austria, "others": others}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gtfs", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--borders", type=Path, default=Path("data/borders/countries-10m.json"))
    parser.add_argument("--extra", action="append", default=[], metavar="NAME:PATH[:MODE[:KM]]",
                        help="additional GTFS feed (mode: strip, all or railall; "
                             "KM: strip width, default 125); repeatable")
    args = parser.parse_args()
    extra_feeds = []
    for value in args.extra:
        kind, separator, tail = value.partition(":")
        strip_km = None
        head, km_separator, last = tail.rpartition(":")
        if km_separator and re.fullmatch(r"[1-9][0-9]{0,2}", last):
            strip_km, tail = int(last), head
        filename, mode_separator, mode = tail.rpartition(":")
        if not mode_separator:
            filename, mode = tail, "strip"
        if (not separator or not re.fullmatch(r"[a-z][a-z0-9]*", kind) or
                not filename or mode not in ("strip", "all", "railall")):
            parser.error(f"--extra must be NAME:PATH[:strip|all|railall[:KM]], got {value!r}")
        extra_feeds.append((kind, Path(filename), mode, strip_km))
    archives = sorted(args.gtfs.glob("*.zip"))
    if not archives:
        parser.error(f"no zip files in {args.gtfs}")

    started = time.monotonic()
    date_start = date_end = None
    for archive in archives:
        with zipfile.ZipFile(archive) as zf:
            first, last = calendar_range(zf)
        if first is not None:
            date_start = first if date_start is None else min(date_start, first)
            date_end = last if date_end is None else max(date_end, last)
    if date_start is None or date_end is None:
        parser.error("no dates in calendar.txt or calendar_dates.txt")
    n_days = min(400, (date_end - date_start).days + 1)
    assert n_days > 0
    reference_day = (parse_date(REFERENCE_DATE) - date_start).days
    if not 0 <= reference_day < n_days:
        raise RuntimeError("reference date is outside the retained calendar range")
    report_days = [(parse_date(date) - date_start).days for date in REPORT_DATES]
    report_bits = [1 << d if 0 <= d < n_days else 0 for d in report_days]
    reference_bit = 1 << reference_day
    print(f"Calendar: {date_start:%Y-%m-%d} through {date_end:%Y-%m-%d}; "
          f"retaining {n_days} days", flush=True)
    all_stops = {}
    used_stop_ids = set()
    used_station_keys = set()
    patterns = {}
    timings = {}
    pattern_values = []
    timing_values = []
    trips = {}
    service_sets = []
    service_indexes = {}

    def intern_service(days):
        index = service_indexes.get(days)
        if index is None:
            index = len(service_sets)
            service_indexes[days] = index
            service_sets.append(days)
        return index

    platform_names = [""]
    platform_name_indexes = {"": 0}
    route_names = []
    route_name_indexes = {}
    rail_requirements = []
    feed_stats = []
    extra_station_members = defaultdict(dict)
    extra_sources = []
    warnings = Counter()

    def warning(kind, detail=""):
        warnings[kind] += 1
        if warnings[kind] <= 3:
            print(f"WARNING {kind}: {detail}", file=sys.stderr)

    for archive in archives:
        feed_started = time.monotonic()
        print(f"\nReading {archive.name}", flush=True)
        with zipfile.ZipFile(archive) as zf:
            stops = {}
            local_keys = []
            local_stop_ids = []
            local_platforms = []
            opened = read_csv(zf, "stops.txt")
            if opened is None:
                raise RuntimeError(f"{archive.name}: missing stops.txt")
            text, rows = opened
            with text:
                for row in rows:
                    stop_id = row["stop_id"]
                    key = sys.intern(station_key(stop_id))
                    record = (key, float(row["stop_lat"]), float(row["stop_lon"]),
                              row["stop_name"])
                    local_index = len(local_keys)
                    stops[stop_id] = local_index
                    local_keys.append(key)
                    local_stop_ids.append(stop_id)
                    platform = row.get("platform_code") or ""
                    platform_index = platform_name_indexes.get(platform)
                    if platform_index is None:
                        platform_index = len(platform_names)
                        assert platform_index < 65536
                        platform_name_indexes[platform] = platform_index
                        platform_names.append(platform)
                    local_platforms.append(platform_index)
                    all_stops.setdefault(stop_id, record)

            masks = service_masks(zf, date_start, n_days)
            feed_services = {service: intern_service(days)
                             for service, days in masks.items() if days}
            modes = {}
            display_names = {}
            opened = read_csv(zf, "routes.txt")
            if opened is None:
                raise RuntimeError(f"{archive.name}: missing routes.txt")
            text, rows = opened
            with text:
                for row in rows:
                    route_id = row["route_id"]
                    modes[route_id] = route_mode(row.get("route_type", ""))
                    short_name = (row.get("route_short_name") or "").strip()
                    long_name = (row.get("route_long_name") or "").strip()
                    display_names[route_id] = short_name or long_name

            # Value = service index | mode << 16. The combined integer and the
            # stop-local integer indexes keep buffered stop_times compact.
            trip_info = {}
            trip_display_names = {}
            trip_shapes = {}
            opened = read_csv(zf, "trips.txt")
            if opened is None:
                raise RuntimeError(f"{archive.name}: missing trips.txt")
            text, rows = opened
            with text:
                for row in rows:
                    service_index = feed_services.get(row["service_id"])
                    if service_index is not None:
                        trip_id = row["trip_id"]
                        route_id = row["route_id"]
                        mode = modes.get(route_id, 7)
                        trip_info[trip_id] = service_index | (mode << 16)
                        # Trains are known by their number ("RJX 162"), kept in
                        # trip_short_name; other modes by their line.
                        train = (row.get("trip_short_name") or "").strip() if mode == 2 else ""
                        trip_display_names[trip_id] = train or display_names.get(route_id, "")
                        if mode == 2 and service_sets[service_index] & reference_bit:
                            trip_shapes[trip_id] = row.get("shape_id", "")

            trip_rows = {trip_id: [] for trip_id in trip_info}
            missing_stops = set()
            invalid_trips = set()
            opened = read_csv(zf, "stop_times.txt")
            if opened is None:
                raise RuntimeError(f"{archive.name}: missing stop_times.txt")
            text, rows = opened
            with text:
                for n, row in enumerate(rows, 1):
                    trip_id = row["trip_id"]
                    if trip_id in invalid_trips:
                        continue
                    buffered = trip_rows.get(trip_id)
                    if buffered is None:
                        continue
                    stop = stops.get(row["stop_id"])
                    if stop is None:
                        missing_stops.add(row["stop_id"])
                        invalid_trips.add(trip_id)
                        trip_rows.pop(trip_id, None)
                        continue
                    flags = ((1 if row.get("pickup_type", "0") == "1" else 0) |
                             (2 if row.get("drop_off_type", "0") == "1" else 0))
                    try:
                        compact = (int(row["stop_sequence"]), stop,
                                   time_tu(row["arrival_time"]),
                                   time_tu(row["departure_time"]), flags)
                    except (TypeError, ValueError):
                        warning("invalid stop_times row", f"{archive.name}: {trip_id}")
                        invalid_trips.add(trip_id)
                        trip_rows.pop(trip_id, None)
                        continue
                    buffered.append(compact)
                    if n % 1000000 == 0:
                        print(f"  {n:,} stop_times rows", flush=True)
            if missing_stops:
                warning("dropped trips referencing missing stops",
                        f"{archive.name}: {len(missing_stops)} distinct stop IDs, "
                        f"{len(invalid_trips)} affected trips")

            feed_stations = set()
            feed_patterns = set()
            feed_timings = set()
            feed_days = [0] * len(REPORT_DATES)
            feed_valid = 0
            feed_shape_patterns = defaultdict(set)
            feed_unshaped_patterns = set()
            for trip_id, raw in trip_rows.items():
                result = build_pattern_timing(raw, local_keys, local_platforms)
                if result is None:
                    warnings["dropped short or entirely untimed trips"] += 1
                    continue
                if result == "start_overflow":
                    warning("dropped trip start outside uint16", f"{archive.name}: {trip_id}")
                    continue
                if result == "offset_overflow":
                    warning("dropped trip timing outside uint16", f"{archive.name}: {trip_id}")
                    continue
                pattern, timing, start = result
                pidx = patterns.get(pattern)
                if pidx is None:
                    pidx = len(pattern_values)
                    patterns[pattern] = pidx
                    pattern_values.append(pattern)
                tidx = timings.get(timing)
                if tidx is None:
                    tidx = len(timing_values)
                    timings[timing] = tidx
                    timing_values.append(timing)
                info = trip_info[trip_id]
                service_index, mode = info & 0xffff, info >> 16
                display_name = trip_display_names[trip_id]
                route_index = route_name_indexes.get(display_name)
                if route_index is None:
                    route_index = len(route_names)
                    route_name_indexes[display_name] = route_index
                    route_names.append(display_name)
                    assert len(route_names) < 65536
                key = (pidx, tidx, start)
                previous = trips.get(key)
                if previous is None:
                    trips[key] = [pidx, tidx, start, service_index, mode, route_index]
                else:
                    # Preserve duplicate-trip merging by interning the union of
                    # the two services' days, as the old day bitmask did.
                    previous[3] = intern_service(
                        service_sets[previous[3]] | service_sets[service_index])
                if mode == 2 and service_sets[service_index] & reference_bit:
                    shape_id = trip_shapes.get(trip_id, "")
                    if shape_id:
                        feed_shape_patterns[shape_id].add(pidx)
                    else:
                        feed_unshaped_patterns.add(pidx)
                feed_patterns.add(pidx)
                feed_timings.add(tidx)
                feed_valid += 1
                for d, bit in enumerate(report_bits):
                    if bit and service_sets[service_index] & bit:
                        feed_days[d] += 1
                for row in raw:
                    stop_id = local_stop_ids[row[1]]
                    used_stop_ids.add(stop_id)
                    feed_stations.add(local_keys[row[1]])
                used_station_keys.update(key for key, _platform, _flags in pattern)
            feed_stats.append({
                "name": archive.name,
                "stations": feed_stations,
                "patterns": feed_patterns,
                "timings": feed_timings,
                "days": feed_days,
                "valid": feed_valid,
            })
            rail_requirements.append((archive, feed_shape_patterns, feed_unshaped_patterns))
            print(f"  valid trips: {feed_valid:,}; stations: {len(feed_stations):,}; "
                  f"patterns: {len(feed_patterns):,}; timings: {len(feed_timings):,}; "
                  f"elapsed: {time.monotonic() - feed_started:.1f}s", flush=True)
            # Release the largest per-feed structures before opening the next.
            del trip_rows, trip_info, stops, local_keys, local_stop_ids, local_platforms
            del trip_display_names, trip_shapes, masks, feed_services

    for kind, archive, mode_arg, strip_km in extra_feeds:
        generic = kind not in ("de", "sta")
        mode = mode_arg if generic else ("all" if kind == "sta" else "strip")
        feed_started = time.monotonic()
        print(f"\nReading {archive.name} (extra {kind}, mode {mode})", flush=True)
        border_clip = None
        if mode in ("strip", "railall"):
            if not args.borders.exists():
                raise RuntimeError(f"{kind} clipping requires borders input: {args.borders}")
            border_clip = BorderDistance(make_borders(args.borders)["austria"], strip_km)
        prior_station_keys = set(used_station_keys)
        with zipfile.ZipFile(archive) as zf:
            german_names = {}
            if kind == "sta":
                opened = read_csv(zf, "translations.txt")
                if opened is not None:
                    text, rows = opened
                    with text:
                        for row in rows:
                            if (row.get("table_name") == "stops" and
                                    row.get("field_name") == "stop_name" and
                                    row.get("language") == "de"):
                                german_names[row["record_id"]] = row["translation"]

            rail_stop_ids = None
            if mode == "railall":
                rail_routes = set()
                opened = read_csv(zf, "routes.txt")
                if opened is None:
                    raise RuntimeError(f"{archive.name}: missing routes.txt")
                text, rows = opened
                with text:
                    for row in rows:
                        if route_mode(row.get("route_type", "")) == 2:
                            rail_routes.add(row["route_id"])
                rail_trips = set()
                opened = read_csv(zf, "trips.txt")
                if opened is None:
                    raise RuntimeError(f"{archive.name}: missing trips.txt")
                text, rows = opened
                with text:
                    for row in rows:
                        if row["route_id"] in rail_routes:
                            rail_trips.add(row["trip_id"])
                rail_stop_ids = set()
                opened = read_csv(zf, "stop_times.txt")
                if opened is None:
                    raise RuntimeError(f"{archive.name}: missing stop_times.txt")
                text, rows = opened
                with text:
                    for n, row in enumerate(rows, 1):
                        if row["trip_id"] in rail_trips:
                            rail_stop_ids.add(row["stop_id"])
                        if n % 1000000 == 0:
                            print(f"  {n:,} stop_times rail pre-pass rows", flush=True)
                print(f"  rail pre-pass: {len(rail_stop_ids):,} served stops", flush=True)
                del rail_routes, rail_trips

            stops = {}
            local_keys = []
            local_stop_ids = []
            local_platforms = []
            local_records = []
            provisional_members = defaultdict(list)
            opened = read_csv(zf, "stops.txt")
            if opened is None:
                raise RuntimeError(f"{archive.name}: missing stops.txt")
            text, rows = opened
            with text:
                for n, row in enumerate(rows, 1):
                    try:
                        lon, lat = float(row["stop_lon"]), float(row["stop_lat"])
                    except (TypeError, ValueError):
                        warning("invalid extra stop coordinates", archive.name)
                        continue
                    stop_id = row["stop_id"]
                    in_box = 5.0 <= lon <= 25.0 and 43.0 <= lat <= 53.6
                    if generic and mode == "all" and not in_box:
                        continue
                    if mode == "strip" and not border_clip.within_limit(lon, lat):
                        continue
                    if mode == "railall" and not (
                            (in_box and stop_id in rail_stop_ids) or
                            border_clip.within_limit(lon, lat)):
                        continue
                    if kind == "de":
                        key = "de~" + (row.get("parent_station") or stop_id)
                    elif generic:
                        parent = row.get("parent_station") or ""
                        if parent:
                            key = kind + "~" + parent
                        else:
                            # No station grouping in the feed (e.g. Bratislava):
                            # platforms of one stop share the name and lie
                            # within a few hundred metres.
                            key = (f"{kind}~{row['stop_name']}~"
                                   f"{round(lat / 0.005)}~{round(lon / 0.0075)}")
                    else:
                        key = station_key(stop_id)
                    key = sys.intern(key)
                    name = german_names.get(stop_id) or row["stop_name"]
                    record = (key, lat, lon, name)
                    stop = len(local_keys)
                    stops[stop_id] = stop
                    local_keys.append(key)
                    local_stop_ids.append(stop_id)
                    local_records.append(record)
                    provisional_members[key].append(record)
                    platform = row.get("platform_code") or ""
                    platform_index = platform_name_indexes.get(platform)
                    if platform_index is None:
                        platform_index = len(platform_names)
                        assert platform_index < 65536
                        platform_name_indexes[platform] = platform_index
                        platform_names.append(platform)
                    local_platforms.append(platform_index)
                    if n % 100000 == 0:
                        print(f"  {n:,} stops rows; {len(local_keys):,} kept", flush=True)
            print(f"  kept {len(local_keys):,} of {n:,} stops", flush=True)

            merged_stations = 0
            new_stations = 0
            if True:
                existing_records = defaultdict(list)
                for stop_id in used_stop_ids:
                    record = all_stops.get(stop_id)
                    if record is not None:
                        existing_records[record[0]].append(record)
                for key in prior_station_keys:
                    existing_records[key].extend(extra_station_members.get(key, {}).values())
                existing_coords = {}
                existing_names = {}
                for key in prior_station_keys:
                    members = existing_records[key]
                    if not members:
                        raise RuntimeError(f"station {key} has no usable member-stop coordinates")
                    existing_coords[key] = (sum(m[1] for m in members) / len(members),
                                            sum(m[2] for m in members) / len(members))
                    counts = Counter(m[3] for m in members)
                    existing_names[key] = max(counts, key=lambda name: (counts[name], name))

                cell_degrees = 600.0 / 111320.0
                station_grid = defaultdict(list)
                for key, (lat, lon) in existing_coords.items():
                    cell = (math.floor(lat / cell_degrees), math.floor(lon / cell_degrees))
                    station_grid[cell].append(key)
                normalised_existing = {key: normalise_station_name(name)
                                       for key, name in existing_names.items()}
                key_map = {}
                for provisional in sorted(provisional_members):
                    if provisional in prior_station_keys:
                        # Same id scheme as the Austrian feeds: already the same station.
                        key_map[provisional] = provisional
                        merged_stations += 1
                        continue
                    members = provisional_members[provisional]
                    lat = sum(m[1] for m in members) / len(members)
                    lon = sum(m[2] for m in members) / len(members)
                    counts = Counter(m[3] for m in members)
                    name = max(counts, key=lambda value: (counts[value], value))
                    normalised = normalise_station_name(name)
                    tokens = set(normalised.split())
                    x, y = math.floor(lat / cell_degrees), math.floor(lon / cell_degrees)
                    nearest_key = None
                    nearest_distance = math.inf
                    nearest_rank = 2  # 0 = same name, 1 = looser name rule
                    for dx in range(-2, 3):
                        for dy in range(-2, 3):
                            for candidate in station_grid.get((x + dx, y + dy), ()):
                                other_lat, other_lon = existing_coords[candidate]
                                distance = haversine_m(lat, lon, other_lat, other_lon)
                                if distance > 600.0:
                                    continue
                                other_normalised = normalised_existing[candidate]
                                other_tokens = set(other_normalised.split())
                                names_match = (distance <= 600.0 and normalised == other_normalised)
                                names_contain = (distance <= 150.0 and
                                                 (tokens <= other_tokens or other_tokens <= tokens))
                                # South Tyrol: the Austrian feeds know a few Italian
                                # stations under other ids and names ("Bolzano/Bozen"
                                # vs "Bolzano, Stazione di Bolzano"): same place if
                                # close and sharing a real name word.
                                names_share = ((kind == "sta" or generic) and distance <= 200.0 and
                                               not candidate.startswith("at:") and
                                               any(len(token) >= 4 for token in tokens & other_tokens))
                                # A station with the same name beats a nearer one whose
                                # name merely contains it ("Wien Meidling" must not
                                # land on the bus stop "Wien Meidling, Eichenstraße").
                                rank = 0 if names_match else 1
                                if ((names_match or names_contain or names_share) and
                                        (rank, distance) < (nearest_rank, nearest_distance)):
                                    nearest_key, nearest_distance, nearest_rank = candidate, distance, rank
                    if nearest_key is None:
                        key_map[provisional] = provisional
                        new_stations += 1
                    else:
                        key_map[provisional] = nearest_key
                        merged_stations += 1
                local_keys = [key_map[key] for key in local_keys]
                print(f"  provisional stations: merged={merged_stations:,}, new={new_stations:,}",
                      flush=True)
            new_station_keys = set(local_keys) - prior_station_keys

            masks = service_masks(zf, date_start, n_days)
            feed_services = {service: intern_service(days)
                             for service, days in masks.items() if days}
            modes = {}
            local_display_names = [""]
            display_name_indexes = {"": 0}
            route_display = {}
            opened = read_csv(zf, "routes.txt")
            if opened is None:
                raise RuntimeError(f"{archive.name}: missing routes.txt")
            text, rows = opened
            with text:
                for row in rows:
                    route_id = row["route_id"]
                    modes[route_id] = route_mode(row.get("route_type", ""))
                    display_name = ((row.get("route_short_name") or "").strip() or
                                    (row.get("route_long_name") or "").strip())
                    display_index = display_name_indexes.get(display_name)
                    if display_index is None:
                        display_index = len(local_display_names)
                        display_name_indexes[display_name] = display_index
                        local_display_names.append(display_name)
                    route_display[route_id] = display_index

            # Store only metadata here. Unlike the Austrian path, no stop-time
            # lists are pre-created: Germany has more than two million trips.
            trip_info = {}
            opened = read_csv(zf, "trips.txt")
            if opened is None:
                raise RuntimeError(f"{archive.name}: missing trips.txt")
            text, rows = opened
            with text:
                for row in rows:
                    service_index = feed_services.get(row["service_id"])
                    if service_index is not None:
                        route_id = row["route_id"]
                        mode = modes.get(route_id, 7)
                        display_index = route_display.get(route_id, 0)
                        trip_info[row["trip_id"]] = (service_index | (mode << 16) |
                                                     (display_index << 20))
            scheduled_trips = len(trip_info)

            trip_rows = {}
            invalid_trips = set()
            if generic:
                # A generic feed need not group stop_times by trip. First find
                # trips touching a retained stop, then buffer every sequence
                # number for just those trips so full-order adjacency is known.
                active_trips = set()
                opened = read_csv(zf, "stop_times.txt")
                if opened is None:
                    raise RuntimeError(f"{archive.name}: missing stop_times.txt")
                text, rows = opened
                with text:
                    for n, row in enumerate(rows, 1):
                        if (row["trip_id"] in trip_info and
                                row["stop_id"] in stops):
                            active_trips.add(row["trip_id"])
                        if n % 1000000 == 0:
                            print(f"  {n:,} stop_times pre-pass rows; "
                                  f"{len(active_trips):,} active trips", flush=True)
                trip_rows = {trip_id: [] for trip_id in active_trips}
                del active_trips
            opened = read_csv(zf, "stop_times.txt")
            if opened is None:
                raise RuntimeError(f"{archive.name}: missing stop_times.txt")
            text, rows = opened
            with text:
                for n, row in enumerate(rows, 1):
                    trip_id = row["trip_id"]
                    if trip_id in invalid_trips or trip_id not in trip_info:
                        continue
                    sequence = None
                    if generic:
                        try:
                            sequence = int(row["stop_sequence"])
                        except (TypeError, ValueError):
                            warning("invalid stop_times row", f"{archive.name}: {trip_id}")
                            invalid_trips.add(trip_id)
                            trip_rows.pop(trip_id, None)
                            continue
                    stop = stops.get(row["stop_id"])
                    if stop is None:
                        if generic:
                            buffered = trip_rows.get(trip_id)
                            if buffered is not None:
                                # Bare ints are cheap markers for skipped rows.
                                buffered.append(sequence)
                        continue
                    buffered = trip_rows.get(trip_id)
                    if buffered is None:
                        buffered = []
                        trip_rows[trip_id] = buffered
                    flags = ((1 if row.get("pickup_type", "0") == "1" else 0) |
                             (2 if row.get("drop_off_type", "0") == "1" else 0))
                    try:
                        compact = (sequence if generic else int(row["stop_sequence"]), stop,
                                   time_tu(row["arrival_time"]),
                                   time_tu(row["departure_time"]), flags)
                    except (TypeError, ValueError):
                        warning("invalid stop_times row", f"{archive.name}: {trip_id}")
                        invalid_trips.add(trip_id)
                        trip_rows.pop(trip_id, None)
                        continue
                    buffered.append(compact)
                    if n % 1000000 == 0:
                        print(f"  {n:,} stop_times rows; {len(trip_rows):,} trips buffered",
                              flush=True)

            # Only retained trips need a display-name string. Reading trips.txt
            # a second time is much smaller than buffering 2.1 M name strings.
            trip_display_names = {}
            opened = read_csv(zf, "trips.txt")
            text, rows = opened
            with text:
                for row in rows:
                    trip_id = row["trip_id"]
                    if trip_id not in trip_rows:
                        continue
                    info = trip_info[trip_id]
                    mode, display_index = (info >> 16) & 0xf, info >> 20
                    train = (row.get("trip_short_name") or "").strip() if mode == 2 else ""
                    line = local_display_names[display_index]
                    if train.isdigit() and line and not line.isdigit():
                        # Swiss feed: bare train number; show "IC3 564".
                        train = f"{line} {train}"
                    trip_display_names[trip_id] = train or line

            # Snapshot existing trips and their day masks. Trips from this feed
            # never cover one another, only Austrian and earlier extra feeds do.
            shared_keys = prior_station_keys.intersection(local_keys)
            existing_trips = list(trips.values())
            existing_days = [service_sets[trip[3]] for trip in existing_trips]
            index_parts = {key: [] for key in shared_keys}
            for uid, trip in enumerate(existing_trips):
                pidx, tidx, start = trip[:3]
                for position, ((key, _platform, _flags), (arr, dep)) in enumerate(
                        zip(pattern_values[pidx], timing_values[tidx])):
                    events = index_parts.get(key)
                    if events is None:
                        continue
                    events.append((start + arr, position, uid))
                    if dep != arr:
                        events.append((start + dep, position, uid))
            time_index = {}
            for key, events in index_parts.items():
                events.sort(key=lambda event: event[0])
                time_index[key] = ([event[0] for event in events], events)
            del index_parts

            def covering_days(pattern, timing, start):
                states = {}
                for position, ((key, _platform, _flags), (arr, dep)) in enumerate(
                        zip(pattern, timing)):
                    indexed = time_index.get(key)
                    if indexed is None:
                        return 0
                    times, events = indexed
                    possible = []
                    for target in (start + arr, start + dep):
                        lower = bisect.bisect_left(times, target - 6)
                        upper = bisect.bisect_right(times, target + 6)
                        possible.extend(events[lower:upper])
                    if position == 0:
                        for _event_time, other_position, uid in possible:
                            previous = states.get(uid)
                            if previous is None or other_position < previous:
                                states[uid] = other_position
                    else:
                        following = {}
                        for _event_time, other_position, uid in sorted(
                                possible, key=lambda event: event[1]):
                            previous = states.get(uid)
                            if (previous is not None and other_position > previous and
                                    uid not in following):
                                following[uid] = other_position
                        states = following
                    if not states:
                        return 0
                covered = 0
                for uid in states:
                    covered |= existing_days[uid]
                return covered

            feed_stations = set()
            feed_patterns = set()
            feed_timings = set()
            feed_days = [0] * len(REPORT_DATES)
            runs_read = 0
            feed_valid = 0
            duplicate_drops = 0
            reduced_days = 0
            kept_days = 0
            for trip_id, raw in trip_rows.items():
                raw.sort(key=(lambda row: row if isinstance(row, int) else row[0])
                         if generic else (lambda row: row[0]))
                runs = []
                current = []
                previous_sequence = None
                for row in raw:
                    if generic and isinstance(row, int):
                        if current:
                            runs.append(current)
                            current = []
                        continue
                    if kind == "de" and current and row[0] > previous_sequence + 1:
                        runs.append(current)
                        current = []
                    current.append(row)
                    previous_sequence = row[0]
                if current:
                    runs.append(current)
                for run in runs:
                    if len(run) < 2:
                        warnings["dropped short or entirely untimed trips"] += 1
                        continue
                    runs_read += 1
                    result = build_pattern_timing(run, local_keys, local_platforms)
                    if result is None:
                        warnings["dropped short or entirely untimed trips"] += 1
                        runs_read -= 1
                        continue
                    if result == "start_overflow":
                        warning("dropped trip start outside uint16", f"{archive.name}: {trip_id}")
                        runs_read -= 1
                        continue
                    if result == "offset_overflow":
                        warning("dropped trip timing outside uint16", f"{archive.name}: {trip_id}")
                        runs_read -= 1
                        continue
                    pattern, timing, start = result
                    info = trip_info[trip_id]
                    service_index, mode = info & 0xffff, (info >> 16) & 0xf
                    days = service_sets[service_index]
                    if any(key not in prior_station_keys for key, _platform, _flags in pattern):
                        covered = 0
                    else:
                        covered = covering_days(pattern, timing, start)
                    remaining = days & ~covered
                    if not remaining:
                        duplicate_drops += 1
                        continue
                    if remaining != days:
                        reduced_days += 1
                        service_index = intern_service(remaining)
                    pidx = patterns.get(pattern)
                    if pidx is None:
                        pidx = len(pattern_values)
                        patterns[pattern] = pidx
                        pattern_values.append(pattern)
                    tidx = timings.get(timing)
                    if tidx is None:
                        tidx = len(timing_values)
                        timings[timing] = tidx
                        timing_values.append(timing)
                    display_name = trip_display_names[trip_id]
                    route_index = route_name_indexes.get(display_name)
                    if route_index is None:
                        route_index = len(route_names)
                        assert route_index < 65535, "route name count would exceed 65535"
                        route_name_indexes[display_name] = route_index
                        route_names.append(display_name)
                    key = (pidx, tidx, start)
                    previous = trips.get(key)
                    if previous is None:
                        trips[key] = [pidx, tidx, start, service_index, mode, route_index]
                    else:
                        previous[3] = intern_service(
                            service_sets[previous[3]] | service_sets[service_index])
                    feed_valid += 1
                    kept_days |= remaining
                    feed_patterns.add(pidx)
                    feed_timings.add(tidx)
                    for d, bit in enumerate(report_bits):
                        if bit and remaining & bit:
                            feed_days[d] += 1
                    for row in run:
                        stop = row[1]
                        station = local_keys[stop]
                        feed_stations.add(station)
                        if station in new_station_keys:
                            stop_id = local_stop_ids[stop]
                            extra_station_members[station][stop_id] = local_records[stop]
                    used_station_keys.update(key for key, _platform, _flags in pattern)
            print(f"  trips read={runs_read:,} runs from {scheduled_trips:,} scheduled trips; "
                  f"kept={feed_valid:,}; dropped={duplicate_drops:,} as duplicates; "
                  f"reduced={reduced_days:,}", flush=True)
            feed_stats.append({
                "name": archive.name,
                "stations": feed_stations,
                "patterns": feed_patterns,
                "timings": feed_timings,
                "days": feed_days,
                "valid": feed_valid,
            })
            last_day = ((date_start + timedelta(days=kept_days.bit_length() - 1)).strftime("%Y-%m-%d")
                        if kept_days else None)
            extra_sources.append({"kind": kind, "file": archive.name, "last_day": last_day})
            print(f"  valid trips: {feed_valid:,}; stations: {len(feed_stations):,}; "
                  f"patterns: {len(feed_patterns):,}; timings: {len(feed_timings):,}; "
                  f"elapsed: {time.monotonic() - feed_started:.1f}s", flush=True)
            del trip_rows, trip_info, stops, local_keys, local_stop_ids, local_platforms
            del trip_display_names, masks, feed_services, local_records, provisional_members
            del existing_trips, existing_days, time_index

    if not trips:
        raise RuntimeError("no usable trips")
    print(f"\nCollected {len(trips):,} globally deduplicated trips", flush=True)

    # Aggregate only globally distinct member stops actually used by kept trips.
    station_members = defaultdict(list)
    for stop_id in used_stop_ids:
        record = all_stops.get(stop_id)
        if record is not None:
            station_members[record[0]].append(record)
    for key, members in extra_station_members.items():
        station_members[key].extend(members.values())
    station_keys = sorted(used_station_keys)
    station_coords = {}
    station_names = {}
    station_extent = {}
    for key in station_keys:
        members = station_members[key]
        if not members:
            raise RuntimeError(f"station {key} has no usable member-stop coordinates")
        station_coords[key] = (sum(m[1] for m in members) / len(members),
                               sum(m[2] for m in members) / len(members))
        counts = Counter(m[3] for m in members)
        station_names[key] = max(counts, key=lambda name: (counts[name], name))
        # Extent of the station: the largest distance between two of its
        # stops (bounding-box diagonal, metres). Used for the change time.
        lats = [m[1] for m in members]
        lons = [m[2] for m in members]
        height = (max(lats) - min(lats)) * 111_320.0
        width = (max(lons) - min(lons)) * 111_320.0 * math.cos(math.radians(station_coords[key][0]))
        station_extent[key] = math.hypot(height, width)

    # Join rail trips that their respective feeds cut at a border station.
    # Work on absolute TU times, then rebase the second piece on A's departure.
    # Only the service days shared by both pieces move to the stitched trip.
    number_by_route = {}

    def train_number(trip):
        route_index = trip[5]
        if route_index not in number_by_route:
            number = None
            for token in reversed(route_names[route_index].split()):
                if token.isascii() and token.isdigit():
                    number = int(token)
                    break
            number_by_route[route_index] = number
        return number_by_route[route_index]

    def example_time(tu):
        return f"{tu // 360}:{(tu % 360) // 6:02d}"

    stitched_pairs = 0
    stitched_removed = 0
    stitched_examples = []
    for _pass in range(4):
        current = [trip for trip in trips.values() if service_sets[trip[3]]]
        groups = defaultdict(list)
        for trip in current:
            if trip[4] != 2:
                continue
            number = train_number(trip)
            if number is None:
                continue
            first_station = pattern_values[trip[0]][0][0]
            groups[(first_station, number)].append(trip)
        first_station_index = {}
        for index_key, candidates in groups.items():
            candidates.sort(key=lambda trip: trip[2])
            first_station_index[index_key] = ([trip[2] for trip in candidates], candidates)
        del groups

        pass_pairs = 0
        for a in current:
            if a[4] != 2 or not service_sets[a[3]]:
                continue
            number = train_number(a)
            if number is None:
                continue
            a_pattern = pattern_values[a[0]]
            a_timing = timing_values[a[1]]
            junction = a_pattern[-1][0]
            indexed = first_station_index.get((junction, number))
            if indexed is None:
                continue
            starts, candidates = indexed
            junction_arrival = a[2] + a_timing[-1][0]
            lower = bisect.bisect_left(starts, junction_arrival)
            upper = bisect.bisect_right(starts, junction_arrival + 90)
            a_stations = {row[0] for row in a_pattern}
            for b in candidates[lower:upper]:
                days = service_sets[a[3]] & service_sets[b[3]]
                if not days:
                    continue
                b_pattern = pattern_values[b[0]]
                b_timing = timing_values[b[1]]
                if any(station != junction and station in a_stations
                       for station, _platform, _flags in b_pattern):
                    continue
                shift = b[2] - a[2]
                shifted_b_timing = tuple((shift + arr, shift + dep) for arr, dep in b_timing)
                if any(arr < 0 or dep < 0 or arr > 65535 or dep > 65535
                       for arr, dep in shifted_b_timing):
                    continue
                junction_platform = a_pattern[-1][1] or b_pattern[0][1]
                stitched_pattern = (a_pattern[:-1] +
                                    ((junction, junction_platform, 0),) +
                                    b_pattern[1:])
                stitched_timing = (a_timing[:-1] +
                                   ((a_timing[-1][0], shifted_b_timing[0][1]),) +
                                   shifted_b_timing[1:])
                pidx = patterns.get(stitched_pattern)
                if pidx is None:
                    pidx = len(pattern_values)
                    patterns[stitched_pattern] = pidx
                    pattern_values.append(stitched_pattern)
                tidx = timings.get(stitched_timing)
                if tidx is None:
                    tidx = len(timing_values)
                    timings[stitched_timing] = tidx
                    timing_values.append(stitched_timing)
                a_name, b_name = route_names[a[5]], route_names[b[5]]
                route_index = a[5] if any(char.isalpha() for char in a_name) else b[5]
                stitched = [pidx, tidx, a[2], intern_service(days), 2, route_index]
                a[3] = intern_service(service_sets[a[3]] & ~days)
                b[3] = intern_service(service_sets[b[3]] & ~days)
                trip_key = (pidx, tidx, a[2])
                previous = trips.get(trip_key)
                if previous is None:
                    trips[trip_key] = stitched
                else:
                    previous[3] = intern_service(service_sets[previous[3]] | days)
                stitched_pairs += 1
                pass_pairs += 1
                if len(stitched_examples) < 15:
                    stitched_examples.append(
                        f"  {a_name if route_index == a[5] else b_name}: "
                        f"{station_names[a_pattern[0][0]]} {example_time(a[2])} -> "
                        f"{station_names[junction]} {example_time(junction_arrival)}/"
                        f"{example_time(b[2])} -> {station_names[b_pattern[-1][0]]} "
                        f"{example_time(b[2] + b_timing[-1][0])}")
        empty_keys = [key for key, trip in trips.items() if not service_sets[trip[3]]]
        for key in empty_keys:
            del trips[key]
        stitched_removed += len(empty_keys)
        print(f"Stitching pass {_pass + 1}: pairs={pass_pairs:,}, "
              f"trips removed={len(empty_keys):,}", flush=True)
        if not pass_pairs:
            break
    print(f"Stitched through trains: pairs={stitched_pairs:,}, "
          f"trips removed={stitched_removed:,}", flush=True)
    for example in stitched_examples:
        print(example, flush=True)

    station_keys.sort(key=lambda key: (-station_coords[key][0],
                                      station_coords[key][1], key))
    n_stations = len(station_keys)
    assert n_stations < 2**31
    station_index_bytes = 4 if n_stations > 65535 else 2
    station_index_dtype = "<u4" if station_index_bytes == 4 else "<u2"
    station_index = {key: i for i, key in enumerate(station_keys)}
    coords = [station_coords[key] for key in station_keys]
    lats = [coord[0] for coord in coords]
    lons = [coord[1] for coord in coords]
    print(f"Stations: {n_stations:,}; patterns: {len(pattern_values):,}; "
          f"timings: {len(timing_values):,}", flush=True)

    # Transfers determine in-station change times. Median seconds first, then
    # clamp to the specified one-to-ten-minute range and convert to TU.
    transfer_values = defaultdict(list)
    for archive in archives:
        with zipfile.ZipFile(archive) as zf:
            opened = read_csv(zf, "transfers.txt")
            if opened is None:
                continue
            text, rows = opened
            with text:
                for row in rows:
                    if row.get("transfer_type") != "2":
                        continue
                    from_stop = all_stops.get(row["from_stop_id"])
                    to_stop = all_stops.get(row["to_stop_id"])
                    if from_stop is None or to_stop is None or from_stop[0] != to_stop[0]:
                        continue
                    try:
                        value = float(row["min_transfer_time"])
                    except (TypeError, ValueError):
                        warning("invalid transfer min_transfer_time", archive.name)
                        continue
                    if math.isfinite(value):
                        transfer_values[from_stop[0]].append(value)
    changes = []
    mixed_changes = []
    for key in station_keys:
        values = transfer_values.get(key)
        # Two change times per station (see SPEC4.md):
        # - rail to rail: the slowest transfer the feed publishes for the
        #   station (platform to platform), at least two minutes;
        # - any change involving a bus, tram, metro...: also at least two
        #   minutes plus walking the station's full extent (1.3 detour,
        #   1.25 m/s), because those stops lie around the station.
        rail_seconds = min(600.0, max(120.0, max(values) if values else 120.0))
        mixed_seconds = min(600.0, max(rail_seconds, 120.0 + station_extent[key] * 1.3 / 1.25))
        mixed_changes.append((int(mixed_seconds) + 5) // 10)
        seconds = rail_seconds
        changes.append((int(seconds) + 5) // 10)

    foot_pairs = make_footpaths(coords)
    foot_off = [0]
    foot_to = []
    foot_dur = []
    incident = defaultdict(list)
    for a, b, duration in foot_pairs:
        incident[a].append((b, duration))
        incident[b].append((a, duration))
    for i in range(n_stations):
        for other, duration in sorted(incident[i]):
            foot_to.append(other)
            foot_dur.append(duration)
        foot_off.append(len(foot_to))

    ordered_trips = sorted(trips.values(), key=lambda trip: trip[2])
    # Convert the output lists to arrays, checking the central length invariant.
    total_pattern_stops = sum(len(pattern) for pattern in pattern_values)
    total_timing_stops = sum(len(timing) for timing in timing_values)
    pat_off = [0]
    pat_stop = []
    pat_plat = []
    pat_flag = []
    for pattern in pattern_values:
        for key, platform, flags in pattern:
            pat_stop.append(station_index[key])
            pat_plat.append(platform)
            pat_flag.append(flags)
        pat_off.append(len(pat_stop))
    tim_off = [0]
    tim_arr = []
    tim_dep = []
    for timing in timing_values:
        for arr, dep in timing:
            tim_arr.append(arr)
            tim_dep.append(dep)
        tim_off.append(len(tim_arr))
    for pidx, tidx, _start, _service, _mode, _route in ordered_trips:
        assert len(pattern_values[pidx]) == len(timing_values[tidx])

    weights = [0] * n_stations
    for pidx, _tidx, _start, service, _mode, _route in ordered_trips:
        if not service_sets[service] & reference_bit:
            continue
        pattern = pattern_values[pidx]
        for key, _platform, _flags in pattern:
            index = station_index[key]
            if weights[index] < 65535:
                weights[index] += 1
    lines = make_rail_lines(rail_requirements, coords, station_index, pattern_values)
    rail = lines["rail"]
    print(f"Rail geometry: {len(rail):,} polylines; "
          f"{sum(len(line) // 2 for line in rail):,} points", flush=True)

    args.out.mkdir(parents=True, exist_ok=True)
    outputs = {}
    outputs["st_lat.bin"] = write_array(args.out / "st_lat.bin", "<f4", lats)
    outputs["st_lon.bin"] = write_array(args.out / "st_lon.bin", "<f4", lons)
    outputs["st_change.bin"] = write_array(args.out / "st_change.bin", "u1", changes)
    outputs["st_change_x.bin"] = write_array(args.out / "st_change_x.bin", "u1", mixed_changes)
    outputs["st_weight.bin"] = write_array(args.out / "st_weight.bin", "<u2", weights)
    outputs["trip_route.bin"] = write_array(args.out / "trip_route.bin", "<u2", [t[5] for t in ordered_trips])
    outputs["pat_off.bin"] = write_array(args.out / "pat_off.bin", "<u4", pat_off)
    outputs["pat_stop.bin"] = write_array(args.out / "pat_stop.bin", station_index_dtype, pat_stop)
    outputs["pat_plat.bin"] = write_array(args.out / "pat_plat.bin", "<u2", pat_plat)
    outputs["pat_flag.bin"] = write_array(args.out / "pat_flag.bin", "u1", pat_flag)
    outputs["tim_off.bin"] = write_array(args.out / "tim_off.bin", "<u4", tim_off)
    outputs["tim_arr.bin"] = write_array(args.out / "tim_arr.bin", "<u2", tim_arr)
    outputs["tim_dep.bin"] = write_array(args.out / "tim_dep.bin", "<u2", tim_dep)
    outputs["trip_pat.bin"] = write_array(args.out / "trip_pat.bin", "<u4", [t[0] for t in ordered_trips])
    outputs["trip_tim.bin"] = write_array(args.out / "trip_tim.bin", "<u4", [t[1] for t in ordered_trips])
    outputs["trip_start.bin"] = write_array(args.out / "trip_start.bin", "<u2", [t[2] for t in ordered_trips])
    outputs["trip_service.bin"] = write_array(
        args.out / "trip_service.bin", "<u4" if len(service_sets) > 65535 else "<u2",
        [t[3] for t in ordered_trips])
    outputs["trip_mode.bin"] = write_array(args.out / "trip_mode.bin", "u1", [t[4] for t in ordered_trips])
    width = (n_days + 7) // 8
    service_days = b"".join(days.to_bytes(width, "little") for days in service_sets)
    assert len(service_days) == len(service_sets) * width
    (args.out / "service_days.bin").write_bytes(service_days)
    outputs["foot_off.bin"] = write_array(args.out / "foot_off.bin", "<u4", foot_off)
    outputs["foot_to.bin"] = write_array(args.out / "foot_to.bin", station_index_dtype, foot_to)
    outputs["foot_dur.bin"] = write_array(args.out / "foot_dur.bin", "u1", foot_dur)
    del outputs

    (args.out / "st_names.json").write_text(json.dumps([station_names[k] for k in station_keys],
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (args.out / "lines.json").write_text(json.dumps(lines,
        separators=(",", ":")), encoding="utf-8")
    (args.out / "route_names.json").write_text(json.dumps(route_names,
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (args.out / "platform_names.json").write_text(json.dumps(platform_names,
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if args.borders.exists():
        borders = make_borders(args.borders)
        (args.out / "borders.json").write_text(json.dumps(borders, separators=(",", ":")),
                                               encoding="utf-8")
    else:
        warning("borders input missing; skipped borders.json", str(args.borders))
    inside = [i for i, (lat, lon) in enumerate(coords)
              if 9.3 <= lon <= 17.3 and 46.2 <= lat <= 49.1]
    if inside:
        bbox = [min(lons[i] for i in inside), min(lats[i] for i in inside),
                max(lons[i] for i in inside), max(lats[i] for i in inside)]
    else:
        bbox = []
    total_days = [sum(1 for trip in ordered_trips
                      if bit and service_sets[trip[3]] & bit) for bit in report_bits]
    meta = {
        "tu_seconds": 10,
        "date_start": f"{date_start:%Y-%m-%d}",
        "n_days": n_days,
        "n_services": len(service_sets),
        "reference_date": f"{parse_date(REFERENCE_DATE):%Y-%m-%d}",
        "modes": MODE_NAMES,
        "n_stations": n_stations,
        "station_index_bytes": station_index_bytes,
        "n_patterns": len(pattern_values),
        "n_timings": len(timing_values),
        "n_trips": len(ordered_trips),
        "n_route_names": len(route_names),
        "n_pattern_stops": total_pattern_stops,
        "n_timing_stops": total_timing_stops,
        "n_foot": len(foot_to),
        "generated": datetime.now().astimezone().isoformat(),
        "source": SOURCE,
        "feeds": [archive.name for archive in archives] + [archive.name for _kind, archive, _mode, _km in extra_feeds],
        "bbox": bbox,
    }
    if extra_feeds:
        meta["extra_sources"] = extra_sources
    (args.out / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n",
                                        encoding="utf-8")

    print("\nPer-feed counts (before global trip deduplication):")
    for stats in feed_stats:
        stations = stats["stations"]
        feed_foot = sum(1 for a, b, _duration in foot_pairs
                        if station_keys[a] in stations and station_keys[b] in stations)
        print(f"  {stats['name']}: stations={len(stations):,}, "
              f"patterns={len(stats['patterns']):,}, timings={len(stats['timings']):,}, "
              f"trips/day={stats['days']}, undirected footpaths={feed_foot:,}")
    print(f"\nTOTAL: stations={n_stations:,}, patterns={len(pattern_values):,}, "
          f"timings={len(timing_values):,}, trips/day={total_days}, trips={len(ordered_trips):,}, "
          f"footpaths={len(foot_pairs):,} undirected / {len(foot_to):,} directed")
    (args.out / "trip_days.bin").unlink(missing_ok=True)
    write_pack(args.out)
    if warnings:
        print("Warnings:")
        for kind, count in sorted(warnings.items()):
            print(f"  {kind}: {count:,}")
    print("Output files:")
    for path in sorted(args.out.iterdir()):
        if path.is_file():
            print(f"  {path.name}: {path.stat().st_size:,} bytes")
    print(f"Runtime: {time.monotonic() - started:.1f} seconds")


def write_pack(out_dir: Path):
    """Base64 copy of every .bin in one JSON file, for hosts that cannot serve .bin."""
    import base64
    pack = {p.stem: base64.b64encode(p.read_bytes()).decode("ascii")
            for p in sorted(out_dir.glob("*.bin"))}
    (out_dir / "pack.json").write_text(json.dumps(pack, separators=(",", ":")))


if __name__ == "__main__":
    main()
