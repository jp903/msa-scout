# Independent (Python) computation of golden values. Run: python3 -I scripts/gen_golden.py
# (v0.2: adds rental_check goldens and FY2027 HUD rent goldens; still no TypeScript imports.)
# Uses only the example inputs + documented default assumptions; does not import the TypeScript engine.
import json

DEF = dict(vac=0.08, mgmt=0.08, rep=0.05, cap=0.05, close=0.03, rg=0.03, eg=0.03, ap=0.03, sell=0.06, hold=10)


def pmt(P, r, n):
    i = r / 12
    return P * i / (1 - (1 + i) ** (-n))


def bal(P, r, n, k):
    i = r / 12
    p = pmt(P, r, n)
    return P * (1 + i) ** k - p * ((1 + i) ** k - 1) / i


def irr(cfs):
    lo, hi = -0.99, 10.0
    f = lambda x: sum(c / (1 + x) ** t for t, c in enumerate(cfs))
    for _ in range(300):
        m = (lo + hi) / 2
        if f(lo) * f(m) <= 0:
            hi = m
        else:
            lo = m
    return (lo + hi) / 2


def run(name, e):
    d = DEF
    gpr = e["rent"] * e["units"] * 12
    vac = gpr * d["vac"]
    egi = gpr - vac
    fixed = e["taxes"] + e["insurance"] + e["hoa"]
    mg, rp, cx = egi * d["mgmt"], egi * d["rep"], egi * d["cap"]
    opex = fixed + mg + rp + cx
    noi = egi - opex
    down = e["price"] * e["downPct"]
    loan = e["price"] - down
    closing = e["price"] * d["close"]
    cash = down + closing
    m = pmt(loan, e["rate"], 360)
    ds = m * 12
    cf1 = noi - ds
    cfs = [-cash]
    for y in range(1, 11):
        g = gpr * (1 + d["rg"]) ** (y - 1)
        eg_ = g * (1 - d["vac"])
        o = fixed * (1 + d["eg"]) ** (y - 1) + eg_ * (d["mgmt"] + d["rep"] + d["cap"])
        cfs.append(eg_ - o - ds)
    sale = e["price"] * (1 + d["ap"]) ** 10
    net = sale * (1 - d["sell"]) - bal(loan, e["rate"], 360, 120)
    cfs[-1] += net
    # equity multiple = total distributions / total contributions; negative annual cash flows count as contributions
    inv = -sum(c for c in cfs if c < 0)
    ret = sum(c for c in cfs if c > 0)
    out = dict(
        _name=name,
        _arithmetic=[
            f"GPR = {e['rent']} x {e['units']} x 12 = {gpr}",
            f"vacancy = GPR x 8% = {vac}",
            f"EGI = {gpr} - {vac} = {egi}",
            f"fixed = taxes {e['taxes']} + insurance {e['insurance']} + HOA {e['hoa']} = {fixed}",
            f"mgmt 8% x EGI = {mg}; repairs 5% x EGI = {rp}; capex 5% x EGI = {cx}",
            f"opex = {fixed} + {mg} + {rp} + {cx} = {opex}",
            f"NOI = {egi} - {opex} = {noi}",
            f"cap = NOI / price = {noi} / {e['price']}",
            f"down = {down}; loan = {loan}; closing 3% = {closing}; cash invested = {cash}",
            f"monthly pmt = L*i/(1-(1+i)^-360), i={e['rate']}/12 -> {m}; annual DS = {ds}",
            f"CF1 = NOI - DS = {cf1}; CoC = CF1 / cash = {cf1 / cash}; DSCR = NOI / DS = {noi / ds}",
            "IRR: t0=-cash; t1..t10 = EGI_t - opex_t - DS with rent +3%/yr, fixed expenses +3%/yr; t10 += sale 3%/yr x10, less 6% selling, less loan balance after 120 payments",
        ],
        gpr=gpr, vacancy=vac, egi=egi, fixedExpenses=fixed, management=mg, repairs=rp, capex=cx, operatingExpenses=opex,
        noi=noi, capRate=noi / e["price"], downPayment=down, loanAmount=loan, closingCosts=closing, cashInvested=cash,
        monthlyPayment=m, annualDebtService=ds, cashFlowYear1=cf1, cashOnCash=cf1 / cash, cashOnCashDownPaymentOnly=cf1 / down, dscr=noi / ds,
        salePrice=sale, loanBalanceYear10=bal(loan, e["rate"], 360, 120), saleNetProceeds=net,
        irr=irr(cfs), equityMultiple=ret / inv,
    )
    json.dump(out, open(f"tests/golden/{name}.json", "w"), indent=2)
    print(name, round(noi, 2), round(cf1, 2), round(out["irr"], 5))


