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

const amt = (p, o, need, btg, pack) => { const a = OL.amount(p, o, need, btg, pack); return a.num + " " + a.u + " = " + a.qty; };

test("the number shown is the typed one, then the planned one, then what par needs", () => {
  assert.equal(amt({ q: 6 }, { s: "plan", q: 3 }, 2, false, 6), "6 bt = 6");
  assert.equal(amt(null, { s: "plan", q: 3 }, 2, false, 6), "3 bt = 3");
  assert.equal(amt({ on: true }, null, 2, false, 6), "2 bt = 2");
  assert.equal(amt(null, { s: "plan" }, 2, false, 6), "2 bt = 2");
});

test("a typed zero stays zero", () => {
  assert.equal(OL.amount({ q: 0 }, { s: "plan", q: 3 }, 2, false, 6).qty, 0);
});

test("by-the-glass wines are ordered in cases: 3 typed is 3 cases", () => {
  assert.equal(amt({ q: 3 }, null, 3, true, 12), "3 cs = 36");
});

test("a by-the-glass wine that is only short a few bottles suggests one case", () => {
  assert.equal(amt(null, null, 3, true, 12), "1 cs = 12");
});

test("bottles on the reorder sheet are never read as cases", () => {
  assert.equal(amt(null, { s: "plan", q: 12 }, 3, true, 12), "1 cs = 12");
  assert.equal(amt(null, { s: "plan", q: 6 }, 3, true, 12), "6 bt = 6");
});

test("a by-the-glass wine down for less than half a case suggests one case", () => {
  assert.equal(amt(null, { s: "plan", q: 3 }, 3, true, 12), "1 cs = 12");
  assert.equal(amt({ u: "bt" }, { s: "plan", q: 3 }, 3, true, 12), "3 bt = 3");
});

test("an order already placed is never rounded", () => {
  assert.equal(OL.says({ q: 3 }, true, 12), "3 bottles");
});

test("either kind of wine can be switched to the other unit", () => {
  assert.equal(amt({ q: 1, u: "cs" }, null, 1, false, 6), "1 cs = 6");
  assert.equal(amt({ q: 4, u: "bt" }, null, 3, true, 12), "4 bt = 4");
});

test("what is on order reads in cases when it is whole cases, else in bottles", () => {
  assert.equal(OL.says({ q: 36, p: 12 }), "3 cases");
  assert.equal(OL.says({ q: 6, p: 6 }), "1 case");
  assert.equal(OL.says({ q: 6, p: 12 }), "6 bottles");
  assert.equal(OL.says({ q: 1 }), "1 bottle");
  assert.equal(OL.says({ q: 12 }, true, 6), "2 cases");
  assert.equal(OL.says({}), "");
});

test("case sizes come from Bevager where known, else 12 by the glass and 6 for the rest", () => {
  assert.equal(OL.packOf("Torres Pazo Bruxas Albarino", true), 6);
  assert.equal(OL.packOf("Caymus Cabernet Sauvignon", false), 12);
  assert.equal(OL.packOf("Some New Pour", true), 12);
  assert.equal(OL.packOf("Some New Bottle", false), 6);
});

const rows = [
  { n: "Krug", w: "Krug Grande Cuvee NV", slots: ["101A"], g: "plan", num: 6, u: "bt", qty: 6, on: true },
  { n: "Sassicaia", w: "Tenuta San Guido Sassicaia 2021", slots: ["127A", "127B"], g: "below", num: 3, u: "bt", qty: 3, on: false },
  { n: "House Port", w: "~House Port", slots: ["330A"], g: "below", num: 1, u: "bt", qty: 1, on: true },
  { n: "Bond Vecina", slots: ["115B"], g: "below", num: 0, u: "bt", qty: 0, on: true },
  { n: "Cune", w: "Cune Reserva", slots: ["133A"], g: "ord", num: 1, u: "cs", qty: 12, on: true },
];

test("only checked wines with bottles to order are sent", () => {
  assert.deepEqual(OL.lines(rows), [
    { q: 6, u: "bt", n: "Krug Grande Cuvee NV", b: "101A" },
    { q: 1, u: "bt", n: "House Port", b: "330A" },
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
  assert.match(m, /\n6 bottles x Krug Grande Cuvee NV \(101A\)\n1 bottle x House Port \(330A\)\n/);
  assert.doesNotMatch(m, /Sassicaia/);
});

test("cases and bottles are totaled and written out separately", () => {
  const ls = [{ q: 3, u: "cs", n: "Jeio", b: "302A" }, { q: 6, u: "bt", n: "Krug", b: "101A" }, { q: 1, u: "cs", n: "Moet", b: "304A" }];
  assert.equal(OL.total(ls), "3 wines, 4 cases + 6 bottles");
  assert.equal(OL.total(ls.slice(0, 1)), "1 wine, 3 cases");
  assert.match(OL.message({ t: NOW, lines: ls }), /\n3 cases x Jeio \(302A\)\n6 bottles x Krug \(101A\)\n1 case x Moet \(304A\)\n/);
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
