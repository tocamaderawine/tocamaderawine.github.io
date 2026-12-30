// The Reorder list's typed numbers, check marks, and the order it sends to Claude.
// Loaded by index.html and by the Node tests.
// A pick is what a manager set for one wine on the list: {k: wine key, t: when, q: number typed,
// u: "cs" cases or "bt" bottles, on: checked}. It sits on each of the wine's slots as r, and goes away once the wine is on order.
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

  // Bottles in a case, from Bevager's orders. Anything not listed: 12 for a by-the-glass wine, 6 for the rest.
  var PACK = { "torres pazo bruxas albarino": 6, "moet & chandon imperial brut": 6, "moet & chandon imperial rsv": 6, "caymus cabernet sauvignon": 12 };
  function packOf(name, btg) { return PACK[String(name || "").toLowerCase()] || (btg ? 12 : 6); }

  // How much to order: num in unit u, and qty in bottles. By-the-glass wines are ordered in cases unless switched.
  // An order's own q is always bottles (the reorder sheet counts bottles); its p is the case size when it was set in cases.
  function amount(p, order, need, btg, pack) {
    var u = p && p.u || (order && order.p > 1 ? "cs" : ""), n, b = order && +order.q || 0;
    if (order && order.p > 1) pack = order.p;
    if (p && p.q != null) { n = +p.q; u = u || (btg ? "cs" : "bt"); }
    else if (b) { if (!u) u = btg && (b % pack === 0 || b * 2 < pack) ? "cs" : "bt"; n = u === "cs" ? Math.ceil(b / pack) : b; }
    else { u = u || (btg ? "cs" : "bt"); n = u === "cs" ? Math.ceil(need / pack) : need; }
    return { num: n, u: u, pack: pack, qty: u === "cs" ? n * pack : n };
  }
  function unit(n, u) { return u === "cs" ? (n === 1 ? "case" : "cases") : (n === 1 ? "bottle" : "bottles"); }
  // An order in words: whole cases as cases, anything else as bottles.
  function says(order, btg, pack) {
    if (!order || !(+order.q > 0)) return "";
    var q = +order.q, k = order.p > 1 ? order.p : btg ? pack || 12 : 0, cs = k && q % k === 0;
    return (cs ? q / k : q) + " " + unit(cs ? q / k : q, cs ? "cs" : "bt");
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
      .map(function (r) { return { q: r.num, u: r.u, n: r.w && r.w[0] !== "~" ? r.w : r.n, b: r.slots.join(", ") }; });
  }

  function total(ls) {
    var c = 0, b = 0; ls.forEach(function (l) { if (l.u === "cs") c += l.q; else b += l.q; });
    var t = []; if (c) t.push(c + " " + unit(c, "cs")); if (b || !c) t.push(b + " " + unit(b, "bt"));
    return ls.length + (ls.length === 1 ? " wine, " : " wines, ") + t.join(" + ");
  }

  function when(t) {
    return new Date(t).toLocaleString("en-US", { timeZone: "America/Phoenix", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
  }

  function message(o) {
    return "Build this wine order in Bevager for Toca Madera Scottsdale. Add each line to a draft order with the wine's usual vendor, then stop. " +
      "Never send or submit an order. I do that myself.\n\n" +
      "From the tower app, " + when(o.t) + ". " + total(o.lines) + ".\n" +
      o.lines.map(function (l) { return l.q + " " + unit(l.q, l.u) + " x " + l.n + " (" + l.b + ")"; }).join("\n") + "\n\n" +
      "Cases are whole cases in the vendor's own case size. If a wine isn't in Bevager, or a bottle count doesn't match how it's sold, leave it off and tell me.";
  }

  function link(o) { return "https://claude.ai/new?q=" + encodeURIComponent(message(o)); }

  return { cleanQty: cleanQty, pick: pick, amount: amount, says: says, unit: unit, packOf: packOf, sheetApplies: sheetApplies, lines: lines, total: total, when: when, message: message, link: link };
});
