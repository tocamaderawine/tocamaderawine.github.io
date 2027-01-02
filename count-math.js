// Count math for the wine tower. Loaded by index.html and by the Node tests.
// A log entry may carry w, the wine it was taken from. Entries written before that
// (no w) stay on the slot they were logged against.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CountMath = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function nrm(t) {
    return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }
  function cnorm(t) { return nrm(t).replace(/[^a-z0-9]/g, ""); }

  // The key a new tap or Toast line should store. Bevager id when the slot has one,
  // otherwise the normalized name, so a later move can still find these bottles.
  function wineKey(slot, id) {
    if (slot && typeof slot.w === "string" && slot.w) return slot.w.slice(0, 180);
    var n = cnorm(slot && slot.n);
    if (n) return ("n:" + n).slice(0, 180);
    return id ? "slot:" + id : "";
  }

  function tapAmount(e) {
    var a = Math.round(-(+e.d));
    return a >= 1 ? a : 1;
  }

  // A Bevager sales sync line: src "bev" with a note that starts "sync ". d is received minus
  // sold over the business days from..to (ms), q is bottles sold (glasses as part bottles),
  // left is bottles received. Other "bev" lines are audit drops, which change the count itself.
  function isDep(e) { return !!e && e.src === "bev" && typeof e.note === "string" && e.note.slice(0, 5) === "sync "; }

  // What a sync has to write for one wine and one run of days, so its log line matches Bevager.
  // prev is the line already there, or null. to is when the numbers stop: the end of the day, or the time of the
  // pull while the day is still going. Each pull replaces the line's numbers, so nothing is counted twice.
  // null = nothing to write. more = bottles received since the last pull. changed is false when only `to` moved on.
  function syncLine(prev, sold, rcv, from, to) {
    var r3 = function (v) { return Math.round(v * 1000) / 1000; };
    sold = r3(Math.max(0, +sold || 0)); rcv = r3(Math.max(0, +rcv || 0));
    if (!prev) return sold || rcv ? { q: sold, left: rcv, d: r3(rcv - sold) || 0, from: from, to: to, more: rcv, changed: true } : null;
    if (+prev.to > to) return null; // the line already has later numbers than these
    var q = +prev.q || 0, left = +prev.left || 0;
    var changed = Math.abs(sold - q) >= 0.02 || Math.abs(rcv - left) >= 0.02; // less than that is rounding
    if (!changed && +prev.to === to) return null;
    if (!changed) { sold = q; rcv = left; }
    return { q: sold, left: rcv, d: r3(rcv - sold) || 0, from: from, to: to, more: Math.max(0, r3(rcv - left)), changed: changed };
  }

  // One counted movement. house:false is a by-the-glass bottle grab: it leaves the
  // slot but stays in the building, because the glasses already come off the house count.
  function toRec(e) {
    if (!e || !e.id) return null;
    if (e.src === "tap") return { t: +e.t || 0, a: tapAmount(e), whole: true, house: !e.loc, w: e.w || "" };
    if (e.src === "toast" && e.d < 0) return { t: +e.t || 0, a: -e.d, whole: !e.oz, house: true, w: e.w || "" };
    if (isDep(e)) return { t: +e.t || 0, a: -(+e.d || 0), whole: false, house: true, w: e.w || "", dep: true };
    return null;
  }

  // Bevager's sales are the record for the days they cover. A tap or Toast line made in those
  // days, for a wine Bevager shows sold, stops coming off the house count (it still comes off
  // the slot), so the same bottle never counts twice.
  function covered(cov, rec, id) {
    var list = rec.w ? cov.w[rec.w] : cov.slot[id];
    if (!list) return false;
    for (var i = 0; i < list.length; i++) if (rec.t >= list[i][0] && rec.t < list[i][1]) return true;
    return false;
  }

  function indexLog(log) {
    var bySlot = {}, byWine = {}, cov = { w: {}, slot: {} }, i, e;
    for (i = 0; i < (log || []).length; i++) {
      e = log[i];
      if (!isDep(e) || !(+e.q > 0) || !(+e.from < +e.to)) continue;
      var span = [+e.from, +e.to];
      if (e.w) (cov.w[e.w] = cov.w[e.w] || []).push(span);
      var ids = [e.id].concat(Array.isArray(e.ids) ? e.ids : []);
      for (var j = 0; j < ids.length; j++) (cov.slot[ids[j]] = cov.slot[ids[j]] || []).push(span);
    }
    for (i = 0; i < (log || []).length; i++) {
      e = log[i];
      var rec = toRec(e);
      if (!rec) continue;
      if (!rec.dep && rec.house && covered(cov, rec, e.id)) { rec.house = false; rec.cov = true; }
      (bySlot[e.id] = bySlot[e.id] || []).push(rec);
      if (rec.w) (byWine[rec.w] = byWine[rec.w] || []).push(rec);
    }
    return { bySlot: bySlot, byWine: byWine };
  }

  // Business day of a time in Arizona (UTC-7, no daylight saving), turning over at 5 AM.
  function bizDay(t) { return new Date(t - 12 * 3600e3).toISOString().slice(0, 10); }
  function bizStart(day) { return Date.parse(day + "T12:00:00Z"); }
  function bizEnd(day) { return bizStart(day) + 864e5; }

  function tapsSince(list, t, wholeOnly) {
    if (!list) return 0;
    var n = 0;
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (!(x.t > t)) continue;
      if (wholeOnly && !x.whole) continue;
      n += x.a;
    }
    return Math.round(n * 1000) / 1000;
  }

  // Bottles to take off the house count since t.
  // wine: this wine's key. slotIds: slots that hold it right now.
  // A line with w counts for that wine wherever the wine sits now.
  // A line with no w counts only while one of those slots is still its slot.
  function used(idx, t, wine, slotIds) {
    var n = 0, list, i, x;
    if (wine && idx.byWine[wine]) {
      list = idx.byWine[wine];
      for (i = 0; i < list.length; i++) {
        x = list[i];
        if (x.t > t && x.house !== false) n += x.a;
      }
    }
    for (var s = 0; s < (slotIds || []).length; s++) {
      list = idx.bySlot[slotIds[s]] || [];
      for (i = 0; i < list.length; i++) {
        x = list[i];
        if (x.w) continue;
        if (!(x.t > t) || x.house === false) continue;
        n += x.a;
      }
    }
    return Math.round(n * 1000) / 1000;
  }

  function onHand(c, usedN) {
    if (c == null) return null;
    return Math.max(0, Math.round((c - usedN) * 100) / 100);
  }

  // Bottles physically in the slot: the count somebody entered, minus whole bottles
  // logged on this slot after that. Glasses (toast oz) are not in the slot count.
  function here(idx, id, h, t) {
    if (h == null) return null;
    var n = 0, list = idx.bySlot[id] || [];
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (x.t > (t || 0) && x.whole) n += x.a;
    }
    return Math.max(0, Math.floor(h - n + 1e-9));
  }

  // Weekly audit. Counts land on the wine, not the slot. A slot counted in the app
  // after the audit (ct > audit t) keeps its count when countsOnly is set.
  // Does not change order status: a delivery is an explicit Received.
  function applySync(S, y, countsOnly, ctx) {
    ctx = ctx || {};
    var origW = ctx.origW || function () { return ""; };
    var defaultName = ctx.defaultName || function () { return ""; };
    var norm = ctx.cnorm || cnorm;
    if (!y || !y.items || !(y.t > (S.syncT || 0))) return false;
    var id, s, it;
    for (id in y.items) {
      s = S.slots[id]; it = y.items[id];
      if (!s || !it) continue;
      if (it.n != null) s.n = it.n;
      if ("p" in it && !countsOnly) s.p = it.p;
      if ("w" in it) { if (it.w) s.w = it.w; else delete s.w; }
      if ("vt" in it) { if (it.vt) s.vt = it.vt; else delete s.vt; }
    }
    var keyOf = function (slotId, item) { return item.k || item.w || origW(slotId); }, K = {};
    for (id in y.items) {
      it = y.items[id];
      if (!it || !("c" in it)) continue;
      var k = keyOf(id, it);
      if (k && !(k in K)) K[k] = it.c;
    }
    var setC = function (slot, c) {
      if (countsOnly && slot.ct > y.t) return;
      slot.c = (c == null ? null : c);
      slot.ct = y.t;
    };
    for (id in S.slots) {
      s = S.slots[id]; it = y.items[id];
      if (s.w && (s.w in K)) setC(s, K[s.w]);
      else if (it && ("c" in it)) {
        var kk = keyOf(id, it);
        if (!kk || kk === s.w || (!s.w && norm(s.n) === norm(defaultName(id)))) setC(s, it.c);
      }
    }
    if (y.clearLogBefore) S.log = (S.log || []).filter(function (e) { return e.t >= y.clearLogBefore; });
    S.syncT = y.t;
    S.sync = { src: y.src || "", audit: y.audit || "", t: y.t };
    return true;
  }

  // What an On order row becomes after `n` bottles are marked received.
  // n >= the ordered qty (or no qty) clears it. Less keeps On order with the rest.
  // To order / Waiting / Not reordering are never cleared here.
  // Bottles we can say are in a wine's slots. slots: [{h, fresh}], fresh = counted since the order went on.
  // An older count can't show more than the building has left for it.
  function inSlots(house, slots) {
    var f = 0, o = 0;
    slots.forEach(function (s) { if (s.fresh) f += +s.h || 0; else o += +s.h || 0; });
    return f + Math.min(o, Math.max(0, Math.floor(house - f + 1e-9)));
  }

  // A delivery of q bottles goes in the slots (split evenly) and the building count.
  // Bottles already counted into a slot but not yet in the building are part of it, so they aren't added twice;
  // slots is null when the slots already hold it all.
  function receiveInto(q, house, slots) {
    house = +house || 0;
    var inn = inSlots(house, slots), add = Math.max(0, q - Math.max(0, Math.round(inn - house))), total = inn + add, n = slots.length;
    return { house: Math.round(Math.max(house + q, inn) * 100) / 100,
      slots: add ? slots.map(function (_, i) { return Math.floor(total / n) + (i < total % n ? 1 : 0); }) : null };
  }

  // Bottles that must have just come in when a slot is counted at h: what the slots now hold beyond the building count.
  function arrived(h, house, others) {
    house = +house || 0;
    return Math.max(0, Math.round(inSlots(house, [{ h: h, fresh: true }].concat(others)) - house));
  }

  function receiveUpdate(order, n) {
    n = Math.round(+n);
    if (!order || order.s !== "ord" || !(n > 0)) return { order: order || null, accepted: false, clear: false, left: order && +order.q || 0 };
    var q = +order.q || 0;
    if (!q || n >= q) return { order: null, accepted: true, clear: true, left: 0 };
    var next = {};
    for (var k in order) next[k] = order[k];
    next.q = q - n;
    return { order: next, accepted: true, clear: false, left: q - n };
  }

  function editsAtMost1(a, b) {
    if (a === b) return true;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    var i, d = 0;
    if (la === lb) {
      for (i = 0; i < la; i++) if (a.charCodeAt(i) !== b.charCodeAt(i) && ++d > 1) return false;
      return true;
    }
    var s = la < lb ? a : b, l = la < lb ? b : a, j = 0;
    i = 0;
    while (i < s.length && j < l.length) {
      if (s.charCodeAt(i) === l.charCodeAt(j)) { i++; j++; }
      else { if (++d > 1) return false; j++; }
    }
    return true;
  }

  // Exact substring, or (for a token of 5+ letters) one typo against a whole word.
  // Whole words, so "caymas" finds Caymus and does not also find Mayacamas.
  function fuzzyIncludes(hay, tok) {
    if (!tok) return true;
    if (hay.indexOf(tok) >= 0) return true;
    if (tok.length < 5) return false;
    var words = hay.split(/[^a-z0-9]+/), i;
    for (i = 0; i < words.length; i++) if (words[i] && editsAtMost1(words[i], tok)) return true;
    return false;
  }

  // null when there is no query. Exact hits win; typos are only tried when nothing matches.
  function matchIds(hayById, query) {
    var toks = nrm(query).split(/\s+/).filter(Boolean);
    if (!toks.length) return null;
    var ids = Object.keys(hayById), exact = [], i, id;
    for (i = 0; i < ids.length; i++) {
      id = ids[i];
      if (toks.every(function (t) { return hayById[id].indexOf(t) >= 0; })) exact.push(id);
    }
    if (exact.length) return exact;
    var fuzzy = [];
    for (i = 0; i < ids.length; i++) {
      id = ids[i];
      if (toks.every(function (t) { return fuzzyIncludes(hayById[id], t); })) fuzzy.push(id);
    }
    return fuzzy;
  }

  // 0 = a word of the wine name starts with every token, 1 = the name contains them, 2 = elsewhere.
  function hitRank(name, query) {
    var toks = nrm(query).split(/\s+/).filter(Boolean);
    var nm = nrm(name), words = nm.split(/\s+/).filter(Boolean);
    if (toks.length && toks.every(function (t) { return words.some(function (w) { return w.indexOf(t) === 0; }); })) return 0;
    if (toks.length && toks.every(function (t) { return nm.indexOf(t) >= 0; })) return 1;
    return 2;
  }

  return {
    nrm: nrm, cnorm: cnorm, wineKey: wineKey, indexLog: indexLog, isDep: isDep, syncLine: syncLine, bizDay: bizDay, bizStart: bizStart, bizEnd: bizEnd, tapsSince: tapsSince,
    used: used, onHand: onHand, here: here, applySync: applySync, receiveUpdate: receiveUpdate, receiveInto: receiveInto, arrived: arrived,
    fuzzyIncludes: fuzzyIncludes, matchIds: matchIds, hitRank: hitRank, editsAtMost1: editsAtMost1
  };
});