run("dfw_75217_sfr", dict(price=180000, rent=1750, units=1, downPct=0.25, rate=0.07, taxes=4500, insurance=2400, hoa=0))
run("dfw_76116_duplex", dict(price=240000, rent=1100, units=2, downPct=0.25, rate=0.07, taxes=5800, insurance=2600, hoa=0))
run("dfw_75070_sfr", dict(price=450000, rent=3000, units=1, downPct=0.30, rate=0.07, taxes=9000, insurance=3200, hoa=600))


# ---------------------------------------------------------------- v0.2: rental_check goldens
# Independent re-implementation: year-1 figures, break-even rent (closed form), max offer at hurdle
# (LINEAR scan in $100 steps, deliberately not bisection), and the seven one-at-a-time shocks.
BASE = dict(vac=0.08, mgmt=0.08, rep=0.05, cap=0.05, close=0.03, rg=0.03, eg=0.03, ap=0.03, sell=0.06, hold=10)
COC_H, IRR_H = 0.06, 0.15


def evaluate(p):
    """p: price, rent (per unit/month), units, downPct, rate, taxes, insurance, hoa, vac, mgmt, rep, cap, ap."""
    gpr = p["rent"] * p["units"] * 12
    egi = gpr * (1 - p["vac"])
    fixed = p["taxes"] + p["insurance"] + p["hoa"]
    noi = egi - fixed - egi * (p["mgmt"] + p["rep"] + p["cap"])
    down = p["price"] * p["downPct"]
    loan = p["price"] - down
    cash = down + p["price"] * BASE["close"]
    ds = pmt(loan, p["rate"], 360) * 12
    cfs = [-cash]
    for y in range(1, 11):
        g = gpr * (1 + BASE["rg"]) ** (y - 1) * (1 - p["vac"])
        o = fixed * (1 + BASE["eg"]) ** (y - 1) + g * (p["mgmt"] + p["rep"] + p["cap"])
        cfs.append(g - o - ds)
    cfs[-1] += p["price"] * (1 + p["ap"]) ** 10 * (1 - BASE["sell"]) - bal(loan, p["rate"], 360, 120)
    return dict(noi=noi, ds=ds, cf1=noi - ds, coc=(noi - ds) / cash, cfs=cfs, irr=irr(cfs))


def npv_at(r, cfs):
    return sum(c / (1 + r) ** t for t, c in enumerate(cfs))


def meets_both(p):
    e = evaluate(p)
    return e["coc"] >= COC_H - 1e-12 and npv_at(IRR_H, e["cfs"]) >= -1e-12, e


def rental_golden(name, p, insurance_note):
    e = evaluate(p)
    fixed = p["taxes"] + p["insurance"] + p["hoa"]
    denom = p["units"] * 12 * (1 - p["vac"]) * (1 - p["mgmt"] - p["rep"] - p["cap"])
    be = (fixed + e["ds"]) / denom
    # linear scan upward in $100 steps; max offer = last price before the first failure
    last = None
    u = 1
    while u <= 40000:
        ok, _ = meets_both({**p, "price": u * 100})
        if not ok:
            break
        last = u
        u += 1
    if last is None:
        maxoffer, binding = None, None
    else:
        maxoffer = last * 100
        nxt = evaluate({**p, "price": (last + 1) * 100})
        coc_ok = nxt["coc"] >= COC_H - 1e-12
        irr_ok = npv_at(IRR_H, nxt["cfs"]) >= -1e-12
        binding = "both" if (not coc_ok and not irr_ok) else ("cashOnCash" if not coc_ok else "irr")
    shocks = [
        ("rent-10pct", {**p, "rent": p["rent"] * 0.9}),
        ("vacancy-plus-5pts", {**p, "vac": p["vac"] + 0.05}),
        ("rate-plus-1pt", {**p, "rate": p["rate"] + 0.01}),
        ("taxes-plus-20pct", {**p, "taxes": p["taxes"] * 1.2}),
        ("insurance-plus-25pct", {**p, "insurance": p["insurance"] * 1.25}),
        ("capex-plus-5pts", {**p, "cap": p["cap"] + 0.05}),
        ("appreciation-0", {**p, "ap": 0.0}),
    ]
    base_meets = e["coc"] >= COC_H - 1e-12 and e["irr"] is not None and e["irr"] >= IRR_H - 1e-12
    rows = []
    for sid, sp in shocks:
        se = evaluate(sp)
        m = se["coc"] >= COC_H - 1e-12 and se["irr"] is not None and se["irr"] >= IRR_H - 1e-12
        rows.append(dict(id=sid, cashFlowYear1=se["cf1"], irr=se["irr"], irrChange=se["irr"] - e["irr"], meetsBuyBox=m, flipsBuyBox=(m != base_meets)))
    worst = min(rows, key=lambda r: r["irrChange"])
    out = dict(
        _name=name,
        _arithmetic=[
            f"fixed = taxes + insurance + HOA = {fixed} ({insurance_note})",
            f"annual debt service = {e['ds']}; year-1 NOI = {e['noi']}; year-1 CF = NOI - DS = {e['cf1']}",
            "break-even rent per unit per month = (fixed + DS) / (units x 12 x (1 - vacancy) x (1 - mgmt - repairs - capex))",
            f"  = ({fixed} + {e['ds']}) / ({p['units']} x 12 x {1 - p['vac']} x {1 - p['mgmt'] - p['rep'] - p['cap']}) = {be}",
            "max offer: smallest-to-largest linear scan of price in $100 steps; down payment, closing (3%) and loan scale with price; keep the last price where CoC >= 6% AND NPV at 15% >= 0",
            "shocks: rent x0.9; vacancy +0.05; rate +0.01; taxes x1.2; insurance x1.25; capex +0.05; appreciation 0 (one at a time)",
        ],
        inputs=p, cashFlowYear1=e["cf1"], cashOnCash=e["coc"], irr=e["irr"], meetsBuyBox=base_meets,
        breakEvenRent=be, maxOfferAtHurdle=maxoffer, bindingHurdle=binding,
        shocks=rows, mostSensitive=worst["id"], mostSensitiveIrrChange=worst["irrChange"],
        anyShockFlips=any(r["flipsBuyBox"] for r in rows),
    )
    json.dump(out, open(f"tests/golden/{name}.json", "w"), indent=2)
    print(name, "breakEven", round(be, 2), "maxOffer", maxoffer, binding, "worst", worst["id"])


