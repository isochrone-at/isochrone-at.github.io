import { createRouter } from "../site/router.js";

const INF = 1 << 30;
const N = 300;
const N_TRIPS = 2000;

function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
const random = rng(0x51a7e);
const int = (n) => Math.floor(random() * n);

function arrayBuffer(array) {
  return array.buffer;
}

function makeDataset({ nStations = N, stationIndexBytes = 2 } = {}) {
  const StationIndex = stationIndexBytes === 4 ? Uint32Array : Uint16Array;
  const stationIds = StationIndex.from({ length: N }, (_, s) =>
    nStations === N ? s : Math.round(s * (nStations - 1) / (N - 1)));
  const lat = new Float32Array(nStations);
  const lon = new Float32Array(nStations);
  const change = new Uint8Array(nStations);
  const changeX = new Uint8Array(nStations);
  const weight = new Uint16Array(nStations);
  for (let s = 0; s < nStations; s++) {
    const logical = s % N;
    lat[s] = 46.2 + Math.floor(logical / 20) * 0.035;
    lon[s] = 10.0 + (logical % 20) * 0.045;
    change[s] = 6 + int(25);
    changeX[s] = change[s] + int(26);
    if (s % 20 === 0) changeX[s] = 36;
    weight[s] = int(1000);
  }

  const patterns = [];
  const timings = [];
  const tripPat = [];
  const tripTim = [];
  const tripStart = [];
  const tripService = [];
  const tripMode = [];
  const trips = [];

  for (let t = 0; t < N_TRIPS; t++) {
    const length = 2 + int(7);
    const stops = [];
    const flags = [];
    let station = int(N);
    for (let i = 0; i < length; i++) {
      stops.push(station);
      // Include prohibited first-stop boarding and last-stop alighting too.
      flags.push((random() < 0.09 ? 1 : 0) | (random() < 0.09 ? 2 : 0));
      const row = Math.floor(station / 20);
      const col = station % 20;
      const direction = int(4);
      if (direction === 0 && col < 19) station++;
      else if (direction === 1 && col > 0) station--;
      else if (direction === 2 && row < 14) station += 20;
      else if (direction === 3 && row > 0) station -= 20;
    }
    const arr = [0];
    const dep = [random() < 0.15 ? 1 : 0];
    for (let i = 1; i < length; i++) {
      // Frequent equal departure times and zero-duration hops exercise order.
      const hop = random() < 0.22 ? 0 : 1 + int(22);
      arr.push(dep[i - 1] + hop);
      dep.push(arr[i] + (random() < 0.25 ? 0 : 1 + int(5)));
    }
    const start = 1000 + int(10000);
    const days = 1 + int(7);
    const mode = int(8);
    const p = patterns.length;
    const q = timings.length;
    patterns.push({ stops, flags });
    timings.push({ arr, dep });
    tripPat.push(p);
    tripTim.push(q);
    tripStart.push(start);
    tripService.push(days);
    tripMode.push(mode);
    trips.push({ p, q, stops, flags, arr, dep, start, days, mode });
  }
  trips.sort((a, b) => a.start - b.start);
  tripPat.length = tripTim.length = tripStart.length = tripService.length = tripMode.length = 0;
  for (const trip of trips) {
    tripPat.push(trip.p);
    tripTim.push(trip.q);
    tripStart.push(trip.start);
    tripService.push(trip.days);
    tripMode.push(trip.mode);
  }

  for (const pattern of patterns) {
    for (let i = 0; i < pattern.stops.length; i++) {
      pattern.stops[i] = stationIds[pattern.stops[i]];
    }
  }

  const footPairs = [];
  function addFoot(a, b, duration) {
    footPairs.push([a, b, duration], [b, a, duration]);
  }
  for (let s = 0; s < N; s++) {
    const row = Math.floor(s / 20);
    const col = s % 20;
    if (col < 19 && random() < 0.60) addFoot(s, s + 1, 1 + int(15));
    if (row < 14 && random() < 0.45) addFoot(s, s + 20, 1 + int(15));
    if (random() < 0.025) addFoot(s, int(N), 1 + int(18));
  }
  footPairs.sort((a, b) => a[0] - b[0]);
  const footOff = new Uint32Array(nStations + 1);
  for (const [from] of footPairs) footOff[stationIds[from] + 1]++;
  for (let s = 0; s < nStations; s++) footOff[s + 1] += footOff[s];
  const footTo = new StationIndex(footPairs.length);
  const footDur = new Uint8Array(footPairs.length);
  footPairs.forEach(([, to, duration], i) => {
    footTo[i] = stationIds[to];
    footDur[i] = duration;
  });

  const patOff = new Uint32Array(patterns.length + 1);
  patterns.forEach((p, i) => { patOff[i + 1] = patOff[i] + p.stops.length; });
  const patStop = new StationIndex(patOff[patterns.length]);
  const patPlat = new Uint16Array(patStop.length);
  const patFlag = new Uint8Array(patStop.length);
  patterns.forEach((p, i) => {
    patStop.set(p.stops, patOff[i]);
    patFlag.set(p.flags, patOff[i]);
    for (let j = patOff[i]; j < patOff[i + 1]; j++) patPlat[j] = j % 17;
  });
  const timOff = new Uint32Array(timings.length + 1);
  timings.forEach((q, i) => { timOff[i + 1] = timOff[i] + q.arr.length; });
  const timArr = new Uint16Array(timOff[timings.length]);
  const timDep = new Uint16Array(timArr.length);
  timings.forEach((q, i) => {
    timArr.set(q.arr, timOff[i]);
    timDep.set(q.dep, timOff[i]);
  });

  const serviceDays = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]);
  const arrays = {
    st_lat: lat, st_lon: lon, st_change: change, st_change_x: changeX, st_weight: weight,
    pat_off: patOff, pat_stop: patStop, pat_flag: patFlag, pat_plat: patPlat,
    tim_off: timOff, tim_arr: timArr, tim_dep: timDep,
    trip_pat: Uint32Array.from(tripPat), trip_tim: Uint32Array.from(tripTim),
    trip_start: Uint16Array.from(tripStart), trip_service: Uint16Array.from(tripService),
    service_days: serviceDays, trip_mode: Uint8Array.from(tripMode),
    foot_off: footOff, foot_to: footTo, foot_dur: footDur,
  };
  const buffers = Object.fromEntries(Object.entries(arrays).map(([k, v]) => [k, arrayBuffer(v)]));
  const meta = {
    tu_seconds: 10,
    date_start: "2027-01-19",
    n_days: 3,
    n_services: 8,
    modes: ["tram", "subway", "rail", "bus", "ferry", "lift", "funicular", "other"],
    n_stations: nStations,
    station_index_bytes: stationIndexBytes,
    n_patterns: patterns.length,
    n_timings: timings.length,
    n_trips: trips.length,
    n_pattern_stops: patStop.length,
    n_timing_stops: timArr.length,
    n_foot: footTo.length,
  };
  return { buffers, meta, arrays, trips, stationIds };
}

