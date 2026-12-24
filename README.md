# Indie Toolkit — free tools for people who sell their own work

Static site, no build step, no dependencies, no analytics. Served by GitHub Pages at
**https://andystark752.github.io**.

## What is here

| Page | What it does |
| --- | --- |
| `index.html` | Hub: the three tools, why they exist, FAQ. |
| `chroma-bts/` | Chroma Awards S2 behind-the-scenes showcase (self-contained HTML + `assets/`). |
| `games/konbini24-midnight-shift/` | KONBINI 24 — Midnight Shift browser game (self-contained HTML + `assets/`). |
| `tools/invoice-vat-checker.html` | Seller/buyer country + B2B/B2C → required invoice fields, VAT treatment, reverse-charge or exemption wording, VAT ID format check. |
| `tools/platform-fee-calculator.html` | Stripe vs Gumroad vs Shopify vs Etsy net payout per sale, take rate, monthly net, break-even ROAS and CPA. |
| `tools/saas-launch-checklist.html` | 32 weighted pre-launch checks in six sections, scored, persisted in `localStorage`, export to Markdown. |
| `about.html` | Who built it, how the numbers were verified, what is deliberately left out. |
| `404.html`, `robots.txt`, `sitemap.xml` | Housekeeping. |

## Store links

One store, `https://neomark7.gumroad.com`. Named products link straight to their own page:

| Product | URL | Price |
| --- | --- | --- |
| E-Commerce Seller Ops Bundle (two kits) | `/l/indie-builder-seller-bundle` | $45 (save $13 on $58) |
| OrderDocs CSV Studio | `/l/orderdocs-csv-studio` | $29 |
| 2026 Multi-Platform Fee & Tariff Net Profit Workbook | `/l/ecom-profit-kit` | $29 |
| Quote & Invoice Studio v2.0 | `/l/quote-invoice-studio` | $14 |
| Christmas Jeopardy (live until 26 Dec 2026) | `/l/christmas-jeopardy` | $4.99 |

The bundle is promoted on `index.html` (the `.bundle` block above the fold of the paid section)
and named at the end of each tool page. `tests/test_pages.py` allows only these five product
paths and the store root, so a new product needs its slug added there.

## Structure

```
assets/
  site.css        one stylesheet, light + dark via prefers-color-scheme
  app.js          country <select> filling, clipboard, escaping, debounce
  countries.js    45 jurisdictions: region, standard rate, tax name, ID format
  vat.js          rule engine for invoice/VAT scenarios (window.VAT.assess)
  fees.js         fee model and break-even maths (window.FEES.compute)
  checklist.js    checklist data, scoring and storage
```

Each page loads only the scripts it needs and renders its result on every input change —
there is no server, no API and no network request after the page loads.

## Rules and rates

All rates were read from the primary source on **17 December 2026** and are linked from
each tool page:

- Stripe 2.9% + $0.30 domestic cards; Billing 0.7%; Invoicing 0.4%
- Gumroad 10% + $0.50 direct, 30% through Discover; merchant of record since 1 Jan 2025
- Shopify Basic $39/mo, Grow $105/mo, Advanced $399/mo; card rates 2.9% / 2.7% / 2.5% + $0.30
- Etsy 6.5% transaction + 3% + $0.25 US processing + $0.20 listing; Offsite Ads 15% (12% above $10k/yr)
- VAT Directive 2006/112/EC Art. 44–45, 138, 146, 196, 226; EU OSS €10,000 threshold;
  UK £90,000 registration threshold

The model assumes a US seller taking USD on a domestic card. Changing country changes the
card fee, the fixed fee and the tax obligations — the pages say so where it matters.

## Tests

```
python3 tests/test_logic.py     # rules and fee maths, run in a real browser via Playwright
python3 tests/test_pages.py     # loads every page, checks console errors, 390px overflow, links
```

Both scripts serve the directory over `http.server`, drive Chromium with Playwright and
exit non-zero on failure. They write nothing into the site.

## Local preview

```
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy

Push to `main` of `andystark752/andystark752.github.io`. GitHub Pages serves the repository
root from `main` (`.nojekyll` keeps files starting with `_` as they are).
