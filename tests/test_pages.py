#!/usr/bin/env python3
"""Static checks for the Indie Toolkit site: structure, SEO fields, links, assets.

    python3 tests/test_pages.py
"""

import os
import re
import sys
from html.parser import HTMLParser

import quickjs

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = [
    "index.html",
    "about.html",
    "404.html",
    "tools/invoice-vat-checker.html",
    "tools/platform-fee-calculator.html",
    "tools/saas-launch-checklist.html",
]
TOOL_PAGES = PAGES[3:]
STORE = "https://neomark7.gumroad.com"
BUNDLE = STORE + "/l/indie-builder-seller-bundle"
PRODUCTS = {
    "indie-builder-seller-bundle",
    "orderdocs-csv-studio",
    "ecom-profit-kit",
    "quote-invoice-studio",
    "christmas-jeopardy",
}
# Products promoted on the Indie Toolkit pages; Christmas Jeopardy lives in games/ instead.
PROMOTED = PRODUCTS - {"christmas-jeopardy"}
# Unpublished Gumroad products: no page may link to them any more.
UNPUBLISHED = {
    "indie-launch-kit",
    "sub-assassin-guard",
    "parcel-return-shield",
    "price-warranty-radar",
    "trip-cancel-desk",
}
LIFE_TOOL_PAGES = [
    "life-tools/index.html",
    "life-tools/subscription-burn-calculator.html",
    "life-tools/return-window-calculator.html",
    "life-tools/price-protection-warranty-tracker.html",
    "life-tools/travel-free-cancel-planner.html",
]
CONTEST_URLS = [
    "https://andystark752.github.io/chroma-bts/",
    "https://andystark752.github.io/games/konbini24-midnight-shift/",
]
# Gumroad's own pricing page is cited as a source, not linked as a shop entry.
SOURCE_URLS = {"https://gumroad.com/pricing"}

FAILS = []
PASSES = 0


def check(name, cond, detail=""):
    global PASSES
    if cond:
        PASSES += 1
    else:
        FAILS.append(f"{name}: {detail}")


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.metas = []
        self.links = []
        self.scripts = []
        self.h1 = 0
        self.h2 = 0
        self.html_attrs = {}
        self.in_title = False
        self.text = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "html":
            self.html_attrs = a
        elif tag == "title":
            self.in_title = True
        elif tag == "meta":
            self.metas.append(a)
        elif tag == "link":
            self.links.append(a)
        elif tag == "script":
            self.scripts.append(a)
        elif tag == "h1":
            self.h1 += 1
        elif tag == "h2":
            self.h2 += 1

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        else:
            self.text.append(data)


def meta(page, name):
    for m in page.metas:
        if m.get("name") == name or m.get("property") == name:
            return m.get("content", "")
    return None


def resolve(url):
    if url.startswith("http://") or url.startswith("https://"):
        return None
    if url.startswith("#") or url.startswith("mailto:"):
        return None
    clean = url.split("#")[0].split("?")[0]
    if not clean:
        return None
    if clean.startswith("/"):
        rel = clean.lstrip("/")
    else:
        rel = clean
    if rel == "" or rel.endswith("/"):
        rel = rel + "index.html"
    return rel


def gumroad_offender(markup):
    """First gumroad href that is neither the store root nor one of the live product pages."""
    for href in re.findall(r'href="([^"]+)"', markup):
        if "gumroad.com" not in href or href in SOURCE_URLS:
            continue
        if href in (STORE, STORE + "/"):
            continue
        m = re.fullmatch(re.escape(STORE) + r"/l/([a-z0-9-]+)", href)
        if not m or m.group(1) not in PRODUCTS:
            return href
    return ""


