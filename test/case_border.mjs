// Cross-border checks with the Bavarian and South Tyrol feeds merged (Mon 2026-12-21).
import fs from "node:fs"; import path from "node:path";
import { createRouter } from "../site/router.js";
const dir = process.env.ISO_DATA || new URL("../site/data/", import.meta.url).pathname;
const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json")));
const names = JSON.parse(fs.readFileSync(path.join(dir, "st_names.json")));
const routes = JSON.parse(fs.readFileSync(path.join(dir, "route_names.json")));
const buffers = {};
for (const f of fs.readdirSync(dir)) if (f.endsWith(".bin")) { const b = fs.readFileSync(path.join(dir, f)); buffers[f.slice(0, -4)] = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
const router = createRouter(buffers, meta);
const day = Math.round((Date.parse("2026-12-21T00:00:00Z") - Date.parse(`${meta.date_start}T00:00:00Z`)) / 86400000);
const hm = tu => `${Math.floor(tu / 360)}:${String(Math.floor(tu % 360 / 6)).padStart(2, "0")}`;
let t0 = performance.now(); router.prepareDay(day); console.log("prepareDay", Math.round(performance.now() - t0), "ms");
let failed = false;
for (const [a, b, maxMin] of [["Salzburg Hauptbahnhof", "München Hauptbahnhof", 150], ["Salzburg Hauptbahnhof", "Bad Reichenhall", 60], ["Innsbruck Hauptbahnhof", "Bolzano/Bozen", 180], ["Kufstein Bahnhof", "Rosenheim Bahnhof", 60], ["Wien Hauptbahnhof", "Passau Hauptbahnhof", 240], ["Feldkirch Bahnhof", "Zürich HB", 120], ["Feldkirch Bahnhof", "Vaduz Post", 50], ["Bregenz Bahnhof", "St. Gallen Bahnhof", 45], ["Feldkirch Bahnhof", "Chur", 80]]) {
  const from = names.indexOf(a); let to = names.indexOf(b);
  if (to < 0) to = names.findIndex(n => n.startsWith(b));
  if (from < 0 || to < 0) { console.log("MISSING station", a, b); failed = true; continue; }
  const q = { day, sources: [{ station: from, offset: 0 }], maxDuration: 8 * 360, maxRides: 0, modes: 255 };
  t0 = performance.now();
  const best = router.bestDuration({ ...q, depart: 8 * 360, window: 360, step: 6 });
  const ms = Math.round(performance.now() - t0);
  const ok = best.dur[to] <= maxMin * 6;
  if (!ok) failed = true;
  console.log(`${ok ? "ok  " : "FAIL"} ${a} -> ${names[to]}: ${hm(best.dur[to])} leaving ${hm(best.dep[to])} (window ${ms} ms)`);
  const j = router.journey({ ...q, depart: best.dep[to], target: to });
  for (const leg of j.legs) console.log("     ", leg.type === "ride" ? routes[router.tripRoute[leg.trip]] : "walk", names[leg.from] ?? "origin", hm(leg.dep), "->", names[leg.to], hm(leg.arr));
}

const pragueFrom = names.indexOf("Wien Hauptbahnhof");
const pragueTo = names.indexOf("Praha hl.n.");
if (pragueFrom < 0 || pragueTo < 0) {
  console.log("MISSING station Wien Hauptbahnhof / Praha hl.n.");
  failed = true;
} else {
  const j = router.journey({ day, sources: [{ station: pragueFrom, offset: 0 }], depart: 7 * 360, maxDuration: 10 * 360, maxRides: 0, modes: 255, target: pragueTo });
  const legs = j?.legs ?? [];
  console.log("Wien Hauptbahnhof -> Praha hl.n., depart 7:00");
  for (const leg of legs) console.log("     ", leg.type === "ride" ? routes[router.tripRoute[leg.trip]] : "walk", names[leg.from] ?? "origin", hm(leg.dep), "->", names[leg.to], hm(leg.arr));
  const ok = j !== null && j.arrival <= 11 * 360 + 30 * 6 && legs.filter(leg => leg.type === "ride").length === 1;
  console.log(`${ok ? "ok  " : "FAIL"} stitched RJ 256: arrival ${j ? hm(j.arrival) : "unreachable"}, ride legs ${legs.filter(leg => leg.type === "ride").length}`);
  if (!ok) failed = true;
}
process.exit(failed ? 1 : 0);
