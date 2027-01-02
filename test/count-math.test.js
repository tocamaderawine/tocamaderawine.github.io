const test = require("node:test");
const assert = require("node:assert/strict");
const CM = require("../count-math.js");

function hand(log, slot, slotIds) {
  const idx = CM.indexLog(log);
  const ids = slotIds || [slot.id];
  const used = CM.used(idx, slot.ct || 0, slot.w || "", ids);
  return { on: CM.onHand(slot.c, used), here: CM.here(idx, slot.id, slot.h, slot.t || 0), used };
}

test("a tap with no wine key still comes off the slot it was logged on", () => {
  const log = [{ t: 200, id: "118B", d: -1, src: "tap" }];
  const r = hand(log, { id: "118B", c: 4, ct: 100, w: "Caymus", h: 3, t: 100 });
  assert.equal(r.on, 3);
  assert.equal(r.here, 2);
});

test("moving a wine does not take the old slot's unkeyed taps with it", () => {
  const log = [{ t: 200, id: "118B", d: -1, src: "tap" }];
  const idx = CM.indexLog(log);
  // Caymus now sits in 119A. The old tap has no w, so it stays on 118B.
  const used = CM.used(idx, 100, "Caymus", ["119A"]);
  assert.equal(used, 0);
  assert.equal(CM.onHand(8, used), 8);
  // Whatever is in 118B now inherits that old tap.
  const usedB = CM.used(idx, 100, "Other", ["118B"]);
  assert.equal(usedB, 1);
});

test("a tap that records w follows the wine onto its new slot", () => {
  const log = [{ t: 200, id: "118B", d: -1, src: "tap", w: "Caymus" }];
  const idx = CM.indexLog(log);
  const used = CM.used(idx, 100, "Caymus", ["119A"]);
  assert.equal(used, 1);
  assert.equal(CM.onHand(8, used), 7);
  // The slot it left does not keep the house deduction, but the bottle did leave that slot.
  assert.equal(CM.used(idx, 100, "Other", ["118B"]), 0);
  assert.equal(CM.here(idx, "118B", 3, 100), 2);
});

test("shared slots count a keyed tap once", () => {
  const log = [
    { t: 200, id: "302A", d: -1, src: "tap", w: "Jeio" },
    { t: 250, id: "302C", d: -2, src: "tap", w: "Jeio" }
  ];
  const idx = CM.indexLog(log);
  assert.equal(CM.used(idx, 100, "Jeio", ["302A", "302B", "302C"]), 3);
});

test("a by-the-glass bottle grab changes the slot count only", () => {
  const log = [{ t: 200, id: "302A", d: -1, src: "tap", w: "Jeio", loc: 1 }];
  const idx = CM.indexLog(log);
  assert.equal(CM.used(idx, 100, "Jeio", ["302A"]), 0);
  assert.equal(CM.onHand(10, 0), 10);
  assert.equal(CM.here(idx, "302A", 6, 100), 5);
});

test("a Toast glass comes off the building count and not the slot", () => {
  const log = [{ t: 200, id: "302A", d: -0.2, src: "toast", oz: 5, w: "Jeio" }];
  const idx = CM.indexLog(log);
  assert.equal(CM.used(idx, 100, "Jeio", ["302A"]), 0.2);
  assert.equal(CM.onHand(10, 0.2), 9.8);
  assert.equal(CM.here(idx, "302A", 6, 100), 6);
});

test("a Toast bottle comes off both, and an old Toast line with no w stays on its slot", () => {
  const keyed = [{ t: 200, id: "118B", d: -1, src: "toast", w: "Caymus" }];
  const idx = CM.indexLog(keyed);
  assert.equal(CM.used(idx, 100, "Caymus", ["119A"]), 1);
  assert.equal(CM.here(idx, "118B", 4, 100), 3);
  const old = CM.indexLog([{ t: 200, id: "118B", d: -1, src: "toast" }]);
  assert.equal(CM.used(old, 100, "Caymus", ["119A"]), 0);
  assert.equal(CM.used(old, 100, "Caymus", ["118B"]), 1);
});

