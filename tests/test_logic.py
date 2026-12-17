#!/usr/bin/env python3
"""Calculation-logic tests for the Indie Toolkit site.

Runs the real assets/*.js files in a JavaScript engine (no mocks of the logic)
and asserts the output of the VAT rule engine, the fee model and the checklist
scoring against values calculated independently here in Python.

    python3 tests/test_logic.py
"""

import json
import math
import os
import sys

import quickjs

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")

FAILS = []
PASSES = 0


def check(name, cond, detail=""):
    global PASSES
    if cond:
        PASSES += 1
    else:
        FAILS.append(f"{name}: {detail}")


def build_context():
    ctx = quickjs.Context()
    ctx.eval(
        """
        var window = {};
        window.localStorage = {
          _d: {},
          getItem: function (k) { return this._d[k] || null; },
          setItem: function (k, v) { this._d[k] = String(v); },
          removeItem: function (k) { delete this._d[k]; }
        };
        """
    )
    for name in ("countries.js", "vat.js", "fees.js", "checklist.js"):
        with open(os.path.join(ASSETS, name), encoding="utf-8") as fh:
            ctx.eval(fh.read())
    # The browser makes window properties globals; mirror that for the test engine.
    ctx.eval("var VAT = window.VAT, FEES = window.FEES, CHECKLIST = window.CHECKLIST, "
             "COUNTRIES = window.COUNTRIES, COUNTRY = window.COUNTRY;")
    return ctx


CTX = build_context()


def call(expr):
    return json.loads(CTX.eval("JSON.stringify(" + expr + ")"))


def assess(seller, buyer, is_b2b, supply="services", vat="", registered=True):
    payload = {
        "seller": seller,
        "buyer": buyer,
        "isB2B": is_b2b,
        "supply": supply,
        "buyerVat": vat,
        "sellerRegistered": registered,
    }
    return call("VAT.assess(" + json.dumps(payload) + ")")


def stat(result, label):
    for s in result["stat"]:
        if s["label"] == label:
            return s["value"]
    return None


def all_text(result):
    parts = [result["headline"], result["summary"]]
    for f in result["fields"]:
        parts.append(f["title"])
        parts.extend(f["items"])
    for c in result["checks"]:
        parts.append(c["text"])
    if result.get("wording"):
        parts.append(result["wording"]["text"])
    return " ".join(parts).lower()


