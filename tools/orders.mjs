// Turns the Wine Reorder Budget sheet into orders.json, which sets the tower's order statuses.
// Usage: node tools/orders.mjs <sheet.json> [YYYY-MM-DD today]
//   sheet.json = the sheet's values as the Sheets API returns them:
//   {"budget": Budget!A11:J, "ordered": Ordered!A9:H, "notOrdered": 'Not Ordered'!A5:H, "reorderList": 'Reorder List'!A4:G}
// Budget rows             -> To order (plan), or On order once the Ordered box is ticked
// Ordered rows with a date at the start of Notes ("12/01 SGWS #926") -> On order, minus what Bevager
//                            shows received since that date (bevsync.json); fully received rows drop off,
//                            and so do rows whose Notes say "Received" or "Not coming back"
// Not Ordered rows        -> Waiting (hold), with the Reason
// Reorder List "Off the list" rows -> Not reordering (drop), with the Note
// Each entry keeps the sheet's item name so the app can skip a bin that now holds another wine.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const [, , file, todayArg] = process.argv;
if (!file) { console.error("usage: node tools/orders.mjs sheet.json [YYYY-MM-DD]"); process.exit(2); }
const sh = JSON.parse(fs.readFileSync(file, "utf8"));
const today = todayArg || new Date(Date.now() - 7 * 3600e3).toISOString().slice(0, 10);
const bev = fs.existsSync(path.join(root, "bevsync.json")) ? JSON.parse(fs.readFileSync(path.join(root, "bevsync.json"), "utf8")) : { entries: [] };

const str = v => String(v == null ? "" : v).trim();
const num = v => { const n = parseFloat(str(v).replace(/[$,]/g, "")); return isFinite(n) ? n : 0; };
const bins = v => str(v).split(/[,\s]+/).map(x => x.toUpperCase()).filter(x => /^\d{3}[A-C]$/.test(x));
const short = t => { t = str(t).replace(/^Added \d{1,2}\/\d{1,2}[:.]?\s*/i, ""); const i = t.search(/\.\s/); if (i > 0) t = t.slice(0, i); t = t.replace(/\.$/, ""); return t.length > 70 ? t.slice(0, 67).trim() + "…" : t; };
const isoOf = (m, d) => { let y = +today.slice(0, 4); if (+m > +today.slice(5, 7) + 1) y--; return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0"); };
const rank = { drop: 0, plan: 1, hold: 2, ord: 3 };
const out = {};
function put(bs, e) {
  if (!bs.length) return;
  const key = bs.slice().sort().join(","), cur = out[key];
  if (!cur || rank[e.s] >= rank[cur.s]) out[key] = Object.assign({ bins: bs.slice().sort() }, e);
}
// Bevager receipts for these bins since a date (business days).
function received(bs, since) {
  let r = 0;
  for (const en of bev.entries || []) {
    if (!en || en.from < since) continue;
    for (const [k, it] of Object.entries(en.items || {})) if ((it.ids || [k]).some(x => bs.includes(x))) r += +it.r || 0;
  }
  return r;
}

for (const r of sh.budget || []) {
  if (!str(r[2]) || !bins(r[3]).length) continue;
  const ticked = str(r[7]).toUpperCase() === "TRUE";
  put(bins(r[3]), { s: ticked ? "ord" : "plan", q: num(r[1]), n: ticked ? "Ordered on the sheet" : short(r[9]), it: str(r[2]) });
}
for (const r of sh.notOrdered || []) {
  if (!str(r[1]) || !bins(r[2]).length || /^qty$/i.test(str(r[0]))) continue;
  put(bins(r[2]), { s: "hold", q: num(r[0]), n: short(r[7]) || "Not ordered", it: str(r[1]) });
}
const ordered = {};
for (const r of sh.ordered || []) {
  const m = /^(\d{1,2})\/(\d{1,2})/.exec(str(r[7]));
  if (!m || !str(r[2]) || !bins(r[3]).length) continue;      // undated rows are from an older order that has come in
  if (/\b(received|not coming|cancel)/i.test(str(r[7]))) continue;  // Notes say it's in, or it's not coming
  const bs = bins(r[3]), key = bs.slice().sort().join(","), d = isoOf(m[1], m[2]);
  const g = ordered[key] || (ordered[key] = { bins: bs, q: 0, since: d, last: d, n: "", it: str(r[2]) });
  g.q += num(r[1]); if (d < g.since) g.since = d; if (d >= g.last) { g.last = d; g.n = short(str(r[7])); g.it = str(r[2]); }
}
const delivered = [];
for (const g of Object.values(ordered)) {
  const left = Math.round((g.q - received(g.bins, g.since)) * 100) / 100;
  if (left > 0) put(g.bins, { s: "ord", q: left, n: g.n, it: g.it });
  else delivered.push(g.it);
}
// "Off the list" on the Reorder List is a decision, so it wins over every other tab.
for (const r of sh.reorderList || []) {
  if (str(r[5]).toLowerCase() !== "off the list" || !bins(r[2]).length) continue;
  const key = bins(r[2]).sort().join(",");
  for (const k of Object.keys(out)) if (out[k].bins.some(b => bins(r[2]).includes(b))) delete out[k];
  out[key] = { bins: bins(r[2]).sort(), s: "drop", q: 0, n: short(r[6]) || "Off the list", it: str(r[1]) };
}
const items = {};
for (const e of Object.values(out)) for (const b of e.bins) items[b] = { s: e.s, q: e.q, n: e.n, it: e.it };
// Keep the old time when nothing changed, so a status set in the app stays until the sheet itself changes.
const prevPath = path.join(root, "orders.json");
let prev = null; try { prev = JSON.parse(fs.readFileSync(prevPath, "utf8")); } catch (e) {}
const same = prev && JSON.stringify(prev.items) === JSON.stringify(items);
const res = { v: 1, t: same ? prev.t : Date.now(), src: "Wine Reorder Budget sheet", day: same ? prev.day : today, items };
if (!same) fs.writeFileSync(prevPath, JSON.stringify(res, null, 1) + "\n");
const count = s => Object.values(out).filter(e => e.s === s).length;
console.log(JSON.stringify({ changed: !same, to_order: count("plan"), on_order: count("ord"), waiting: count("hold"), not_reordering: count("drop"), delivered }, null, 1));
