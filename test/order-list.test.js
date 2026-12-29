const test = require("node:test");
const assert = require("node:assert/strict");
const OL = require("../order-list.js");

const DAY = 864e5, NOW = Date.UTC(2026, 11, 29, 20, 55); // Dec 29 2026, 1:55 PM in Arizona

test("a typed number becomes whole bottles", () => {
  assert.equal(OL.cleanQty("6"), 6);
  assert.equal(OL.cleanQty(" 12 "), 12);
  assert.equal(OL.cleanQty("2.6"), 3);
  assert.equal(OL.cleanQty("0"), 0);
});

test("a blank or junk number changes nothing", () => {
  assert.equal(OL.cleanQty(""), null);
  assert.equal(OL.cleanQty("  "), null);
  assert.equal(OL.cleanQty("abc"), null);
});

test("a number is never negative and never above 999", () => {
  assert.equal(OL.cleanQty("-4"), 0);
  assert.equal(OL.cleanQty("40000"), 999);
});

test("a pick belongs to the wine it was made for, not to whatever sits in the slot later", () => {
  const rec = { k: "Krug", t: NOW, q: 6, on: true };
  assert.equal(OL.pick(rec, "Krug", NOW), rec);
  assert.equal(OL.pick(rec, "Dom Perignon", NOW), null);
});

test("a pick lapses after 14 days so an old number can't slip into a new order", () => {
  const rec = { k: "Krug", t: NOW - 15 * DAY, q: 6, on: true };
  assert.equal(OL.pick(rec, "Krug", NOW), null);
  assert.ok(OL.pick(Object.assign({}, rec, { t: NOW - 13 * DAY }), "Krug", NOW));
});

test("the number shown is the typed one, then the planned one, then what par needs", () => {
  assert.equal(OL.qty({ q: 6 }, { s: "plan", q: 3 }, 2), 6);
  assert.equal(OL.qty(null, { s: "plan", q: 3 }, 2), 3);
  assert.equal(OL.qty({ on: true }, null, 2), 2);
  assert.equal(OL.qty(null, { s: "plan" }, 2), 2);
});

test("a typed zero stays zero", () => {
  assert.equal(OL.qty({ q: 0 }, { s: "plan", q: 3 }, 2), 0);
});

const rows = [
  { n: "Krug", w: "Krug Grande Cuvee NV", slots: ["101A"], g: "plan", qty: 6, on: true },
  { n: "Sassicaia", w: "Tenuta San Guido Sassicaia 2021", slots: ["127A", "127B"], g: "below", qty: 3, on: false },
  { n: "House Port", w: "~House Port", slots: ["330A"], g: "below", qty: 1, on: true },
  { n: "Bond Vecina", slots: ["115B"], g: "below", qty: 0, on: true },
  { n: "Cune", w: "Cune Reserva", slots: ["133A"], g: "ord", qty: 12, on: true },
];

test("only checked wines with bottles to order are sent", () => {
  assert.deepEqual(OL.lines(rows), [
    { q: 6, n: "Krug Grande Cuvee NV", b: "101A" },
    { q: 1, n: "House Port", b: "330A" },
  ]);
});

test("the total counts wines and bottles", () => {
  assert.equal(OL.total(OL.lines(rows)), "2 wines, 7 bottles");
  assert.equal(OL.total([{ q: 1, n: "Krug", b: "101A" }]), "1 wine, 1 bottle");
});

test("the message lists every line and says never to submit", () => {
  const m = OL.message({ t: NOW, lines: OL.lines(rows) });
  assert.match(m, /^Build this wine order in Bevager/);
  assert.match(m, /Never send or submit/);
  assert.match(m, /Dec 29, 2026, 1:55 PM\. 2 wines, 7 bottles\./);
  assert.match(m, /\n6 x Krug Grande Cuvee NV \(101A\)\n1 x House Port \(330A\)\n/);
  assert.doesNotMatch(m, /Sassicaia/);
});

test("the link carries the whole message", () => {
  const o = { t: NOW, lines: [{ q: 2, n: "Château d'Yquem & Fils #1", b: "331A" }] };
  const u = new URL(OL.link(o));
  assert.equal(u.origin + u.pathname, "https://claude.ai/new");
  assert.equal(u.searchParams.get("q"), OL.message(o));
});

test("the reorder sheet doesn't put a wine back on the list once the app has it on order", () => {
  const cur = { s: "ord", q: 6, t: 100 };
  assert.equal(OL.sheetApplies(cur, { s: "plan" }, 200), false);
  assert.equal(OL.sheetApplies(cur, { s: "ord" }, 200), true);
  assert.equal(OL.sheetApplies(cur, { s: "drop" }, 200), true);
});

test("otherwise the newer of the sheet and the app wins, as before", () => {
  assert.equal(OL.sheetApplies(undefined, { s: "plan" }, 200), true);
  assert.equal(OL.sheetApplies({ s: "plan", t: 300 }, { s: "ord" }, 200), false);
  assert.equal(OL.sheetApplies({ s: "plan", t: 100 }, { s: "ord" }, 200), true);
  assert.equal(OL.sheetApplies({ s: "ord", by: "sheet", t: 100 }, { s: "plan" }, 200), true);
});

test("a wine taken off in the app stays off when the sheet still plans or holds it", () => {
  const cur = { s: "drop", t: 100 };
  assert.equal(OL.sheetApplies(cur, { s: "plan" }, 200), false);
  assert.equal(OL.sheetApplies(cur, { s: "hold" }, 200), false);
  assert.equal(OL.sheetApplies(cur, { s: "ord" }, 200), true);
});
