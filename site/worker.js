import {createRouter} from './router.js';

const BIN_FILES = [
  'st_lat', 'st_lon', 'st_change', 'st_change_x', 'st_weight',
  'pat_off', 'pat_stop', 'pat_flag', 'pat_plat',
  'tim_off', 'tim_arr', 'tim_dep',
  'trip_pat', 'trip_tim', 'trip_start', 'trip_service', 'service_days', 'trip_mode',
  'foot_off', 'foot_to', 'foot_dur', 'trip_route'
];
const TU_SECONDS = 10;
const WALK_DETOUR = 1.3;
const WALK_SPEED = 1.25; // metres per second

let router = null;
let names = [];
let routeNames = [];
let platformNames = [];
let loadError = null;

function walkTU(metres) {
  return Math.ceil(metres * WALK_DETOUR / WALK_SPEED / TU_SECONDS);
}

async function fetchJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

// Hosted copies serve the raw .bin files. A Claude artifact cannot serve .bin,
// so there the same arrays come base64-encoded in data/pack.json instead.
let packPromise = null;

function loadPack() {
  if (!packPromise) packPromise = fetchJSON('data/pack.json');
  return packPromise;
}

function base64ToBuffer(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function fetchBuffer(name) {
  const url = `data/${name}.bin`;
  try {
    const response = await fetch(url);
    if (response.ok) return await response.arrayBuffer();
  } catch (error) {
    // fall through to the packed copy
  }
  const pack = await loadPack();
  if (!(name in pack)) throw new Error(`${name}: missing from data/pack.json`);
  return base64ToBuffer(pack[name]);
}

async function initialise() {
  const total = BIN_FILES.length + 4;
  let loaded = 0;
  postMessage({type: 'progress', loaded, total});

  // Start every request before awaiting any of them.
  const tasks = [
    fetchJSON('data/meta.json').then(value => {
      loaded++;
      postMessage({type: 'progress', loaded, total});
      return ['meta', value];
    }),
    fetchJSON('data/st_names.json').then(value => {
      loaded++;
      postMessage({type: 'progress', loaded, total});
      return ['names', value];
    }),
    fetchJSON('data/route_names.json').then(value => {
      loaded++;
      postMessage({type: 'progress', loaded, total});
      return ['routeNames', value];
    }),
    fetchJSON('data/platform_names.json').then(value => {
      loaded++;
      postMessage({type: 'progress', loaded, total});
      return ['platformNames', value];
    }),
    ...BIN_FILES.map(name => fetchBuffer(name).then(value => {
      loaded++;
      postMessage({type: 'progress', loaded, total});
      return [name, value];
    }))
  ];

  try {
    const entries = await Promise.all(tasks);
    const loadedData = Object.fromEntries(entries);
    const buffers = {};
    for (const name of BIN_FILES) buffers[name] = loadedData[name];

    router = createRouter(buffers, loadedData.meta);
    names = loadedData.names;
    routeNames = loadedData.routeNames;
    platformNames = loadedData.platformNames;
    // Do not transfer these arrays: the router still needs them for nearby().
    postMessage({
      type: 'ready',
      meta: loadedData.meta,
      lat: router.lat,
      lon: router.lon,
      weight: router.weight,
      names: loadedData.names
    });
  } catch (error) {
    loadError = error;
    postMessage({type: 'error', message: error instanceof Error ? error.message : String(error)});
  }
}

const initialised = initialise();

function sourcesFor(message) {
  // No walking from the start: the journey begins at the nearest stop.
  let best = null;
  for (const radius of [1200, 25000]) {
    for (const item of router.nearby(message.lat, message.lon, radius)) {
      if (!best || item.meters < best.meters) best = item;
    }
    if (best) break;
  }
  return best ? [{station: best.station, offset: 0}] : [];
}

// One concrete connection to a station, as display-ready legs.
function answerJourney(message) {
  const found = router.journey({
    day: message.day,
    sources: sourcesFor(message),
    depart: message.depart,
    maxDuration: message.maxDuration,
    maxRides: message.maxRides,
    modes: message.modes,
    target: message.target
  });
  if (!found) {
    postMessage({type: 'journey', id: message.id, ok: false, legs: [], depart: message.depart, arrival: 0});
    return;
  }
  const point = station => station < 0
    ? [message.lat, message.lon]
    : [router.lat[station], router.lon[station]];
  const legs = [];
  for (const leg of found.legs) {
    if (leg.type === 'walk') {
      const last = legs[legs.length - 1];
      if (last && last.type === 'walk') {
        // origin -> source station -> neighbouring station: show as one walk
        last.toName = names[leg.to];
        last.arr = leg.arr;
        last.path.push(point(leg.to));
        continue;
      }
      if (leg.arr === leg.dep && leg.from < 0) continue;
      legs.push({
        type: 'walk',
        fromName: leg.from < 0 ? 'Start' : names[leg.from],
        toName: names[leg.to],
        dep: leg.dep,
        arr: leg.arr,
        line: '',
        mode: -1,
        fromPlatform: '',
        toPlatform: '',
        nStops: 0,
        path: [point(leg.from), point(leg.to)]
      });
    } else {
      legs.push({
        type: 'ride',
        fromName: names[leg.from],
        toName: names[leg.to],
        dep: leg.dep,
        arr: leg.arr,
        line: router.tripRoute ? (routeNames[router.tripRoute[leg.trip]] || '') : '',
        mode: router.tripMode[leg.trip],
        fromPlatform: platformNames[leg.fromPlatform] || '',
        toPlatform: platformNames[leg.toPlatform] || '',
        nStops: leg.nStops,
        path: leg.stops.map(point)
      });
    }
  }
  postMessage({type: 'journey', id: message.id, ok: true, legs, depart: message.depart, arrival: found.arrival});
}

self.onmessage = async event => {
  const message = event.data;
  if (!message || (message.type !== 'query' && message.type !== 'journey')) return;
  await initialised;
  if (!router) {
    postMessage({
      type: 'error',
      id: message.id,
      message: loadError ? String(loadError.message || loadError) : 'Timetable is not loaded.'
    });
    return;
  }

  try {
    if (message.type === 'journey') {
      answerJourney(message);
      return;
    }
    const sources = sourcesFor(message);
    const started = performance.now();
    const runQuery = day => message.optimize === 'arrival'
      ? router.bestDuration({
        day,
        sources,
        depart: message.depart,
        window: 0,
        step: message.step,
        maxDuration: message.maxDuration,
        maxRides: message.maxRides,
        modes: message.modes
      })
      : router.bestDuration({
        day,
        sources,
        depart: message.depart,
        window: message.window,
        step: message.step,
        maxDuration: message.maxDuration,
        maxRides: message.maxRides,
        modes: message.modes
      });
    const result = runQuery(message.day);
    const dur2 = message.compareDay >= 0 ? runQuery(message.compareDay).dur : null;
    const ms = performance.now() - started;
    const transfer = [result.dur.buffer, result.rides.buffer, result.dep.buffer];
    if (dur2) transfer.push(dur2.buffer);
    postMessage(
      {type: 'result', id: message.id, dur: result.dur, rides: result.rides, dep: result.dep, dur2, ms},
      transfer
    );
  } catch (error) {
    postMessage({
      type: 'error',
      id: message.id,
      message: error instanceof Error ? error.message : String(error)
    });
  }
};
