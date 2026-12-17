/* Pre-launch readiness checklist: data, scoring, storage and rendering. */

(function () {
  "use strict";

  var SECTIONS = [
    {
      id: "legal",
      title: "Legal & policies",
      blurb: "What a payment provider, a marketplace or a customer's legal team looks for first.",
      items: [
        { id: "privacy", t: "Privacy policy published and linked in the footer", w: 3, sev: "blocker", why: "Stripe, Gumroad, Paddle and every app store ask for a URL before they approve you. GDPR and UK GDPR require it if you touch any personal data — an email address counts." },
        { id: "terms", t: "Terms of service with refund, acceptable-use and liability terms", w: 2, sev: "should", why: "This is the document you point at when a customer wants their money back or uses the product in a way you did not intend." },
        { id: "refunds", t: "Refund policy that handles the EU/UK 14-day withdrawal right", w: 2, sev: "should", why: "EU consumers can withdraw within 14 days of a digital purchase unless they expressly consent to immediate delivery and waive the right at checkout. Say which one you do." },
        { id: "cookies", t: "Cookie notice only where you actually use non-essential cookies", w: 2, sev: "should", why: "A cookie-less, IP-truncating analytics tool does not need a banner. Google Analytics, ad pixels and heatmaps do — and the banner must block them until consent." },
        { id: "datamap", t: "Data map: what you collect, where it lives, how long you keep it, how it is deleted", w: 2, sev: "should", why: "You cannot answer a deletion request or a security questionnaire without it. One page in a notes app is enough." },
        { id: "entity", t: "Legal entity, business address and tax ID ready for invoices", w: 2, sev: "should", why: "EU business customers often need a company name, address and VAT number on the invoice before their finance team will pay it." }
      ]
    },
    {
      id: "money",
      title: "Payments & tax",
      blurb: "The parts that fail silently, late, and with money attached.",
      items: [
        { id: "checkout", t: "A real card has completed a real purchase, end to end", w: 3, sev: "blocker", why: "Test mode does not prove webhooks, emails, entitlements or payout. Buy your own product with a live card, then refund it." },
        { id: "refundtest", t: "One refund and one failed payment have been run through the live system", w: 2, sev: "should", why: "Refunds move fees and tax with them; a declined card is the most common support ticket in month one." },
        { id: "mor", t: "Decided who is the merchant of record, and who files the VAT", w: 3, sev: "blocker", why: "Gumroad, Paddle and Lemon Squeezy are the merchant of record and file sales tax for you. Stripe, Shopify and Etsy are not — the VAT is yours, in every country you sell to." },
        { id: "payouts", t: "Payout account verified and the first payout received", w: 3, sev: "blocker", why: "KYC and bank verification can take days and are the classic launch-day blocker. Verification is not the same as a successful payout." },
        { id: "margin", t: "Margin checked against real fees, FX and refunds", w: 2, sev: "should", why: "A 30% Discover fee, a 15% Offsite Ads fee or a weak currency can turn a $29 product into a $17 one. Model it before you set the price." },
        { id: "invoices", t: "Receipts or invoices go out automatically, with your tax ID on them", w: 1, sev: "nice", why: "Business buyers need a document they can book. Doing it by hand does not survive ten sales a week." },
        { id: "disputes", t: "You know what happens on a chargeback and who answers it", w: 1, sev: "nice", why: "Disputes have a hard deadline and a fee. Knowing the flow on day one beats learning it on day thirty." }
      ]
    },
    {
      id: "product",
      title: "Product & trust",
      blurb: "Whether a stranger gets value without you in the room.",
      items: [
        { id: "firstrun", t: "A stranger can sign up and reach the core value unaided", w: 3, sev: "blocker", why: "Watch one person who has never seen the product try it. Every question they ask is a line of copy you are missing." },
        { id: "onboarding", t: "First-run guidance: a first task, an example, a next step", w: 2, sev: "should", why: "An empty dashboard is where trials die. Seed it with a sample or a single obvious action." },
        { id: "states", t: "Empty, loading and error states designed", w: 1, sev: "nice", why: "The error state is the only screen a frustrated user sees. A blank page reads as a broken product." },
        { id: "auth", t: "Password reset and email verification work with a real mailbox", w: 2, sev: "should", why: "Transactional email deliverability is the most common silent failure in a new product — check spam folders on Gmail, Outlook and one corporate domain." },
        { id: "twofa", t: "2FA on every admin account: hosting, registrar, GitHub, payment", w: 3, sev: "blocker", why: "A stolen registrar or GitHub session is your domain, your code and your customers. This is the cheapest insurance you will ever buy." },
        { id: "export", t: "Data export and account deletion exist — or a written promise with a deadline", w: 2, sev: "should", why: "GDPR gives a month to answer a deletion request. A manual process is acceptable if you can actually run it." }
      ]
    },
    {
      id: "discovery",
      title: "Site & discovery",
      blurb: "What makes the first hundred visitors possible without paid ads.",
      items: [
        { id: "oneline", t: "The landing page says what it is, who it is for and what it costs — above the fold", w: 3, sev: "blocker", why: "If a visitor cannot repeat the value back after five seconds, nothing downstream matters. One sentence, one audience, one price." },
        { id: "seo", t: "Title, meta description, canonical and a submitted sitemap", w: 2, sev: "should", why: "Search is the only free channel that compounds. A submitted sitemap and clean URLs are the difference between indexed and invisible." },
        { id: "directories", t: "Listed on at least three directories that accept new products", w: 2, sev: "should", why: "Directories are permanent backlinks and a small trickle of buyers. Three is the minimum for a launch that leaves a trace." },
        { id: "email", t: "An email capture with double opt-in", w: 1, sev: "nice", why: "Most visitors will not buy today. One field turns them into a list you can launch to again." },
        { id: "meta", t: "Open Graph image and favicon", w: 1, sev: "nice", why: "The card people see when your link is shared is most of the click-through on X, LinkedIn and Slack." },
        { id: "launchpost", t: "The launch post is written before launch day", w: 2, sev: "should", why: "Writing it under pressure produces a feature list. Writing it beforehand produces a story with a reason to click." }
      ]
    },
    {
      id: "ops",
      title: "Support & operations",
      blurb: "The promises you make when something breaks.",
      items: [
        { id: "support", t: "A support address a human reads, with a stated response time", w: 2, sev: "should", why: "A contact form that nobody owns is worse than no form. One address, one owner, one promised window." },
        { id: "status", t: "A way to announce downtime", w: 1, sev: "nice", why: "A status page or a single pinned post saves you twenty identical emails." },
        { id: "backup", t: "Backups run and a restore has actually been tested", w: 3, sev: "blocker", why: "An untested backup is a hope. Restore one row or one file into a scratch environment and note how long it took." },
        { id: "monitor", t: "Uptime monitoring that reaches your phone", w: 2, sev: "should", why: "You want to learn about an outage from a notification, not from a customer's tweet." }
      ]
    },
    {
      id: "growth",
      title: "Measurement",
      blurb: "What you will look at in week two, when nobody is telling you what to do.",
      items: [
        { id: "activation", t: "One activation metric, written down (\"first X within Y minutes\")", w: 2, sev: "should", why: "Signups are vanity. A product that gets its user to the first real result is the only leading indicator of retention." },
        { id: "analytics", t: "Analytics on site, with an event on signup and on payment", w: 2, sev: "should", why: "Without a payment event you cannot tell a traffic problem from a pricing problem." },
        { id: "plan30", t: "A 30-day plan: which channels, how often, who writes", w: 1, sev: "nice", why: "Launch day is a spike. The list of five things you will do every week is what produces the second hundred users." }
      ]
    }
  ];

  var STORE_KEY = "indie-toolkit-checklist-v1";

  function all() {
    var out = [];
    SECTIONS.forEach(function (s) { s.items.forEach(function (i) { out.push(i); }); });
    return out;
  }

  function load() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }

  function save(state) {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { /* private mode — the checklist still works for this visit */ }
  }

  function score(state) {
    var total = 0, done = 0, blockers = [], next = [];
    SECTIONS.forEach(function (s) {
      s.items.forEach(function (i) {
        total += i.w;
        if (state[i.id]) done += i.w;
        else {
          if (i.sev === "blocker") blockers.push(i);
          next.push(i);
        }
      });
    });
    var pct = total ? Math.round((done / total) * 100) : 0;
    var ranked = next.slice().sort(function (a, b) {
      var sev = { blocker: 0, should: 1, nice: 2 };
      return (sev[a.sev] - sev[b.sev]) || (b.w - a.w);
    });
    return { total: total, done: done, pct: pct, blockers: blockers, next: ranked.slice(0, 3), remaining: next.length };
  }

  function sectionScore(section, state) {
    var total = 0, done = 0;
    section.items.forEach(function (i) { total += i.w; if (state[i.id]) done += i.w; });
    return { total: total, done: done, pct: total ? Math.round((done / total) * 100) : 0, count: section.items.length, checked: section.items.filter(function (i) { return state[i.id]; }).length };
  }

  window.CHECKLIST = {
    SECTIONS: SECTIONS,
    all: all,
    load: load,
    save: save,
    score: score,
    sectionScore: sectionScore
  };
})();