def mk(price, rent, units, down, rate, taxes, ins, hoa):
    return dict(price=price, rent=rent, units=units, downPct=down, rate=rate, taxes=taxes, insurance=ins, hoa=hoa,
                vac=BASE["vac"], mgmt=BASE["mgmt"], rep=BASE["rep"], cap=BASE["cap"], ap=BASE["ap"])


rental_golden("rental_check_75217", mk(180000, 1750, 1, 0.25, 0.07, 4500, 2400, 0), "insurance supplied")
# Longview: insurance estimated = midpoint of benchmark band. coverage = 160000 x 0.8 = 128000 -> NAIC band 0-149,999 avg 866;
# Steadily TX median 1754; midpoint = (866 + 1754) / 2 = 1310 (read from data/insurance_rates.json below).
_r = json.load(open("data/insurance_rates.json"))
_bands = _r["naic_tx_dwelling_fire_2023_by_coverage"]["bands"]
_cov = 160000 * 0.8
_naic = [b["avgPremium"] for b in _bands if _cov >= b["min"] and (b["max"] is None or _cov < b["max"] + 1)]
_st = _r["steadily_tx_sfr_median_2026"]["value"]
_prem = _naic + [_st]
_ins = (min(_prem) + max(_prem)) / 2
rental_golden("rental_check_etx_longview", mk(160000, 1550, 1, 0.25, 0.0721, 3600, _ins, 0), f"insurance estimated: midpoint of band {min(_prem)}-{max(_prem)} = {_ins}")

# ---------------------------------------------------------------- v0.2: HUD FY2027 rent goldens
_h = json.load(open("data/snapshots/hud_fmr_safmr_fy2027_tx.json"))
_z = dict(_h["safmrByZip"])
_cases = []
for _zip, _br in [("75217", 3), ("75604", 3), ("76116", 3), ("75070", 3)]:
    _v = _z[_zip][f"SAFMR_{_br}BR"]
    _cases.append(dict(zip=_zip, bedrooms=_br, safmr=_v, low=_v * 0.9, high=_v * 1.1, fiscalYear=_h["fiscalYear"]))
json.dump(dict(_arithmetic=["band low = SAFMR x 0.90, band high = SAFMR x 1.10 (engine assumption); SAFMR 3BR read from data/snapshots/hud_fmr_safmr_fy2027_tx.json (FY2027, effective 2026-10-01)"] + [f"{c['zip']}: {c['safmr']} x 0.9 = {c['low']} ; x 1.1 = {c['high']}" for c in _cases], cases=_cases), open("tests/golden/hud_rent.json", "w"), indent=2)
print("hud_rent", [(c["zip"], c["safmr"]) for c in _cases])
