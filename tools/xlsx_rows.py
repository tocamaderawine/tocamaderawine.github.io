#!/usr/bin/env python3
"""Read a Bevager (Craftable) .xlsx report with the Python standard library only.

  python3 tools/xlsx_rows.py REPORT.xlsx                 -> lists the sheet names
  python3 tools/xlsx_rows.py REPORT.xlsx "4. Summary By Item" -> that sheet as JSON rows
  python3 tools/xlsx_rows.py REPORT.xlsx --items         -> the item table as JSON

--items finds the sheet whose header row has ITEM (and CATEGORY or DEPLETED) and returns
one object per row keyed by the header names (lowercase), e.g. {"item": ..., "category": "Wine",
"total": 6.0, "cu price": 87.0} for an audit, or {"item": ..., "depleted": 0.59} for Inventory Restock.
"""
import json, re, sys, zipfile
import xml.etree.ElementTree as ET

SAME = {"item name": "item", "depletions": "depleted"}  # the Inventory Restock email now uses these names

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}


def col_index(ref):
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def load(path):
    z = zipfile.ZipFile(path)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS):
            shared.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    target = {r.get("Id"): r.get("Target") for r in rels}
    sheets = []
    for s in wb.find("m:sheets", NS):
        t = target[s.get("{%s}id" % NS["r"])].lstrip("/")
        sheets.append((s.get("name"), t if t.startswith("xl/") else "xl/" + t))
    return z, shared, sheets


def rows(z, shared, part):
    out = []
    for row in ET.fromstring(z.read(part)).iter("{%s}row" % NS["m"]):
        cells = {}
        for c in row.findall("m:c", NS):
            v = c.find("m:v", NS)
            typ = c.get("t")
            if typ == "inlineStr":
                val = "".join(t.text or "" for t in c.iter("{%s}t" % NS["m"]))
            elif v is None:
                continue
            elif typ == "s":
                val = shared[int(v.text)]
            elif typ in ("str", "b", "e"):
                val = v.text
            else:
                try:
                    f = float(v.text); val = int(f) if f.is_integer() else f
                except ValueError:
                    val = v.text
            cells[col_index(c.get("r"))] = val
        if cells:
            out.append([cells.get(i, "") for i in range(max(cells) + 1)])
    return out


def items(z, shared, sheets):
    for name, part in sheets:
        rs = rows(z, shared, part)
        for i, r in enumerate(rs[:40]):
            head = [SAME.get(str(x).strip().lower(), str(x).strip().lower()) for x in r]
            if "item" in head and ("category" in head or "depleted" in head):
                res = []
                for r2 in rs[i + 1:]:
                    o = {head[j]: r2[j] for j in range(min(len(head), len(r2))) if head[j]}
                    if str(o.get("item", "")).strip():
                        res.append(o)
                return name, res
    return None, []


if __name__ == "__main__":
    z, shared, sheets = load(sys.argv[1])
    if len(sys.argv) == 2:
        print(json.dumps([n for n, _ in sheets], indent=1))
    elif sys.argv[2] == "--items":
        name, res = items(z, shared, sheets)
        print(json.dumps({"sheet": name, "rows": res}, ensure_ascii=False))
    else:
        part = dict(sheets)[sys.argv[2]]
        print(json.dumps(rows(z, shared, part), ensure_ascii=False))
