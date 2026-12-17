/* Platform fee and break-even ROAS model.
   Rates as published by each platform, checked 17 December 2026.
   Assumes a US seller charging a domestic card in USD. */

(function () {
  "use strict";

  var PLANS = {
    basic: { name: "Basic", price: 39, rate: 0.029, fixed: 0.30 },
    grow: { name: "Grow", price: 105, rate: 0.027, fixed: 0.30 },
    advanced: { name: "Advanced", price: 399, rate: 0.025, fixed: 0.30 }
  };

  function round2(x) { return Math.round((x + Number.EPSILON) * 100) / 100; }

  function money(x) {
    if (x === null || x === undefined || !isFinite(x)) return "—";
    return (x < 0 ? "-$" : "$") + Math.abs(round2(x)).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function compute(o) {
    var price = Math.max(0, Number(o.price) || 0);
    var units = Math.max(0, Number(o.units) || 0);
    var cogs = Math.max(0, Number(o.cogs) || 0);
    var rows = [];

    function push(row) {
      row.feeFixed = round2(row.feeFixed);
      row.monthlyFixed = round2(row.monthlyFixed || 0);
      var allocated = units > 0 ? row.monthlyFixed / units : 0;
      var fees = price * row.feePct + row.feeFixed + allocated;
      var net = price - fees - cogs;
      var contribution = net; /* profit per order before ad spend */
      row.allocatedFixed = round2(allocated);
      row.feesPerSale = round2(fees);
      row.netPerSale = round2(net);
      row.contribution = round2(contribution);
      row.takeRate = price > 0 ? fees / price : 0;
      row.netMonthly = round2(row.netPerSale * units);
      row.breakEvenRoas = contribution > 0 && price > 0 ? price / contribution : null;
      row.breakEvenCpa = contribution > 0 ? contribution : null;
      row.margin = price > 0 ? net / price : 0;
      rows.push(row);
    }

    if (o.stripe) {
      var stripePct = 0.029 + (o.stripeBilling ? 0.007 : 0);
      push({
        key: "stripe",
        name: "Stripe",
        sub: "Direct card payment" + (o.stripeBilling ? " + Billing 0.7%" : ""),
        feePct: stripePct,
        feeFixed: 0.30,
        monthlyFixed: 0,
        notes: o.stripeBilling
          ? "2.9% + 30¢ payments, plus 0.7% Billing for subscriptions. Invoicing is 0.4% instead."
          : "2.9% + 30¢ on domestic cards. You are the merchant of record, so EU/UK VAT and US sales tax are your problem."
      });
    }

    if (o.gumroad) {
      var discover = o.gumroadChannel === "discover";
      push({
        key: "gumroad",
        name: "Gumroad",
        sub: discover ? "Sold through Discover" : "Sold via your own link",
        feePct: discover ? 0.30 : 0.10,
        feeFixed: discover ? 0 : 0.50,
        monthlyFixed: 0,
        notes: discover
          ? "30% flat when a new customer finds you in Gumroad Discover. No fixed 50¢."
          : "10% + 50¢ per sale on your own profile or direct links. Merchant of record: Gumroad files the sales tax and VAT."
      });
    }

    if (o.shopify) {
      var plan = PLANS[o.shopifyPlan] || PLANS.basic;
      push({
        key: "shopify",
        name: "Shopify",
        sub: plan.name + " + Shopify Payments",
        feePct: plan.rate,
        feeFixed: plan.fixed,
        monthlyFixed: plan.price,
        notes: plan.name + " is $" + plan.price + "/mo with " + (plan.rate * 100).toFixed(1) + "% + 30¢. A third-party gateway adds 2% / 1% / 0.5% depending on plan."
      });
    }

    if (o.etsy) {
      var pct = 0.065 + 0.03 + (o.etsyOffsiteAds ? 0.15 : 0);
      push({
        key: "etsy",
        name: "Etsy",
        sub: "Digital listing" + (o.etsyOffsiteAds ? " + Offsite Ads" : ""),
        feePct: pct,
        feeFixed: 0.25 + 0.20,
        monthlyFixed: 0,
        notes: "6.5% transaction + 3% + 25¢ processing + 20¢ listing. Processing is charged on the order total including tax and shipping." + (o.etsyOffsiteAds ? " Offsite Ads adds 15% on orders they attribute (12% above $10k/yr)." : " Offsite Ads can add 15% on attributed orders unless you opt out under $10k/yr.")
      });
    }

    rows.sort(function (a, b) { return b.netPerSale - a.netPerSale; });
    if (rows.length) rows[0].best = true;

    var best = rows.length ? rows[0] : null;
    var gross = round2(price * units);
    var cheapest = rows.slice().sort(function (a, b) { return a.takeRate - b.takeRate; })[0] || null;

    return {
      price: price,
      units: units,
      cogs: cogs,
      gross: gross,
      rows: rows,
      best: best,
      cheapest: cheapest,
      monthNetBest: best ? best.netMonthly : 0
    };
  }

  /* Break-even ROAS for an arbitrary ad spend / revenue mix:
     ROAS = gross revenue / ad spend, so break-even ROAS = price / contribution. */
  function breakEven(price, fees, cogs) {
    var c = price - fees - cogs;
    return c > 0 ? price / c : null;
  }

  window.FEES = { compute: compute, PLANS: PLANS, money: money, breakEven: breakEven, round2: round2 };
})();
