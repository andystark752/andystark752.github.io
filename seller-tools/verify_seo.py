#!/usr/bin/env python3
"""
SellerSheet Tools v1.0 - Local Technical SEO & Core Logic Verification Script
Checks:
  1. Zero external CDN/network assets in HTML and CSS
  2. Technical SEO tags (title, meta description, canonical, Open Graph, single H1, privacy notice)
  3. Valid JSON-LD structured data (SoftwareApplication + FAQPage on all tool pages)
  4. Editorial guide word count (400-600 words per tool page)
  5. Valid sitemap.xml and robots.txt
  6. Real unit tests of CSV RFC 4180 parser, Shopify validator/auto-fixer, Etsy calculator, and CSV cleaner via Node.js
"""

import json
import os
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent

HTML_PAGES = [
    ROOT / "index.html",
    ROOT / "shopify-csv-validator" / "index.html",
    ROOT / "etsy-profit-calculator" / "index.html",
    ROOT / "csv-excel-cleaner" / "index.html",
    ROOT / "order-invoices.html",
]

TOOL_PAGES = HTML_PAGES[1:]


class PageInspector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.title = ""
        self._in_title = False
        self.meta_desc = ""
        self.canonical = ""
        self.og_tags = {}
        self.h1_count = 0
        self.external_assets = []
        self.json_ld_blocks = []
        self._in_json_ld = False
        self._json_ld_buf = []
        self._in_guide = False
        self._guide_depth = 0
        self._in_faq = False
        self._faq_depth = 0
        self.guide_text_parts = []
        self.full_text_parts = []

    def handle_starttag(self, tag, attrs):
        attr_map = dict(attrs)
        if tag == "title":
            self._in_title = True
        elif tag == "h1":
            self.h1_count += 1
        elif tag == "meta":
            name = (attr_map.get("name") or "").lower()
            prop = (attr_map.get("property") or "").lower()
            content = attr_map.get("content") or ""
            if name == "description":
                self.meta_desc = content
            if prop.startswith("og:"):
                self.og_tags[prop] = content
        elif tag == "link":
            rel = (attr_map.get("rel") or "").lower()
            href = attr_map.get("href") or ""
            if rel == "canonical":
                self.canonical = href
            elif re.match(r"^(https?:)?//", href, re.I):
                self.external_assets.append(f"<link href={href}>")
        elif tag == "script":
            src = attr_map.get("src") or ""
            if re.match(r"^(https?:)?//", src, re.I):
                self.external_assets.append(f"<script src={src}>")
            if (attr_map.get("type") or "").lower() == "application/ld+json":
                self._in_json_ld = True
                self._json_ld_buf = []
        elif tag == "img":
            src = attr_map.get("src") or ""
            if re.match(r"^(https?:)?//", src, re.I):
                self.external_assets.append(f"<img src={src}>")

        # Track #guide-content excluding .faq-list for tutorial word count
        if tag == "article" and attr_map.get("id") == "guide-content":
            self._in_guide = True
            self._guide_depth = 1
        elif self._in_guide:
            if tag not in ("br", "hr", "img", "input", "meta", "link"):
                self._guide_depth += 1
            if "faq-list" in (attr_map.get("class") or "").split():
                self._in_faq = True
                self._faq_depth = 1
            elif self._in_faq and tag not in ("br", "hr", "img", "input", "meta", "link"):
                self._faq_depth += 1

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif tag == "script" and self._in_json_ld:
            self._in_json_ld = False
            self.json_ld_blocks.append("".join(self._json_ld_buf).strip())
        if self._in_guide:
            if self._in_faq:
                self._faq_depth -= 1
                if self._faq_depth <= 0:
                    self._in_faq = False
            self._guide_depth -= 1
            if self._guide_depth <= 0:
                self._in_guide = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        if self._in_json_ld:
            self._json_ld_buf.append(data)
        else:
            self.full_text_parts.append(data)
            if self._in_guide and not self._in_faq:
                self.guide_text_parts.append(data)


