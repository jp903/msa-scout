#!/usr/bin/env python3
"""v0.3 goldens, computed independently of the TypeScript code (read data files only).
Run: python3 -I scripts/gen_golden_v03.py   (writes tests/golden/v03_*.json)

Formulas
  HUD:      rent = safmrByZip[zip][bedrooms+1] else fmrAreas[countyToArea[zipToCounty[zip]]][bedrooms+1]
  Tax:      rate = ACS ZCTA effective rate, else county, else state (market-basis ratio of medians)
            over%   = noticeMarket / yourMarket - 1
            savings = (noticeMarket - yourMarket) * rate     (assessment ratio 1, so assessed reduction = market reduction)
            gapLevel = >=10% / >=5% gap levels (labeled assumptions; neutral wording since rc.1)
  Insurance: NAIC 2023 state row, coverage band containing the coverage; DW and HO3 averages.
  Levers:   savings = premium * pct (only where a cited source gives BOTH low and high).
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load(p):
    with open(os.path.join(ROOT, p)) as f:
        return json.load(f)


hud = load("data/snapshots/hud_fy2027_national.json")
zc = load("data/snapshots/zip_to_county.json")["zipToCounty"]
acs = load("data/snapshots/acs_property_tax_state_county.json")
acsz = load("data/snapshots/acs_property_tax_zcta.json")["zcta"]
levers = {x["id"]: x for x in load("data/insurance_levers.json")}


def rent(zip_, br):
    if zip_ in hud["safmrByZip"]:
        return hud["safmrByZip"][zip_][br + 1], "SAFMR"
    code = hud["countyToArea"][zc[zip_]]
    return hud["fmrAreas"][code][br + 1], "county-FMR"


out = {"rent": {}}
for z in ["33602", "43206", "30318", "10001", "94110", "75217", "75604"]:
    v, k = rent(z, 3)
    out["rent"][z] = {"3BR": v, "kind": k}
# rural ZIP that is not in the SAFMR file but resolves through the county FMR
rural = "05009"  # Bridgewater VT: not in the SAFMR file; resolves via county FMR (only mainland ZIP that does)
assert rural not in hud["safmrByZip"] and zc[rural] in hud["countyToArea"]
v, k = rent(rural, 3)
out["rent"][rural] = {"3BR": v, "kind": k}
out["ruralZip"] = rural

STATE_FIPS = {"FL": "12", "OH": "39", "NY": "36", "CA": "06", "GA": "13", "TX": "48"}
cases = {"FL": "33602", "OH": "43206", "NY": "10001", "CA": "94110", "GA": "30318", "TX": "75217"}
tax = {}
for st, z in cases.items():
    if z in acsz:
        rate, level = acsz[z][2], "zcta"
    elif zc.get(z) in acs["counties"]:
        rate, level = acs["counties"][zc[z]]["effectiveRate"], "county"
    else:
        rate, level = acs["states"][STATE_FIPS[st]]["effectiveRate"], "state"
    notice, mine = 330000.0, 300000.0
    over = notice / mine - 1
    tax[z] = {
        "state": st, "rate": rate, "level": level, "overPct": over,
        "gapLevel": "gap-10pct-or-more" if over >= 0.10 else "gap-5pct-or-more" if over >= 0.05 else "gap-below-5pct",
        "savingsMid": (notice - mine) * rate,
    }
out["tax"] = tax

# Insurance (restricted file; generated only if present)
rp = os.path.join(ROOT, "data/restricted/naic_dwelling_2023.json")
if os.path.exists(rp):
    n = load("data/restricted/naic_dwelling_2023.json")
    ins = {}
    for st, name, cov in [("FL", "Florida", 310000), ("OH", "Ohio", 260000), ("TX", "Texas", 450000)]:
        band = next(r for r, b in zip(n["ranges"], n["rangeBounds"]) if b and cov >= b[0] and (b[1] is None or cov <= b[1]))
        cell = n["byState"][name][band]
        ins[st] = {"coverage": cov, "band": band, "DW": cell.get("DW"), "HO3": cell.get("HO3")}
    out["naic"] = ins

# Cost-cut golden: premium 3000, bundling 5-15% -> 150/300/450; protective devices 5-20% -> 150/300/600
p = 3000.0
b, d = levers["bundling"]["pctOfPremium"], levers["protective-devices"]["pctOfPremium"]
out["leversPremium3000"] = {
    "bundling": [p * b["low"], p * (b["low"] + b["high"]) / 2, p * b["high"]],
    "protective-devices": [p * d["low"], p * (d["low"] + d["high"]) / 2, p * d["high"]],
}
out["levers"] = {"deductibleLow": levers["deductible"]["pctOfPremium"]["low"]}

with open(os.path.join(ROOT, "tests/golden/v03_golden.json"), "w") as f:
    json.dump(out, f, indent=1)
print(json.dumps(out, indent=1)[:1500])