const TRIP_SHIFTS = [[0, 0], [-1, -8640], [1, 8640]];

function runsOn(trip, day) {
  return day >= 0 && day < 3 && (trip.days & (1 << day)) !== 0;
}

// Independent reference: each round adds exactly one complete vehicle trip.
// It never uses the router's globally sorted connections or trip-boarded state.
function referenceBounded(data, { day, sources, depart, maxDuration, modes }) {
  const { trips } = data;
  const { st_change: change, st_change_x: changeX, foot_off: footOff, foot_to: footTo, foot_dur: footDur } = data.arrays;
  const deadline = depart + maxDuration;
  const levels = [];
  const A0 = new Array(data.meta.n_stations).fill(INF);
  const Brail0 = new Array(data.meta.n_stations).fill(INF);
  const Bother0 = new Array(data.meta.n_stations).fill(INF);
  for (const source of sources) {
    const t = depart + source.offset;
    if (t <= deadline && t < A0[source.station]) {
      A0[source.station] = Brail0[source.station] = Bother0[source.station] = t;
    }
  }
  // Each source uses its own initial time, so this cannot create footpath chains.
  for (const source of sources) {
    const base = depart + source.offset;
    if (base > deadline) continue;
    for (let f = footOff[source.station]; f < footOff[source.station + 1]; f++) {
      const q = footTo[f];
      const t = base + footDur[f];
      if (t > deadline) continue;
      const boardAt = t + Math.max(0, changeX[q] - 12);
      if (t < A0[q]) A0[q] = t;
      Brail0[q] = Math.min(Brail0[q], boardAt);
      Bother0[q] = Math.min(Bother0[q], boardAt);
    }
  }
  A0.boardingRail = Brail0;
  A0.boardingOther = Bother0;
  levels.push(A0);
  const snapshots = [A0.slice()];

  for (let ride = 1; ride <= 4; ride++) {
    const previousBrail = levels[ride - 1].boardingRail;
    const previousBother = levels[ride - 1].boardingOther;
    const A = new Array(data.meta.n_stations).fill(INF);
    const Brail = new Array(data.meta.n_stations).fill(INF);
    const Bother = new Array(data.meta.n_stations).fill(INF);
    const vehicleA = new Array(data.meta.n_stations).fill(INF);
    let anyArrival = false;
    for (const [dayDelta, shift] of TRIP_SHIFTS) {
      for (const trip of trips) {
        if (!runsOn(trip, day + dayDelta) || (modes & (1 << trip.mode)) === 0) continue;
        const previousB = trip.mode === 2 ? previousBrail : previousBother;
        let seated = false;
        for (let i = 0; i + 1 < trip.stops.length; i++) {
          const from = trip.stops[i];
          const to = trip.stops[i + 1];
          const dt = trip.start + trip.dep[i] + shift;
          if (dt < 0 || (shift > 0 && dt > 12240)) continue;
          if (dt > deadline) break;
          if (!seated && (trip.flags[i] & 1) === 0 && previousB[from] <= dt) seated = true;
          if (!seated || (trip.flags[i + 1] & 2) !== 0) continue;
          const at = trip.start + trip.arr[i + 1] + shift;
          if (at > deadline || at >= vehicleA[to]) continue;
          vehicleA[to] = at;
          if (at < A[to]) A[to] = at;
          Brail[to] = Math.min(Brail[to], at + (trip.mode === 2 ? change[to] : changeX[to]));
          Bother[to] = Math.min(Bother[to], at + changeX[to]);
          anyArrival = true;
          for (let f = footOff[to]; f < footOff[to + 1]; f++) {
            const q = footTo[f];
            const t = at + footDur[f];
            if (t <= deadline && t < A[q]) A[q] = t;
            if (t <= deadline) {
              const boardAt = t + Math.max(0, changeX[q] - 12);
              Brail[q] = Math.min(Brail[q], boardAt);
              Bother[q] = Math.min(Bother[q], boardAt);
            }
          }
        }
      }
    }
    A.boardingRail = Brail;
    A.boardingOther = Bother;
    levels.push(A);
    if (ride <= 4) {
      const result = A0.slice();
      for (let k = 1; k <= ride; k++) {
        for (let s = 0; s < data.meta.n_stations; s++) result[s] = Math.min(result[s], levels[k][s]);
      }
      snapshots[ride] = result;
    }
    if (!anyArrival) break;
  }

  // Once a round has no arrival, all higher bounded answers are identical.
  const finalResult = snapshots[snapshots.length - 1];
  for (let k = 1; k <= 4; k++) {
    if (!snapshots[k]) snapshots[k] = finalResult.slice();
  }
  return snapshots;
}

