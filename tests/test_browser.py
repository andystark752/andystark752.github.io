#!/usr/bin/env python3
"""Browser tests: console errors, rendering, interaction, and 390px layout.

    PLAYWRIGHT_BROWSERS_PATH=/workspace/.cache/ms-playwright python3 tests/test_browser.py
"""

import functools
import http.server
import os
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "tests", "shots")
PAGES = [
    ("index.html", ""),
    ("tools/invoice-vat-checker.html", ""),
    ("tools/platform-fee-calculator.html", ""),
    ("tools/saas-launch-checklist.html", ""),
    ("about.html", ""),
    ("404.html", ""),
]

FAILS = []
PASSES = 0


def check(name, cond, detail=""):
    global PASSES
    if cond:
        PASSES += 1
    else:
        FAILS.append(f"{name}: {detail}")


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    handler = functools.partial(Quiet, directory=ROOT)
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def overflow_report(page):
    return page.evaluate(
        """() => {
        const vw = document.documentElement.clientWidth;
        const bad = [];
        document.querySelectorAll('body *').forEach(el => {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') return;
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) return;
          if (r.right > vw + 1 && !el.closest('.table-scroll')) {
            bad.push({tag: el.tagName, cls: el.className && String(el.className).slice(0, 40),
                      right: Math.round(r.right), w: Math.round(r.width)});
          }
        });
        return {
          vw,
          docScroll: document.documentElement.scrollWidth,
          bodyScroll: document.body.scrollWidth,
          bad: bad.slice(0, 6)
        };
      }"""
    )


