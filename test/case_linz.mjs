// Regression: Linz Kaplitzstraße -> Taxenbach-Rauris on Mon 2026-12-21.
// ÖBB Scotty does not allow a bus arriving 08:49 -> train departing 08:56 at Linz Hbf.
import fs from "node:fs"; import path from "node:path";
import { createRouter } from "../site/router.js";
const dir = new URL("../site/data/", import.meta.url).pathname;
const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json")));
const names = JSON.parse(fs.readFileSync(path.join(dir, "st_names.json")));
const routes = JSON.parse(fs.readFileSync(path.join(dir, "route_names.json")));
const buffers = {};
for (const f of fs.readdirSync(dir)) if (f.endsWith(".bin")) { const b = fs.readFileSync(path.join(dir, f)); buffers[f.slice(0, -4)] = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
const router = createRouter(buffers, meta);
const day = Math.round((Date.parse("2026-12-21T00:00:00Z") - Date.parse(`${meta.date_start}T00:00:00Z`)) / 86400000);
const hm = tu => `${Math.floor(tu / 360)}:${String(Math.floor(tu % 360 / 6)).padStart(2, "0")}`;
const from = names.indexOf("Linz/Donau Kaplitzstraße"), to = names.indexOf("Taxenbach-Rauris Bahnhof");
const q = { day, sources: [{ station: from, offset: 0 }], maxDuration: 6 * 360, maxRides: 0, modes: 255 };
const best = router.bestDuration({ ...q, depart: 8 * 360, window: 360, step: 6 });
console.log("best duration 08:00-09:00:", hm(best.dur[to]), "leaving", hm(best.dep[to]));
const depart = 8 * 360 + 36 * 6;
const j = router.journey({ ...q, depart, target: to });
for (const leg of j.legs) {
  const line = leg.type === "ride" ? routes[router.tripRoute[leg.trip]] : "walk";
  console.log(" ", line, names[leg.from] ?? "origin", hm(leg.dep), "->", names[leg.to], hm(leg.arr));
}
if (j.arrival < 12 * 360) {
  console.log(`FAIL: arrives ${names[to]} at ${hm(j.arrival)}, before 12:00`);
  process.exit(1);
}
console.log("ok");
