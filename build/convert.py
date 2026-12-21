#!/usr/bin/env python3
"""Convert the Austrian GTFS feeds into the compact static-site data files."""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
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
    args = parser.parse_args()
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
            assert index < 65536
            service_indexes[days] = index
            service_sets.append(days)
        return index

    platform_names = [""]
    platform_name_indexes = {"": 0}
    route_names = []
    route_name_indexes = {}
    rail_requirements = []
    feed_stats = []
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

    if not trips:
        raise RuntimeError("no usable trips")
    print(f"\nCollected {len(trips):,} globally deduplicated trips", flush=True)

    # Aggregate only globally distinct member stops actually used by kept trips.
    station_members = defaultdict(list)
    for stop_id in used_stop_ids:
        record = all_stops.get(stop_id)
        if record is not None:
            station_members[record[0]].append(record)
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
    station_keys.sort(key=lambda key: (-station_coords[key][0],
                                      station_coords[key][1], key))
    n_stations = len(station_keys)
    assert n_stations < 65536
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
    outputs["pat_stop.bin"] = write_array(args.out / "pat_stop.bin", "<u2", pat_stop)
    outputs["pat_plat.bin"] = write_array(args.out / "pat_plat.bin", "<u2", pat_plat)
    outputs["pat_flag.bin"] = write_array(args.out / "pat_flag.bin", "u1", pat_flag)
    outputs["tim_off.bin"] = write_array(args.out / "tim_off.bin", "<u4", tim_off)
    outputs["tim_arr.bin"] = write_array(args.out / "tim_arr.bin", "<u2", tim_arr)
    outputs["tim_dep.bin"] = write_array(args.out / "tim_dep.bin", "<u2", tim_dep)
    outputs["trip_pat.bin"] = write_array(args.out / "trip_pat.bin", "<u4", [t[0] for t in ordered_trips])
    outputs["trip_tim.bin"] = write_array(args.out / "trip_tim.bin", "<u4", [t[1] for t in ordered_trips])
    outputs["trip_start.bin"] = write_array(args.out / "trip_start.bin", "<u2", [t[2] for t in ordered_trips])
    outputs["trip_service.bin"] = write_array(args.out / "trip_service.bin", "<u2", [t[3] for t in ordered_trips])
    outputs["trip_mode.bin"] = write_array(args.out / "trip_mode.bin", "u1", [t[4] for t in ordered_trips])
    width = (n_days + 7) // 8
    service_days = b"".join(days.to_bytes(width, "little") for days in service_sets)
    assert len(service_days) == len(service_sets) * width
    (args.out / "service_days.bin").write_bytes(service_days)
    outputs["foot_off.bin"] = write_array(args.out / "foot_off.bin", "<u4", foot_off)
    outputs["foot_to.bin"] = write_array(args.out / "foot_to.bin", "<u2", foot_to)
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
        "n_patterns": len(pattern_values),
        "n_timings": len(timing_values),
        "n_trips": len(ordered_trips),
        "n_route_names": len(route_names),
        "n_pattern_stops": total_pattern_stops,
        "n_timing_stops": total_timing_stops,
        "n_foot": len(foot_to),
        "generated": datetime.now().astimezone().isoformat(),
        "source": SOURCE,
        "feeds": [archive.name for archive in archives],
        "bbox": bbox,
    }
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