def main():
    os.makedirs(SHOTS, exist_ok=True)
    httpd, base = serve()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()

            # ---------------- desktop pass
            ctx = browser.new_context(viewport={"width": 1280, "height": 900})
            page = ctx.new_page()
            errors = []
            page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))

            for rel, _ in PAGES:
                errors.clear()
                page.goto(f"{base}/{rel}", wait_until="networkidle")
                page.wait_for_timeout(150)
                check(f"{rel} no js errors", not errors, errors[:3])
                check(f"{rel} h1 visible", page.locator("h1").first.is_visible(), "h1 hidden")
                page.screenshot(path=os.path.join(SHOTS, rel.replace("/", "_").replace(".html", "") + "-desktop.png"),
                                full_page=True)

            # ---------------- VAT checker behaviour
            errors.clear()
            page.goto(f"{base}/tools/invoice-vat-checker.html", wait_until="networkidle")
            card = page.locator(".result-card")
            check("vat default renders", card.count() == 1, card.count())
            text = page.locator(".result-head").inner_text()
            check("vat default is NL->DE b2b", "netherlands" in text.lower() and "germany" in text.lower(), text[:90])
            check("vat default asks for the vat id", "VAT ID" in text or "VAT ID required" in page.locator(".result-card").inner_text(), text[:90])
            check("vat default still previews the wording", page.locator("#wordingbox").count() == 1, "no wording")
            check("vat default wording cites 196", "Article 196" in page.locator("#wordingbox").inner_text(), "no art 196")

            page.fill("#buyervat", "DE123456789")
            page.wait_for_timeout(150)
            text = page.locator(".result-head").inner_text()
            check("vat valid id gives reverse charge", "Reverse charge" in text, text[:90])
            check("vat wording carries the id", "DE123456789" in page.locator("#wordingbox").inner_text(), "missing id")

            page.select_option("#buyer", "US")
            page.wait_for_timeout(120)
            check("vat us buyer updates", "outside the scope" in page.locator(".result-head").inner_text().lower()
                  or "outside" in page.locator(".result-card").inner_text().lower(), "not updated")

            page.select_option("#buyer", "DE")
            page.select_option("#supply", "digital")
            page.check('input[name="ctype"][value="b2c"]')
            page.wait_for_timeout(120)
            body = page.locator(".result-card").inner_text()
            check("vat b2c mentions 10,000", "10,000" in body, body[:120])

            page.check('input[name="ctype"][value="b2b"]')
            page.select_option("#supply", "goods")
            page.wait_for_timeout(120)
            check("vat goods mentions 138", "138" in page.locator(".result-card").inner_text(), "no 138")

            page.select_option("#supply", "services")
            page.fill("#buyervat", "12345")
            page.wait_for_timeout(120)
            check("vat bad id flagged", "does not match the format" in page.locator(".result-card").inner_text(), "not flagged")
            check("vat bad id inline hint", "does not match" in page.locator("#vatformat").inner_text(), "no hint")

            page.fill("#buyervat", "DE123456789")
            page.wait_for_timeout(120)
            check("vat good id accepted", "looks like a valid" in page.locator("#vatformat").inner_text(),
                  page.locator("#vatformat").inner_text())

            # ---------------- fee calculator behaviour
            errors.clear()
            page.goto(f"{base}/tools/platform-fee-calculator.html", wait_until="networkidle")
            rows = page.locator("tbody tr")
            check("fee table has 4 channels", rows.count() == 4, rows.count())
            first_net = page.locator("tbody tr").first.locator("td").nth(2).inner_text()
            check("fee stripe net 27.86", "27.86" in first_net, first_net)
            page.fill("#price", "49")
            page.wait_for_timeout(300)
            after = page.locator("tbody tr").first.locator("td").nth(2).inner_text()
            check("fee price change recalculates", after != first_net, (first_net, after))
            page.select_option("#gumroad-channel", "discover")
            page.wait_for_timeout(150)
            check("fee gumroad discover updates", "30%" in page.locator(".result-card").inner_text(), "no 30%")

            # ---------------- checklist behaviour
            errors.clear()
            page.goto(f"{base}/tools/saas-launch-checklist.html", wait_until="networkidle")
            check("checklist 32 boxes", page.locator(".cl-item input").count() == 32,
                  page.locator(".cl-item input").count())
            check("checklist start 0%", page.locator("#score").inner_text().startswith("0"), page.locator("#score").inner_text())
            page.locator(".cl-item input").nth(0).check()
            page.wait_for_timeout(120)
            score = page.locator("#score").inner_text()
            check("checklist score moves", not score.startswith("0"), score)
            check("checklist next-three rendered", page.locator("#next-list li").count() == 3,
                  page.locator("#next-list li").count())
            page.reload(wait_until="networkidle")
            check("checklist persists", page.locator(".cl-item input").nth(0).is_checked(), "not persisted")
            check("checklist score persisted", page.locator("#score").inner_text() == score,
                  (page.locator("#score").inner_text(), score))

            # ---------------- mobile 390px
            m = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                    is_mobile=True, has_touch=True)
            mp = m.new_page()
            merr = []
            mp.on("console", lambda msg: merr.append(f"console.{msg.type}: {msg.text}") if msg.type == "error" else None)
            mp.on("pageerror", lambda e: merr.append(f"pageerror: {e}"))

            for rel, _ in PAGES:
                merr.clear()
                mp.goto(f"{base}/{rel}", wait_until="networkidle")
                mp.wait_for_timeout(200)
                rep = overflow_report(mp)
                check(f"mobile {rel} no h-scroll", rep["docScroll"] <= 391 and rep["bodyScroll"] <= 391, rep)
                check(f"mobile {rel} no element past edge", not rep["bad"], rep["bad"])
                check(f"mobile {rel} no js errors", not merr, merr[:2])
                mp.screenshot(path=os.path.join(SHOTS, rel.replace("/", "_").replace(".html", "") + "-390.png"),
                              full_page=True)

            # mobile interaction on the VAT page: result must not overflow
            mp.goto(f"{base}/tools/invoice-vat-checker.html", wait_until="networkidle")
            mp.select_option("#buyer", "US")
            mp.select_option("#supply", "goods")
            mp.check('input[name="ctype"][value="b2c"]')
            mp.wait_for_timeout(200)
            rep = overflow_report(mp)
            check("mobile vat result no overflow", rep["docScroll"] <= 391 and not rep["bad"], rep)

            browser.close()
    finally:
        httpd.shutdown()

    print(f"{PASSES}/{PASSES + len(FAILS)} checks passed")
    if FAILS:
        print("\nFAILURES:")
        for f in FAILS:
            print(" -", f)
        sys.exit(1)
    print("browser: OK")


if __name__ == "__main__":
    main()