# --------------------------------------------------------------- VAT engine
def test_vat():
    # 1. Intra-EU B2B services with a valid VAT ID -> reverse charge, Art. 196
    r = assess("NL", "DE", True, "services", "DE123456789")
    check("eu b2b services tone", r["tone"] == "ok", r["tone"])
    check("eu b2b services verdict", "reverse charge" in r["headline"].lower(), r["headline"])
    check("eu b2b services wording", "Article 196" in r["wording"]["text"], r["wording"]["text"])
    check("eu b2b services zero vat", "0%" in stat(r, "Tax to charge"), stat(r, "Tax to charge"))
    check("eu b2b services vat id required", "Required" in stat(r, "Customer VAT ID"), stat(r, "Customer VAT ID"))
    check("eu b2b services reports esl", "EC Sales List" in stat(r, "Your report"), stat(r, "Your report"))
    check("eu b2b services prints buyer id", "DE123456789" in r["wording"]["text"], r["wording"]["text"])

    # 2. Same sale without the customer VAT ID -> cannot zero-rate
    r = assess("NL", "DE", True, "services", "")
    check("missing vat id blocks zero rating", r["tone"] == "action", r["tone"])
    check("missing vat id mentions 21%", "21%" in r["summary"], r["summary"])
    check("missing vat id fields marked blocked", r["fields"][0]["kind"] == "blocked", r["fields"][0]["kind"])

    # 3. Malformed VAT ID -> format warning on top of an otherwise valid result
    r = assess("NL", "DE", True, "services", "12345")
    check("bad vat id flags format", "does not match the format" in all_text(r), r["checks"][0]["text"])
    r = assess("NL", "DE", True, "services", "DE123456789")
    check("good vat id no format warning", "does not match the format" not in all_text(r), all_text(r)[:120])

    # 4. Intra-EU B2B goods -> Art. 138 wording
    r = assess("NL", "FR", True, "goods", "FR12345678901")
    check("eu b2b goods art138", "Article 138" in r["wording"]["text"], r["wording"]["text"])
    check("eu b2b goods intrastat", "Intrastat" in stat(r, "Your report"), stat(r, "Your report"))

    # 5. EU B2C digital -> €10,000 threshold, destination rate 19% for DE
    r = assess("NL", "DE", False, "digital")
    check("eu b2c digital threshold", "10,000" in r["summary"], r["summary"])
    check("eu b2c digital dest rate", "19%" in stat(r, "Above €10,000/yr"), stat(r, "Above €10,000/yr"))
    check("eu b2c digital home rate", "21%" in stat(r, "Below €10,000/yr"), stat(r, "Below €10,000/yr"))

    # 6. EU B2C non-digital service -> supplier country rate
    r = assess("NL", "DE", False, "services")
    check("eu b2c service home vat", "21%" in stat(r, "Tax to charge"), stat(r, "Tax to charge"))
    check("eu b2c service tone ok", r["tone"] == "ok", r["tone"])

    # 7. Domestic EU, registered and unregistered
    r = assess("DE", "DE", True, "services")
    check("de domestic charges 19", "19%" in r["headline"], r["headline"])
    r = assess("DE", "DE", True, "services", registered=False)
    check("de domestic unregistered warns", r["tone"] == "warn", r["tone"])
    check("de domestic unregistered no vat", "do not show VAT" in stat(r, "Tax to charge"), stat(r, "Tax to charge"))

    # 8. EU -> US
    r = assess("NL", "US", True, "services")
    check("eu to us outside scope", "outside the scope" in r["wording"]["text"].lower(), r["wording"]["text"])
    check("eu to us art44", "Article 44" in r["wording"]["text"], r["wording"]["text"])
    r = assess("NL", "US", False, "goods")
    check("eu to us goods export", "Article 146" in r["wording"]["text"], r["wording"]["text"])
    check("eu to us goods zero", "0%" in stat(r, "Tax to charge"), stat(r, "Tax to charge"))

    # 9. Non-EU -> EU
    r = assess("US", "DE", False, "digital")
    check("us to eu b2c digital register", r["tone"] == "action", r["tone"])
    check("us to eu b2c digital rate", "19%" in stat(r, "Tax to charge"), stat(r, "Tax to charge"))
    check("us to eu b2c non-union oss", "non-union" in all_text(r), all_text(r)[:160])
    r = assess("US", "DE", True, "services", "DE123456789")
    check("us to eu b2b reverse charge", "Reverse charge" in r["wording"]["text"], r["wording"]["text"])
    check("us to eu b2b customer id", "Required" in stat(r, "Customer VAT ID"), stat(r, "Customer VAT ID"))
    r = assess("US", "DE", True, "goods", "DE123456789")
    check("us to eu goods import vat", "import" in all_text(r), all_text(r)[:160])

    # 10. UK paths
    r = assess("GB", "DE", True, "services", "DE123456789")
    check("uk to eu b2b reverse", "Reverse charge" in r["wording"]["text"], r["wording"]["text"])
    check("uk to eu zero rated export note", "zero-rated export" in r["summary"], r["summary"])
    r = assess("US", "GB", True, "services", "GB123456789")
    check("us to uk b2b hmrc", "HMRC" in r["wording"]["text"], r["wording"]["text"])
    r = assess("US", "GB", False, "digital")
    check("us to uk b2c digital 20", "20%" in stat(r, "Tax to charge"), stat(r, "Tax to charge"))
    r = assess("GB", "GB", False, "digital")
    check("uk domestic 20", "20%" in r["headline"], r["headline"])

    # 11. US domestic
    r = assess("US", "US", True, "services")
    check("us domestic no vat", "No VAT" in stat(r, "Tax to charge"), stat(r, "Tax to charge"))
    check("us domestic nexus", "nexus" in r["summary"].lower(), r["summary"])

    # 12. Other jurisdictions
    r = assess("AU", "AU", False, "services")
    check("au domestic 10 gst", "10%" in r["headline"], r["headline"])
    r = assess("SG", "SG", False, "digital")
    check("sg domestic 9", "9%" in r["headline"], r["headline"])
    r = assess("CA", "US", True, "services")
    check("ca to us generic", r["tone"] in ("info", "ok", "warn"), r["tone"])

    # 13. Every country pair must return a complete result without throwing
    countries = [c["c"] for c in call("COUNTRIES")]
    check("country count", len(countries) >= 45, len(countries))
    broken = []
    for s in countries:
        for b in ("DE", "US", "GB", "NL", "AU"):
            for is_b2b in (True, False):
                for supply in ("services", "digital", "goods"):
                    try:
                        res = assess(s, b, is_b2b, supply)
                    except Exception as exc:  # noqa: BLE001
                        broken.append((s, b, is_b2b, supply, repr(exc)))
                        continue
                    if not (res.get("headline") and res.get("summary") and res.get("stat")
                            and res.get("fields") and res["badge"]["type"] in ("ok", "warn", "action", "info")):
                        broken.append((s, b, is_b2b, supply, "incomplete"))
    check("all country pairs return complete results", not broken, str(broken[:3]))

    # 14. Rates spot-check against published standard rates
    rates = {c["c"]: c["vat"] for c in call("COUNTRIES")}
    expected = {"DE": 19, "FR": 20, "NL": 21, "IT": 22, "ES": 21, "SE": 25, "HU": 27,
                "DK": 25, "FI": 25.5, "EE": 22, "RO": 21, "SK": 23, "GB": 20, "AU": 10,
                "SG": 9, "JP": 10, "CH": 8.1, "NO": 25, "CA": 5, "AE": 5, "IN": 18}
    for code, rate in expected.items():
        check(f"rate {code}", abs(rates.get(code, -1) - rate) < 0.001, rates.get(code))


