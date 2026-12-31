#!/usr/bin/env python3
"""Turn a Bevager (Craftable) audit report (.xlsx) into counts.js for the tower.

  python3 tools/audit_counts.py REPORT.xlsx --t EMAIL_MS [--dry]

EMAIL_MS is the report email's received time in milliseconds. The counts are stamped 5 AM the morning after the audit
date (see stamp), so bottles taken or received in the app after that still count.
Wine rows only. Each slot's count is the summed TOTAL of the Bevager items bevager-map.json lists for
it (names compared ignoring case, punctuation, a leading "Wine - ", and a trailing vintage or bottle size, so every vintage of a wine adds up). Unmatched slots are left out,
never written as 0. Prints a JSON report; exits 3 without writing if fewer than half the slots match.
"""
import json, os, re, sys, unicodedata
from datetime import datetime, timedelta, timezone
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import xlsx_rows

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIZE = re.compile(r"\s750\s?ml$")  # only the standard bottle size is noise; magnums and large formats are other items


def norm(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"^wine\s*-\s*", "", s); s = re.sub(r"^wine\s+", "", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def loose(s):
    n = norm(s)
    while True:
        p = n; n = re.sub(r"\s((19|20)\d\d|\d\d)$", "", n); n = SIZE.sub("", n).strip()
        if n == p: return n


def audit_date(z, shared, sheets):
    for name, part in sheets[:3]:
        for r in xlsx_rows.rows(z, shared, part)[:12]:
            for c in r:
                m = re.search(r"Audit date\s+(\d{1,2})/(\d{1,2})/(\d{4})", str(c))
                if m: return "%d/%d" % (int(m.group(1)), int(m.group(2)))
            if len(r) > 1 and str(r[0]).strip().lower() == "audit date":
                m = re.match(r"(\d{1,2})/(\d{1,2})", str(r[1]))
                if m: return "%d/%d" % (int(m.group(1)), int(m.group(2)))
    return ""


def stamp(t, audit):
    """When the audit's counts were true: 5 AM Arizona the morning after its date, never later than the email.
    The email can land the next afternoon, and anything received in the app by then must not be overwritten."""
    m = re.match(r"(\d{1,2})/(\d{1,2})$", audit or "")
    if not m: return t
    sent = datetime.fromtimestamp(t / 1000, timezone(timedelta(hours=-7)))
    day = datetime(sent.year, int(m.group(1)), int(m.group(2)), 5, tzinfo=sent.tzinfo)
    if day - sent > timedelta(days=60): day = day.replace(year=sent.year - 1)
    return min(t, int((day + timedelta(days=1)).timestamp() * 1000))


def main():
    a = sys.argv[1:]
    path = a[0]; t = int(a[a.index("--t") + 1]); dry = "--dry" in a
    z, shared, sheets = xlsx_rows.load(path)
    _, items = xlsx_rows.items(z, shared, sheets)
    wine = [r for r in items if str(r.get("category", "")).strip().lower() == "wine"
            or re.match(r"^\s*wine\s*-", str(r.get("item", "")), re.I)]  # Bevager files a few wines under Liquor
    by_loose = {}
    for r in wine:
        by_loose.setdefault(loose(r["item"]), []).append(r)
    bm = json.load(open(os.path.join(ROOT, "bevager-map.json")))
    slots, keys = bm["slots"], bm.get("keys") or {}
    out, unmatched, used = {}, {}, set()
    for slot, names in slots.items():
        if not names: continue
        rows_for = {}
        for nm in names:  # every vintage and spelling of the same wine: "Cune Reserva" takes "Cune Reserva 2020"
            for r in by_loose.get(loose(nm), []):
                rows_for[id(r)] = r
        if rows_for:
            used.update(loose(nm) for nm in names)
            it = {"c": round(sum(float(r.get("total") or 0) for r in rows_for.values()), 2)}
            if slot in keys: it["k"] = keys[slot]
            out[slot] = it
        else:
            unmatched[slot] = names
    total = sum(1 for n in slots.values() if n)
    report = {"audit": audit_date(z, shared, sheets), "wine_rows": len(wine), "slots": total, "matched": len(out),
              "unmatched_slots": unmatched,
              "in_stock_not_on_tower": sorted([(r["item"], r.get("total")) for r in wine
                                               if float(r.get("total") or 0) > 0 and loose(r["item"]) not in used],
                                              key=lambda x: -float(x[1] or 0))[:15]}
    prev = {}
    try:
        src = open(os.path.join(ROOT, "counts.js")).read()
        prev = json.loads(src[src.index("window.COUNTS=") + 14:].rstrip().rstrip(";"))["items"]
    except Exception:
        pass
    ch = [(s, prev[s].get("c"), out[s]["c"]) for s in out if s in prev and prev[s].get("c") is not None and prev[s].get("c") != out[s]["c"]]
    report["biggest_changes"] = sorted(ch, key=lambda x: -abs(x[2] - x[1]))[:8]
    first = {}
    for s, it in out.items():
        first.setdefault(slots[s][0], []).append((s, it["c"]))
    # Match the app's order statuses (orders.json, from the reorder sheet): wines already on order,
    # waiting on a backorder or not being reordered are counted, not listed again.
    status = {}
    try:
        status = {k: v.get("s") for k, v in json.load(open(os.path.join(ROOT, "orders.json"))).get("items", {}).items()}
    except Exception:
        pass
    HANDLED = {"ord": "on_order", "hold": "waiting", "drop": "not_reordering"}
    def st(v):
        for sl, _ in v:
            if status.get(sl) in HANDLED:
                return status[sl]
        return next((status.get(sl) for sl, _ in v if status.get(sl)), None)
    def line(n, v):
        return n + " (" + ", ".join(sorted(x[0] for x in v)) + ")" + (" - on the budget" if st(v) == "plan" else "")
    out_now = {n: v for n, v in first.items() if all(c == 0 for _, c in v)}
    low_now = {n: v for n, v in first.items() if 0 < max(c for _, c in v) <= 1}
    report["reorder"] = sorted(line(n, v) for n, v in out_now.items() if st(v) not in HANDLED)
    report["last_bottle"] = sorted(line(n, v) for n, v in low_now.items() if st(v) not in HANDLED)
    report["already_handled"] = {lab: sorted(n for n, v in list(out_now.items()) + list(low_now.items()) if st(v) == k) for k, lab in HANDLED.items()}
    if len(out) < total / 2:
        report["error"] = "fewer than half the slots matched; counts.js not written"
        print(json.dumps(report, indent=1)); sys.exit(3)
    if not dry:
        body = {"t": stamp(t, report["audit"]), "src": "Bevager audit", "audit": report["audit"], "items": out}
        with open(os.path.join(ROOT, "counts.js"), "w") as f:
            f.write("// Rewritten by the weekly Bevager pull (tools/audit_counts.py). Same shape as SEED: {t, src, audit, items:{slot:{c, k?}}}.\n")
            f.write("window.COUNTS=" + json.dumps(body, separators=(",", ":")) + ";\n")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