test("taps at or before the count time do not count, and the house count never goes below 0", () => {
  const log = [{ t: 100, id: "118B", d: -1, src: "tap", w: "Caymus" }, { t: 150, id: "118B", d: -3, src: "tap", w: "Caymus" }];
  const idx = CM.indexLog(log);
  assert.equal(CM.used(idx, 100, "Caymus", ["118B"]), 3);
  assert.equal(CM.onHand(1, 3), 0);
  assert.equal(CM.here(idx, "118B", 1, 100), 0);
});

test("wineKey prefers the Bevager id, then the normalized name", () => {
  assert.equal(CM.wineKey({ w: "Caymus Cabernet", n: "Caymus" }, "118B"), "Caymus Cabernet");
  assert.equal(CM.wineKey({ n: "Château d'Yquem" }, "120A"), "n:chateaudyquem");
  assert.equal(CM.wineKey({ n: "" }, "120A"), "slot:120A");
});

test("applySync keeps a newer app count, shares one total, and does not clear an order", () => {
  const S = {
    syncT: 0,
    slots: {
      "118B": { n: "Caymus", w: "Caymus", c: 9, ct: 500, o: { s: "ord", q: 6, n: "SGWS" } },
      "118C": { n: "Caymus", w: "Caymus", c: 9, ct: 50 },
      "119A": { n: "Renamed", w: "Other", c: 2, ct: 50 }
    }
  };
  S.slots["119A"].w = "MovedWine";
  const y = { t: 200, src: "Bevager audit", audit: "12/01", items: {
    "118B": { c: 4, w: "Caymus" },
    "118C": { c: 4, w: "Caymus" },
    "119A": { c: 7 }
  } };
  assert.equal(CM.applySync(S, y, true, { origW: (id) => id === "119A" ? "Heitz" : "", defaultName: (id) => id === "119A" ? "Heitz" : "", cnorm: CM.cnorm }), true);
  assert.equal(S.slots["118C"].c, 4);
  assert.equal(S.slots["118C"].ct, 200);
  assert.equal(S.slots["118B"].c, 9, "a count entered after the audit stays");
  assert.deepEqual(S.slots["118B"].o, { s: "ord", q: 6, n: "SGWS" });
  assert.equal(S.slots["119A"].c, 2, "a slot now holding a different wine does not take the old audit count");
  assert.equal(CM.applySync(S, y, true, {}), false);
});

test("Received clears On order only when the whole order is in", () => {
  const order = { s: "ord", q: 6, n: "12/01 SGWS #926" };
  const part = CM.receiveUpdate(order, 2);
  assert.equal(part.clear, false);
  assert.equal(part.order.q, 4);
  assert.equal(part.order.n, order.n);
  assert.equal(order.q, 6, "the stored order is not mutated");
  const all = CM.receiveUpdate(order, 6);
  assert.equal(all.clear, true);
  assert.equal(all.order, null);
  assert.equal(CM.receiveUpdate(order, 8).clear, true);
  assert.equal(CM.receiveUpdate({ s: "plan", q: 6 }, 6).accepted, false);
  assert.equal(CM.receiveUpdate({ s: "hold", q: 6 }, 6).accepted, false);
  assert.equal(CM.receiveUpdate({ s: "ord", q: 0 }, 1).clear, true);
});

test("search: caymas finds Caymus, short tokens stay exact, and a name match ranks first", () => {
  const hay = {
    "118B": "118b caymus cabernet sauvignon napa",
    "102A": "102a 2005 sociando mallet cabernet merlot",
    "210B": "210b mayacamas cabernet 2003"
  };
  assert.deepEqual(CM.matchIds(hay, "caymus"), ["118B"]);
  assert.deepEqual(CM.matchIds(hay, "caymas"), ["118B"]);
  assert.deepEqual(CM.matchIds(hay, "cab"), ["118B", "102A", "210B"]);
  assert.equal(CM.matchIds(hay, "zzzzz").length, 0);
  assert.equal(CM.hitRank("Caymus Cabernet", "cab"), 0);
  assert.equal(CM.hitRank("2005 Sociando Mallet", "cab"), 2);
  assert.equal(CM.hitRank("Caymus Cabernet", "caymus"), 0);
});

