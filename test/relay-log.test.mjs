import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { logEntry, slotWineKey } from "../relay/src/index.js";

const require = createRequire(import.meta.url);
const CM = require("../count-math.js");

test("a Toast log line carries the same wine key the site would store", () => {
  const slot = { n: "Caymus", w: "Caymus Cabernet Sauvignon" };
  assert.equal(slotWineKey(slot), CM.wineKey(slot, "118B"));
  const named = { n: "Château d'Yquem" };
  assert.equal(slotWineKey(named), CM.wineKey(named, "120A"));
  assert.equal(slotWineKey(null), "");
  const line = logEntry({ slots: ["118B"], name: "Caymus", qty: 1, t: 1700000000000, check: "12", table: "4" }, 1, slotWineKey(slot));
  assert.equal(line.w, "Caymus Cabernet Sauvignon");
  assert.equal(line.id, "118B");
  assert.equal(line.d, -1);
  assert.equal(line.src, "toast");
  assert.equal(line.chk, "12");
  const glass = logEntry({ slots: ["302A"], name: "Jeio", qty: 1, pour: 5, t: 1700000000000 }, 0.2, "Jeio");
  assert.equal(glass.oz, 5);
  assert.equal(glass.d, -0.2);
  assert.equal(glass.w, "Jeio");
  const legacy = logEntry({ slots: ["118B"], name: "Caymus", qty: 1, t: 1 }, 1, "");
  assert.equal("w" in legacy, false);
});
