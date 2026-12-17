/* Country reference: region, standard indirect-tax rate, tax name and ID format.
   Rates are standard (not reduced) rates as published by each tax authority;
   see the sources listed on each tool page. Last checked December 2026. */

(function () {
  var C = [
    /* --- European Union (27) --- */
    { c: "AT", n: "Austria", r: "EU", vat: 20, tax: "VAT", idName: "UID-Nummer", idPrefix: "ATU", idRe: "^ATU\\d{8}$", idEx: "ATU12345678" },
    { c: "BE", n: "Belgium", r: "EU", vat: 21, tax: "VAT", idName: "VAT number", idPrefix: "BE", idRe: "^BE[01]\\d{9}$", idEx: "BE0123456789" },
    { c: "BG", n: "Bulgaria", r: "EU", vat: 20, tax: "VAT", idName: "VAT number", idPrefix: "BG", idRe: "^BG\\d{9,10}$", idEx: "BG123456789" },
    { c: "HR", n: "Croatia", r: "EU", vat: 25, tax: "VAT", idName: "OIB", idPrefix: "HR", idRe: "^HR\\d{11}$", idEx: "HR12345678901" },
    { c: "CY", n: "Cyprus", r: "EU", vat: 19, tax: "VAT", idName: "VAT number", idPrefix: "CY", idRe: "^CY\\d{8}[A-Z]$", idEx: "CY12345678X" },
    { c: "CZ", n: "Czechia", r: "EU", vat: 21, tax: "VAT", idName: "DIČ", idPrefix: "CZ", idRe: "^CZ\\d{8,10}$", idEx: "CZ12345678" },
    { c: "DK", n: "Denmark", r: "EU", vat: 25, tax: "VAT", idName: "CVR number", idPrefix: "DK", idRe: "^DK\\d{8}$", idEx: "DK12345678" },
    { c: "EE", n: "Estonia", r: "EU", vat: 22, tax: "VAT", idName: "KMKR", idPrefix: "EE", idRe: "^EE\\d{9}$", idEx: "EE123456789" },
    { c: "FI", n: "Finland", r: "EU", vat: 25.5, tax: "VAT", idName: "ALV number", idPrefix: "FI", idRe: "^FI\\d{8}$", idEx: "FI12345678" },
    { c: "FR", n: "France", r: "EU", vat: 20, tax: "VAT", idName: "N° TVA", idPrefix: "FR", idRe: "^FR[A-HJ-NP-Z0-9]{2}\\d{9}$", idEx: "FR12345678901" },
    { c: "DE", n: "Germany", r: "EU", vat: 19, tax: "VAT", idName: "USt-IdNr.", idPrefix: "DE", idRe: "^DE\\d{9}$", idEx: "DE123456789" },
    { c: "GR", n: "Greece", r: "EU", vat: 24, tax: "VAT", idName: "VAT number", idPrefix: "EL", idRe: "^(EL|GR)\\d{9}$", idEx: "EL123456789" },
    { c: "HU", n: "Hungary", r: "EU", vat: 27, tax: "VAT", idName: "VAT number", idPrefix: "HU", idRe: "^HU\\d{8}$", idEx: "HU12345678" },
    { c: "IE", n: "Ireland", r: "EU", vat: 23, tax: "VAT", idName: "VAT number", idPrefix: "IE", idRe: "^IE(\\d{7}[A-W][A-I]?|\\d[A-Z+*]\\d{5}[A-W])$", idEx: "IE1234567X" },
    { c: "IT", n: "Italy", r: "EU", vat: 22, tax: "VAT", idName: "Partita IVA", idPrefix: "IT", idRe: "^IT\\d{11}$", idEx: "IT12345678901" },
    { c: "LV", n: "Latvia", r: "EU", vat: 21, tax: "VAT", idName: "VAT number", idPrefix: "LV", idRe: "^LV\\d{11}$", idEx: "LV12345678901" },
    { c: "LT", n: "Lithuania", r: "EU", vat: 21, tax: "VAT", idName: "PVM kodas", idPrefix: "LT", idRe: "^LT(\\d{9}|\\d{12})$", idEx: "LT123456789" },
    { c: "LU", n: "Luxembourg", r: "EU", vat: 17, tax: "VAT", idName: "VAT number", idPrefix: "LU", idRe: "^LU\\d{8}$", idEx: "LU12345678" },
    { c: "MT", n: "Malta", r: "EU", vat: 18, tax: "VAT", idName: "VAT number", idPrefix: "MT", idRe: "^MT\\d{8}$", idEx: "MT12345678" },
    { c: "NL", n: "Netherlands", r: "EU", vat: 21, tax: "VAT", idName: "BTW-nummer", idPrefix: "NL", idRe: "^NL\\d{9}B\\d{2}$", idEx: "NL123456789B01" },
    { c: "PL", n: "Poland", r: "EU", vat: 23, tax: "VAT", idName: "NIP", idPrefix: "PL", idRe: "^PL\\d{10}$", idEx: "PL1234567890" },
    { c: "PT", n: "Portugal", r: "EU", vat: 23, tax: "VAT", idName: "NIF", idPrefix: "PT", idRe: "^PT\\d{9}$", idEx: "PT123456789" },
    { c: "RO", n: "Romania", r: "EU", vat: 21, tax: "VAT", idName: "CIF", idPrefix: "RO", idRe: "^RO\\d{2,10}$", idEx: "RO123456789" },
    { c: "SK", n: "Slovakia", r: "EU", vat: 23, tax: "VAT", idName: "IČ DPH", idPrefix: "SK", idRe: "^SK\\d{10}$", idEx: "SK1234567890" },
    { c: "SI", n: "Slovenia", r: "EU", vat: 22, tax: "VAT", idName: "DDV", idPrefix: "SI", idRe: "^SI\\d{8}$", idEx: "SI12345678" },
    { c: "ES", n: "Spain", r: "EU", vat: 21, tax: "VAT", idName: "NIF-IVA", idPrefix: "ES", idRe: "^ES[A-Z0-9]\\d{7}[A-Z0-9]$", idEx: "ESX1234567X" },
    { c: "SE", n: "Sweden", r: "EU", vat: 25, tax: "VAT", idName: "VAT number", idPrefix: "SE", idRe: "^SE\\d{12}$", idEx: "SE123456789001" },

    /* --- Europe, outside the EU --- */
    { c: "GB", n: "United Kingdom", r: "UK", vat: 20, tax: "VAT", idName: "VAT number", idPrefix: "GB", idRe: "^(GB\\d{9}|GB(GD|HA)\\d{3})$", idEx: "GB123456789" },
    { c: "CH", n: "Switzerland", r: "NON_EU", vat: 8.1, tax: "VAT", idName: "UID", idPrefix: "CHE", idRe: "^CHE[- ]?\\d{3}[. ]?\\d{3}[. ]?\\d{3}$", idEx: "CHE-123.456.789" },
    { c: "NO", n: "Norway", r: "NON_EU", vat: 25, tax: "VAT", idName: "Org. number", idPrefix: "NO", idRe: "^NO\\d{9}MVA$", idEx: "NO123456789MVA" },
    { c: "IS", n: "Iceland", r: "NON_EU", vat: 24, tax: "VAT", idName: "VSK number", idPrefix: "IS", idRe: "^IS\\d{5,6}$", idEx: "IS12345" },
    { c: "RS", n: "Serbia", r: "NON_EU", vat: 20, tax: "VAT", idName: "PIB", idPrefix: "RS", idRe: "^RS\\d{9}$", idEx: "RS123456789" },
    { c: "TR", n: "Türkiye", r: "NON_EU", vat: 20, tax: "VAT", idName: "VKN", idPrefix: "TR", idRe: "^TR\\d{10}$", idEx: "TR1234567890" },

    /* --- North America --- */
    { c: "US", n: "United States", r: "US", vat: 0, tax: "Sales tax", idName: "EIN", idPrefix: "", idRe: "^\\d{2}-?\\d{7}$", idEx: "12-3456789" },
    { c: "CA", n: "Canada", r: "NON_EU", vat: 5, tax: "GST/HST", idName: "GST/HST number", idPrefix: "CA", idRe: "^\\d{9}RT\\d{4}$", idEx: "123456789RT0001" },
    { c: "MX", n: "Mexico", r: "NON_EU", vat: 16, tax: "IVA", idName: "RFC", idPrefix: "MX", idRe: "^[A-Z&Ñ]{3,4}\\d{6}[A-Z0-9]{3}$", idEx: "ABC123456789" },

    /* --- Asia-Pacific --- */
    { c: "AU", n: "Australia", r: "NON_EU", vat: 10, tax: "GST", idName: "ABN", idPrefix: "AU", idRe: "^\\d{11}$", idEx: "12345678901" },
    { c: "NZ", n: "New Zealand", r: "NON_EU", vat: 15, tax: "GST", idName: "GST number", idPrefix: "NZ", idRe: "^\\d{8,9}$", idEx: "123456789" },
    { c: "SG", n: "Singapore", r: "NON_EU", vat: 9, tax: "GST", idName: "GST reg. no.", idPrefix: "SG", idRe: "^[A-Z0-9]{8,10}$", idEx: "201912345K" },
    { c: "JP", n: "Japan", r: "NON_EU", vat: 10, tax: "Consumption tax", idName: "Invoice reg. no.", idPrefix: "T", idRe: "^T\\d{13}$", idEx: "T1234567890123" },
    { c: "KR", n: "South Korea", r: "NON_EU", vat: 10, tax: "VAT", idName: "Business reg. no.", idPrefix: "KR", idRe: "^\\d{3}-?\\d{2}-?\\d{5}$", idEx: "123-45-67890" },
    { c: "CN", n: "China", r: "NON_EU", vat: 13, tax: "VAT", idName: "Tax ID", idPrefix: "CN", idRe: "^[A-Z0-9]{15,20}$", idEx: "91310000MA1K35Q123" },
    { c: "HK", n: "Hong Kong", r: "NON_EU", vat: 0, tax: "No VAT", idName: "BR number", idPrefix: "HK", idRe: "^\\d{8}$", idEx: "12345678" },
    { c: "TW", n: "Taiwan", r: "NON_EU", vat: 5, tax: "VAT", idName: "Business no.", idPrefix: "TW", idRe: "^\\d{8}$", idEx: "12345678" },
    { c: "IN", n: "India", r: "NON_EU", vat: 18, tax: "GST", idName: "GSTIN", idPrefix: "IN", idRe: "^\\d{2}[A-Z]{5}\\d{4}[A-Z]\\d[A-Z]\\d$", idEx: "22AAAAA0000A1Z5" },
    { c: "AE", n: "United Arab Emirates", r: "NON_EU", vat: 5, tax: "VAT", idName: "TRN", idPrefix: "AE", idRe: "^\\d{15}$", idEx: "100123456700003" },
    { c: "IL", n: "Israel", r: "NON_EU", vat: 18, tax: "VAT", idName: "VAT number", idPrefix: "IL", idRe: "^\\d{9}$", idEx: "123456789" },

    /* --- South America / Africa --- */
    { c: "BR", n: "Brazil", r: "NON_EU", vat: 0, tax: "Varies (ICMS/ISS)", idName: "CNPJ", idPrefix: "BR", idRe: "^\\d{2}\\.?\\d{3}\\.?\\d{3}\\/?\\d{4}-?\\d{2}$", idEx: "12.345.678/0001-90" },
    { c: "ZA", n: "South Africa", r: "NON_EU", vat: 15, tax: "VAT", idName: "VAT number", idPrefix: "ZA", idRe: "^4\\d{9}$", idEx: "4123456789" }
  ];

  var byCode = {};
  C.forEach(function (x) { byCode[x.c] = x; });

  window.COUNTRIES = C;
  window.COUNTRY = function (code) { return byCode[code] || null; };
  window.EU_CODES = C.filter(function (x) { return x.r === "EU"; }).map(function (x) { return x.c; });
  window.isEU = function (code) { return byCode[code] && byCode[code].r === "EU"; };
})();