# --------------------------------------------------------------- fee model
def expected_stripe(price, units, cogs, billing=False):
    pct = 0.029 + (0.007 if billing else 0)
    fee = price * pct + 0.30
    net = price - fee - cogs
    return round(net, 2), round(fee, 2)


def model(price, units, cogs=0, **kw):
    base = {
        "price": price, "units": units, "cogs": cogs,
        "stripe": True, "gumroad": True, "shopify": True, "etsy": True,
        "gumroadChannel": "direct", "shopifyPlan": "basic",
        "stripeBilling": False, "etsyOffsiteAds": False,
    }
    base.update(kw)
    return call("FEES.compute(" + json.dumps(base) + ")")


def row(result, name):
    for r in result["rows"]:
        if r["name"] == name:
            return r
    return None


def test_fees():
    price, units = 29, 100
    r = model(price, units)

    net, fee = expected_stripe(price, units, 0)
    s = row(r, "Stripe")
    check("stripe fee", abs(s["feesPerSale"] - fee) < 0.011, (s["feesPerSale"], fee))
    check("stripe net", abs(s["netPerSale"] - net) < 0.011, (s["netPerSale"], net))
    check("stripe monthly", abs(s["netMonthly"] - round(round(price - (price * 0.029 + 0.30), 2) * units, 2)) < 0.02, s["netMonthly"])

    g = row(r, "Gumroad")
    check("gumroad net 25.60", abs(g["netPerSale"] - 25.60) < 0.011, g["netPerSale"])
    check("gumroad take rate", abs(g["takeRate"] - 3.40 / 29) < 0.002, g["takeRate"])

    sh = row(r, "Shopify")
    expected_shop = 29 - (29 * 0.029 + 0.30 + 39 / units)
    check("shopify net with plan", abs(sh["netPerSale"] - round(expected_shop, 2)) < 0.011, (sh["netPerSale"], expected_shop))
    check("shopify allocates plan", abs(sh["allocatedFixed"] - 0.39) < 0.001, sh["allocatedFixed"])

    e = row(r, "Etsy")
    expected_etsy = 29 - (29 * 0.095 + 0.45)
    check("etsy net", abs(e["netPerSale"] - round(expected_etsy, 2)) < 0.011, (e["netPerSale"], expected_etsy))

    check("rows sorted by net", all(r["rows"][i]["netPerSale"] >= r["rows"][i + 1]["netPerSale"]
                                    for i in range(len(r["rows"]) - 1)), [x["netPerSale"] for x in r["rows"]])
    check("stripe is best at 100 units", r["best"]["name"] == "Stripe", r["best"]["name"])
    check("stripe break-even roas", abs(s["breakEvenRoas"] - 29 / net) < 0.005, s["breakEvenRoas"])
    check("break-even cpa equals contribution", abs(s["breakEvenCpa"] - net) < 0.011, s["breakEvenCpa"])

    # Discover takes 30%
    r = model(price, units, gumroadChannel="discover", stripe=False, shopify=False, etsy=False)
    g = row(r, "Gumroad")
    check("gumroad discover 30%", abs(g["feesPerSale"] - round(29 * 0.30, 2)) < 0.011, g["feesPerSale"])

    # Offsite Ads adds 15%
    r = model(price, units, etsyOffsiteAds=True)
    e = row(r, "Etsy")
    check("etsy offsite ads", abs(e["feesPerSale"] - round(29 * 0.245 + 0.45, 2)) < 0.02, e["feesPerSale"])

    # Stripe Billing adds 0.7%
    r = model(price, units, stripeBilling=True)
    check("stripe billing extra", abs(row(r, "Stripe")["feesPerSale"] - round(29 * 0.036 + 0.30, 2)) < 0.011,
          row(r, "Stripe")["feesPerSale"])

    # COGS reduces contribution and raises break-even ROAS
    r = model(price, units, cogs=5)
    s = row(r, "Stripe")
    check("cogs deducted", abs(s["netPerSale"] - (net - 5)) < 0.011, s["netPerSale"])
    check("cogs raises be roas", s["breakEvenRoas"] > 29 / net, s["breakEvenRoas"])

    # Zero units must not divide by zero
    r = model(price, 0)
    check("zero units no crash", r["rows"] and r["best"] is not None, r.get("rows"))

    # Loss-making price returns no ROAS
    r = model(1, 10, cogs=5)
    check("negative contribution", r["best"]["breakEvenRoas"] is None, r["best"]["breakEvenRoas"])

    # Shopify plan change moves its rate and cost
    r = model(price, 1000, shopifyPlan="grow")
    sh = row(r, "Shopify")
    check("grow plan rate", abs(sh["feesPerSale"] - round(29 * 0.027 + 0.30 + 0.105, 2)) < 0.02, sh["feesPerSale"])

    # Single platform selection
    r = model(price, units, stripe=False, shopify=False, etsy=False)
    check("single platform", len(r["rows"]) == 1 and r["rows"][0]["name"] == "Gumroad", [x["name"] for x in r["rows"]])


