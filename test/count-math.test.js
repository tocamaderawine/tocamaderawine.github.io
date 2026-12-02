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