test("a tap stored as w: n:<normalized name> comes off the house count when used() agrees with wineKey()", () => {
  const slot = { id: "228A", n: "Felseneck Riesling", c: 4, ct: 100 };
  const w = CM.wineKey(slot, slot.id);
  assert.equal(w, "n:felseneckriesling");
  const idx = CM.indexLog([{ t: 200, id: "228A", d: -1, src: "tap", w }]);
  // Old caller passed slot.w, which is missing, so the tap was not counted.
  assert.equal(CM.used(idx, 100, slot.w || "", [slot.id]), 0);
  assert.equal(CM.onHand(slot.c, CM.used(idx, 100, slot.w || "", [slot.id])), 4);
  // Passing wineKey() subtracts the bottle.
  const used = CM.used(idx, 100, w, [slot.id]);
  assert.equal(used, 1);
  assert.equal(CM.onHand(slot.c, used), 3);
});

// Bevager sales sync: one line per wine for a run of business days.
const DAY_MS = 864e5;
function dep(o) { return Object.assign({ src: "bev", note: "sync 2026-12-02 2026-12-07", from: CM.bizStart("2026-12-02"), to: CM.bizEnd("2026-12-07") }, o); }

test("a Bevager sync line takes off what sold and adds what was received", () => {
  const log = [dep({ t: Date.parse("2026-12-08T21:00:00Z"), id: "212A", w: "Opus One", d: 3 - 1, q: 1, left: 3 })];
  const r = hand(log, { id: "212A", c: 0, ct: CM.bizStart("2026-12-02"), w: "Opus One" });
  assert.equal(r.on, 2);
});

test("taps on days Bevager covers stop counting for that wine, but still leave the slot", () => {
  const t0 = CM.bizStart("2026-12-02");
  const log = [
    { t: t0 + 3 * 3600e3, id: "118B", w: "Caymus", d: -1, src: "tap" },          // 12/02, covered
    { t: CM.bizStart("2026-12-05") + 3600e3, id: "118B", w: "Caymus", d: -1, src: "tap" }, // 12/05, covered
    { t: CM.bizStart("2026-12-08") + 3600e3, id: "118B", w: "Caymus", d: -1, src: "tap" }, // 12/08, after the sync
    dep({ t: Date.parse("2026-12-08T21:00:00Z"), id: "118B", w: "Caymus", d: -3, q: 3, left: 0 })
  ];
  const r = hand(log, { id: "118B", c: 10, ct: t0, w: "Caymus", h: 6, t: t0 });
  assert.equal(r.on, 10 - 3 - 1);   // Bevager's 3, plus today's tap
  assert.equal(r.here, 6 - 3);      // every tap still left the slot
});

test("a sync line with nothing sold does not cancel taps", () => {
  const t0 = CM.bizStart("2026-12-02");
  const log = [
    { t: t0 + 3600e3, id: "331A", w: "Browne", d: -1, src: "tap" },
    dep({ t: Date.parse("2026-12-08T21:00:00Z"), id: "331A", w: "Browne", d: 6, q: 0, left: 6 })
  ];
  const r = hand(log, { id: "331A", c: 0, ct: t0, w: "Browne" });
  assert.equal(r.on, 5);
});

test("glasses sold come off as part bottles; a tap with no wine key is covered by slot", () => {
  const t0 = CM.bizStart("2026-12-02");
  const log = [
    { t: t0 + 3600e3, id: "300B", d: -1, src: "tap" },
    dep({ t: Date.parse("2026-12-08T21:00:00Z"), id: "300B", ids: ["300B", "202A"], w: "Sea Smoke Ten Pinot Noir", d: -0.394, q: 0.394, left: 0 })
  ];
  const r = hand(log, { id: "300B", c: 3.05, ct: t0, w: "Sea Smoke Ten Pinot Noir" }, ["300B", "202A"]);
  assert.equal(r.on, 2.66);
});

