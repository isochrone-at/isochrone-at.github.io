// Sanity check of site/router.js against the real data in site/data.
import fs from "node:fs";
import path from "node:path";
import { createRouter } from "../site/router.js";

const dir = new URL("../site/data/", import.meta.url).pathname;
if (!fs.existsSync(path.join(dir, "meta.json"))) { console.error("site/data/meta.json missing: run build/convert.py first"); process.exit(2); }
const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json")));
const names = JSON.parse(fs.readFileSync(path.join(dir, "st_names.json")));
const platformNames = JSON.parse(fs.readFileSync(path.join(dir, "platform_names.json")));
const buffers = {};
for (const f of fs.readdirSync(dir)) if (f.endsWith(".bin")) { const b = fs.readFileSync(path.join(dir, f)); buffers[f.slice(0, -4)] = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
const router = createRouter(buffers, meta);
const stationChange = new Uint8Array(buffers.st_change);
const dayNumber = date => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${meta.date_start}T00:00:00Z`)) / 86400000);
const referenceDay = dayNumber("2027-01-19");
if (referenceDay < 0 || referenceDay >= meta.n_days) throw new RangeError("2027-01-19 is outside the service calendar");
let t0 = performance.now(); const day = router.prepareDay(referenceDay);
console.log(`prepareDay: ${(performance.now() - t0).toFixed(0)} ms, ${day.nConnections} connections, ${day.nTrips} trips`);

const find = (prefix) => { let best = -1; for (let i = 0; i < names.length; i++) if (names[i].startsWith(prefix) && (best < 0 || router.weight[i] > router.weight[best])) best = i; return best; };
const hm = (tu) => { const m = Math.round(tu / 6); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
const origin = process.argv[2] || "Wien Hauptbahnhof";
const src = find(origin); const depart = 8 * 360;
const q = { day: referenceDay, sources: [{ station: src, offset: 0 }], depart, maxDuration: 6 * 360, maxRides: 0, modes: 255 };
t0 = performance.now(); const arr = router.earliestArrival(q); const ms = performance.now() - t0;
t0 = performance.now(); const best = router.bestDuration({ ...q, window: 360, step: 6 }); const ms2 = performance.now() - t0;
const arr8 = router.earliestArrival({ ...q, maxRides: 8 }); const arr1 = router.earliestArrival({ ...q, maxRides: 1 });
// The worker implements optimize:"arrival" as bestDuration with a zero window.
const arrivalOptimized = router.bestDuration({ ...q, window: 0, step: 6 });
let arrivalBad = 0;
for (let s = 0; s < router.nStations; s++) {
  const expected = arr[s] >= 2 ** 30 ? 65535 : arr[s] - depart;
  if (arrivalOptimized.dur[s] !== expected || (expected !== 65535 && arrivalOptimized.dep[s] !== depart)) arrivalBad++;
}
console.log(`optimize arrival vs earliestArrival: ${arrivalBad} mismatches`);
if (arrivalBad) process.exitCode = 1;
console.log(`from ${names[src]} at 08:00 (query ${ms.toFixed(0)} ms, 60-min window ${ms2.toFixed(0)} ms)`);
for (const d of ["Linz/Donau Hauptbahnhof", "Salzburg Hauptbahnhof", "Graz Hauptbahnhof", "Innsbruck Hauptbahnhof", "St. Pölten Hauptbahnhof", "Klagenfurt Hauptbahnhof", "Bregenz Bahnhof", "Wien Stephansplatz", "Villach Hauptbahnhof"]) {
  const s = find(d); if (s < 0) { console.log(`  ${d}: not found`); continue; }
  const f = (a) => a[s] >= 2 ** 30 ? "-" : hm(a[s]);
  console.log(`  ${names[s].padEnd(26)} arrive ${f(arr)}  direct-only ${f(arr1)}  best duration ${best.dur[s] === 65535 ? "-" : hm(best.dur[s])} (${best.rides[s]} vehicles)`);
}
let reached = 0, worse = 0, better = 0;
for (let s = 0; s < router.nStations; s++) { if (arr[s] < 2 ** 30) reached++; if (arr8[s] < arr[s]) worse++; if (arr[s] < arr8[s]) better++; }
console.log(`reached ${reached}/${router.nStations}; unlimited vs maxRides=8: ${worse} stations where the 8-ride limit is FASTER (must be 0), ${better} where unlimited is faster`);
if (worse) process.exit(1);

// Journey reconstruction: must end at the earliest arrival and be time-consistent.
let bad = 0, checked = 0;
for (let i = 0; i < 400; i++) {
  const target = (i * 7919) % router.nStations;
  if (arr[target] >= 2 ** 30) continue;
  const j = router.journey({ ...q, target });
  checked++;
  if (!j || j.arrival !== arr[target]) { bad++; if (bad < 4) console.log("journey mismatch", names[target], j && j.arrival, arr[target]); continue; }
  let t = depart, at = -1, ok = true;
  for (const leg of j.legs) {
    if (leg.from !== at || leg.dep < t || leg.arr < leg.dep) ok = false;
    if (leg.type === "ride" && (leg.nStops < 1 || leg.nStops !== leg.stops.length - 1 ||
        leg.fromPlatform >= platformNames.length || leg.toPlatform >= platformNames.length)) ok = false;
    t = leg.arr; at = leg.to;
  }
  if (!ok || at !== target || t !== j.arrival) { bad++; if (bad < 4) console.log("journey inconsistent", names[target], JSON.stringify(j.legs)); }
}
console.log(`journeys: ${checked} checked, ${bad} bad`);
if (bad) process.exitCode = 1;

// A late query must reach a station in time to board a next-day shifted trip.
const lateDepart = 23 * 360 + 30 * 6;
const lateMaxDuration = 6 * 360;
const lateArr = router.earliestArrival({ ...q, depart: lateDepart, maxDuration: lateMaxDuration });
const lateDeadline = lateDepart + lateMaxDuration;
let overnightBoardings = 0;
for (let c = 0; c < day.nConnections; c++) {
  const dt = day.depTime[c];
  const from = day.depStation[c];
  if (day.tripShift[day.connTrip[c]] === 8640 && dt > 8640 && dt <= lateDeadline &&
      (day.connFlags[c] & 1) === 0 && day.arrTime[c] <= lateDeadline &&
      lateArr[from] < 2 ** 30 && lateArr[from] + stationChange[from] <= dt) overnightBoardings++;
}
console.log(`overnight next-day boardings reachable at 23:30: ${overnightBoardings}`);
if (!overnightBoardings) process.exitCode = 1;

const demo = router.journey({ ...q, target: find("Innsbruck Hauptbahnhof") });
for (const leg of demo.legs) console.log("  ", leg.type, leg.from < 0 ? "origin" : names[leg.from], hm(leg.dep), "->", names[leg.to], hm(leg.arr), leg.type === "ride" ? `(${leg.nStops} stops, ${platformNames[leg.fromPlatform] || "?"} -> ${platformNames[leg.toPlatform] || "?"})` : "");
if (bad) process.exit(1);

// Exercise the actual worker API without a browser or network.
const workerMessages = [];
let workerReadyResolve;
let workerReadyReject;
const workerReady = new Promise((resolve, reject) => {
  workerReadyResolve = resolve;
  workerReadyReject = reject;
});
const oldFetch = globalThis.fetch;
const oldPostMessage = globalThis.postMessage;
const oldSelf = globalThis.self;
globalThis.self = {};
globalThis.postMessage = message => {
  workerMessages.push(message);
  if (message.type === "ready") workerReadyResolve(message);
  if (message.type === "error" && workerMessages.every(item => item.type !== "ready")) {
    workerReadyReject(new Error(message.message));
  }
};
globalThis.fetch = async url => {
  const file = String(url).slice("data/".length);
  if (file.endsWith(".bin")) {
    const body = buffers[file.slice(0, -4)].slice(0);
    return { ok: true, arrayBuffer: async () => body };
  }
  return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) };
};
await import("../site/worker.js");
const ready = await workerReady;
let workerBad = ready.meta.n_days !== meta.n_days ? 1 : 0;
const workerQuery = {
  type: "query", day: referenceDay, lat: router.lat[src], lon: router.lon[src],
  depart, step: 6, maxDuration: q.maxDuration, maxRides: 0, modes: 255,
};
await globalThis.self.onmessage({ data: { ...workerQuery, id: 41, optimize: "duration", window: 0, compareDay: -1 } });
const durationResult = workerMessages.find(message => message.type === "result" && message.id === 41);
await globalThis.self.onmessage({ data: { ...workerQuery, id: 42, optimize: "arrival", window: 360, compareDay: referenceDay } });
const arrivalResult = workerMessages.find(message => message.type === "result" && message.id === 42);
const sameArray = (a, b) => a && b && a.length === b.length && a.every((value, i) => value === b[i]);
if (!durationResult || durationResult.dur2 !== null || !arrivalResult ||
    !sameArray(durationResult.dur, arrivalResult.dur) ||
    !sameArray(durationResult.dep, arrivalResult.dep) ||
    !sameArray(arrivalResult.dur, arrivalResult.dur2)) workerBad++;
await globalThis.self.onmessage({
  data: { ...workerQuery, type: "journey", id: 43, target: find("Innsbruck Hauptbahnhof") },
});
const workerJourney = workerMessages.find(message => message.type === "journey" && message.id === 43);
if (!workerJourney || !workerJourney.ok) workerBad++;
else {
  for (const leg of workerJourney.legs) {
    if (leg.type === "ride") {
      if (leg.mode < 0 || leg.mode > 7 || typeof leg.fromPlatform !== "string" ||
          typeof leg.toPlatform !== "string" || leg.nStops < 1) workerBad++;
    } else if (leg.mode !== -1 || leg.fromPlatform !== "" || leg.toPlatform !== "" || leg.nStops !== 0) workerBad++;
  }
}
console.log(`worker optimize/compareDay/journey API: ${workerBad} bad`);
if (workerBad) process.exitCode = 1;
globalThis.fetch = oldFetch;
globalThis.postMessage = oldPostMessage;
globalThis.self = oldSelf;

