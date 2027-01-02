// Adds one Bevager sales period to bevsync.json, which the tower's Sync button reads.
// Usage: node tools/bevsync.mjs <period.json>
//   period.json = {"from":"YYYY-MM-DD","to":"YYYY-MM-DD","rows":[{"name":"Wine - Opus One","sold":1,"rcv":3}, ...]}
//   from/to are business days (Bevager's sales dates). sold = bottles depleted (glasses as part
//   bottles), rcv = bottles received (0 if the report has none). Wine rows only.
//   "asof": "<ISO time>" marks a day still in progress: it goes in bevsync.json's `today` (one day, replaced by each
//   pull), not in entries, so the morning job still adds that day's final numbers. Adding them clears `today`.
//   "salesOnly": true re-pulls sales for a day already there and keeps the received bottles it had.
// Matches each row to tower slots through bevager-map.json, the same way the audit sync does,
// and writes one line per slot group: items[slot] = {s: sold, r: received, ids: [slots]}.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/^wine\s*-\s*/, "").replace(/^wine\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
const SIZE = /\s750\s?ml$/; // only the standard bottle size is noise; magnums and large formats are other items
function loose(s) { let n = norm(s), p; do { p = n; n = n.replace(/\s((19|20)\d\d|\d\d)$/, "").replace(SIZE, "").trim(); } while (n !== p); return n; }

const [, , file] = process.argv;
if (!file) { console.error("usage: node tools/bevsync.mjs period.json"); process.exit(2); }
const per = JSON.parse(fs.readFileSync(file, "utf8"));
if (!/^\d{4}-\d\d-\d\d$/.test(per.from) || !/^\d{4}-\d\d-\d\d$/.test(per.to) || per.from > per.to) throw new Error("from/to must be YYYY-MM-DD, from <= to");
const bizStart = d => Date.parse(d + "T12:00:00Z"); // 5 AM Arizona, as in count-math.js
const asof = per.asof == null ? 0 : Date.parse(per.asof);
if (per.asof != null && !(asof > bizStart(per.from) && asof <= bizStart(per.to) + 864e5)) throw new Error("asof must be a time inside the business day");
const map = JSON.parse(fs.readFileSync(path.join(root, "bevager-map.json"), "utf8")).slots;

// Slot groups: slots listing exactly the same Bevager names hold one wine.
const groups = new Map();
for (const [slot, names] of Object.entries(map)) {
  if (!Array.isArray(names) || !names.length) continue;
  const key = [...new Set(names.map(norm))].sort().join("|");
  if (!groups.has(key)) groups.set(key, { slots: [], exact: new Set(names.map(norm)), loose: new Set(names.map(loose)) });
  groups.get(key).slots.push(slot);
}
const items = {}, unmatched = [];
for (const row of per.rows || []) {
  const s = Math.max(0, +row.sold || 0), r = Math.max(0, +row.rcv || 0);
  if (!s && !r) continue;
  const n = norm(row.name), l = loose(row.name);
  let hits = [...groups.values()].filter(g => g.exact.has(n));
  if (!hits.length) hits = [...groups.values()].filter(g => g.loose.has(l));
  if (!hits.length) { unmatched.push(row.name); continue; }
  for (const g of hits) {
    const k = g.slots.slice().sort()[0], it = items[k] || (items[k] = { s: 0, r: 0, ids: g.slots.slice().sort() });
    it.s = Math.round((it.s + s) * 1000) / 1000; it.r = Math.round((it.r + r) * 1000) / 1000;
  }
}
const out = path.join(root, "bevsync.json");
const cur = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : { v: 1, entries: [] };
const id = per.from + "_" + per.to;
const made = new Date().toISOString(), old = (cur.entries || []).find(e => e.id === id);
if (per.salesOnly && old) for (const [k, it] of Object.entries(old.items)) if (it.r) (items[k] || (items[k] = { s: 0, r: 0, ids: it.ids })).r = it.r;
if (asof) cur.today = { id, from: per.from, to: per.to, asof, made, items };
else {
  cur.entries = (cur.entries || []).filter(e => e.id !== id);
  cur.entries.push({ id, from: per.from, to: per.to, made, items });
  cur.entries.sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : 0);
  cur.entries = cur.entries.slice(-30);
  if (cur.today && cur.today.to <= cur.entries.at(-1).to) delete cur.today;
}
cur.note = "Bevager sales by business day for the tower's Sync button. Written by tools/bevsync.mjs. Newest last. today = the day still in progress, up to asof.";
fs.writeFileSync(out, JSON.stringify(cur, null, 1) + "\n");
console.log(JSON.stringify({ id, wines: Object.keys(items).length, unmatched }, null, 1));