# --------------------------------------------------------------- checklist
def test_checklist():
    data = call("CHECKLIST.SECTIONS")
    ids = [i["id"] for s in data for i in s["items"]]
    check("32 items", len(ids) == 32, len(ids))
    check("unique ids", len(set(ids)) == len(ids), len(ids) - len(set(ids)))
    check("six sections", len(data) == 6, len(data))

    s = call("CHECKLIST.score({})")
    check("empty score 0", s["pct"] == 0, s["pct"])
    check("all open are remaining", s["remaining"] == 32, s["remaining"])
    check("blockers counted", len(s["blockers"]) == 8, [b["title"] if "title" in b else b["t"] for b in s["blockers"]])
    check("next three", len(s["next"]) == 3, len(s["next"]))
    check("next starts with blocker", s["next"][0]["sev"] == "blocker", s["next"][0]["sev"])

    everything = "{" + ",".join('"%s":true' % i for i in ids) + "}"
    s = call("CHECKLIST.score(" + everything + ")")
    check("full score 100", s["pct"] == 100, s["pct"])
    check("no blockers when done", not s["blockers"], s["blockers"])

    half = "{" + ",".join('"%s":true' % i for i in ids[:16]) + "}"
    s = call("CHECKLIST.score(" + half + ")")
    check("partial score in range", 0 < s["pct"] < 100, s["pct"])

    # weighted: tick only the eight 1-point items -> far less than 8/32 of the scale
    ones = [i["id"] for i in data and [x for sec in data for x in sec["items"]] if i["w"] == 1]
    only_ones = "{" + ",".join('"%s":true' % i for i in ones) + "}"
    s = call("CHECKLIST.score(" + only_ones + ")")
    check("weighting discriminates", s["pct"] < round(100 * len(ones) / 32), (s["pct"], len(ones)))

    sec = call("CHECKLIST.sectionScore(CHECKLIST.SECTIONS[0], {})")
    check("section score structure", sec["pct"] == 0 and sec["count"] == 6, sec)


if __name__ == "__main__":
    test_vat()
    test_fees()
    test_checklist()
    total = PASSES + len(FAILS)
    print(f"{PASSES}/{total} checks passed")
    if FAILS:
        print("\nFAILURES:")
        for f in FAILS:
            print(" -", f)
        sys.exit(1)
    print("logic: OK")
