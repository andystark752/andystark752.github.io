/* Invoice & VAT compliance rules.
   A deliberately rule-based quick check, not a tax engine: every branch names the
   provision it relies on so the reader can verify it. */

(function () {
  "use strict";

  var EU_REF = "Council Directive 2006/112/EC";

  function pct(x) {
    return (Math.round(x * 10) / 10).toString().replace(/\.0$/, "") + "%";
  }

  function theName(c) {
    return /^(United|Netherlands|Netherlands|UAE)/.test(c.n) ? "the " + c.n : c.n;
  }

  function baseFields(s, b) {
    return [
      "A sequential invoice number, from one series with no gaps",
      "Invoice date, and the date of supply if it differs",
      "Your business name, address and " + (s.r === "US" ? "EIN or tax ID (optional)" : s.idName),
      "The customer's legal name and address",
      "What was supplied: description, quantity, unit price",
      "The amount excluding tax, the tax rate applied and the tax amount",
      "Total due, currency, payment terms and bank details"
    ];
  }

  function euTaxFields(s) {
    return [
      "Taxable amount split per rate, with the " + s.tax + " rate and amount shown separately",
      "Your " + s.idName + " (" + s.idEx + ") printed on the invoice"
    ];
  }

  function nonEuFields(s) {
    var f = baseFields(s, null);
    if (s.vat > 0) f.push("Your " + s.idName + " if you are registered (" + s.idEx + ")");
    return f;
  }

  function result(o) {
    o.fields = o.fields || [];
    o.checks = o.checks || [];
    o.refs = o.refs || [];
    return o;
  }

  function vatLine(state, text) {
    return { state: state, text: text };
  }

  /* ---------------------------------------------------------------- domestic */
  function domestic(s, b, o) {
    var reg = o.sellerRegistered;
    var fields = [];
    var checks = [];

    if (s.r === "EU") {
      fields.push({ title: "Required on every invoice (" + EU_REF + ", Art. 226)", items: baseFields(s, b).concat(euTaxFields(s)), kind: "required" });
      if (o.isB2B) {
        fields.push({ title: "For a business customer at home", items: ["The customer's " + b.idName + " if they give it to you (not mandatory for a domestic B2B sale)"], kind: "optional" });
      }
      checks.push({ level: "info", text: reg
        ? "Domestic sales are outside the reverse-charge rule for most goods and services. Charge your own " + s.tax + " at " + pct(s.vat) + "."
        : "Once you are registered, domestic sales carry " + pct(s.vat) + " " + s.tax + " and no reverse charge applies." });
      checks.push({ level: "info", text: "A few domestic sectors do use reverse charge (construction, scrap metal, some electronics). If you work in one, check your national rule before you invoice." });
      if (!reg) {
        return result({
          tone: "warn",
          badge: { type: "warn", text: "Registration needed" },
          headline: "Domestic sale — but you are not registered for " + s.tax,
          summary: "You cannot charge " + s.tax + " without a registration, and you must not print a tax line or a tax ID on the invoice. Selling services above your national threshold makes registration compulsory; check it before your next invoice.",
          stat: [
            { label: "Tax to charge", value: "None — do not show VAT" },
            { label: "Customer tax ID", value: o.isB2B ? "Not required" : "Not applicable" },
            { label: "Reporting", value: "None" }
          ],
          fields: [{ title: "What to print instead", items: baseFields(s, b).concat(["The line “Not registered for " + s.tax + "” — never a fake tax line"]), kind: "required" }],
          checks: checks.concat([{ level: "alert", text: "Charging " + s.tax + " without being registered is an offence in every EU country, even if you pass the money on." }])
        });
      }
      return result({
        tone: "ok",
        badge: { type: "ok", text: "Charge " + s.tax },
        headline: "Domestic sale — charge " + pct(s.vat) + " " + s.tax,
        summary: "Seller and customer are both in " + s.n + ", so this is a domestic supply. No reverse charge and no customer tax ID are needed: you charge " + s.n + "'s standard rate and report it on your normal " + s.tax + " return.",
        stat: [
          { label: "Tax to charge", value: pct(s.vat) + " " + s.tax },
          { label: "Customer tax ID", value: o.isB2B ? "Optional" : "Not applicable" },
          { label: "Your report", value: "Domestic " + s.tax + " return" }
        ],
        fields: fields,
        checks: checks
      });
    }

    if (s.r === "UK") {
      if (!reg) {
        return result({
          tone: "warn",
          badge: { type: "warn", text: "Below the threshold" },
          headline: "UK sale — no VAT to charge while you are not registered",
          summary: "You are under the £90,000 registration threshold (and not voluntarily registered), so you must not charge VAT or show a VAT number. Once your rolling 12-month turnover passes £90,000 you must register within 30 days.",
          stat: [
            { label: "Tax to charge", value: "None — do not show VAT" },
            { label: "VAT number", value: "Do not print one" },
            { label: "Reporting", value: "None" }
          ],
          fields: [{ title: "What to print", items: baseFields(s, b).concat(["The line “Not VAT registered”"]), kind: "required" }],
          checks: [{ level: "alert", text: "The £90,000 threshold counts a rolling 12 months, not your financial year. Review it monthly." }]
        });
      }
      return result({
        tone: "ok",
        badge: { type: "ok", text: "Charge VAT" },
        headline: "UK sale — charge 20% VAT",
        summary: "A domestic supply of goods or services in the UK. Charge 20% VAT, show your VAT number and the VAT amount, and include the sale on your VAT return (Making Tax Digital).",
        stat: [
          { label: "Tax to charge", value: "20% VAT" },
          { label: "Customer VAT number", value: "Not required" },
          { label: "Your report", value: "UK VAT return (MTD)" }
        ],
        fields: [{ title: "Required on a UK VAT invoice", items: [
          "A unique, sequential invoice number",
          "Invoice date and time of supply",
          "Your name, address and VAT registration number",
          "The customer's name and address",
          "Description and quantity of what was supplied",
          "Unit price, rate of VAT, VAT amount and total",
          "Any zero-rated or exempt items shown separately"
        ], kind: "required" }],
        checks: [{ level: "info", text: "Digital sales of files or downloads to UK consumers are still 20% VAT — the place of supply is the UK." }]
      });
    }

    if (s.r === "US") {
      return result({
        tone: "info",
        badge: { type: "info", text: "No VAT in the US" },
        headline: "US sale — no VAT, and sales tax only where you have nexus",
        summary: "The US has no national VAT. Sales tax is state and local, and you only collect it where you have a physical or economic nexus (commonly $100,000 of sales or 200 transactions in a state, but every state differs). A plain invoice with no tax line is normal.",
        stat: [
          { label: "Tax to charge", value: "No VAT; state sales tax only with nexus" },
          { label: "Customer tax ID", value: o.isB2B ? "W-9 on request" : "Not applicable" },
          { label: "Your report", value: "State sales-tax return if registered" }
        ],
        fields: [{ title: "What a US invoice should show", items: [
          "Invoice number and date",
          "Your business name, address and EIN (EIN optional on the invoice)",
          "Client name and address",
          "Description of services, quantity, rate",
          "Subtotal, any sales tax by rate and jurisdiction, total",
          "Payment terms and remittance details"
        ], kind: "required" }],
        checks: [
          { level: "info", text: "A business client may ask for a W-9 before they pay; keep a signed PDF ready." },
          { level: "alert", text: "Software-as-a-service taxability varies by state — some tax SaaS, some do not. Check the ship-to state, not your home state." }
        ]
      });
    }

    /* Any other domestic jurisdiction */
    return result({
      tone: "ok",
      badge: { type: "ok", text: s.tax },
      headline: "Domestic sale in " + s.n + " — charge " + (s.vat ? pct(s.vat) + " " + s.tax : "no indirect tax") ,
      summary: s.vat
        ? "Both parties are in " + s.n + ", so your local " + s.tax + " applies at the standard rate of " + pct(s.vat) + " if you are registered. Show your " + s.idName + " and the tax amount on the invoice."
        : "Both parties are in " + s.n + ", which does not levy a general consumption tax on this kind of sale. Keep the invoice clean of any tax line.",
      stat: [
        { label: "Tax to charge", value: s.vat ? pct(s.vat) + " " + s.tax : "None" },
        { label: "Your ID", value: reg ? s.idName + " (" + s.idEx + ")" : "Not registered" },
        { label: "Reporting", value: s.vat ? "Local " + s.tax + " return" : "Check local rules" }
      ],
      fields: [{ title: "Required on the invoice", items: nonEuFields(s), kind: "required" }],
      checks: [{ level: "info", text: "Registration thresholds and e-invoicing mandates differ widely here. Confirm the current rule with your local authority before your first invoice." }]
    });
  }

  /* ------------------------------------------------------------ EU to EU */
  function euEu(s, b, o) {
    var isGoods = o.supply === "goods";
    var isDigital = o.supply === "digital";
    var validId = o.buyerVatStatus; /* 'valid' | 'missing' | 'badformat' | '' */

    if (o.isB2B) {
      if (!isGoods && validId === "missing") {
        return result({
          tone: "action",
          badge: { type: "action", text: "VAT ID required" },
          headline: "You cannot zero-rate this without the customer's VAT ID",
          summary: "An intra-EU B2B service is only placed outside your country when the customer is a taxable person identified for VAT in another member state. Without a valid VAT ID you must charge your own " + s.tax + " at " + pct(s.vat) + " — and you cannot repair it later with a credit note once the customer supplies one.",
          stat: [
            { label: "Tax to charge", value: pct(s.vat) + " " + s.tax + " until you have the ID" },
            { label: "Customer VAT ID", value: "Missing — required" },
            { label: "Reporting", value: "Domestic " + s.tax + " return" }
          ],
          fields: [
            { title: "Get this first", items: ["The customer's " + b.idName + " (" + b.idEx + ")", "A VIES check showing it is active for " + b.tax + " purposes", "The customer's legal name and address exactly as registered"], kind: "blocked" },
            { title: "Once the ID checks out", items: baseFields(s, b).concat(["Zero VAT with the reverse-charge statement", "Both VAT IDs printed on the invoice", "The sale in your EC Sales List for the quarter"]), kind: "required" }
          ],
          wording: { title: "Statement to print once the ID is valid", text: "Reverse charge: VAT to be accounted for by the recipient (Article 196, " + EU_REF + ").\nBuyer VAT ID: [the customer's valid " + b.idName + "]\nSeller VAT ID: [your " + s.idName + "]" },
          checks: [
            { level: "alert", text: "Do not print a VAT ID the customer has not confirmed. A wrong ID makes the zero-rating fall away in an audit." },
            { level: "info", text: "VIES sometimes answers \u201cnot valid\u201d for an ID that exists — keep the timestamped screenshot and ask the customer to confirm in writing." }
          ],
          refs: [{ label: "VIES — validate a VAT number", url: "https://ec.europa.eu/taxation_customs/vies/" }]
        });
      }

      var wording = isGoods
        ? "Intra-Community supply — VAT exempt under Article 138 of " + EU_REF + ".\nReverse charge: VAT to be accounted for by the recipient.\nBuyer VAT ID: " + (o.buyerVat ? o.buyerVat.toUpperCase() : b.idEx) + "\nSeller VAT ID: [your " + s.idName + "]"
        : "Reverse charge: VAT to be accounted for by the recipient (Article 196, " + EU_REF + ").\nBuyer VAT ID: " + (o.buyerVat ? o.buyerVat.toUpperCase() : b.idEx) + "\nSeller VAT ID: [your " + s.idName + "]";

      return result({
        tone: "ok",
        badge: { type: "ok", text: "Reverse charge — 0%" },
        headline: isGoods ? "Intra-EU supply of goods — zero-rated with the customer's VAT ID" : "Intra-EU B2B service — reverse charge, no VAT",
        summary: (isGoods
          ? "This is an intra-Community supply: you invoice without " + s.tax + " at 0%, the customer self-assesses acquisition VAT in " + b.n + ", and you report the sale in your EC Sales List."
          : "The place of supply moves to " + b.n + " because your customer is a business with a valid VAT ID there. You charge no " + s.tax + ", and the customer accounts for " + pct(b.vat) + " " + b.tax + " under the reverse charge.") + " Print the statement below verbatim — the words \u201cReverse charge\u201d are a legal requirement, not a courtesy.",
        stat: [
          { label: "Tax to charge", value: "0% — reverse charge" },
          { label: "Customer VAT ID", value: "Required and must validate in VIES" },
          { label: "Your report", value: isGoods ? "EC Sales List + Intrastat" : "EC Sales List" }
        ],
        fields: [
          { title: "Required on the invoice", items: baseFields(s, b).concat([
            "Both VAT IDs: yours and the customer's, printed in full",
            "The words \u201cReverse charge\u201d next to the total",
            "The zero VAT amount shown explicitly (0.00), not omitted"
          ]), kind: "required" },
          { title: "Keep in the file", items: isGoods
            ? ["Proof the goods left " + s.n + " (CMR, carrier tracking, signed delivery note)", "The customer's VIES result, dated", "The Intrastat arrival/dispatch line if you are over the threshold"]
            : ["The customer's VIES result, dated", "The order or signed statement showing this is a business purchase", "Your EC Sales List entry for the period"], kind: "optional" }
        ],
        wording: { title: isGoods ? "Statement to print (goods)" : "Statement to print (services and digital)", text: wording },
        checks: [
          { level: "alert", text: "If the customer's VAT ID turns out to be invalid, the zero-rating is lost and you owe " + pct(s.vat) + " " + s.tax + " plus interest. Validate before you send, every time." },
          { level: "info", text: "EC Sales Lists are due monthly or quarterly depending on your country and volume — check which cycle your tax office put you on." },
          isGoods ? { level: "info", text: "For goods you also need a transport document. An invoice alone does not prove an intra-EU dispatch." } : { level: "info", text: "Digital delivery still counts as a service here. Keep the download or access log if the supply is ever questioned." }
        ],
        refs: [
          { label: "Article 196, VAT Directive (reverse charge)", url: "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32006L0112" },
          { label: "VIES — validate a VAT number", url: "https://ec.europa.eu/taxation_customs/vies/" }
        ]
      });
    }

    /* B2C inside the EU */
    if (isDigital || isGoods) {
      var dest = b.vat;
      return result({
        tone: "warn",
        badge: { type: "warn", text: "Depends on the €10,000 threshold" },
        headline: "EU consumer in " + b.n + " — one of two treatments applies",
        summary: "Cross-border " + (isDigital ? "digital sales" : "distance sales of goods") + " to EU consumers stay under your own " + s.tax + " until your EU-wide cross-border total passes €10,000 a year. Above that, you charge the customer's country rate (" + pct(dest) + " in " + b.n + ") and declare it through the Union One-Stop Shop (OSS).",
        stat: [
          { label: "Below €10,000/yr", value: pct(s.vat) + " " + s.tax + " (" + s.n + ")" },
          { label: "Above €10,000/yr", value: pct(dest) + " " + b.tax + " (" + b.n + ") via OSS" },
          { label: "Customer VAT ID", value: "Not applicable — consumer" }
        ],
        fields: [
          { title: "Required on the invoice", items: baseFields(s, b).concat([
            "The rate you applied and its country",
            "The buyer's country and, for digital sales, two pieces of location evidence",
            "If using OSS: your OSS registration number and the destination rate"
          ]), kind: "required" },
          { title: "Decide which regime you are in", items: [
            "Add up all cross-border B2C sales of goods and digital services across the EU for the calendar year",
            "Below €10,000: charge " + s.n + " " + s.tax + " and report at home — no OSS needed",
            "Above €10,000: register for OSS in one member state, charge the destination rate, file one quarterly return",
            "Once you opt into OSS you stay in it for the rest of the year and the following one"
          ], kind: "optional" }
        ],
        wording: { title: "Line to print", text: "VAT charged at the destination rate under the Union One-Stop Shop (OSS).\nRate: " + pct(dest) + " " + b.tax + " (" + b.n + ")" },
        checks: [
          { level: "alert", text: "The €10,000 is a combined EU-wide figure, not a per-country one. Digital services, distance goods sales and TBE services all count towards it." },
          { level: "info", text: "If you are established outside the EU, there is no €10,000 threshold: register for the non-Union OSS and charge the destination rate from the first sale." },
          { level: "info", text: "Keep two non-contradictory pieces of evidence of the customer's location (billing country, IP, bank country, phone prefix)." }
        ],
        refs: [{ label: "European Commission — OSS and the €10,000 threshold", url: "https://vat-one-stop-shop.ec.europa.eu/" }]
      });
    }

    /* B2C, non-digital services */
    return result({
      tone: "ok",
      badge: { type: "ok", text: "Charge " + s.tax },
      headline: "Service to an EU consumer — charge " + s.n + " " + s.tax,
      summary: "For a B2C service that is not electronically supplied, the place of supply stays where the supplier is (Article 45). You charge " + pct(s.vat) + " " + s.tax + " even though the customer sits in " + b.n + ".",
      stat: [
        { label: "Tax to charge", value: pct(s.vat) + " " + s.tax },
        { label: "Customer VAT ID", value: "Not applicable — consumer" },
        { label: "Your report", value: "Domestic " + s.tax + " return" }
      ],
      fields: [{ title: "Required on the invoice", items: baseFields(s, b).concat(["The " + s.tax + " rate and amount, in your currency"]), kind: "required" }],
      checks: [
        { level: "info", text: "Exceptions follow the customer's location instead: services connected to land or property, admission to events, restaurant and catering, short-term vehicle hire, and transport." },
        { level: "alert", text: "Consulting, design work or coaching delivered remotely by email or video is a normal service, not a digital one — the distinction is whether delivery is automated." }
      ]
    });
  }

  /* ------------------------------------------------------------ EU to outside */
  function euOut(s, b, o) {
    var isGoods = o.supply === "goods";
    if (isGoods) {
      return result({
        tone: "ok",
        badge: { type: "ok", text: "Zero-rated export" },
        headline: "Export outside the EU — 0% with proof",
        summary: "Goods leaving the EU are exempt with the right to deduct under Article 146. You charge no " + s.tax + " provided you can prove the export; " + b.n + " collects import VAT and duty from the buyer instead.",
        stat: [
          { label: "Tax to charge", value: "0% — exempt export" },
          { label: "Customer tax ID", value: "Not required for the export" },
          { label: "Proof", value: "Customs export declaration (MRN)" }
        ],
        fields: [{ title: "Required on the invoice", items: baseFields(s, b).concat([
          "The words \u201cVAT exempt — export outside the EU (Article 146)\u201d",
          "Incoterms (e.g. DAP, FOB), HS codes and country of origin",
          "The buyer's EORI or importer ID where the destination asks for it"
        ]), kind: "required" }],
        wording: { title: "Statement to print", text: "VAT exempt — export of goods outside the EU (Article 146, " + EU_REF + ").\nCustoms export declaration (MRN): ____________________" },
        checks: [
          { level: "alert", text: "Without an export declaration or equivalent proof, the tax office treats the sale as domestic and assesses " + pct(s.vat) + "%." },
          { level: "info", text: "If you ship on DDP terms you become the importer and may have to register for " + b.tax + " in " + b.n + ". DAP keeps the import in the buyer's hands." }
        ]
      });
    }

    var toUK = b.r === "UK";
    return result({
      tone: "ok",
      badge: { type: "ok", text: "No EU VAT" },
      headline: "Customer outside the EU — no EU VAT on this invoice",
      summary: "The place of supply is " + theName(b) + ", not the EU (Article " + (o.isB2B ? "44" : "45") + "), so the invoice carries no EU " + s.tax + ". " + (o.isB2B
        ? (toUK ? "A UK VAT-registered business accounts for 20% under the UK reverse charge and needs your invoice to say so." : "A business customer may have to self-assess under their own reverse-charge rules — print the statement below so their accounts team can do it.")
        : "The customer pays any local tax that applies; nothing is collected by you."),
      stat: [
        { label: "Tax to charge", value: "0% — outside the scope" },
        { label: "Customer tax ID", value: o.isB2B ? "Useful on the invoice" : "Not applicable" },
        { label: "Your report", value: "Usually no EU return for this sale" }
      ],
      fields: [{ title: "Required on the invoice", items: baseFields(s, b).concat([
        "The words \u201cVAT outside the scope of EU VAT\u201d with the article",
        o.isB2B ? "The customer's local tax ID (" + b.idName + ") if they have one" : "The customer's country and delivery address"
      ]), kind: "required" }],
      wording: { title: "Statement to print", text: "VAT outside the scope of EU VAT — place of supply is " + theName(b) + " (Article " + (o.isB2B ? "44" : "45") + ", " + EU_REF + ")." + (toUK ? "\nReverse charge: Customer to account for VAT to HMRC." : "") },
      checks: [
        { level: "alert", text: "A non-EU customer who gives you an EU VAT ID can pull the supply back into the EU. If they have one, treat it as an intra-EU B2B sale instead." },
        { level: "info", text: "Digital services to consumers outside the EU are outside the scope — you do not charge EU VAT, and no OSS return is needed for them." }
      ]
    });
  }

  /* ------------------------------------------------------------ outside to EU */
  function inEu(s, b, o) {
    var isGoods = o.supply === "goods";
    var isDigital = o.supply === "digital";
    var fromUK = s.r === "UK";

    if (o.isB2B) {
      return result({
        tone: "ok",
        badge: { type: "ok", text: "Reverse charge" },
        headline: "B2B into " + b.n + " — the customer accounts for the VAT",
        summary: "You are established outside the EU, so the place of supply is " + b.n + " (Article 44). Charge no EU " + b.tax + ": the business customer self-assesses " + pct(b.vat) + " under the reverse charge, using your invoice as the record." + (fromUK ? " From the UK this is a zero-rated export of services — keep the order as proof." : ""),
        stat: [
          { label: "Tax to charge", value: "0% — reverse charge" },
          { label: "Customer VAT ID", value: "Required — they must be VAT-registered" },
          { label: "Your registration", value: "Usually none needed for B2B services" }
        ],
        fields: [
          { title: "Required on the invoice", items: baseFields(s, b).concat([
            "The customer's EU " + b.idName + ", printed in full",
            "The words \u201cReverse charge: VAT to be accounted for by the recipient\u201d",
            "Your own tax ID at home (" + s.idName + "), so the customer can document the import of services"
          ]), kind: "required" },
          { title: "If the customer asks for paperwork", items: [
            "A certificate of residence or a W-8BEN-E (US) for their tax file",
            "A copy of your business registration showing your address",
            "A dated VIES result for their own VAT ID"
          ], kind: "optional" }
        ],
        wording: { title: "Statement to print", text: "Reverse charge: VAT to be accounted for by the recipient (Article 196, " + EU_REF + ").\nSupplier tax ID: [your " + s.idName + "]\nBuyer VAT ID: " + (o.buyerVat ? o.buyerVat.toUpperCase() : b.idEx) },
        checks: [
          { level: "alert", text: "If you hold stock in the EU or work there through your own staff, you have a fixed establishment and may need a local registration. The reverse charge does not cover that." },
          { level: "info", text: "Some EU customers withhold tax unless you send a residence certificate. Ask before the first invoice, not after." }
        ]
      });
    }

    if (isDigital) {
      return result({
        tone: "action",
        badge: { type: "action", text: "Register for VAT" },
        headline: "Digital sales to a consumer in " + b.n + " — you must charge " + pct(b.vat) + " " + b.tax,
        summary: "Supplying digital services to EU consumers from outside the EU puts the place of supply in the customer's country (Article 58). There is no €10,000 threshold for non-EU suppliers: register for the non-Union OSS and charge " + pct(b.vat) + " " + b.tax + " from your first sale.",
        stat: [
          { label: "Tax to charge", value: pct(b.vat) + " " + b.tax },
          { label: "Registration", value: "Non-Union OSS in one EU state" },
          { label: "Customer tax ID", value: "Not applicable — consumer" }
        ],
        fields: [{ title: "Required on the invoice", items: baseFields(s, b).concat([
          "The destination rate and the words \u201cVAT charged under the non-Union OSS\u201d",
          "Your OSS registration number and country of registration",
          "Two pieces of evidence of the customer's location"
        ]), kind: "required" }],
        wording: { title: "Statement to print", text: "VAT " + pct(b.vat) + " (" + b.n + ") charged under the non-Union One-Stop Shop scheme.\nOSS registration: [number], [member state]" },
        checks: [
          { level: "alert", text: "Marketplaces can be deemed the supplier and take this obligation over. If you sell through an app store or marketplace, check who is the deemed supplier before registering." },
          { level: "info", text: "One quarterly OSS return covers all EU consumer sales; you do not register in each country." }
        ],
        refs: [{ label: "European Commission — OSS for non-EU businesses", url: "https://vat-one-stop-shop.ec.europa.eu/" }]
      });
    }

    if (isGoods) {
      return result({
        tone: "warn",
        badge: { type: "warn", text: "Import VAT applies" },
        headline: "Goods into the EU — the import carries the VAT",
        summary: "The sale itself is outside EU VAT for you; " + b.n + " collects import VAT and duty on arrival. For consignments worth €150 or less you can use IOSS so the customer pays at checkout instead of at the door.",
        stat: [
          { label: "Tax to charge", value: "0% on your invoice" },
          { label: "Import VAT", value: "Paid by the importer at the border" },
          { label: "Under €150", value: "IOSS registration optional" }
        ],
        fields: [{ title: "Required on the invoice", items: baseFields(s, b).concat([
          "HS commodity codes, country of origin and net/gross weight",
          "Incoterms and who is the importer of record",
          "IOSS number if you registered for it"
        ]), kind: "required" }],
        checks: [
          { level: "alert", text: "If you sell DDP, the import VAT lands on you and you will need a fiscal representative in many member states." },
          { level: "info", text: "Below €150 per consignment, IOSS avoids the customs handling fee your customer would otherwise pay." }
        ]
      });
    }

    /* B2C non-digital service from outside the EU */
    return result({
      tone: "ok",
      badge: { type: "ok", text: "Outside EU VAT" },
      headline: "Consumer service into " + b.n + " — no EU VAT on your invoice",
      summary: "A B2C service that is not digital keeps the place of supply where the supplier is, so no EU " + b.tax + " is due from you. The customer pays any local tax their country charges.",
      stat: [
        { label: "Tax to charge", value: "None — outside EU VAT" },
        { label: "Customer tax ID", value: "Not applicable" },
        { label: "Your report", value: "No EU return" }
      ],
      fields: [{ title: "Required on the invoice", items: baseFields(s, b).concat(["The words \u201cOutside the scope of EU VAT\u201d if your customer asks"]), kind: "required" }],
      checks: [{ level: "alert", text: "If the service is delivered automatically — a download, a course platform, a SaaS account — it is a digital service and the destination rate applies instead." }]
    });
  }

  /* ------------------------------------------------------------ anything to UK */
  function toUK(s, b, o) {
    if (o.isB2B) {
      return result({
        tone: "ok",
        badge: { type: "ok", text: "UK reverse charge" },
        headline: "B2B into the UK — the customer accounts for 20% VAT",
        summary: "A UK VAT-registered business buying services from abroad accounts for VAT under the reverse charge. Your invoice must carry no UK VAT and must state the reverse charge, with the customer's VAT number.",
        stat: [
          { label: "Tax to charge", value: "0% — reverse charge" },
          { label: "Customer VAT number", value: "Required — they must be VAT-registered" },
          { label: "Your registration", value: "None needed for services" }
        ],
        fields: [{ title: "Required on the invoice", items: baseFields(s, b).concat([
          "The customer's UK VAT number",
          "The words \u201cReverse charge: Customer to account for VAT to HMRC\u201d",
          "Your own tax ID at home (" + s.idName + ")"
        ]), kind: "required" }],
        wording: { title: "Statement to print", text: "Reverse charge: Customer to account for VAT to HMRC.\nSupplier tax ID: [your " + s.idName + "]\nCustomer VAT number: " + (o.buyerVat ? o.buyerVat.toUpperCase() : b.idEx) },
        checks: [{ level: "alert", text: "Goods are different: they are imported, and UK import VAT is due at the border (or through postponed VAT accounting for a UK-registered importer)." }]
      });
    }

    if (o.supply === "digital") {
      return result({
        tone: "action",
        badge: { type: "action", text: "Register for UK VAT" },
        headline: "Digital sales to a UK consumer — charge 20% VAT",
        summary: "Non-UK businesses selling digital services to UK consumers must register for UK VAT and charge 20% from the first sale. There is no threshold for overseas sellers.",
        stat: [
          { label: "Tax to charge", value: "20% VAT" },
          { label: "Registration", value: "UK VAT (non-established taxable person)" },
          { label: "Your report", value: "Quarterly UK VAT return" }
        ],
        fields: [{ title: "Required on the invoice", items: baseFields(s, b).concat(["Your UK VAT number", "20% VAT shown separately", "The customer's country and two pieces of location evidence"]), kind: "required" }],
        checks: [{ level: "alert", text: "Selling through a marketplace? The marketplace may be the deemed supplier and handle the VAT — confirm before you register." }]
      });
    }

    return result({
      tone: "warn",
      badge: { type: "warn", text: "Check the UK import route" },
      headline: "Goods or consumer services into the UK — no UK VAT from you, but watch the import",
      summary: "Services to a UK consumer that are not digital stay outside UK VAT when you are not established there. Goods are imported: VAT is due at the border, or through the seller's UK registration if you sell DDP.",
      stat: [
        { label: "Tax to charge", value: "None on the invoice" },
        { label: "Import VAT", value: "Due on goods at the border" },
        { label: "Your report", value: "No UK return unless registered" }
      ],
      fields: [{ title: "Required on the invoice", items: baseFields(s, b).concat(["Incoterms, HS codes and the importer of record for goods"]), kind: "required" }],
      checks: [{ level: "info", text: "Consignments of £135 or less sold to UK consumers shift the VAT obligation to the seller — you would need a UK registration." }]
    });
  }

  /* ------------------------------------------------------------ generic pair */
  function generic(s, b, o) {
    return result({
      tone: "info",
      badge: { type: "info", text: "Two jurisdictions" },
      headline: "Cross-border sale — " + s.n + " to " + b.n,
      summary: "No single rule covers this pair. In general you charge your own " + s.tax + (s.vat ? " (" + pct(s.vat) + ")" : "") + " only if the supply is taxed at home, and the customer's country applies its own rules on import or reverse charge. " + (o.isB2B ? "A business customer will normally self-assess under a reverse-charge mechanism." : "A consumer normally pays any local tax at the border or through the seller's registration in that country."),
      stat: [
        { label: "Tax to charge", value: s.vat && o.supply !== "goods" ? "Check local export rule" : "Usually none" },
        { label: "Customer tax ID", value: o.isB2B ? "Ask for it" : "Not applicable" },
        { label: "Your report", value: "Home-country rules" }
      ],
      fields: [{ title: "Required on the invoice", items: nonEuFields(s).concat([
        o.isB2B ? "The customer's local tax ID (" + b.idName + ")" : "The delivery country",
        "A short statement of the tax treatment you applied"
      ]), kind: "required" }],
      checks: [
        { level: "info", text: "Services exported to a business are commonly zero-rated at home and reverse-charged abroad, but the wording differs by country." },
        { level: "alert", text: "Digital sales to consumers are the usual trap: many countries (Australia, Canada, Singapore, Japan, the UAE, India) require the overseas seller to register once a sales threshold is crossed." }
      ]
    });
  }

  /* ------------------------------------------------------------ entry point */
  function assess(o) {
    var s = window.COUNTRY(o.seller);
    var b = window.COUNTRY(o.buyer);
    if (!s || !b) throw new Error("Unknown country");
    var input = {
      isB2B: !!o.isB2B,
      supply: o.supply || "services",
      sellerRegistered: o.sellerRegistered !== false,
      buyerVat: (o.buyerVat || "").trim(),
      buyerVatStatus: ""
    };
    if (input.buyerVat) {
      input.buyerVatStatus = new RegExp(b.idRe, "i").test(input.buyerVat) ? "valid" : "badformat";
    } else {
      input.buyerVatStatus = "missing";
    }

    var r;
    if (s.c === b.c) r = domestic(s, b, input);
    else if (s.r === "EU" && b.r === "EU") r = euEu(s, b, input);
    else if (s.r === "EU") r = euOut(s, b, input);
    else if (b.r === "EU") r = inEu(s, b, input);
    else if (b.r === "UK") r = toUK(s, b, input);
    else r = generic(s, b, input);

    if (input.buyerVatStatus === "badformat" && r.tone !== "action") {
      r.checks = [{ level: "alert", text: "The VAT ID you entered does not match the format used in " + b.n + " (" + b.idEx + "). A malformed ID cannot support a zero-rated or reverse-charge invoice — check it, then validate it in the official register." }].concat(r.checks);
    }
    r.seller = s;
    r.buyer = b;
    r.input = input;
    return r;
  }

  window.VAT = { assess: assess, pct: pct };
})();
