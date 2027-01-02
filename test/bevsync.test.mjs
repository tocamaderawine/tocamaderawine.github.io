import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
function setup() { // a throwaway copy, so a test never touches the real bevsync.json
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bevsync-"));
  fs.mkdirSync(path.join(dir, "tools"));
  fs.copyFileSync(path.join(repo, "tools/bevsync.mjs"), path.join(dir, "tools/bevsync.mjs"));
  fs.writeFileSync(path.join(dir, "bevager-map.json"), JSON.stringify({ slots: { "118B": ["Caymus Cabernet Sauvignon"], "328A": ["J.Lassalle Brut Rose 1er Cru"], "212A": ["Opus One"] } }));
  const run = per => { const f = path.join(dir, "p.json"); fs.writeFileSync(f, JSON.stringify(per)); execFileSync("node", [path.join(dir, "tools/bevsync.mjs"), f], { stdio: "pipe" }); return JSON.parse(fs.readFileSync(path.join(dir, "bevsync.json"), "utf8")); };
  return run;
}
const row = (name, sold, rcv) => ({ name: "Wine - " + name + " 750ml", sold, rcv: rcv || 0 });

test("a day in progress sits in `today`, so the morning job still picks that day up", () => {
  const run = setup();
  run({ from: "2026-12-31", to: "2026-12-31", rows: [row("Opus One", 1)] });
  const o = run({ from: "2027-01-01", to: "2027-01-01", asof: "2027-01-01T21:40:00-07:00", rows: [row("Caymus Cabernet Sauvignon", 2)] });
  assert.equal(o.entries.at(-1).to, "2026-12-31");
  assert.equal(o.today.to, "2027-01-01");
  assert.equal(o.today.asof, Date.parse("2027-01-02T04:40:00Z"));
  assert.equal(o.today.items["118B"].s, 2);
  const done = run({ from: "2027-01-01", to: "2027-01-01", rows: [row("Caymus Cabernet Sauvignon", 3)] });
  assert.equal(done.today, undefined);
  assert.equal(done.entries.at(-1).items["118B"].s, 3);
});

test("re-pulling a finished day's sales keeps the bottles received that day", () => {
  const run = setup();
  run({ from: "2026-12-31", to: "2026-12-31", rows: [row("Opus One", 1, 6), row("Caymus Cabernet Sauvignon", 0, 3)] });
  const o = run({ from: "2026-12-31", to: "2026-12-31", salesOnly: true, rows: [row("Opus One", 2), row("J.Lassalle Brut Rose 1er Cru", 1)] });
  const it = o.entries.at(-1).items;
  assert.deepEqual([it["212A"].s, it["212A"].r], [2, 6]);
  assert.deepEqual([it["118B"].s, it["118B"].r], [0, 3]);
  assert.equal(it["328A"].s, 1);
});

test("a day in progress needs a time inside that day", () => {
  const run = setup();
  assert.throws(() => run({ from: "2027-01-01", to: "2027-01-01", asof: "2027-01-03T12:00:00-07:00", rows: [] }));
  assert.throws(() => run({ from: "2027-01-01", to: "2027-01-01", asof: "soon", rows: [] }));
});