def main():
    parsed = {}
    for rel in PAGES:
        path = os.path.join(ROOT, rel)
        check(f"{rel} exists", os.path.isfile(path))
        with open(path, encoding="utf-8") as fh:
            html = fh.read()
        p = Page()
        p.feed(html)
        parsed[rel] = (p, html)
        # Script bodies are code, not markup: strip them before link/asset scans.
        markup = re.sub(r"<script\b[^>]*>.*?</script>", "", html, flags=re.S)

        check(f"{rel} lang", p.html_attrs.get("lang") == "en", p.html_attrs.get("lang"))
        check(f"{rel} one h1", p.h1 == 1, p.h1)
        check(f"{rel} title length", 25 <= len(p.title.strip()) <= 78, len(p.title.strip()))
        desc = meta(p, "description") or ""
        if rel != "404.html":
            check(f"{rel} description", 80 <= len(desc) <= 175, len(desc))
        has_canonical = bool(meta(p, "canonical") or [l for l in p.links if l.get("rel") == "canonical"])
        if rel != "404.html":
            check(f"{rel} canonical", has_canonical, "missing")
        else:
            check("404 noindex", meta(p, "robots") == "noindex", meta(p, "robots"))
        check(f"{rel} viewport", any(m.get("name") == "viewport" for m in p.metas), "missing")
        check(f"{rel} favicon", any(l.get("rel") == "icon" for l in p.links), "missing")
        check(f"{rel} stylesheet", any(l.get("rel") == "stylesheet" for l in p.links), "missing")
        check(f"{rel} no external scripts", not any((s.get("src") or "").startswith("http") for s in p.scripts),
              [s.get("src") for s in p.scripts])
        check(f"{rel} no external css", not any((l.get("href") or "").startswith("http") for l in p.links if l.get("rel") == "stylesheet"),
              "external css")
        if rel != "404.html":
            check(f"{rel} gumroad links valid",
                  "neomark7.gumroad.com" in markup and not gumroad_offender(markup),
                  gumroad_offender(markup) or "no store link")
        if rel != "404.html":
            check(f"{rel} og title", bool(meta(p, "og:title")), "missing")
            check(f"{rel} og image-less card ok", bool(meta(p, "twitter:card")), "missing")

        # internal links resolve
        if rel != "404.html":
            for href in re.findall(r'href="([^"]+)"', markup):
                target = resolve(href)
                if target and not target.startswith("http"):
                    if href.startswith("/"):
                        ok = os.path.isfile(os.path.join(ROOT, target))
                    else:
                        ok = os.path.isfile(os.path.join(ROOT, os.path.dirname(rel), target))
                    check(f"{rel} link {href}", ok, "missing file")
        # local assets referenced by src/href exist
        for src in re.findall(r'(?:src|href)="((?!http|#|mailto:)[^"]+\.(?:js|css|svg|png|xml))"', markup):
            base = ROOT if src.startswith("/") else os.path.join(ROOT, os.path.dirname(rel))
            check(f"{rel} asset {src}", os.path.isfile(os.path.join(base, src.lstrip('/'))), "missing")

    # script order: dependencies before users
    inv = parsed["tools/invoice-vat-checker.html"][1]
    check("vat page loads countries before vat.js", inv.index("countries.js") < inv.index("vat.js"), "order")
    fee_page = parsed["tools/platform-fee-calculator.html"][1]
    check("fee page loads fees.js", "assets/fees.js" in fee_page, "missing")
    chk_page = parsed["tools/saas-launch-checklist.html"][1]
    check("checklist page loads checklist.js", "assets/checklist.js" in chk_page, "missing")

    # nav consistency
    for rel, (p, html) in parsed.items():
        if rel == "404.html":
            continue
        for other in ("/tools/invoice-vat-checker.html", "/tools/platform-fee-calculator.html",
                      "/tools/saas-launch-checklist.html", "/about.html"):
            check(f"{rel} nav {other}", 'href="%s"' % other in html, "missing nav link")

    # The $45 bundle is promoted on the hub, named on every tool page, and priced consistently.
    idx = parsed["index.html"][1]
    check("index links the bundle", f'href="{BUNDLE}"' in idx, "missing bundle link")
    for claim in ("E-Commerce Seller Ops Bundle", "$45", "$58", "$13", "Save $13",
                  "OrderDocs CSV Studio", "2026 Multi-Platform Fee &amp; Tariff Net Profit Workbook"):
        check(f"index states {claim}", claim in idx, claim)
    for stale in ("Indie Builder", "$72", "Save $27", "indie-launch-kit", "three kits", "Three kits"):
        check(f"index drops stale {stale}", stale not in idx, stale)
    for rel in TOOL_PAGES:
        check(f"{rel} names the bundle", f'href="{BUNDLE}"' in parsed[rel][1], "missing bundle link")
    all_markup = "".join(html for _, html in parsed.values())
    for slug in sorted(PROMOTED):
        check(f"product linked: {slug}", f"/l/{slug}" in all_markup, "never linked")
    for slug in sorted(UNPUBLISHED):
        check(f"no stale link to {slug}", slug not in all_markup, "unpublished product linked")

    # Unpublished products must not be linked from any other page either.
    for rel in LIFE_TOOL_PAGES:
        path = os.path.join(ROOT, rel)
        check(f"{rel} exists", os.path.isfile(path))
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as fh:
            lt = fh.read()
        for slug in sorted(UNPUBLISHED):
            check(f"{rel} no stale link to {slug}", slug not in lt, "unpublished product linked")
        check(f"{rel} no stale $4.99 CTA", "$4.99" not in lt and "Offline Pro Pack" not in lt, "stale CTA")
    for rel in LIFE_TOOL_PAGES[1:]:
        path = os.path.join(ROOT, rel)
        if os.path.isfile(path):
            with open(path, encoding="utf-8") as fh:
                lt = fh.read()
            check(f"{rel} points to the seller hub",
                  "https://andystark752.github.io/seller-tools/" in lt, "missing hub link")

    # Christmas Jeopardy is still live until 26 Dec: its game page links the Gumroad product.
    jeopardy = os.path.join(ROOT, "games", "christmas-jeopardy", "index.html")
    check("games/christmas-jeopardy/index.html exists", os.path.isfile(jeopardy))
    if os.path.isfile(jeopardy):
        with open(jeopardy, encoding="utf-8") as fh:
            check("christmas-jeopardy links its product", "/l/christmas-jeopardy" in fh.read(), "missing")

    # Contest showcase pages are copied in with their assets and carry no 3D binaries or keys.
    for rel in ("chroma-bts/index.html", "games/konbini24-midnight-shift/index.html"):
        path = os.path.join(ROOT, rel)
        check(f"{rel} exists", os.path.isfile(path))
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as fh:
            page_html = fh.read()
        for ref in sorted(set(re.findall(r"assets/[A-Za-z0-9_.-]+", page_html))):
            check(f"{rel} asset {ref}", os.path.isfile(os.path.join(ROOT, os.path.dirname(rel), ref)), "missing asset")
        check(f"{rel} no 3D binaries", not re.search(r"\.(?:glb|gltf|fbx|obj)\b", page_html, re.I), "3D model reference")
        check(f"{rel} no secret-like keys", not re.search(r"sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]+|api[_-]?key\s*[:=]", page_html), "possible key")
    for rel in ("chroma-bts/", "games/konbini24-midnight-shift/"):
        folder = os.path.join(ROOT, rel)
        binaries = [f for _, _, files in os.walk(folder) for f in files
                    if f.lower().endswith((".glb", ".gltf", ".fbx", ".obj", ".zip"))]
        check(f"{rel} folder has no 3D binaries", not binaries, binaries)

    # Static Telegram Mini App games: every asset resolves, no network calls, no keys.
    # The only external URLs allowed are the optional AdsGram Rewarded Video SDK.
    EXT_OK = {
        "games/sheep-merge/index.html": {"https://sad.adsgram.ai/js/sad.min.js"},
        "games/christmas-fireworks/index.html": {"https://sad.adsgram.ai/js/sad.min.js"},
    }
    for rel in ("games/sheep-merge/index.html", "games/christmas-fireworks/index.html"):
        path = os.path.join(ROOT, rel)
        check(f"{rel} exists", os.path.isfile(path))
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as fh:
            page_html = fh.read()
        for ref in sorted(set(re.findall(r"assets/[A-Za-z0-9_./-]+\.(?:jpg|jpeg|png|webp|svg|mp3|ogg|wav)", page_html))):
            check(f"{rel} asset {ref}", os.path.isfile(os.path.join(ROOT, os.path.dirname(rel), ref)), "missing asset")
        check(f"{rel} key art exists", os.path.isfile(os.path.join(ROOT, os.path.dirname(rel), "assets/key-art.jpg")), "missing key art")
        ext_urls = [u for u in re.findall(r"https?://[^\"'\s<>]+", page_html) if u not in EXT_OK.get(rel, set())]
        check(f"{rel} no external urls", not ext_urls, ext_urls or "external url")
        check(f"{rel} no network calls", not re.search(r"fetch\(|XMLHttpRequest|WebSocket|sendBeacon", page_html), "network call")
        check(f"{rel} no secret-like keys", not re.search(r"sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]+|api[_-]?key\s*[:=]", page_html), "possible key")
        check(f"{rel} links the games hub", 'href="../"' in page_html, "missing hub link")
        if rel == "games/sheep-merge/index.html":
            check("sheep-merge loads AdsGram SDK async", '<script src="https://sad.adsgram.ai/js/sad.min.js" async></script>' in page_html, "missing sdk tag")
            check("sheep-merge adsgram block 67606", 'ADSGRAM_BLOCK_ID = "67606"' in page_html, "missing block id")
            check("sheep-merge revive button label", "Watch Ad to Revive" in page_html, "missing revive label")
            check("sheep-merge revive reward gate", "res.done === false" in page_html and "res.error === true" in page_html, "missing reward gate")
            check("sheep-merge revive once per run", "reviveUsed = false" in page_html, "missing per-run reset")

    # Free-to-paid funnel: seller tools, InvoiceLedger, Telegram bot, Gumroad, Fiverr and the games hub.
    funnel_links = {
        "seller-tools/index.html": (
            "../tools/invoice-ledger/",
            "https://t.me/invoice_excel_mini_bot",
            "https://neomark7.gumroad.com/l/ecom-profit-kit",
            "https://neomark7.gumroad.com/l/indie-builder-seller-bundle",
            'data-cta="fiverr"', 'data-cta="gumroad"',
            "Process invoices inside Telegram",
        ),
        "seller-tools/order-invoices.html": (
            "../tools/invoice-ledger/",
            "https://t.me/invoice_excel_mini_bot",
            "https://neomark7.gumroad.com/l/orderdocs-csv-studio",
            "https://www.fiverr.com/andystrat/convert-pdf-invoices-and-packing-lists-to-reconciled-excel",
            "Process invoices inside Telegram",
        ),
        "tools/invoice-ledger/index.html": (
            "https://t.me/invoice_excel_mini_bot",
            "https://neomark7.gumroad.com/l/ecom-profit-kit",
            "https://www.fiverr.com/andystrat/convert-pdf-invoices-and-packing-lists-to-reconciled-excel",
            "Prefer Telegram? Try",
        ),
        "christmas/noel-paris/index.html": (
            "https://andystark752.github.io/games/",
            "https://t.me/xmas_fireworks_game_bot",
        ),
        "christmas/winter-letter/index.html": (
            "https://andystark752.github.io/games/",
            "https://t.me/xmas_fireworks_game_bot",
        ),
        "christmas/gesture-tree/index.html": (
            "https://andystark752.github.io/games/",
            "https://t.me/xmas_fireworks_game_bot",
        ),
    }
    for rel, needles in funnel_links.items():
        path = os.path.join(ROOT, rel)
        check(f"{rel} exists", os.path.isfile(path))
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as fh:
            page_html = fh.read()
        for needle in needles:
            check(f"{rel} funnel {needle}", needle in page_html, "missing funnel link")
        check(f"{rel} no secret-like keys",
              not re.search(r"sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]+|api[_-]?key\s*[:=]", page_html), "possible key")
        for href in sorted(set(re.findall(r'href="(\.\.?/[^"#]*)"', page_html))):
            target = os.path.normpath(os.path.join(ROOT, os.path.dirname(rel), href))
            if href.endswith("/"):
                target = os.path.join(target, "index.html")
            check(f"{rel} relative link {href}", os.path.isfile(target), "missing target")

    # /games/ hub: every live game, bot and cross-link is wired; every thumbnail exists; no keys.
    hub_path = os.path.join(ROOT, "games", "index.html")
    check("games/index.html exists", os.path.isfile(hub_path))
    with open(hub_path, encoding="utf-8") as fh:
        hub_html = fh.read()
    hub_markup = re.sub(r"<script\b[^>]*>.*?</script>", "", hub_html, flags=re.S)
    hub_games = ("christmas-fireworks", "sheep-merge", "starlight-merge", "last-tin-apocalypse",
                 "konbini24-midnight-shift", "neon-pulse", "ember-knight", "christmas-jeopardy")
    for slug in hub_games:
        check(f"games hub links {slug}", f'href="./{slug}/"' in hub_markup, "missing link")
        check(f"games hub {slug} exists", os.path.isfile(os.path.join(ROOT, "games", slug, "index.html")), "missing page")
    for bot in ("elonneo_bot", "lasttin_game_bot", "Sheep_merge_2027_bot",
                "xmas_fireworks_game_bot", "invoice_excel_mini_bot"):
        check(f"games hub links @{bot}", f'href="https://t.me/{bot}"' in hub_markup, "missing bot link")
    for url in ("https://andystark752.github.io/seller-tools/", "https://andystark752.github.io/chroma-bts/"):
        check(f"games hub links {url}", f'href="{url}"' in hub_markup, "missing cross-link")
    for src in sorted(set(re.findall(r'<img[^>]+src="(\./[^"]+)"', hub_markup))):
        check(f"games hub image {src}", os.path.isfile(os.path.join(ROOT, "games", src[2:])), "missing image")
    for href in sorted(set(re.findall(r'href="(\.\.?/[^"]*)"', hub_markup))):
        rel = href.split("#")[0]
        if not rel:
            continue
        target = os.path.normpath(os.path.join(ROOT, "games", rel))
        if href.endswith("/"):
            target = os.path.join(target, "index.html")
        check(f"games hub link {href}", os.path.isfile(target), "missing target")
    for img in re.findall(r"<img\b[^>]*>", hub_markup):
        check("games hub image has alt", 'alt="' in img, "img without alt")
    check("games hub eight web play buttons", hub_markup.count('class="btn play"') == len(hub_games), hub_markup.count('class="btn play"'))
    check("games hub four telegram buttons", hub_markup.count('class="btn tg"') == 4, hub_markup.count('class="btn tg"'))
    check("games hub no secret-like keys", not re.search(r"sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]+|api[_-]?key\s*[:=]", hub_html), "possible key")

    # sitemap
    with open(os.path.join(ROOT, "sitemap.xml"), encoding="utf-8") as fh:
        sm = fh.read()
    for loc in re.findall(r"<loc>https://andystark752.github.io(/[^<]*)</loc>", sm):
        rel = loc.lstrip("/") or "index.html"
        if rel.endswith("/"):
            rel += "index.html"
        check(f"sitemap {loc}", os.path.isfile(os.path.join(ROOT, rel)), "missing page")
    for url in CONTEST_URLS + [
        "https://andystark752.github.io/games/sheep-merge/",
        "https://andystark752.github.io/games/christmas-fireworks/",
    ]:
        check(f"sitemap lists {url}", f"<loc>{url}</loc>" in sm, "missing from sitemap")

    # robots + .nojekyll
    with open(os.path.join(ROOT, "robots.txt"), encoding="utf-8") as fh:
        robots = fh.read()
    check("robots sitemap", "sitemap.xml" in robots, robots)
    check(".nojekyll", os.path.exists(os.path.join(ROOT, ".nojekyll")), "missing")

    # CSS sanity: balanced braces, no viewport-sized fixed widths, mobile media query
    with open(os.path.join(ROOT, "assets/site.css"), encoding="utf-8") as fh:
        css = fh.read()
    check("css braces", css.count("{") == css.count("}"), (css.count("{"), css.count("}")))
    check("css no 100vw", "100vw" not in css, "100vw found")
    check("css mobile query", "@media (max-width: 640px)" in css, "missing")
    check("css table scroll wrapper", ".table-scroll" in css, "missing")
    non_media = [ln for ln in css.splitlines() if "min-width:" in ln and not ln.strip().startswith("@media")]
    wide = [int(n) for ln in non_media for n in re.findall(r"min-width:\s*(\d+)px", ln) if int(n) > 390]
    check("wide min-widths are wrapped", wide == [560], wide)

    # JS files compile in a JS engine
    ctx = quickjs.Context()
    ctx.eval("var window = {localStorage:{getItem:function(){return null},setItem:function(){}}};")
    for js in ("countries.js", "vat.js", "fees.js", "checklist.js", "app.js"):
        path = os.path.join(ROOT, "assets", js)
        try:
            with open(path, encoding="utf-8") as fh:
                ctx.eval(fh.read())
            check(f"{js} parses", True)
        except Exception as exc:  # noqa: BLE001
            check(f"{js} parses", False, repr(exc))

    # heading structure of the article pages
    for rel in ("tools/invoice-vat-checker.html", "tools/platform-fee-calculator.html"):
        p, _ = parsed[rel]
        check(f"{rel} has sections", p.h2 >= 3, p.h2)


    # Inline scripts: compile (not run) each one in a JS engine, and confirm every
    # element id the script reaches for exists in the markup.
    ctx2 = quickjs.Context()
    for rel in PAGES:
        with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
            html = fh.read()
        markup = re.sub(r"<script\b[^>]*>.*?</script>", "", html, flags=re.S)
        ids = set(re.findall(r'id="([^"]+)"', markup))
        for i, code in enumerate(re.findall(r'<script(?![^>]*src=)(?![^>]*ld\+json)[^>]*>(.*?)</script>', html, flags=re.S)):
            try:
                ctx2.eval("(function(){" + code + "\n})")
                check(f"{rel} inline script {i} parses", True)
            except Exception as exc:  # noqa: BLE001
                check(f"{rel} inline script {i} parses", False, repr(exc))
            for gid in re.findall(r'getElementById\("([^"]+)"\)', code):
                if gid in ("copywording", "wordingbox", "copystatus"):
                    continue  # injected with the result
                check(f"{rel} id {gid}", gid in ids, "referenced but not in markup")
            for q in re.findall(r'querySelector(?:All)?\("([^"]+)"\)', code):
                check(f"{rel} selector {q}", q.startswith((".", "#", "input", "select", "textarea")), q)

    print(f"{PASSES}/{PASSES + len(FAILS)} checks passed")
    if FAILS:
        print("\nFAILURES:")
        for f in FAILS:
            print(" -", f)
        sys.exit(1)
    print("pages: OK")


if __name__ == "__main__":
    main()
