// The Reorder list's typed numbers, check marks, and the order it sends to Claude.
// Loaded by index.html and by the Node tests.
// A pick is what a manager set for one wine on the list: {k: wine key, t: when, q: bottles typed,
// on: checked}. It sits on each of the wine's slots as r, and goes away once the wine is on order.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.OrderList = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var LAPSE = 14 * 864e5;

  // Whole bottles from what was typed, or null when there is no number in it.
  function cleanQty(v) {
    var t = String(v == null ? "" : v).trim();
    if (!t || isNaN(t)) return null;
    return Math.max(0, Math.min(999, Math.round(+t)));
  }

  function pick(rec, key, now) {
    return rec && rec.k === key && now - (+rec.t || 0) <= LAPSE ? rec : null;
  }

  function qty(p, order, need) {
    if (p && p.q != null) return +p.q;
    return (order && +order.q) || need;
  }

  // Whether a status read from the reorder sheet at rt replaces the one a slot has now.
  function sheetApplies(cur, e, rt) {
    if (!cur || cur.by === "sheet") return true;
    if (+cur.t > rt) return false;
    if (cur.s === "ord") return e.s !== "plan";
    if (cur.s === "drop") return e.s === "ord" || e.s === "drop";
    return true;
  }

  function lines(rows) {
    return rows.filter(function (r) { return r.on && r.qty > 0 && (r.g === "plan" || r.g === "below"); })
      .map(function (r) { return { q: r.qty, n: r.w && r.w[0] !== "~" ? r.w : r.n, b: r.slots.join(", ") }; });
  }

  function total(ls) {
    var b = ls.reduce(function (a, l) { return a + l.q; }, 0);
    return ls.length + (ls.length === 1 ? " wine, " : " wines, ") + b + (b === 1 ? " bottle" : " bottles");
  }

  function when(t) {
    return new Date(t).toLocaleString("en-US", { timeZone: "America/Phoenix", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
  }

  function message(o) {
    return "Build this wine order in Bevager for Toca Madera Scottsdale. Add each line to a draft order with the wine's usual vendor, then stop. " +
      "Never send or submit an order. I do that myself.\n\n" +
      "From the tower app, " + when(o.t) + ". " + total(o.lines) + ".\n" +
      o.lines.map(function (l) { return l.q + " x " + l.n + " (" + l.b + ")"; }).join("\n") + "\n\n" +
      "The number is bottles. If a wine isn't in Bevager, or it only comes in a pack that doesn't match the number, leave it off and tell me.";
  }

  function link(o) { return "https://claude.ai/new?q=" + encodeURIComponent(message(o)); }

  return { cleanQty: cleanQty, pick: pick, qty: qty, sheetApplies: sheetApplies, lines: lines, total: total, when: when, message: message, link: link };
});
