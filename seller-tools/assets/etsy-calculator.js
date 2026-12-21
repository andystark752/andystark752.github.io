/**
 * SellerSheet Tools - Etsy Fee & Profit Margin Calculator + Reverse Pricing Solver
 * 100% client-side, UMD-compatible for browser and Node.js self-tests.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.EtsyCalculator = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var REGIONS = {
    US: {
      code: 'US',
      label: 'United States (3% + $0.25)',
      symbol: '$',
      currency: 'USD',
      paymentRate: 0.03,
      paymentFixed: 0.25,
      listingFee: 0.20,
      offsiteCap: 100
    },
    UK: {
      code: 'UK',
      label: 'United Kingdom (4% + £0.20)',
      symbol: '£',
      currency: 'GBP',
      paymentRate: 0.04,
      paymentFixed: 0.20,
      listingFee: 0.20,
      offsiteCap: 100
    },
    EU: {
      code: 'EU',
      label: 'European Union (4% + €0.30)',
      symbol: '€',
      currency: 'EUR',
      paymentRate: 0.04,
      paymentFixed: 0.30,
      listingFee: 0.20,
      offsiteCap: 100
    },
    AU: {
      code: 'AU',
      label: 'Australia (3% + A$0.25)',
      symbol: 'A$',
      currency: 'AUD',
      paymentRate: 0.03,
      paymentFixed: 0.25,
      listingFee: 0.20,
      offsiteCap: 100
    }
  };

  var TRANSACTION_RATE = 0.065;

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  /**
   * Solve for required Item Selling Price given a target profit margin fraction (e.g. 0 for break-even, 0.30 for 30%).
   * Accounts for Etsy's $100 Offsite Ads per-order cap.
   */
  function solveTargetItemPrice(params, targetMargin) {
    var region = REGIONS[params.region] || REGIONS.US;
    var shippingCharged = Math.max(0, Number(params.shippingCharged) || 0);
    var itemCost = Math.max(0, Number(params.itemCost) || 0);
    var actualShipping = Math.max(0, Number(params.actualShipping) || 0);
    var offsiteRate = Math.max(0, Number(params.offsiteAdsRate) || 0);

    var fixedBase = itemCost + actualShipping + region.listingFee + region.paymentFixed;
    var pctUncapped = TRANSACTION_RATE + region.paymentRate + offsiteRate;
    var denomUncapped = 1 - pctUncapped - targetMargin;

    var revenueUncapped = denomUncapped > 0 ? fixedBase / denomUncapped : Infinity;

    if (offsiteRate > 0 && revenueUncapped * offsiteRate > region.offsiteCap) {
      // Offsite Ads hits its $100 cap and becomes a fixed fee
      var pctCapped = TRANSACTION_RATE + region.paymentRate;
      var denomCapped = 1 - pctCapped - targetMargin;
      if (denomCapped <= 0) return null;
      var revenueCapped = (fixedBase + region.offsiteCap) / denomCapped;
      return round2(Math.max(0, revenueCapped - shippingCharged));
    }

    if (!isFinite(revenueUncapped) || denomUncapped <= 0) {
      return null;
    }

    return round2(Math.max(0, revenueUncapped - shippingCharged));
  }

  /**
   * Calculate full Etsy fee breakdown, profit, margin, and reverse pricing targets.
   */
  function calculateEtsyProfit(input) {
    var region = REGIONS[input.region] || REGIONS.US;
    var itemPrice = Math.max(0, Number(input.itemPrice) || 0);
    var shippingCharged = Math.max(0, Number(input.shippingCharged) || 0);
    var itemCost = Math.max(0, Number(input.itemCost) || 0);
    var actualShipping = Math.max(0, Number(input.actualShipping) || 0);
    var offsiteAdsRate = Math.max(0, Number(input.offsiteAdsRate) || 0);
    var targetMarginPct = input.targetMarginPct != null ? Number(input.targetMarginPct) : 30;
    if (isNaN(targetMarginPct) || targetMarginPct < 0) targetMarginPct = 30;

    var grossRevenue = round2(itemPrice + shippingCharged);
    var listingFee = region.listingFee;
    var transactionFee = round2(grossRevenue * TRANSACTION_RATE);
    var paymentFee = grossRevenue > 0 ? round2(grossRevenue * region.paymentRate + region.paymentFixed) : 0;
    var rawOffsiteFee = grossRevenue * offsiteAdsRate;
    var offsiteAdsFee = round2(Math.min(rawOffsiteFee, region.offsiteCap));

    var totalEtsyFees = round2(listingFee + transactionFee + paymentFee + offsiteAdsFee);
    var totalSellerCosts = round2(itemCost + actualShipping);
    var totalCost = round2(totalSellerCosts + totalEtsyFees);
    var netProfit = round2(grossRevenue - totalCost);
    var profitMarginPct = grossRevenue > 0 ? round2((netProfit / grossRevenue) * 100) : 0;
    var effectiveFeeRatePct = grossRevenue > 0 ? round2((totalEtsyFees / grossRevenue) * 100) : 0;
    var roiPct = totalSellerCosts > 0 ? round2((netProfit / totalSellerCosts) * 100) : 0;

    var breakEvenPrice = solveTargetItemPrice({
      region: region.code,
      shippingCharged: shippingCharged,
      itemCost: itemCost,
      actualShipping: actualShipping,
      offsiteAdsRate: offsiteAdsRate
    }, 0);

    var target30Price = solveTargetItemPrice({
      region: region.code,
      shippingCharged: shippingCharged,
      itemCost: itemCost,
      actualShipping: actualShipping,
      offsiteAdsRate: offsiteAdsRate
    }, 0.30);

    var customTargetPrice = solveTargetItemPrice({
      region: region.code,
      shippingCharged: shippingCharged,
      itemCost: itemCost,
      actualShipping: actualShipping,
      offsiteAdsRate: offsiteAdsRate
    }, targetMarginPct / 100);

    return {
      region: region,
      inputs: {
        itemPrice: itemPrice,
        shippingCharged: shippingCharged,
        itemCost: itemCost,
        actualShipping: actualShipping,
        offsiteAdsRate: offsiteAdsRate,
        targetMarginPct: targetMarginPct
      },
      grossRevenue: grossRevenue,
      listingFee: listingFee,
      transactionFee: transactionFee,
      paymentFee: paymentFee,
      offsiteAdsFee: offsiteAdsFee,
      totalEtsyFees: totalEtsyFees,
      totalSellerCosts: totalSellerCosts,
      totalCost: totalCost,
      netProfit: netProfit,
      profitMarginPct: profitMarginPct,
      effectiveFeeRatePct: effectiveFeeRatePct,
      roiPct: roiPct,
      breakEvenPrice: breakEvenPrice,
      target30Price: target30Price,
      customTargetPrice: customTargetPrice
    };
  }

  function fmtMoney(val, symbol) {
    if (val == null || isNaN(val)) return 'N/A';
    var neg = val < 0;
    var abs = Math.abs(val).toFixed(2);
    return (neg ? '-' : '') + symbol + abs;
  }

  function buildMarkdownReport(res) {
    var s = res.region.symbol;
    var lines = [
      '# Etsy Profit & Fee Calculation Sheet',
      '',
      '- **Region / Payment Tier:** ' + res.region.label,
      '- **Offsite Ads Rate:** ' + Math.round(res.inputs.offsiteAdsRate * 100) + '%',
      '',
      '| Line Item | Amount (' + res.region.currency + ') |',
      '| :--- | ---: |',
      '| Item Selling Price | ' + fmtMoney(res.inputs.itemPrice, s) + ' |',
      '| Shipping Charged to Buyer | ' + fmtMoney(res.inputs.shippingCharged, s) + ' |',
      '| **Gross Revenue** | **' + fmtMoney(res.grossRevenue, s) + '** |',
      '| Item Cost (COGS) | -' + fmtMoney(res.inputs.itemCost, s) + ' |',
      '| Actual Shipping & Packaging Cost | -' + fmtMoney(res.inputs.actualShipping, s) + ' |',
      '| Etsy Listing Fee | -' + fmtMoney(res.listingFee, s) + ' |',
      '| Etsy Transaction Fee (6.5%) | -' + fmtMoney(res.transactionFee, s) + ' |',
      '| Etsy Payment Processing Fee | -' + fmtMoney(res.paymentFee, s) + ' |',
      '| Etsy Offsite Ads Fee (' + Math.round(res.inputs.offsiteAdsRate * 100) + '%) | -' + fmtMoney(res.offsiteAdsFee, s) + ' |',
      '| **Total Cost (COGS + Shipping + Etsy Fees)** | **' + fmtMoney(res.totalCost, s) + '** |',
      '| **Net Profit** | **' + fmtMoney(res.netProfit, s) + '** |',
      '| **Profit Margin %** | **' + res.profitMarginPct.toFixed(2) + '%** |',
      '',
      '## Reverse Pricing Benchmarks',
      '- **Break-Even Minimum Item Price:** ' + (res.breakEvenPrice != null ? fmtMoney(res.breakEvenPrice, s) : 'Unreachable with current fees'),
      '- **Recommended Item Price for 30% Margin:** ' + (res.target30Price != null ? fmtMoney(res.target30Price, s) : 'Unreachable with current fees'),
      '',
      '_Generated locally via SellerSheet Tools (100% Client-Side)._'
    ];
    return lines.join('\n');
  }

  function buildCSVReport(res) {
    var rows = [
      ['Metric', 'Amount', 'Currency', 'Notes'],
      ['Item Selling Price', res.inputs.itemPrice.toFixed(2), res.region.currency, 'Buyer item subtotal'],
      ['Shipping Charged', res.inputs.shippingCharged.toFixed(2), res.region.currency, 'Shipping paid by buyer'],
      ['Gross Revenue', res.grossRevenue.toFixed(2), res.region.currency, 'Item price + shipping charged'],
      ['Item Cost (COGS)', res.inputs.itemCost.toFixed(2), res.region.currency, 'Materials and labor'],
      ['Actual Shipping Cost', res.inputs.actualShipping.toFixed(2), res.region.currency, 'Carrier label and packaging'],
      ['Listing Fee', res.listingFee.toFixed(2), res.region.currency, 'Per-listing renewal fee'],
      ['Transaction Fee (6.5%)', res.transactionFee.toFixed(2), res.region.currency, '6.5% of gross revenue'],
      ['Payment Processing Fee', res.paymentFee.toFixed(2), res.region.currency, res.region.label],
      ['Offsite Ads Fee', res.offsiteAdsFee.toFixed(2), res.region.currency, Math.round(res.inputs.offsiteAdsRate * 100) + '% capped at 100'],
      ['Total Etsy Fees', res.totalEtsyFees.toFixed(2), res.region.currency, res.effectiveFeeRatePct.toFixed(2) + '% of revenue'],
      ['Total Cost', res.totalCost.toFixed(2), res.region.currency, 'COGS + shipping + all Etsy fees'],
      ['Net Profit', res.netProfit.toFixed(2), res.region.currency, 'Gross revenue minus total cost'],
      ['Profit Margin %', res.profitMarginPct.toFixed(2) + '%', 'PCT', 'Net profit / gross revenue'],
      ['Break-Even Item Price', res.breakEvenPrice != null ? res.breakEvenPrice.toFixed(2) : 'N/A', res.region.currency, '0% net profit floor'],
      ['Target 30% Margin Price', res.target30Price != null ? res.target30Price.toFixed(2) : 'N/A', res.region.currency, 'Recommended listing price']
    ];
    return '\uFEFF' + rows.map(function (r) {
      return r.map(function (cell) {
        var str = String(cell);
        return /[",\r\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
      }).join(',');
    }).join('\r\n');
  }

  // Browser UI Controller
  function initUI() {
    if (typeof document === 'undefined') return;
    var form = document.getElementById('etsy-calc-form');
    if (!form) return;

    var elPrice = document.getElementById('etsy-item-price');
    var elShipCharged = document.getElementById('etsy-shipping-charged');
    var elItemCost = document.getElementById('etsy-item-cost');
    var elActualShip = document.getElementById('etsy-actual-shipping');
    var elOffsite = document.getElementById('etsy-offsite-ads');
    var elRegion = document.getElementById('etsy-region');
    var currencyPrefixes = document.querySelectorAll('.js-currency-symbol');

    var latestResult = null;

    function update() {
      var res = calculateEtsyProfit({
        itemPrice: elPrice.value,
        shippingCharged: elShipCharged.value,
        itemCost: elItemCost.value,
        actualShipping: elActualShip.value,
        offsiteAdsRate: parseFloat(elOffsite.value) || 0,
        region: elRegion.value
      });
      latestResult = res;
      var s = res.region.symbol;

      for (var i = 0; i < currencyPrefixes.length; i++) {
        currencyPrefixes[i].textContent = s;
      }

      document.getElementById('out-net-profit').textContent = fmtMoney(res.netProfit, s);
      document.getElementById('out-profit-margin').textContent = res.profitMarginPct.toFixed(2) + '%';
      document.getElementById('out-total-fees').textContent = fmtMoney(res.totalEtsyFees, s);
      document.getElementById('out-fee-rate').textContent = res.effectiveFeeRatePct.toFixed(1) + '% of order';
      document.getElementById('out-breakeven').textContent = res.breakEvenPrice != null ? fmtMoney(res.breakEvenPrice, s) : 'N/A';
      document.getElementById('out-target30').textContent = res.target30Price != null ? fmtMoney(res.target30Price, s) : 'N/A';

      var profitCard = document.getElementById('kpi-card-profit');
      profitCard.className = 'kpi-card ' + (res.netProfit >= 0 ? 'kpi-good' : 'kpi-error');

      // Breakdown table rows
      document.getElementById('tbl-revenue').textContent = fmtMoney(res.grossRevenue, s);
      document.getElementById('tbl-cogs').textContent = '-' + fmtMoney(res.inputs.itemCost, s);
      document.getElementById('tbl-actual-ship').textContent = '-' + fmtMoney(res.inputs.actualShipping, s);
      document.getElementById('tbl-listing-fee').textContent = '-' + fmtMoney(res.listingFee, s);
      document.getElementById('tbl-trans-fee').textContent = '-' + fmtMoney(res.transactionFee, s);
      document.getElementById('tbl-pay-fee').textContent = '-' + fmtMoney(res.paymentFee, s);
      document.getElementById('tbl-pay-label').textContent = 'Payment Processing (' + res.region.label + ')';
      document.getElementById('tbl-offsite-fee').textContent = '-' + fmtMoney(res.offsiteAdsFee, s);
      document.getElementById('tbl-offsite-label').textContent = 'Offsite Ads Fee (' + Math.round(res.inputs.offsiteAdsRate * 100) + '%)';
      document.getElementById('tbl-total-cost').textContent = fmtMoney(res.totalCost, s);
      document.getElementById('tbl-net-profit').textContent = fmtMoney(res.netProfit, s);

      // Stacked visual bar
      var bar = document.getElementById('etsy-stacked-bar');
      if (res.grossRevenue > 0) {
        var cogsPct = Math.min(100, (res.totalSellerCosts / res.grossRevenue) * 100);
        var feesPct = Math.min(100 - cogsPct, (res.totalEtsyFees / res.grossRevenue) * 100);
        var profPct = Math.max(0, 100 - cogsPct - feesPct);
        if (res.netProfit >= 0) {
          bar.innerHTML =
            '<div class="bar-seg-cogs" style="width:' + cogsPct.toFixed(1) + '%" title="COGS & Shipping"></div>' +
            '<div class="bar-seg-fees" style="width:' + feesPct.toFixed(1) + '%" title="Etsy Fees"></div>' +
            '<div class="bar-seg-profit" style="width:' + profPct.toFixed(1) + '%" title="Net Profit"></div>';
        } else {
          bar.innerHTML = '<div class="bar-seg-loss" style="width:100%" title="Net Loss"></div>';
        }
      } else {
        bar.innerHTML = '';
      }
    }

    var inputs = [elPrice, elShipCharged, elItemCost, elActualShip, elOffsite, elRegion];
    for (var k = 0; k < inputs.length; k++) {
      inputs[k].addEventListener('input', update);
      inputs[k].addEventListener('change', update);
    }

    document.getElementById('btn-export-md').addEventListener('click', function () {
      if (!latestResult) return;
      var md = buildMarkdownReport(latestResult);
      window.SellerSheet.triggerDownload(md, 'etsy-profit-sheet.md', 'text/markdown;charset=utf-8');
      window.SellerSheet.showToast('Exported etsy-profit-sheet.md');
    });

    document.getElementById('btn-copy-md').addEventListener('click', function () {
      if (!latestResult) return;
      var md = buildMarkdownReport(latestResult);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(md).then(function () {
          window.SellerSheet.showToast('Markdown profit sheet copied to clipboard!');
        });
      }
    });

    document.getElementById('btn-export-csv').addEventListener('click', function () {
      if (!latestResult) return;
      var csv = buildCSVReport(latestResult);
      window.SellerSheet.triggerDownload(csv, 'etsy-profit-sheet.csv', 'text/csv;charset=utf-8');
      window.SellerSheet.showToast('Exported etsy-profit-sheet.csv (UTF-8 BOM)');
    });

    update();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initUI);
    } else {
      initUI();
    }
  }

  return {
    REGIONS: REGIONS,
    TRANSACTION_RATE: TRANSACTION_RATE,
    calculateEtsyProfit: calculateEtsyProfit,
    solveTargetItemPrice: solveTargetItemPrice,
    buildMarkdownReport: buildMarkdownReport,
    buildCSVReport: buildCSVReport
  };
});