test("an audit after the sync wipes the sync out of the count", () => {
  const log = [dep({ t: Date.parse("2026-12-08T21:00:00Z"), id: "212A", w: "Opus One", d: -2, q: 2, left: 0 })];
  const r = hand(log, { id: "212A", c: 5, ct: Date.parse("2026-12-09T12:00:00Z"), w: "Opus One" });
  assert.equal(r.on, 5);
});

test("business days turn over at 5 AM Arizona", () => {
  assert.equal(CM.bizDay(Date.parse("2026-12-08T11:59:00Z")), "2026-12-07");
  assert.equal(CM.bizDay(Date.parse("2026-12-08T12:00:00Z")), "2026-12-08");
});

const old = h => ({ h, fresh: false }), now = h => ({ h, fresh: true });

test("received: the whole order goes in the slot and the building count", () => {
  assert.deepEqual(CM.receiveInto(6, 0, [old(0)]), { house: 6, slots: [6] });
  assert.deepEqual(CM.receiveInto(3, 2, [now(2)]), { house: 5, slots: [5] });
});

test("received: a wine in several slots is split evenly between them", () => {
  assert.deepEqual(CM.receiveInto(36, 0, [old(0), old(0), old(0)]), { house: 36, slots: [12, 12, 12] });
  assert.deepEqual(CM.receiveInto(7, 0, [old(0), old(0)]), { house: 7, slots: [4, 3] });
});

test("received: an old slot count higher than the building count is not trusted", () => {
  assert.deepEqual(CM.receiveInto(36, 0, [old(20), old(20), old(19)]), { house: 36, slots: [12, 12, 12] });
  assert.deepEqual(CM.receiveInto(24, 0.26, [old(9), old(9), old(9)]), { house: 24.26, slots: [8, 8, 8] });
});

test("received: bottles kept outside the slot stay outside it", () => {
  assert.deepEqual(CM.receiveInto(6, 5, [now(3)]), { house: 11, slots: [9] });
});

test("received: a slot counted since the order already has the delivery in it", () => {
  assert.deepEqual(CM.receiveInto(12, 0, [now(12)]), { house: 12, slots: null });
  assert.deepEqual(CM.receiveInto(3, 0, [now(6)]), { house: 6, slots: null });
});

test("received: the second half of an order adds to the first", () => {
  assert.deepEqual(CM.receiveInto(12, 12, [now(12)]), { house: 24, slots: [24] });
});

test("received: slots and buildings never counted start from zero", () => {
  assert.deepEqual(CM.receiveInto(6, null, [old(null)]), { house: 6, slots: [6] });
});

test("counted in: more bottles in the slots than in the building means they arrived", () => {
  assert.equal(CM.arrived(6, 0, []), 6);
  assert.equal(CM.arrived(9, 0, []), 9);
  assert.equal(CM.arrived(6, 1, []), 5);
});

test("counted in: moving bottles from the back into the slot is not an arrival", () => {
  assert.equal(CM.arrived(6, 11, []), 0);
  assert.equal(CM.arrived(9, 8.6, []), 0);
});

test("counted in: the wine's other slots count once, and old counts there don't fake an arrival", () => {
  assert.equal(CM.arrived(12, 0, [old(20), old(19)]), 12);
  assert.equal(CM.arrived(12, 12, [now(12), old(19)]), 12);
  assert.equal(CM.arrived(12, 24, [now(12), now(12)]), 12);
});