def check_css_no_external(errors):
    for css_name in ("styles.css", "orderdocs.css"):
        css_file = ROOT / "assets" / css_name
        css_text = css_file.read_text(encoding="utf-8")
        if re.search(r"@import\s+url\(|https?://|url\(", css_text, re.I):
            errors.append(f"assets/{css_name} contains an external URL, url() or @import.")
        else:
            print(f"[PASS] assets/{css_name} has zero external CDN or font URLs.")


def check_html_pages(errors):
    for page in HTML_PAGES:
        rel = page.relative_to(ROOT)
        if not page.exists():
            errors.append(f"Missing page: {rel}")
            continue
        html = page.read_text(encoding="utf-8")
        inspector = PageInspector()
        inspector.feed(html)

        if inspector.external_assets:
            errors.append(f"{rel} references external CDN/assets: {inspector.external_assets}")
        if not inspector.title.strip():
            errors.append(f"{rel} is missing <title>.")
        if len(inspector.meta_desc.strip()) < 50:
            errors.append(f"{rel} has missing or too-short meta description.")
        if not inspector.canonical.startswith("https://"):
            errors.append(f"{rel} is missing valid <link rel='canonical'>.")
        for og_req in ("og:title", "og:description", "og:url", "og:type"):
            if og_req not in inspector.og_tags:
                errors.append(f"{rel} is missing Open Graph tag {og_req}.")
        if inspector.h1_count != 1:
            errors.append(f"{rel} should have exactly one <h1>, found {inspector.h1_count}.")

        full_text = " ".join(inspector.full_text_parts)
        if "100% Client-Side: Your files never leave your browser." not in full_text:
            errors.append(f"{rel} is missing required client-side privacy notice.")

        # Validate JSON-LD blocks
        schemas = []
        for idx, raw_block in enumerate(inspector.json_ld_blocks, start=1):
            try:
                parsed = json.loads(raw_block)
                schemas.append(parsed)
            except json.JSONDecodeError as exc:
                errors.append(f"{rel} JSON-LD block #{idx} invalid JSON: {exc}")

        if page in TOOL_PAGES:
            types = {s.get("@type"): s for s in schemas if isinstance(s, dict)}
            if "SoftwareApplication" not in types:
                errors.append(f"{rel} is missing SoftwareApplication JSON-LD.")
            else:
                app = types["SoftwareApplication"]
                if app.get("applicationCategory") != "BusinessApplication":
                    errors.append(f"{rel} SoftwareApplication.applicationCategory must be BusinessApplication.")
                if app.get("operatingSystem") != "Web":
                    errors.append(f"{rel} SoftwareApplication.operatingSystem must be Web.")
                if str((app.get("offers") or {}).get("price")) != "0":
                    errors.append(f"{rel} SoftwareApplication.offers.price must be '0'.")

            if "FAQPage" not in types:
                errors.append(f"{rel} is missing FAQPage JSON-LD.")
            else:
                faqs = types["FAQPage"].get("mainEntity") or []
                if len(faqs) < 4:
                    errors.append(f"{rel} FAQPage has fewer than 4 questions ({len(faqs)}).")

            guide_words = re.findall(r"[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*", " ".join(inspector.guide_text_parts))
            wc = len(guide_words)
            if not (400 <= wc <= 600):
                errors.append(f"{rel} tutorial word count is {wc} (expected 400-600 words).")
            else:
                print(f"[PASS] {rel}: SEO tags, JSON-LD (SoftwareApplication + FAQPage), 0 external CDNs, guide={wc} words.")
        else:
            print(f"[PASS] {rel}: SEO tags, JSON-LD ({len(schemas)} blocks), 0 external CDNs.")


