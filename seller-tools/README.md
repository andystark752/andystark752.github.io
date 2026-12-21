# SellerSheet Tools v1.0

Static, zero-dependency, 100% client-side long-tail SEO utility suite for cross-border e-commerce sellers and bookkeepers.

## Pages Included
- `/` — Hub directory (`index.html`)
- `/shopify-csv-validator/` — Shopify CSV Product Import Validator & Auto-Fixer
- `/etsy-profit-calculator/` — Etsy Fee, Offsite Ads & Profit Margin Calculator (+ Reverse Pricing Solver)
- `/csv-excel-cleaner/` — CSV UTF-8 BOM Cleaner & Formula Injection Sanitizer

## Quick Configuration Before Deployment
1. **Domain (`SITE_BASE_URL`)**: Replace `https://andystark752.github.io/seller-tools` in:
   - `assets/config.js` (`SITE_BASE_URL`)
   - `sitemap.xml` and `robots.txt`
   - `<link rel="canonical">`, `og:url`, and JSON-LD `url` fields in the 4 HTML files
2. **Monetization Links**: Update `FIVERR_GIG_URL` and `GUMROAD_PRODUCT_URL` in `assets/config.js`.
3. **AdSense (Optional)**: Uncomment the `<!-- Google AdSense Slot ... -->` blocks below the tool panels when ready.

## Deploy Anywhere
- **Cloudflare Pages / GitHub Pages / Netlify**: Upload or push this folder directly as the publish root. No build step required.

## Run Local SEO & Logic Verification
```bash
python3 verify_seo.py
```
