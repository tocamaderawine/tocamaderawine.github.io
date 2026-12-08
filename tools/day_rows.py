#!/usr/bin/env python3
"""Turn one business day's Bevager emails into the period file tools/bevsync.mjs reads.

  python3 tools/day_rows.py --day YYYY-MM-DD --sales RESTOCK.xlsx [--rcv PURCHASES.xlsx] > /tmp/period-DAY.json

--sales  the "Inventory Restock" report (ITEM, DEPLETED, STORAGE): bottles sold that day, glasses as fractions
--rcv    the "Consolidated Purchases by Item" report (Item, Category, ..., Quantity in bottles): bottles received
Wine only: a row counts when its category says Wine, or its name starts with "Wine", or it matches a name in
bevager-map.json. Rows for the same wine (several storage areas) are added up. Prints how many rows of each it kept.
"""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import xlsx_rows
from audit_counts import norm, loose

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
mapped = set()
for names in json.load(open(os.path.join(root, "bevager-map.json")))["slots"].values():
    for n in names:
        mapped.add(loose(n))


def is_wine(row):
    cat = str(row.get("category", "")).strip().lower()
    name = str(row.get("item", "")).strip()
    if cat:
        return "wine" in cat or name.lower().startswith("wine")
    return name.lower().startswith("wine") or loose(name) in mapped


def qty_col(head, want):
    for h in head:
        if all(w in h for w in want):
            return h
    return None


def read(path, want):
    z, shared, sheets = xlsx_rows.load(path)
    sheet, rows = xlsx_rows.items(z, shared, sheets)
    if not rows:
        sys.exit(f"no item table found in {path}")
    head = list(rows[0].keys())
    col = None
    for w in want:
        col = qty_col(head, w)
        if col:
            break
    if not col:
        sys.exit(f"no quantity column in {path}; columns: {head}")
    out = {}
    for r in rows:
        if not is_wine(r):
            continue
        try:
            q = float(r.get(col) or 0)
        except (TypeError, ValueError):
            continue
        name = str(r["item"]).strip()
        out[name] = out.get(name, 0) + q
    return out, col


ap = argparse.ArgumentParser()
ap.add_argument("--day", required=True)
ap.add_argument("--sales", required=True)
ap.add_argument("--rcv")
a = ap.parse_args()
sold, scol = read(a.sales, [["depleted"]])
rcv, rcol = read(a.rcv, [["quantity"], ["bottles"]]) if a.rcv else ({}, None)
names = list(dict.fromkeys(list(sold) + list(rcv)))
rows = [{"name": n, "sold": round(sold.get(n, 0), 2), "rcv": round(rcv.get(n, 0), 2)} for n in names if sold.get(n, 0) or rcv.get(n, 0)]
print(json.dumps({"from": a.day, "to": a.day, "rows": rows}, ensure_ascii=False))
print(json.dumps({"sold_rows": sum(1 for r in rows if r["sold"]), "received_rows": sum(1 for r in rows if r["rcv"]), "sales_column": scol, "received_column": rcol}), file=sys.stderr)