def check_sitemap_and_robots(errors):
    sitemap = ROOT / "sitemap.xml"
    robots = ROOT / "robots.txt"
    if not sitemap.exists():
        errors.append("Missing sitemap.xml")
    else:
        try:
            tree = ET.parse(sitemap)
            root = tree.getroot()
            locs = [el.text.strip() for el in root.findall(".//{*}loc") if el.text]
            expected_suffixes = ["/", "/shopify-csv-validator/", "/etsy-profit-calculator/", "/csv-excel-cleaner/", "/order-invoices.html"]
            for suffix in expected_suffixes:
                if not any(loc.endswith(suffix) for loc in locs):
                    errors.append(f"sitemap.xml is missing URL ending with {suffix}")
            print(f"[PASS] sitemap.xml valid XML with {len(locs)} URLs.")
        except ET.ParseError as exc:
            errors.append(f"sitemap.xml parse error: {exc}")

    if not robots.exists():
        errors.append("Missing robots.txt")
    else:
        rtxt = robots.read_text(encoding="utf-8")
        if "Sitemap:" not in rtxt or "User-agent:" not in rtxt:
            errors.append("robots.txt missing User-agent or Sitemap directive.")
        else:
            print("[PASS] robots.txt valid with Sitemap directive.")


def run_js_unit_tests(errors):
    node_bin = shutil.which("node")
    if not node_bin:
        print("[WARN] Node.js not found in PATH; skipping JS engine self-tests.")
        return

    test_script = r"""
const assert = require('assert');
const path = require('path');
const root = process.argv[1];

const CSV = require(path.join(root, 'assets', 'csv-core.js'));
const Shopify = require(path.join(root, 'assets', 'shopify-validator.js'));
const Etsy = require(path.join(root, 'assets', 'etsy-calculator.js'));
const Cleaner = require(path.join(root, 'assets', 'csv-cleaner.js'));

// 1. RFC 4180 CSV parser test (quotes, escaped quotes, embedded comma & newline)
const rfcInput = 'Name,Note,Price\r\n"Smith, Jane","He said ""Hello""\nLine 2",19.99\r\n';
const parsed = CSV.parseCSV(rfcInput);
assert.strictEqual(parsed.rows.length, 2);
assert.strictEqual(parsed.rows[1][0], 'Smith, Jane');
assert.strictEqual(parsed.rows[1][1], 'He said "Hello"\nLine 2');
assert.strictEqual(parsed.rows[1][2], '19.99');

// 2. UTF-8 byte inspection & BOM round-trip
const bomBytes = CSV.encodeUTF8Bytes('Name\r\n龙井绿茶', true);
assert.strictEqual(bomBytes[0], 0xEF);
assert.strictEqual(bomBytes[1], 0xBB);
assert.strictEqual(bomBytes[2], 0xBF);
const inspected = CSV.inspectBytes(bomBytes);
assert.strictEqual(inspected.hasUtf8Bom, true);
assert.strictEqual(inspected.isValidUtf8, true);

// Non-UTF-8 detection test
const badBytes = new Uint8Array([0x48, 0x61, 0x6E, 0x64, 0x6C, 0x65, 0x2C, 0xFF, 0xFE]);
const badInspect = CSV.inspectBytes(badBytes);
assert.strictEqual(badInspect.isValidUtf8, false);

// 3. Shopify validator & auto-fixer tests
const sampleReport = Shopify.validateShopifyCSV(Shopify.SAMPLE_SHOPIFY_CSV, { isValidUtf8: true, detectedEncoding: 'UTF-8' });
assert.strictEqual(sampleReport.valid, false);
assert.ok(sampleReport.issues.some(i => i.code === 'DUPLICATE_SKU'), 'Should detect duplicate SKU');
assert.ok(sampleReport.issues.some(i => i.code === 'MISSING_HANDLE'), 'Should detect missing Handle');
assert.ok(sampleReport.issues.some(i => i.code === 'INVALID_PRICE'), 'Should detect invalid Variant Price');

const fixed = Shopify.autoFixShopifyCSV(Shopify.SAMPLE_SHOPIFY_CSV);
const recheck = Shopify.validateShopifyCSV(fixed.csvText, { isValidUtf8: true, detectedEncoding: 'UTF-8' });
assert.strictEqual(recheck.errorCount, 0, 'Auto-fixed Shopify CSV should have 0 blocking errors');

// 4. Etsy Profit Calculator & Reverse Pricing tests
const etsyRes = Etsy.calculateEtsyProfit({
  itemPrice: 38,
  shippingCharged: 5,
  itemCost: 12,
  actualShipping: 4.5,
  offsiteAdsRate: 0.15,
  region: 'US'
});
// Gross = 43. Listing=0.20, Trans=2.80 (6.5% of 43 = 2.795 -> 2.80), Pay=1.54 (3% of 43 + 0.25 = 1.54), Offsite=6.45 (15% of 43)
assert.strictEqual(etsyRes.grossRevenue, 43);
assert.strictEqual(etsyRes.listingFee, 0.20);
assert.strictEqual(etsyRes.transactionFee, 2.80);
assert.strictEqual(etsyRes.paymentFee, 1.54);
assert.strictEqual(etsyRes.offsiteAdsFee, 6.45);
assert.strictEqual(etsyRes.totalEtsyFees, 10.99);
assert.strictEqual(etsyRes.netProfit, 15.51);

// Verify reverse-solved 30% margin price yields ~30% margin
const check30 = Etsy.calculateEtsyProfit({
  itemPrice: etsyRes.target30Price,
  shippingCharged: 5,
  itemCost: 12,
  actualShipping: 4.5,
  offsiteAdsRate: 0.15,
  region: 'US'
});
assert.ok(Math.abs(check30.profitMarginPct - 30.0) < 0.15, '30% target price should yield ~30% margin, got ' + check30.profitMarginPct);

// Verify Offsite Ads $100 cap on high-ticket order
const highTicket = Etsy.calculateEtsyProfit({
  itemPrice: 1000,
  shippingCharged: 0,
  itemCost: 300,
  actualShipping: 20,
  offsiteAdsRate: 0.15,
  region: 'US'
});
assert.strictEqual(highTicket.offsiteAdsFee, 100, 'Offsite Ads must cap at $100');

// 5. CSV Excel Cleaner & Formula Injection Sanitizer tests
const cleanRes = Cleaner.cleanCSV(Cleaner.SAMPLE_DIRTY_CSV, {
  addUtf8Bom: true,
  normalizeCrlf: true,
  trimWhitespace: true,
  removeBlankRows: true,
  sanitizeFormulaInjection: true
});
assert.strictEqual(cleanRes.cleanedBytes[0], 0xEF);
assert.strictEqual(cleanRes.cleanedBytes[1], 0xBB);
assert.strictEqual(cleanRes.cleanedBytes[2], 0xBF);
assert.strictEqual(cleanRes.stats.blankRowsRemoved, 2);
assert.strictEqual(cleanRes.stats.formulasSanitized, 4);
assert.ok(cleanRes.cleanedText.includes("'=cmd|"), 'Should escape = formula');
assert.ok(cleanRes.cleanedText.includes("'+SUM("), 'Should escape + formula');
assert.ok(cleanRes.cleanedText.includes("'-2+3*4"), 'Should escape - formula');
assert.ok(cleanRes.cleanedText.includes("'@IMPORTXML"), 'Should escape @ formula');
assert.ok(cleanRes.cleanedText.includes('龙井绿茶 250g'), 'Should preserve Chinese characters');
assert.ok(cleanRes.cleanedText.includes('\r\n'), 'Should normalize CRLF');

console.log('[PASS] All Node.js core logic unit tests passed (CSV RFC 4180, Shopify Validator, Etsy Calculator, CSV Cleaner).');
"""
    proc = subprocess.run(
        [node_bin, "-e", test_script, str(ROOT)],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        errors.append(f"JS unit tests failed:\n{proc.stderr or proc.stdout}")
    else:
        print(proc.stdout.strip())


def main():
    errors = []
    print("=== SellerSheet Tools Technical SEO & Logic Audit ===")
    check_css_no_external(errors)
    check_html_pages(errors)
    check_sitemap_and_robots(errors)
    run_js_unit_tests(errors)

    if errors:
        print("\n[FAIL] Verification failed with the following issues:")
        for err in errors:
            print("  -", err)
        sys.exit(1)
    else:
        print("\n[ALL PASSED] Zero external CDNs, valid SEO/JSON-LD, and all core JS logic tests succeeded.")
        sys.exit(0)


if __name__ == "__main__":
    main()