function makeReferenceConnections(data, day) {
  const connections = [];
  let denseTrip = 0;
  for (const [dayDelta, shift] of TRIP_SHIFTS) {
    data.trips.forEach((trip) => {
      if (!runsOn(trip, day + dayDelta)) return;
      let used = 0;
      for (let i = 0; i + 1 < trip.stops.length; i++) {
        const dt = trip.start + trip.dep[i] + shift;
        if (dt < 0 || (shift > 0 && dt > 12240)) continue;
        connections.push({
          from: trip.stops[i], to: trip.stops[i + 1],
          dt, at: trip.start + trip.arr[i + 1] + shift,
          trip: denseTrip, order: i,
          flags: (trip.flags[i] & 1) | (trip.flags[i + 1] & 2),
          mode: trip.mode,
        });
        used++;
      }
      if (used > 0) denseTrip++;
    });
  }
  connections.sort((a, b) => a.dt - b.dt || a.trip - b.trip || a.order - b.order);
  return connections;
}

function referenceUnlimited(data, connections, { sources, depart, maxDuration, modes }) {
  const { st_change: change, st_change_x: changeX, foot_off: footOff, foot_to: footTo, foot_dur: footDur } = data.arrays;
  const deadline = depart + maxDuration;
  const A = new Array(data.meta.n_stations).fill(INF);
  const Brail = new Array(data.meta.n_stations).fill(INF);
  const Bother = new Array(data.meta.n_stations).fill(INF);
  let firstTime = INF;
  for (const source of sources) {
    const t = depart + source.offset;
    if (t > deadline) continue;
    firstTime = Math.min(firstTime, t);
    A[source.station] = Brail[source.station] = Bother[source.station] = Math.min(A[source.station], t);
  }
  for (const source of sources) {
    const base = depart + source.offset;
    if (base > deadline) continue;
    for (let f = footOff[source.station]; f < footOff[source.station + 1]; f++) {
      const q = footTo[f];
      const t = base + footDur[f];
      if (t > deadline) continue;
      const boardAt = t + Math.max(0, changeX[q] - 12);
      if (t < A[q]) A[q] = t;
      Brail[q] = Math.min(Brail[q], boardAt);
      Bother[q] = Math.min(Bother[q], boardAt);
    }
  }
  const vehicleA = new Array(data.meta.n_stations).fill(INF);
  const seated = new Array(data.trips.length * 3).fill(false);
  for (const connection of connections) {
    if (connection.dt < firstTime) continue;
    if (connection.dt > deadline) break;
    if ((modes & (1 << connection.mode)) === 0) continue;
    const B = connection.mode === 2 ? Brail : Bother;
    if (!seated[connection.trip]) {
      if ((connection.flags & 1) !== 0 || B[connection.from] > connection.dt) continue;
      seated[connection.trip] = true;
    }
    if ((connection.flags & 2) !== 0) continue;
    const to = connection.to;
    const at = connection.at;
    if (at > deadline || at >= vehicleA[to]) continue;
    vehicleA[to] = at;
    if (at < A[to]) A[to] = at;
    Brail[to] = Math.min(Brail[to], at + (connection.mode === 2 ? change[to] : changeX[to]));
    Bother[to] = Math.min(Bother[to], at + changeX[to]);
    for (let f = footOff[to]; f < footOff[to + 1]; f++) {
      const q = footTo[f];
      const t = at + footDur[f];
      if (t <= deadline) {
        const boardAt = t + Math.max(0, changeX[q] - 12);
        if (t < A[q]) A[q] = t;
        Brail[q] = Math.min(Brail[q], boardAt);
        Bother[q] = Math.min(Bother[q], boardAt);
      }
    }
  }
  return A;
}