test("the weekly audit is stamped the morning after its date, so later deliveries survive it", () => {
  const { execFileSync } = require("node:child_process"), path = require("node:path");
  const stamp = (t, audit) => +execFileSync("python3", ["-c", "import sys;sys.path.insert(0,sys.argv[1]);import audit_counts as a;print(a.stamp(int(sys.argv[2]),sys.argv[3]))", path.join(__dirname, "..", "tools"), String(t), audit], { encoding: "utf8" });
  const az = s => Date.parse(s + "-07:00");
  assert.equal(stamp(az("2026-12-30T16:28:27"), "12/29"), az("2026-12-30T05:00:00")); // emailed the next afternoon
  assert.equal(stamp(az("2026-12-30T01:10:00"), "12/29"), az("2026-12-30T01:10:00")); // emailed that same night
  assert.equal(stamp(az("2027-01-01T15:00:00"), "12/31"), az("2027-01-01T05:00:00")); // across New Year
  assert.equal(stamp(az("2026-12-30T16:28:27"), ""), az("2026-12-30T16:28:27"));      // no date on the report
});

// A day still in progress: the evening pull brings in tonight's sales so far, and each later pull (then the
// morning's final numbers) updates the same line, so a bottle is never counted twice.
const D1 = CM.bizStart("2027-01-01"), END1 = CM.bizEnd("2027-01-01"), NINE = Date.parse("2027-01-02T04:00:00Z"), ELEVEN = NINE + 2 * 3600e3;
const line = (w, f, t) => Object.assign({ src: "bev", note: "sync 2027-01-01 2027-01-01", id: "118B", w, t }, f);

test("sync: a wine with no line yet gets one, up to the time of the pull", () => {
  assert.deepEqual(CM.syncLine(null, 2, 0, D1, NINE), { q: 2, left: 0, d: -2, from: D1, to: NINE, more: 0, changed: true });
  assert.equal(CM.syncLine(null, 0, 0, D1, NINE), null);
});

test("sync: a later pull replaces the line's numbers instead of adding to them", () => {
  const first = line("Caymus", CM.syncLine(null, 2, 0, D1, NINE), NINE);
  const upd = CM.syncLine(first, 3, 0, D1, END1);
  assert.deepEqual(upd, { q: 3, left: 0, d: -3, from: D1, to: END1, more: 0, changed: true });
  const r = hand([Object.assign({}, first, upd)], { id: "118B", c: 10, ct: D1, w: "Caymus" });
  assert.equal(r.on, 7);
});

test("sync: same numbers twice change nothing; rounding is not a change", () => {
  const done = line("Jeio", { q: 6.11, left: 0, d: -6.11, from: D1, to: END1 }, ELEVEN);
  assert.equal(CM.syncLine(done, 6.11, 0, D1, END1), null);
  assert.equal(CM.syncLine(done, 6.112, 0, D1, END1), null);
});

test("sync: older numbers never undo newer ones", () => {
  const done = line("Jeio", { q: 6, left: 0, d: -6, from: D1, to: END1 }, ELEVEN);
  assert.equal(CM.syncLine(done, 2, 0, D1, NINE), null);
});

test("sync: a tap after the pull counts until the next pull covers it", () => {
  const first = line("Caymus", CM.syncLine(null, 1, 0, D1, NINE), NINE);
  const before = { t: NINE - 600e3, id: "118B", w: "Caymus", d: -1, src: "tap" }, after = { t: NINE + 600e3, id: "118B", w: "Caymus", d: -1, src: "tap" };
  const slot = { id: "118B", c: 10, ct: D1, w: "Caymus" };
  assert.equal(hand([first, before, after], slot).on, 8);          // Bevager's 1, plus the tap it can't know about yet
  const same = CM.syncLine(first, 1, 0, D1, END1);                 // nothing more sold, but the whole day is covered now
  assert.equal(same.changed, false);
  assert.equal(same.to, END1);
  assert.equal(hand([Object.assign({}, first, same), before, after], slot).on, 9);
});

test("sync: a sale voided after the pull goes back in the count, and only new bottles count as received", () => {
  const first = line("Caymus", CM.syncLine(null, 2, 6, D1, NINE), NINE);
  const upd = CM.syncLine(first, 1, 12, D1, END1);
  assert.equal(upd.q, 1);
  assert.equal(upd.d, 11);
  assert.equal(upd.more, 6);
  const gone = CM.syncLine(first, 0, 6, D1, END1);
  assert.equal(gone.q, 0);
  assert.equal(gone.d, 6);
});
