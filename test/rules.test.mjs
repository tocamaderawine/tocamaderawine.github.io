import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import firebase from "firebase/compat/app";
import "firebase/compat/database";

const TS = firebase.database.ServerValue.TIMESTAMP;
const RULES = readFileSync(new URL("../firebase-rules.json", import.meta.url), "utf8");

let env;
test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-toca-tower",
    database: { rules: RULES }
  });
});
test.after(async () => { if (env) await env.cleanup(); });

async function seed() {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.database();
    await db.ref("tower/state/slots/118B").set({ n: "Caymus", w: "Caymus Cabernet", p: 1, c: 4 });
    await db.ref("tower/state/slots/302A").set({ n: "Jeio", w: "Jeio", p: 1, c: 10 });
    await db.ref("pulls/sel-1").set({ t: 1, slots: ["118B"], name: "Caymus", order: "o1" });
    await db.ref("owner").set("owner-uid");
    await db.ref("editors/editor-uid").set({ email: "ed@toca.test", t: 1 });
  });
}

function anon(uid) {
  return env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } });
}
function user(uid, provider) {
  return env.authenticatedContext(uid, { firebase: { sign_in_provider: provider || "password" } });
}
const tap = (uid, extra) => Object.assign({
  t: TS, id: "118B", d: -1, src: "tap", dv: "abcd1234", n: "Caymus", w: "Caymus Cabernet", uid
}, extra || {});

test("signed-out reads: the tower is public, push and editors are not", async () => {
  await seed();
  const db = env.unauthenticatedContext().database();
  await assertFails(db.ref("push").get());
  await assertFails(db.ref("editors").get());
  await assertFails(db.ref("tower/rate").get());
  await assertSucceeds(db.ref("owner").get());
  await assertSucceeds(db.ref("tower/state/slots/118B").get());
  await assertSucceeds(db.ref("tower/log").get());
  const owner = user("owner-uid");
  await assertSucceeds(owner.database().ref("editors").get());
  await assertFails(user("editor-uid").database().ref("editors").get());
  await assertSucceeds(user("editor-uid").database().ref("editors/editor-uid").get());
});

test("a signed-out phone can set a whole-number slot count and cannot delete, backdate, or add fields", async () => {
  await seed();
  const db = env.unauthenticatedContext().database();
  await assertSucceeds(db.ref("shelf/118B").set({ h: 5, t: TS, d: "abcd1234", f: 6 }));
  await assertSucceeds(db.ref("shelf/118B").remove());
  await assertFails(db.ref("shelf/118B").set({ h: 100, t: TS, d: "abcd1234" }));
  await assertFails(db.ref("shelf/118B").set({ h: 1.5, t: TS, d: "abcd1234" }));
  await assertFails(db.ref("shelf/118B").set({ h: -1, t: TS, d: "abcd1234" }));
  await assertFails(db.ref("shelf/118B").set({ h: 4, t: 1, d: "abcd1234" }));
  await assertFails(db.ref("shelf/118B").set({ h: 4, t: TS, d: "abcd1234", junk: "x" }));
  await assertFails(db.ref("shelf/999Z").set({ h: 1, t: TS, d: "abcd1234" }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.database().ref("shelf/118B").set({ h: 3, t: 1000, d: "abcd1234" });
  });
  await assertFails(db.ref("shelf/118B").remove());
  await assertSucceeds(db.ref("shelf/118B").update({ f: 8 }));
  await assertFails(db.ref("shelf/118B").update({ h: 1, t: 1000 }));
});

test("a recount can point at the previous count, and only that previous count", async () => {
  await seed();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.database().ref("shelf/118B").set({ h: 5, t: 5000, d: "abcd1234" });
  });
  const db = env.unauthenticatedContext().database();
  await assertSucceeds(db.ref("shelf/118B").set({ h: 2, t: TS, d: "abcd1234", pt: 5000, ph: 5 }));
  await assertFails(db.ref("shelf/302A").set({ h: 2, t: TS, d: "abcd1234", pt: 1, ph: 0 }));
  const saved = (await db.ref("shelf/118B").get()).val();
  assert.equal(saved.pt, 5000);
  assert.ok(saved.t > Date.now() - 60000);
  await assertSucceeds(db.ref("shelf/118B").set({ h: 5, t: 5000, d: "abcd1234" }));
  await assertFails(db.ref("shelf/118B").set({ h: 5, t: 1, d: "abcd1234" }));
});

test("Got it is a server timestamp on a real pull, and Undo lasts ten minutes", async () => {
  await seed();
  const db = env.unauthenticatedContext().database();
  await assertSucceeds(db.ref("pulls/sel-1/got").set(TS));
  await assertSucceeds(db.ref("pulls/sel-1/got").remove());
  await assertFails(db.ref("pulls/missing/got").set(TS));
  await assertFails(db.ref("pulls/sel-1/got").set(1));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.database().ref("pulls/sel-1/got").set(1000);
  });
  await assertFails(db.ref("pulls/sel-1/got").remove());
});