const QUERY_COUNT = 240;
const modeMasks = [255, 1, 2, 4, 8, 16, 32, 64, 128, 255, 0];

function runVariant(nStations, stationIndexBytes) {
  const data = makeDataset({ nStations, stationIndexBytes });
  const referenceConnections = [0, 1, 2].map((day) => makeReferenceConnections(data, day));
  const router = createRouter(data.buffers, data.meta);
  for (let day = 0; day < 3; day++) router.prepareDay(day);
  const queryRandom = rng(0xdecafbad);
  const queryInt = (n) => Math.floor(queryRandom() * n);
  let comparisons = 0;
  let mismatches = 0;

  for (let query = 0; query < QUERY_COUNT; query++) {
    const sourceCount = 1 + queryInt(3);
    const sources = [];
    for (let i = 0; i < sourceCount; i++) {
      sources.push({ station: data.stationIds[queryInt(N)], offset: queryInt(35) });
    }
    const options = {
      day: queryInt(3),
      sources,
      depart: queryInt(12000),
      maxDuration: 180 + queryInt(1100),
      modes: modeMasks[query % modeMasks.length],
    };
    const bounded = referenceBounded(data, options);
    const unlimited = referenceUnlimited(data, referenceConnections[options.day], options);
    const expected = { unlimited, snapshots: bounded };
    for (let maxRides = 0; maxRides <= 4; maxRides++) {
      const actual = router.earliestArrival({ ...options, maxRides });
      const wanted = maxRides === 0 ? expected.unlimited : expected.snapshots[maxRides];
      comparisons++;
      let badStation = -1;
      for (let s = 0; s < data.meta.n_stations; s++) {
        if (actual[s] !== wanted[s]) { badStation = s; break; }
      }
      if (badStation >= 0) {
        mismatches++;
        if (mismatches <= 20) {
          console.error("Mismatch", {
            nStations, stationIndexBytes, query, maxRides, station: badStation,
            actual: actual[badStation], expected: wanted[badStation],
            options: JSON.stringify(options),
          });
        }
      }
    }
  }
  return { comparisons, mismatches };
}

const uint16 = runVariant(N, 2);
const uint32 = runVariant(70000, 4);
const comparisons = uint16.comparisons + uint32.comparisons;
const mismatches = uint16.mismatches + uint32.mismatches;
console.log(`synthetic: ${mismatches} mismatches (${comparisons} comparisons: 2 variants × ${QUERY_COUNT} queries × unlimited + maxRides 1..4; uint16 ${N} stations, uint32 70000 stations, ${N_TRIPS} trips per variant)`);
if (mismatches) process.exitCode = 1;
