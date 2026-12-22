const UNREACHABLE = 1 << 30;
const NO_RIDES = 255;

function u8(buffers, name) {
  return new Uint8Array(buffers[name]);
}

function u16(buffers, name) {
  return new Uint16Array(buffers[name]);
}

function u32(buffers, name) {
  return new Uint32Array(buffers[name]);
}

function stationIndexes(buffers, name, offsets) {
  const buffer = buffers[name];
  const count = offsets[offsets.length - 1];
  const bytes = count === 0 ? 2 : buffer.byteLength / count;
  if (bytes === 2) return new Uint16Array(buffer);
  if (bytes === 4) return new Uint32Array(buffer);
  throw new RangeError(`${name}: inconsistent station-index element size`);
}

/** Create a router over the raw little-endian typed-array buffers. */
export function createRouter(buffers, meta) {
  const lat = new Float32Array(buffers.st_lat);
  const lon = new Float32Array(buffers.st_lon);
  const weight = u16(buffers, "st_weight");
  const change = u8(buffers, "st_change");
  const changeX = buffers.st_change_x ? u8(buffers, "st_change_x") : change;
  const patOff = u32(buffers, "pat_off");
  const patStop = stationIndexes(buffers, "pat_stop", patOff);
  const patPlat = u16(buffers, "pat_plat");
  const patFlag = u8(buffers, "pat_flag");
  const timOff = u32(buffers, "tim_off");
  const timArr = u16(buffers, "tim_arr");
  const timDep = u16(buffers, "tim_dep");
  const tripPat = u32(buffers, "trip_pat");
  const tripTim = u32(buffers, "trip_tim");
  const tripStart = u16(buffers, "trip_start");
  // Two bytes per trip, or four once there are more than 65,535 services.
  const tripService = buffers.trip_service.byteLength === buffers.trip_start.byteLength
    ? u16(buffers, "trip_service") : u32(buffers, "trip_service");
  const serviceDays = u8(buffers, "service_days");
  const tripMode = u8(buffers, "trip_mode");
  const footOff = u32(buffers, "foot_off");
  const footTo = stationIndexes(buffers, "foot_to", footOff);
  const footDur = u8(buffers, "foot_dur");
  const nStations = meta.n_stations;
  const footExtra = Uint8Array.from(changeX, value => Math.max(0, value - 12));
  const nDays = meta.n_days;
  const serviceDayWidth = Math.ceil(nDays / 8);
  const dayCache = [];

  function serviceRuns(trip, day) {
    if (day < 0 || day >= nDays) return false;
    const service = tripService[trip];
    return (serviceDays[service * serviceDayWidth + (day >> 3)] & (1 << (day & 7))) !== 0;
  }

  function prepareDay(day) {
    if (!Number.isInteger(day)) throw new RangeError("day must be an integer");
    const cached = dayCache.findIndex(entry => entry.day === day);
    if (cached >= 0) {
      const [entry] = dayCache.splice(cached, 1);
      dayCache.unshift(entry);
      return entry;
    }

    let nConnections = 0;
    let nTrips = 0;
    let maxDepTime = 0;
    const counts = new Uint32Array(65536);
    // Stable ties retain this order, then the original trip order.
    const shifts = [
      { serviceDay: day, offset: 0 },
      { serviceDay: day - 1, offset: -8640 },
      { serviceDay: day + 1, offset: 8640 },
    ];

    for (const { serviceDay, offset } of shifts) {
      for (let t = 0; t < tripStart.length; t++) {
        if (!serviceRuns(t, serviceDay)) continue;
        const p = tripPat[t];
        const q = tripTim[t];
        const p0 = patOff[p];
        const p1 = patOff[p + 1];
        const q0 = timOff[q];
        const start = tripStart[t] + offset;
        let used = 0;
        for (let i = p0; i < p1 - 1; i++) {
          const dt = start + timDep[q0 + i - p0];
          if (dt < 0 || (offset > 0 && dt > 12240)) continue;
          counts[dt]++;
          nConnections++;
          used++;
          if (dt > maxDepTime) maxDepTime = dt;
        }
        if (used > 0) nTrips++;
      }
    }

    const positions = new Uint32Array(65536);
    let sum = 0;
    for (let t = 0; t <= maxDepTime; t++) {
      positions[t] = sum;
      sum += counts[t];
    }

    const depStation = new Uint32Array(nConnections);
    const arrStation = new Uint32Array(nConnections);
    const depTime = new Uint16Array(nConnections);
    const arrTime = new Uint16Array(nConnections);
    const connTrip = new Uint32Array(nConnections);
    const connFlags = new Uint8Array(nConnections);
    const connSeq = new Uint16Array(nConnections);
    const tripGlobal = new Uint32Array(nTrips);
    const tripShift = new Int32Array(nTrips);
    const modes = new Uint8Array(nTrips);

    let denseTrip = 0;
    for (const { serviceDay, offset } of shifts) {
      for (let t = 0; t < tripStart.length; t++) {
        if (!serviceRuns(t, serviceDay)) continue;
        const p = tripPat[t];
        const q = tripTim[t];
        const p0 = patOff[p];
        const p1 = patOff[p + 1];
        const q0 = timOff[q];
        const start = tripStart[t] + offset;
        let used = 0;
        for (let i = p0; i < p1 - 1; i++) {
          const j = i - p0;
          const dt = start + timDep[q0 + j];
          if (dt < 0 || (offset > 0 && dt > 12240)) continue;
          const c = positions[dt]++;
          depStation[c] = patStop[i];
          arrStation[c] = patStop[i + 1];
          depTime[c] = dt;
          arrTime[c] = start + timArr[q0 + j + 1];
          connTrip[c] = denseTrip;
          connSeq[c] = j;
          // Only boarding at departure and alighting at arrival matter.
          connFlags[c] = (patFlag[i] & 1) | (patFlag[i + 1] & 2);
          used++;
        }
        if (used > 0) {
          tripGlobal[denseTrip] = t;
          tripShift[denseTrip] = offset;
          modes[denseTrip] = tripMode[t];
          denseTrip++;
        }
      }
    }

    const firstConnAt = new Uint32Array(maxDepTime + 2);
    let c = 0;
    for (let t = 0; t <= maxDepTime; t++) {
      while (c < nConnections && depTime[c] < t) c++;
      firstConnAt[t] = c;
    }
    firstConnAt[maxDepTime + 1] = nConnections;

    const prepared = {
      day,
      depStation,
      arrStation,
      depTime,
      arrTime,
      connTrip,
      connFlags,
      connSeq,
      tripGlobal,
      tripShift,
      modes,
      nTrips,
      nConnections,
      maxDepTime,
      firstConnAt,
    };
    dayCache.unshift(prepared);
    if (dayCache.length > 2) dayCache.pop();
    return prepared;
  }

  // A metric grid avoids allocating a large sparse two-dimensional lat/lon grid.
  const gridCellMeters = 1000;
  const gridLatScale = 110540;
  const gridLonScale = 111320 * Math.cos((47.5 * Math.PI) / 180);
  const grid = new Map();
  for (let s = 0; s < nStations; s++) {
    const x = Math.floor((lon[s] * gridLonScale) / gridCellMeters);
    const y = Math.floor((lat[s] * gridLatScale) / gridCellMeters);
    const key = `${x},${y}`;
    let bucket = grid.get(key);
    if (!bucket) grid.set(key, (bucket = []));
    bucket.push(s);
  }

  function nearby(queryLat, queryLon, maxMeters) {
    if (!(maxMeters >= 0)) return [];
    const x0 = Math.floor((queryLon * gridLonScale) / gridCellMeters);
    const y0 = Math.floor((queryLat * gridLatScale) / gridCellMeters);
    const rx = Math.ceil(maxMeters / (gridCellMeters * Math.cos((queryLat * Math.PI) / 180) / Math.cos((47.5 * Math.PI) / 180))) + 1;
    const ry = Math.ceil(maxMeters / gridCellMeters) + 1;
    const cosLat = Math.cos((queryLat * Math.PI) / 180);
    const result = [];
    for (let y = y0 - ry; y <= y0 + ry; y++) {
      for (let x = x0 - rx; x <= x0 + rx; x++) {
        const bucket = grid.get(`${x},${y}`);
        if (!bucket) continue;
        for (const station of bucket) {
          const dy = (lat[station] - queryLat) * 110540;
          const dx = (lon[station] - queryLon) * 111320 * cosLat;
          const meters = Math.hypot(dx, dy);
          if (meters <= maxMeters) result.push({ station, meters });
        }
      }
    }
    return result;
  }

  function route(options, withRides = false) {
    const {
      day,
      sources,
      depart,
      maxDuration,
      maxRides = 0,
      modes = 255,
    } = options;
    if (!Number.isInteger(maxRides) || maxRides < 0 || maxRides > 8) {
      throw new RangeError("maxRides must be 0 (unlimited) or an integer from 1 to 8");
    }
    const data = prepareDay(day);
    const deadline = depart + maxDuration;
    const arrival = new Int32Array(nStations);
    arrival.fill(UNREACHABLE);
    const arrivalRides = withRides ? new Uint8Array(nStations) : null;
    if (arrivalRides) arrivalRides.fill(NO_RIDES);

    let minSourceTime = Infinity;
    for (const source of sources) {
      if (depart + source.offset <= deadline) {
        minSourceTime = Math.min(minSourceTime, depart + source.offset);
      }
    }
    if (!Number.isFinite(minSourceTime)) {
      return { arrival, rides: arrivalRides };
    }

    const {
      depStation,
      arrStation,
      depTime,
      arrTime,
      connTrip,
      connFlags,
      modes: tripModes,
      nTrips,
      nConnections,
      maxDepTime,
      firstConnAt,
    } = data;
    const startConn = minSourceTime > maxDepTime
      ? nConnections
      : firstConnAt[Math.max(0, Math.ceil(minSourceTime))];

    if (maxRides === 0) {
      const A = arrival;
      const Brail = new Int32Array(nStations);
      const Bother = new Int32Array(nStations);
      Brail.fill(UNREACHABLE);
      Bother.fill(UNREACHABLE);
      const ridesAtA = new Uint8Array(nStations);
      const ridesAtBrail = new Uint8Array(nStations);
      const ridesAtBother = new Uint8Array(nStations);
      ridesAtA.fill(NO_RIDES);
      ridesAtBrail.fill(NO_RIDES);
      ridesAtBother.fill(NO_RIDES);
      const tripRides = new Int32Array(nTrips);
      tripRides.fill(UNREACHABLE);
      const vehicleA = new Int32Array(nStations);
      vehicleA.fill(UNREACHABLE);

      for (const { station: s, offset } of sources) {
        const t = depart + offset;
        if (t > deadline) continue;
        if (t < A[s] || (t === A[s] && ridesAtA[s] > 0)) {
          A[s] = t;
          ridesAtA[s] = 0;
        }
        if (t < Brail[s] || (t === Brail[s] && ridesAtBrail[s] > 0)) {
          Brail[s] = t;
          ridesAtBrail[s] = 0;
        }
        if (t < Bother[s] || (t === Bother[s] && ridesAtBother[s] > 0)) {
          Bother[s] = t;
          ridesAtBother[s] = 0;
        }
      }
      // Relax only direct footpaths from each original source, never chains.
      for (const { station: s, offset } of sources) {
        const base = depart + offset;
        if (base > deadline) continue;
        for (let f = footOff[s]; f < footOff[s + 1]; f++) {
          const q = footTo[f];
          const t = base + footDur[f];
          if (t > deadline) continue;
          if (t < A[q] || (t === A[q] && ridesAtA[q] > 0)) {
            A[q] = t;
            ridesAtA[q] = 0;
          }
          const boardAt = t + footExtra[q];
          if (boardAt < Brail[q] || (boardAt === Brail[q] && ridesAtBrail[q] > 0)) {
            Brail[q] = boardAt;
            ridesAtBrail[q] = 0;
          }
          if (boardAt < Bother[q] || (boardAt === Bother[q] && ridesAtBother[q] > 0)) {
            Bother[q] = boardAt;
            ridesAtBother[q] = 0;
          }
        }
      }

      for (let c = startConn; c < nConnections; c++) {
        const dt = depTime[c];
        if (dt > deadline) break;
        const mode = tripModes[connTrip[c]];
        if ((modes & (1 << mode)) === 0) continue;
        const from = depStation[c];
        const trip = connTrip[c];
        const B = mode === 2 ? Brail : Bother;
        const ridesAtB = mode === 2 ? ridesAtBrail : ridesAtBother;
        let rideCount = tripRides[trip];
        if ((connFlags[c] & 1) === 0 && B[from] <= dt && ridesAtB[from] + 1 < rideCount) {
          rideCount = ridesAtB[from] + 1;
        }
        if (rideCount === UNREACHABLE) continue;
        tripRides[trip] = rideCount;
        if (connFlags[c] & 2) continue;
        const to = arrStation[c];
        const at = arrTime[c];
        if (at > deadline) continue;
        // A[to] may be an earlier walking arrival; a later vehicle arrival can
        // still open footpaths that the walker could not chain, so track
        // vehicle arrivals separately.
        if (at >= vehicleA[to]) continue;
        vehicleA[to] = at;
        if (at < A[to] || (at === A[to] && rideCount < ridesAtA[to])) {
          A[to] = at;
          ridesAtA[to] = rideCount;
        }
        const boardRailAt = at + (mode === 2 ? change[to] : changeX[to]);
        const boardOtherAt = at + changeX[to];
        if (boardRailAt < Brail[to] || (boardRailAt === Brail[to] && rideCount < ridesAtBrail[to])) {
          Brail[to] = boardRailAt;
          ridesAtBrail[to] = rideCount;
        }
        if (boardOtherAt < Bother[to] || (boardOtherAt === Bother[to] && rideCount < ridesAtBother[to])) {
          Bother[to] = boardOtherAt;
          ridesAtBother[to] = rideCount;
        }
        // The walk ends at t, but large stations delay the next boarding.
        for (let f = footOff[to]; f < footOff[to + 1]; f++) {
          const q = footTo[f];
          const t = at + footDur[f];
          if (t > deadline) continue;
          if (t < A[q] || (t === A[q] && rideCount < ridesAtA[q])) {
            A[q] = t;
            ridesAtA[q] = rideCount;
          }
          const boardAt = t + footExtra[q];
          if (boardAt < Brail[q] || (boardAt === Brail[q] && rideCount < ridesAtBrail[q])) {
            Brail[q] = boardAt;
            ridesAtBrail[q] = rideCount;
          }
          if (boardAt < Bother[q] || (boardAt === Bother[q] && rideCount < ridesAtBother[q])) {
            Bother[q] = boardAt;
            ridesAtBother[q] = rideCount;
          }
        }
      }
      if (arrivalRides) arrivalRides.set(ridesAtA);
      return { arrival, rides: arrivalRides };
    }

    // Exact ride-count labels. Each round boards one additional vehicle;
    // freezing the previous layer's boarding labels prevents two vehicles in
    // one round. Rail and non-rail boarding labels evolve independently.
    const layers = maxRides + 1;
    const A = new Int32Array(layers * nStations);
    const Brail = new Int32Array(layers * nStations);
    const Bother = new Int32Array(layers * nStations);
    A.fill(UNREACHABLE);
    Brail.fill(UNREACHABLE);
    Bother.fill(UNREACHABLE);
    for (const { station: s, offset } of sources) {
      const t = depart + offset;
      if (t <= deadline && t < A[s]) A[s] = Brail[s] = Bother[s] = t;
    }
    for (const { station: s, offset } of sources) {
      const base = depart + offset;
      if (base > deadline) continue;
      for (let f = footOff[s]; f < footOff[s + 1]; f++) {
        const q = footTo[f];
        const t = base + footDur[f];
        const boardAt = t + footExtra[q];
        if (t <= deadline && t < A[q]) A[q] = t;
        if (t <= deadline) {
          Brail[q] = Math.min(Brail[q], boardAt);
          Bother[q] = Math.min(Bother[q], boardAt);
        }
      }
    }

    const onTrip = new Uint8Array(nTrips);
    for (let k = 1; k <= maxRides; k++) {
      const previous = (k - 1) * nStations;
      const current = k * nStations;
      let havePrevious = false;
      for (let s = 0; s < nStations; s++) {
        if (Brail[previous + s] !== UNREACHABLE || Bother[previous + s] !== UNREACHABLE) {
          havePrevious = true;
          break;
        }
      }
      if (!havePrevious) break;
      onTrip.fill(0);
      // A[s] can be an earlier footpath arrival. Keep vehicle arrivals apart
      // so that walking there early does not erase a vehicle's direct footpath.
      const vehicleA = new Int32Array(nStations);
      vehicleA.fill(UNREACHABLE);
      for (let c = startConn; c < nConnections; c++) {
        const dt = depTime[c];
        if (dt > deadline) break;
        const trip = connTrip[c];
        const mode = tripModes[trip];
        if ((modes & (1 << mode)) === 0) continue;
        const from = depStation[c];
        const B = mode === 2 ? Brail : Bother;
        if (!onTrip[trip]) {
          if ((connFlags[c] & 1) !== 0 || B[previous + from] > dt) continue;
          onTrip[trip] = 1;
        }
        if (connFlags[c] & 2) continue;
        const to = arrStation[c];
        const at = arrTime[c];
        if (at > deadline || at >= vehicleA[to]) continue;
        vehicleA[to] = at;
        const index = current + to;
        if (at < A[index]) A[index] = at;
        Brail[index] = Math.min(Brail[index], at + (mode === 2 ? change[to] : changeX[to]));
        Bother[index] = Math.min(Bother[index], at + changeX[to]);
        for (let f = footOff[to]; f < footOff[to + 1]; f++) {
          const q = footTo[f];
          const t = at + footDur[f];
          if (t > deadline) continue;
          const qi = current + q;
          const boardAt = t + footExtra[q];
          if (t < A[qi]) A[qi] = t;
          if (boardAt < Brail[qi]) Brail[qi] = boardAt;
          if (boardAt < Bother[qi]) Bother[qi] = boardAt;
        }
      }
    }

    for (let s = 0; s < nStations; s++) {
      for (let k = 0; k <= maxRides; k++) {
        const t = A[k * nStations + s];
        if (t < arrival[s]) {
          arrival[s] = t;
          if (arrivalRides) arrivalRides[s] = k;
        }
      }
    }
    return { arrival, rides: arrivalRides };
  }

  function earliestArrival(options) {
    return route(options).arrival;
  }

  function bestDuration({ day, sources, depart, window, step, maxDuration, maxRides, modes }) {
    if (window > 0 && (!(step > 0) || !Number.isFinite(step))) {
      throw new RangeError("step must be positive when window is nonzero");
    }
    const dur = new Uint16Array(nStations);
    const bestRides = new Uint8Array(nStations);
    const bestDep = new Uint16Array(nStations);
    dur.fill(65535);
    bestRides.fill(NO_RIDES);
    const end = depart + window;
    for (let d = depart; d <= end; d += step) {
      const result = route({ day, sources, depart: d, maxDuration, maxRides, modes }, true);
      for (let s = 0; s < nStations; s++) {
        if (result.arrival[s] === UNREACHABLE) continue;
        const duration = result.arrival[s] - d;
        if (duration < dur[s] || (duration === dur[s] && result.rides[s] < bestRides[s])) {
          dur[s] = duration;
          bestRides[s] = result.rides[s];
          bestDep[s] = d;
        }
      }
      if (window === 0) break;
    }
    return { dur, rides: bestRides, dep: bestDep };
  }

  function footDuration(from, to) {
    for (let f = footOff[from]; f < footOff[from + 1]; f++) {
      if (footTo[f] === to) return footDur[f];
    }
    return 0;
  }

  /**
   * One concrete journey to `target` for a single departure time, with the
   * same rules as earliestArrival. Uses per-ride-count layers (8 when rides
   * are unlimited) so that every label has an unambiguous predecessor.
   * Returns null if unreachable, else {arrival, legs}, legs in travel order:
   *   {type:"walk", from, to, dep, arr}            from = -1 is the origin
   *   {type:"ride", from, to, dep, arr, trip, shift, stops,
   *    fromPlatform, toPlatform, nStops}  trip = global trip index
   */
  function journey({ day, sources, depart, maxDuration, maxRides = 0, modes = 255, target }) {
    const data = prepareDay(day);
    const { depStation, arrStation, depTime, arrTime, connTrip, connFlags, connSeq,
      tripGlobal, tripShift, modes: tripModes, nTrips, nConnections, maxDepTime, firstConnAt } = data;
    const K = maxRides > 0 ? maxRides : 8;
    const N = nStations;
    const deadline = depart + maxDuration;
    const A = new Int32Array((K + 1) * N).fill(UNREACHABLE);
    const Brail = new Int32Array((K + 1) * N).fill(UNREACHABLE);
    const Bother = new Int32Array((K + 1) * N).fill(UNREACHABLE);
    const vehA = new Int32Array((K + 1) * N).fill(UNREACHABLE);
    const vehConn = new Int32Array((K + 1) * N).fill(-1);
    const aFoot = new Int32Array((K + 1) * N).fill(-1);
    const bFootRail = new Int32Array((K + 1) * N).fill(-1);
    const bFootOther = new Int32Array((K + 1) * N).fill(-1);
    const srcOff = new Int32Array(N).fill(-1);
    const boardConn = [null];

    let minSourceTime = Infinity;
    for (const { station: s, offset } of sources) {
      if (depart + offset > deadline) continue;
      if (srcOff[s] < 0 || offset < srcOff[s]) srcOff[s] = offset;
      minSourceTime = Math.min(minSourceTime, depart + offset);
    }
    if (!Number.isFinite(minSourceTime)) return null;
    for (let s = 0; s < N; s++) if (srcOff[s] >= 0) {
      A[s] = Brail[s] = Bother[s] = depart + srcOff[s];
    }
    for (let s = 0; s < N; s++) {
      if (srcOff[s] < 0) continue;
      const base = depart + srcOff[s];
      for (let f = footOff[s]; f < footOff[s + 1]; f++) {
        const q = footTo[f];
        const t = base + footDur[f];
        if (t > deadline) continue;
        const boardAt = t + footExtra[q];
        if (t < A[q]) { A[q] = t; aFoot[q] = s; }
        if (boardAt < Brail[q]) { Brail[q] = boardAt; bFootRail[q] = s; }
        if (boardAt < Bother[q]) { Bother[q] = boardAt; bFootOther[q] = s; }
      }
    }
    const startConn = minSourceTime > maxDepTime ? nConnections : firstConnAt[Math.max(0, Math.ceil(minSourceTime))];

    for (let k = 1; k <= K; k++) {
      const prev = (k - 1) * N;
      const cur = k * N;
      const board = new Int32Array(nTrips).fill(-1);
      boardConn.push(board);
      let any = false;
      for (let c = startConn; c < nConnections; c++) {
        const dt = depTime[c];
        if (dt > deadline) break;
        const trip = connTrip[c];
        const mode = tripModes[trip];
        if ((modes & (1 << mode)) === 0) continue;
        const B = mode === 2 ? Brail : Bother;
        if (board[trip] < 0) {
          if ((connFlags[c] & 1) !== 0 || B[prev + depStation[c]] > dt) continue;
          board[trip] = c;
        }
        if (connFlags[c] & 2) continue;
        const to = arrStation[c];
        const at = arrTime[c];
        if (at > deadline || at >= vehA[cur + to]) continue;
        any = true;
        vehA[cur + to] = at;
        vehConn[cur + to] = c;
        if (at < A[cur + to]) { A[cur + to] = at; aFoot[cur + to] = -1; }
        const boardRailAt = at + (mode === 2 ? change[to] : changeX[to]);
        const boardOtherAt = at + changeX[to];
        if (boardRailAt < Brail[cur + to]) {
          Brail[cur + to] = boardRailAt;
          bFootRail[cur + to] = -1;
        }
        if (boardOtherAt < Bother[cur + to]) {
          Bother[cur + to] = boardOtherAt;
          bFootOther[cur + to] = -1;
        }
        for (let f = footOff[to]; f < footOff[to + 1]; f++) {
          const q = footTo[f];
          const t = at + footDur[f];
          if (t > deadline) continue;
          const boardAt = t + footExtra[q];
          if (t < A[cur + q]) { A[cur + q] = t; aFoot[cur + q] = to; }
          if (boardAt < Brail[cur + q]) { Brail[cur + q] = boardAt; bFootRail[cur + q] = to; }
          if (boardAt < Bother[cur + q]) { Bother[cur + q] = boardAt; bFootOther[cur + q] = to; }
        }
      }
      if (!any) break;
    }

    let layer = -1;
    let arrival = UNREACHABLE;
    for (let k = 0; k < boardConn.length; k++) {
      if (A[k * N + target] < arrival) { arrival = A[k * N + target]; layer = k; }
    }
    if (layer < 0) return null;

    const legs = [];
    let st = target;
    let foot = aFoot[layer * N + st];
    for (;;) {
      if (layer === 0) {
        if (foot >= 0) {
          const t = depart + srcOff[foot];
          legs.push({ type: "walk", from: foot, to: st, dep: t, arr: t + footDuration(foot, st) });
          st = foot;
        }
        legs.push({ type: "walk", from: -1, to: st, dep: depart, arr: depart + srcOff[st] });
        break;
      }
      if (foot >= 0) {
        const t = vehA[layer * N + foot];
        legs.push({ type: "walk", from: foot, to: st, dep: t, arr: t + footDuration(foot, st) });
        st = foot;
      }
      const c = vehConn[layer * N + st];
      const dense = connTrip[c];
      const b = boardConn[layer][dense];
      const trip = tripGlobal[dense];
      const bFoot = tripModes[dense] === 2 ? bFootRail : bFootOther;
      const shift = tripShift[dense];
      const p0 = patOff[tripPat[trip]];
      const boardStop = p0 + connSeq[b];
      const alightStop = p0 + connSeq[c] + 1;
      const stops = Array.from(patStop.subarray(boardStop, alightStop + 1));
      legs.push({
        type: "ride", from: depStation[b], to: st, dep: depTime[b], arr: arrTime[c],
        trip, shift, stops,
        fromPlatform: patPlat[boardStop], toPlatform: patPlat[alightStop],
        nStops: connSeq[c] - connSeq[b] + 1,
      });
      st = depStation[b];
      layer -= 1;
      foot = bFoot[layer * N + st];

    }
    legs.reverse();
    return { arrival, legs };
  }

  return {
    nStations,
    lat,
    lon,
    weight,
    prepareDay,
    nearby,
    earliestArrival,
    bestDuration,
    journey,
    tripMode,
    tripRoute: buffers.trip_route ? new Uint16Array(buffers.trip_route) : null,
  };
}