test("an anonymous phone can log one tap of up to 3 bottles, then has to wait", async () => {
  await seed();
  const uid = "anon-phone-1";
  const db = anon(uid).database();
  const key = "1700000000000-abc123";
  await assertSucceeds(db.ref().update({
    ["tower/log/" + key]: tap(uid),
    ["tower/rate/" + uid]: { t: TS, k: key }
  }));
  await assertSucceeds(db.ref("tower/log/" + key).remove());
  const again = "1700000000001-abc124";
  await assertFails(db.ref().update({
    ["tower/log/" + again]: tap(uid, { d: -2 }),
    ["tower/rate/" + uid]: { t: TS, k: again }
  }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.database().ref("tower/rate/" + uid).set({ t: 1, k: "1700000000000-zzzzzz" });
  });
  const later = "1700000000002-abc125";
  await assertSucceeds(db.ref().update({
    ["tower/log/" + later]: tap(uid, { d: -3, loc: 1 }),
    ["tower/rate/" + uid]: { t: TS, k: later }
  }));
});

test("one update cannot carry two taps, and a tap cannot be oversized or backdated", async () => {
  await seed();
  const uid = "anon-phone-2";
  const db = anon(uid).database();
  const a = "1700000000100-aaaaaa", b = "1700000000100-bbbbbb";
  await assertFails(db.ref().update({
    ["tower/log/" + a]: tap(uid),
    ["tower/log/" + b]: tap(uid, { id: "302A", w: "Jeio", n: "Jeio" }),
    ["tower/rate/" + uid]: { t: TS, k: a }
  }));
  await assertFails(db.ref().update({
    ["tower/log/" + a]: tap(uid, { d: -5 }),
    ["tower/rate/" + uid]: { t: TS, k: a }
  }));
  await assertFails(db.ref().update({
    ["tower/log/" + a]: tap(uid, { junk: "nope" }),
    ["tower/rate/" + uid]: { t: TS, k: a }
  }));
  await assertFails(db.ref().update({
    ["tower/log/" + a]: Object.assign(tap(uid), { t: 1 }),
    ["tower/rate/" + uid]: { t: TS, k: a }
  }));
  await assertFails(db.ref().update({
    ["tower/log/not-a-key"]: tap(uid),
    ["tower/rate/" + uid]: { t: TS, k: "not-a-key" }
  }));
  await assertFails(db.ref("tower/log/" + a).set(tap(uid)));
  const guest = env.unauthenticatedContext().database();
  await assertFails(guest.ref().update({
    ["tower/log/" + a]: tap("nope"),
    ["tower/rate/nope"]: { t: TS, k: a }
  }));
});

test("anonymous users cannot file an edit request or claim the tower", async () => {
  await seed();
  await assertFails(anon("stranger").database().ref("requests/stranger").set({ email: "x@y.z", t: 1 }));
  await env.withSecurityRulesDisabled(async (ctx) => { await ctx.database().ref("owner").remove(); });
  await assertFails(anon("stranger").database().ref("owner").set("stranger"));
  await assertSucceeds(user("manager-1").database().ref("requests/manager-1").set({ email: "m@toca.test", t: 1 }));
  await assertSucceeds(user("manager-1").database().ref("owner").set("manager-1"));
});

test("a manager can write an audit line and cannot add an unknown field", async () => {
  await seed();
  const db = user("editor-uid").database();
  await assertSucceeds(db.ref("tower/log/1796243276139-b10liz7").set({
    t: 1796243276139, id: "202A", n: "Sea Smoke", d: -3.75, src: "bev", from: 10, to: 6.25, au: "12/01", pc: 10, pct: 100
  }));
  await assertSucceeds(db.ref("tower/log/1796243276140-mgr001").set({ t: 1796243276140, id: "118B", n: "Caymus", d: 1 }));
  await assertFails(db.ref("tower/log/1796243276141-mgr002").set({ t: 1796243276141, id: "118B", n: "Caymus", d: 1, junk: "x" }));
  await assertFails(anon("anon-phone-3").database().ref("tower/state/slots/118B/c").set(0));
  await assertFails(env.unauthenticatedContext().database().ref("push/subs").set({ x: 1 }));
});

test("a phone cannot delete somebody else's tap", async () => {
  await seed();
  const ownerOfTap = "anon-owner";
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.database().ref("tower/log/1700000000200-owner1").set({
      t: Date.now(), id: "118B", d: -1, src: "tap", dv: "abcd1234", n: "Caymus", w: "Caymus Cabernet", uid: ownerOfTap
    });
  });
  await assertFails(anon("someone-else").database().ref("tower/log/1700000000200-owner1").remove());
  await assertSucceeds(anon(ownerOfTap).database().ref("tower/log/1700000000200-owner1").remove());
});
