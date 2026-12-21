/*!
 * OrderDocs CSV Studio v1.0 — Core Engine
 * 100% client-side, zero dependencies:
 *   - RFC 4180 CSV parser + column auto-mapper (Shopify / Etsy / generic order CSV)
 *   - Order normalizer & reconciliation (subtotal / discount / shipping / tax / total / variance)
 *   - UTF-8 BOM CSV writer with spreadsheet formula-injection neutralization
 *   - Pure-JS PDF 1.4 invoice writer (Helvetica, WinAnsi, multi-page, A4 / US Letter)
 *   - Stored (uncompressed) ZIP writer with CRC-32
 * UMD: browser `window.OrderDocs`, Node `module.exports`.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.OrderDocs = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var VERSION = '1.0.0';
  var PAGE_SIZES = { A4: [595.28, 841.89], LETTER: [612, 792] };
  var ZERO_DECIMAL = ['JPY', 'KRW', 'VND', 'CLP', 'ISK'];
  var SUMMARY_HEADERS = [
    'Invoice Number', 'Order ID', 'Order Date', 'Order Status', 'Customer Name', 'Customer Email',
    'Ship Country', 'Currency', 'Line Items', 'Total Qty', 'Items Subtotal', 'Discount', 'Shipping',
    'Tax', 'Calculated Total', 'Source Total', 'Variance', 'Invoice Total'
  ];
  var DEFAULT_SETTINGS = {
    storeName: 'Northwind Atelier',
    taxId: '',
    logoText: '',
    accentColor: '#059669',
    invoicePrefix: 'INV-',
    pageSize: 'A4'
  };

  /* =====================================================================
   * 1. CSV parsing & writing
   * ===================================================================== */

  function parseCSV(text) {
    if (text == null) text = '';
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var rows = [], row = [], field = '', inQuotes = false, i = 0, len = text.length;
    while (i < len) {
      var ch = text.charAt(i);
      if (inQuotes) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { field += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        field += ch; i++; continue;
      }
      if (ch === '"' && field === '') { inQuotes = true; i++; continue; }
      if (ch === ',') { row.push(field); field = ''; i++; continue; }
      if (ch === '\r') {
        if (text.charAt(i + 1) === '\n') i++;
        row.push(field); field = ''; rows.push(row); row = []; i++; continue;
      }
      if (ch === '\n') {
        row.push(field); field = ''; rows.push(row); row = []; i++; continue;
      }
      field += ch; i++;
    }
    if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }

    var nonEmpty = [];
    for (var r = 0; r < rows.length; r++) {
      var has = false;
      for (var c = 0; c < rows[r].length; c++) {
        if (String(rows[r][c]).trim() !== '') { has = true; break; }
      }
      if (has) nonEmpty.push(rows[r]);
    }
    if (!nonEmpty.length) return { headers: [], rows: [] };
    var headers = nonEmpty[0].map(function (h) { return String(h).trim(); });
    var dataRows = [];
    for (var k = 1; k < nonEmpty.length; k++) {
      var src = nonEmpty[k], out = [];
      for (var j = 0; j < headers.length; j++) out.push(src[j] == null ? '' : String(src[j]));
      dataRows.push(out);
    }
    return { headers: headers, rows: dataRows };
  }

  var FORMULA_LEAD = ['=', '+', '-', '@', '\t', '\r'];

  function escapeCSVCell(value, neutralize) {
    var s = value == null ? '' : String(value);
    var changed = false;
    if (neutralize !== false && s.length > 0 && FORMULA_LEAD.indexOf(s.charAt(0)) !== -1) {
      s = "'" + s;
      changed = true;
    }
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return { text: s, neutralized: changed };
  }

  function encodeCSV(headers, rows, options) {
    options = options || {};
    var neutralize = options.neutralizeFormula !== false;
    var addBom = options.addUtf8Bom !== false;
    var lines = [];
    var neutralizedCount = 0;
    var allRows = [headers].concat(rows);
    for (var r = 0; r < allRows.length; r++) {
      var cells = [];
      var src = allRows[r] || [];
      for (var c = 0; c < src.length; c++) {
        var res = escapeCSVCell(src[c], neutralize);
        if (res.neutralized) neutralizedCount += 1;
        cells.push(res.text);
      }
      lines.push(cells.join(','));
    }
    var text = lines.join('\r\n') + '\r\n';
    var payload = addBom ? '\uFEFF' + text : text;
    var bytes = new Uint8Array(payload.length);
    // Header row is pure ASCII; the payload may contain UTF-8 characters — encode with TextEncoder when possible.
    if (typeof TextEncoder !== 'undefined') {
      bytes = new TextEncoder().encode(payload);
    } else {
      for (var i = 0; i < payload.length; i++) bytes[i] = payload.charCodeAt(i) & 0xFF;
    }
    return { bytes: bytes, text: text, neutralizedCount: neutralizedCount, withBom: addBom };
  }

  /* =====================================================================
   * 2. Column detection & mapping
   * ===================================================================== */

  function normHeader(h) {
    return String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function detectFormat(headers) {
    var set = {};
    for (var i = 0; i < headers.length; i++) set[normHeader(headers[i])] = true;
    if (set.lineitemname || set.lineitemquantity || set.lineitemprice) return 'shopify';
    if ((set.orderid || set.ordernumber) && (set.saledate || set.orderdate) &&
        (set.buyername || set.buyer || set.fullname || set.shipname) &&
        (set.itemname || set.quantity || set.itemprice || set.listingid)) return 'etsy';
    return 'generic';
  }

  var FIELD_LABELS = {
    orderId: 'Order ID',
    orderDate: 'Order Date',
    customerName: 'Customer Name',
    customerEmail: 'Customer Email',
    status: 'Order Status',
    billingAddress: 'Billing Address',
    shippingAddress: 'Shipping Address',
    lineItem: 'Line Item / Product',
    sku: 'SKU',
    qty: 'Quantity',
    unitPrice: 'Unit Price',
    lineDiscount: 'Line Discount',
    orderDiscount: 'Order Discount',
    shipping: 'Shipping Fee',
    tax: 'Tax',
    total: 'Order Total',
    currency: 'Currency'
  };

  var FIELD_ORDER = ['orderId', 'orderDate', 'customerName', 'customerEmail', 'status', 'billingAddress',
    'shippingAddress', 'lineItem', 'sku', 'qty', 'unitPrice', 'lineDiscount', 'orderDiscount',
    'shipping', 'tax', 'total', 'currency'];

  var ALIASES = {
    orderId: ['orderid', 'ordernumber', 'orderno', 'order', 'id'],
    shopifyOrderId: ['name', 'orderid', 'ordernumber', 'orderno', 'id'],
    orderDate: ['createdat', 'orderdate', 'saledate', 'date', 'purchasedate', 'paidat', 'ordercreatedat'],
    customerName: ['customername', 'buyername', 'fullname', 'billingname', 'shippingname', 'shipname', 'buyer', 'customer', 'name'],
    shopifyCustomerName: ['billingname', 'shippingname', 'customername', 'buyername', 'fullname'],
    customerEmail: ['email', 'customeremail', 'buyeremail', 'billingemail', 'contactemail'],
    status: ['financialstatus', 'orderstatus', 'status', 'paymentstatus', 'fulfillmentstatus'],
    lineItem: ['lineitemname', 'itemname', 'lineitem', 'item', 'productname', 'product', 'title', 'description', 'listingname'],
    sku: ['lineitemsku', 'sku', 'variantsku', 'itemsku', 'variant'],
    qty: ['lineitemquantity', 'quantity', 'qty', 'orderqty', 'itemqty'],
    unitPrice: ['lineitemprice', 'unitprice', 'price', 'itemprice', 'rate'],
    lineDiscount: ['lineitemdiscount', 'linediscount', 'itemdiscount'],
    orderDiscount: ['discountamount', 'totaldiscount', 'discount', 'orderdiscount', 'discountvalue'],
    shipping: ['shipping', 'totalshipping', 'shippingamount', 'shippingfee', 'shippingcost', 'shippingcharge', 'shippingprice'],
    tax: ['taxes', 'totaltax', 'tax', 'taxamount', 'ordertax'],
    total: ['total', 'ordertotal', 'ordervalue', 'grandtotal', 'totalprice', 'amount'],
    currency: ['currency', 'currencycode', 'ordercurrency']
  };

  var SINGLE_BILLING_ALIASES = ['billingaddress', 'billingadd', 'billtoaddress'];
  var SINGLE_SHIPPING_ALIASES = ['shippingaddress', 'shipaddress', 'shiptoaddress', 'deliveryaddress', 'shipto'];

  function findHeaderByAliases(headers, norms, aliases, excludeIdx) {
    for (var a = 0; a < aliases.length; a++) {
      for (var i = 0; i < norms.length; i++) {
        if (i === excludeIdx) continue;
        if (norms[i] === aliases[a]) return i;
      }
    }
    return -1;
  }

  function detectAddressGroup(headers, kind) {
    var group = { name: -1, company: -1, a1: -1, a2: -1, street: -1, city: -1, zip: -1, province: -1, country: -1, phone: -1, columns: [], label: '' };
    var found = false;
    for (var i = 0; i < headers.length; i++) {
      var n = normHeader(headers[i]);
      var rem = null;
      if (kind === 'billing' && n.indexOf('billing') === 0) rem = n.slice(7);
      else if (kind === 'shipping' && n.indexOf('shipping') === 0) rem = n.slice(8);
      else if (kind === 'shipping' && n.indexOf('ship') === 0) rem = n.slice(4);
      if (!rem) continue;
      var key = null;
      if (rem === 'name') key = 'name';
      else if (rem === 'company') key = 'company';
      else if (rem === 'address1') key = 'a1';
      else if (rem === 'address2') key = 'a2';
      else if (rem === 'street') key = 'street';
      else if (rem === 'city' || rem === 'town') key = 'city';
      else if (rem === 'zip' || rem === 'zipcode' || rem === 'postalcode' || rem === 'postcode') key = 'zip';
      else if (rem === 'province' || rem === 'state' || rem === 'provincecode' || rem === 'statecode' || rem === 'region') key = 'province';
      else if (rem === 'country' || rem === 'countrycode') key = 'country';
      else if (rem === 'phone' || rem === 'telephone') key = 'phone';
      if (key && group[key] === -1) {
        group[key] = i;
        group.columns.push(i);
        found = true;
      }
    }
    if (!found) return null;
    var labelParts = [];
    for (var c = 0; c < group.columns.length; c++) labelParts.push(headers[group.columns[c]]);
    group.label = (kind === 'billing' ? 'Billing fields: ' : 'Shipping fields: ') + labelParts.join(', ');
    return group;
  }

  function isMapped(v) {
    return v === '@billing' || v === '@shipping' || (typeof v === 'number' && v >= 0);
  }

  function autoMapColumns(headers) {
    var norms = headers.map(normHeader);
    var format = detectFormat(headers);
    var map = {};
    var i;
    for (i = 0; i < FIELD_ORDER.length; i++) map[FIELD_ORDER[i]] = -1;

    map.orderId = findHeaderByAliases(headers, norms, format === 'shopify' ? ALIASES.shopifyOrderId : ALIASES.orderId, -1);
    map.orderDate = findHeaderByAliases(headers, norms, ALIASES.orderDate, -1);
    map.customerName = findHeaderByAliases(headers, norms, format === 'shopify' ? ALIASES.shopifyCustomerName : ALIASES.customerName, map.orderId);
    if (map.customerName === -1) map.customerName = findHeaderByAliases(headers, norms, ['customername', 'buyername', 'fullname', 'billingname', 'shippingname', 'shipname'], map.orderId);
    map.customerEmail = findHeaderByAliases(headers, norms, ALIASES.customerEmail, -1);
    map.status = findHeaderByAliases(headers, norms, ALIASES.status, -1);
    map.lineItem = findHeaderByAliases(headers, norms, ALIASES.lineItem, -1);
    map.sku = findHeaderByAliases(headers, norms, ALIASES.sku, -1);
    map.qty = findHeaderByAliases(headers, norms, ALIASES.qty, -1);
    map.unitPrice = findHeaderByAliases(headers, norms, ALIASES.unitPrice, -1);
    map.lineDiscount = findHeaderByAliases(headers, norms, ALIASES.lineDiscount, -1);
    map.orderDiscount = findHeaderByAliases(headers, norms, ALIASES.orderDiscount, -1);
    map.shipping = findHeaderByAliases(headers, norms, ALIASES.shipping, -1);
    map.tax = findHeaderByAliases(headers, norms, ALIASES.tax, -1);
    map.total = findHeaderByAliases(headers, norms, ALIASES.total, -1);
    map.currency = findHeaderByAliases(headers, norms, ALIASES.currency, -1);

    var billingGroup = detectAddressGroup(headers, 'billing');
    var shippingGroup = detectAddressGroup(headers, 'shipping');
    var bSingle = findHeaderByAliases(headers, norms, SINGLE_BILLING_ALIASES, -1);
    var sSingle = findHeaderByAliases(headers, norms, SINGLE_SHIPPING_ALIASES, -1);

    if (bSingle !== -1) map.billingAddress = bSingle;
    else if (billingGroup) map.billingAddress = '@billing';
    else if (sSingle !== -1) map.billingAddress = sSingle;
    else if (shippingGroup) map.billingAddress = '@shipping';

    if (sSingle !== -1) map.shippingAddress = sSingle;
    else if (shippingGroup) map.shippingAddress = '@shipping';
    else if (bSingle !== -1) map.shippingAddress = bSingle;
    else if (billingGroup) map.shippingAddress = '@billing';

    return map;
  }

  function composeAddressParts(row, headers, group) {
    if (!group) return { text: '', country: '', lines: [] };
    function g(key) {
      var idx = group[key];
      if (idx == null || idx < 0) return '';
      var v = row[idx];
      return v == null ? '' : String(v).trim();
    }
    var lines = [];
    var name = g('name'), company = g('company');
    if (name) lines.push(name);
    if (company) lines.push(company);
    var a1 = g('a1'), a2 = g('a2'), street = g('street');
    if (a1) { lines.push(a1); if (a2) lines.push(a2); }
    else if (street) { lines.push(street); if (a2) lines.push(a2); }
    else if (a2) lines.push(a2);
    var city = g('city'), prov = g('province'), zip = g('zip');
    var region = [];
    if (city) region.push(city);
    var pz = [prov, zip].filter(Boolean).join(' ');
    if (pz) region.push(pz);
    if (region.length) lines.push(region.join(', '));
    var country = g('country');
    if (country) lines.push(country);
    var phone = g('phone');
    if (phone) lines.push(phone);
    return { text: lines.join('\n'), country: country, lines: lines };
  }

  /* =====================================================================
   * 3. Number / date helpers
   * ===================================================================== */

  function parseNumber(value) {
    if (typeof value === 'number') return isFinite(value) ? value : NaN;
    if (value == null) return NaN;
    var s = String(value).trim();
    if (!s) return NaN;
    var negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
    s = s.replace(/[^\d.,\-]/g, '');
    if (s === '' || s === '-' || s === '.' || s === ',') return NaN;
    if (s.charAt(0) === '-') { negative = true; s = s.slice(1); }
    var lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    var normalized;
    if (lastDot !== -1 && lastComma !== -1) {
      if (lastComma > lastDot) normalized = s.replace(/\./g, '').replace(',', '.');
      else normalized = s.replace(/,/g, '');
    } else if (lastComma !== -1) {
      var afterComma = s.slice(lastComma + 1);
      if (afterComma.length === 3 && /^\d{3}$/.test(afterComma) && s.indexOf(',') === lastComma && /^[1-9]\d{0,2}(,\d{3})+$/.test(s)) normalized = s.replace(/,/g, '');
      else if ((s.match(/,/g) || []).length > 1) normalized = s.replace(/,/g, '');
      else normalized = s.replace(',', '.');
    } else {
      normalized = s;
    }
    var n = Number(normalized);
    if (!isFinite(n)) return NaN;
    return negative ? -n : n;
  }

  function round2(n) {
    if (!isFinite(n)) return 0;
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function normalizeDate(value) {
    var s = String(value == null ? '' : value).trim();
    if (!s) return '';
    var m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
    if (m) {
      var mm = m[2].length === 1 ? '0' + m[2] : m[2];
      var dd = m[3].length === 1 ? '0' + m[3] : m[3];
      return m[1] + '-' + mm + '-' + dd;
    }
    return s;
  }

  function currencyDecimals(currency) {
    return ZERO_DECIMAL.indexOf(String(currency || '').toUpperCase()) !== -1 ? 0 : 2;
  }

  function amountString(amount, currency) {
    var n = Number(amount);
    if (!isFinite(n)) n = 0;
    return n.toFixed(currencyDecimals(currency));
  }

  function currencySymbol(currency) {
    var cur = String(currency || 'USD').toUpperCase();
    try {
      var parts = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur }).formatToParts(1234.5);
      for (var i = 0; i < parts.length; i++) if (parts[i].type === 'currency') return parts[i].value;
    } catch (e) { /* fall through */ }
    return cur + ' ';
  }

  function isWinAnsiSafe(str) {
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code <= 0xFF) continue;
      if (WINANSI_EXTRA[str.charAt(i)] != null) continue;
      return false;
    }
    return true;
  }

  function formatMoney(amount, currency) {
    var cur = String(currency || 'USD').toUpperCase();
    var n = Number(amount);
    if (!isFinite(n)) n = 0;
    var decimals = currencyDecimals(cur);
    var abs = Math.abs(n);
    var fixed = abs.toFixed(decimals);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var numText = parts.join('.');
    var sign = n < 0 ? '-' : '';
    var sym = currencySymbol(cur);
    if (!isWinAnsiSafe(sym)) return cur + ' ' + sign + numText;
    return sign + sym + numText;
  }

  /* =====================================================================
   * 4. Order normalization & reconciliation
   * ===================================================================== */

  function cellAt(row, idx) {
    if (typeof idx !== 'number' || idx < 0 || idx >= row.length) return '';
    var v = row[idx];
    return v == null ? '' : String(v).trim();
  }

  function createOrder(orderId) {
    return {
      orderId: orderId,
      invoiceNumber: '',
      orderDate: '',
      customerName: '',
      customerEmail: '',
      status: '',
      currency: '',
      billingAddress: '',
      shippingAddress: '',
      shippingCountry: '',
      items: [],
      orderDiscountRaw: null,
      shippingRaw: null,
      taxRaw: null,
      sourceTotalRaw: null
    };
  }

  function parseOrders(parsed, mapping, options) {
    options = options || {};
    var headers = (parsed && parsed.headers) || [];
    var rows = (parsed && parsed.rows) || [];
    mapping = mapping || {};
    var prefix = options.invoicePrefix == null ? 'INV-' : String(options.invoicePrefix);
    var hasOrderId = typeof mapping.orderId === 'number' && mapping.orderId >= 0;
    var billingGroup = detectAddressGroup(headers, 'billing');
    var shippingGroup = detectAddressGroup(headers, 'shipping');
    var orders = [], byKey = {}, lastOrder = null, genId = 0;

    function resolveAddress(row, mapVal) {
      if (mapVal === '@billing') return composeAddressParts(row, headers, billingGroup);
      if (mapVal === '@shipping') return composeAddressParts(row, headers, shippingGroup);
      if (typeof mapVal === 'number' && mapVal >= 0) {
        var v = cellAt(row, mapVal);
        return v ? { text: v, country: '', lines: [v] } : { text: '', country: '', lines: [] };
      }
      return { text: '', country: '', lines: [] };
    }

    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      var order = null;
      var idVal = hasOrderId ? cellAt(row, mapping.orderId) : '';
      if (hasOrderId) {
        if (idVal) {
          if (!byKey[idVal]) {
            order = createOrder(idVal);
            byKey[idVal] = order;
            orders.push(order);
          } else {
            order = byKey[idVal];
          }
          lastOrder = order;
        } else {
          order = lastOrder;
          if (!order) continue;
        }
      } else {
        var any = false;
        for (var c = 0; c < row.length; c++) if (String(row[c] || '').trim() !== '') { any = true; break; }
        if (!any) continue;
        genId += 1;
        order = createOrder('ROW-' + genId);
        orders.push(order);
        lastOrder = null;
      }

      if (!order.orderDate) order.orderDate = normalizeDate(cellAt(row, mapping.orderDate));
      if (!order.customerName) order.customerName = cellAt(row, mapping.customerName);
      if (!order.customerEmail) order.customerEmail = cellAt(row, mapping.customerEmail);
      if (!order.status) order.status = cellAt(row, mapping.status);
      if (!order.currency) order.currency = cellAt(row, mapping.currency).toUpperCase();

      if (!order.billingAddress) {
        var bill = resolveAddress(row, mapping.billingAddress);
        if (bill.text) order.billingAddress = bill.text;
      }
      if (!order.shippingAddress || !order.shippingCountry) {
        var ship = resolveAddress(row, mapping.shippingAddress);
        if (ship.text && !order.shippingAddress) order.shippingAddress = ship.text;
        if (ship.country && !order.shippingCountry) order.shippingCountry = ship.country;
      }

      var odStr = cellAt(row, mapping.orderDiscount);
      if (order.orderDiscountRaw === null && odStr !== '') {
        var od = parseNumber(odStr);
        if (!isNaN(od)) order.orderDiscountRaw = od;
      }
      var shStr = cellAt(row, mapping.shipping);
      if (order.shippingRaw === null && shStr !== '') {
        var sh = parseNumber(shStr);
        if (!isNaN(sh)) order.shippingRaw = sh;
      }
      var txStr = cellAt(row, mapping.tax);
      if (order.taxRaw === null && txStr !== '') {
        var tx = parseNumber(txStr);
        if (!isNaN(tx)) order.taxRaw = tx;
      }
      var totStr = cellAt(row, mapping.total);
      if (order.sourceTotalRaw === null && totStr !== '') {
        var tot = parseNumber(totStr);
        if (!isNaN(tot)) order.sourceTotalRaw = tot;
      }

      // Line item
      var title = cellAt(row, mapping.lineItem);
      var sku = cellAt(row, mapping.sku);
      var qtyStr = cellAt(row, mapping.qty);
      var priceStr = cellAt(row, mapping.unitPrice);
      var discStr = cellAt(row, mapping.lineDiscount);
      if (title || sku || qtyStr || priceStr) {
        if (!(title === '' && sku === '' && priceStr === '')) {
          var qty = qtyStr === '' ? 1 : parseNumber(qtyStr);
          if (isNaN(qty)) qty = 1;
          var price = priceStr === '' ? 0 : parseNumber(priceStr);
          if (isNaN(price)) price = 0;
          var ldisc = discStr === '' ? 0 : parseNumber(discStr);
          if (isNaN(ldisc)) ldisc = 0;
          order.items.push({
            title: title || sku || 'Item',
            sku: sku,
            qty: qty,
            unitPrice: round2(price),
            discount: round2(ldisc),
            lineTotal: round2(qty * price)
          });
        }
      }
    }

    var usedNumbers = {};
    for (var i = 0; i < orders.length; i++) finalizeOrder(orders[i], prefix, usedNumbers);
    return orders;
  }

  function sanitizeInvoiceKey(orderId) {
    var s = String(orderId == null ? '' : orderId).trim().replace(/^#+/, '');
    s = s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return s || 'ORDER';
  }

  function uniqueInvoiceNumber(prefix, orderId, used) {
    var base = String(prefix == null ? '' : prefix) + sanitizeInvoiceKey(orderId);
    var num = base, n = 1;
    while (used[num]) { n += 1; num = base + '-' + n; }
    used[num] = true;
    return num;
  }

  function finalizeOrder(o, prefix, usedNumbers) {
    o.currency = (o.currency || 'USD').toUpperCase();
    var subtotal = 0, lineDisc = 0, qtySum = 0;
    for (var i = 0; i < o.items.length; i++) {
      subtotal += o.items[i].lineTotal;
      lineDisc += o.items[i].discount;
      qtySum += o.items[i].qty;
    }
    o.itemsSubtotal = round2(subtotal);
    o.subtotal = o.itemsSubtotal;
    o.lineDiscountTotal = round2(lineDisc);
    if (o.orderDiscountRaw !== null && (o.orderDiscountRaw > 0 || o.lineDiscountTotal === 0)) {
      o.discount = round2(o.orderDiscountRaw);
    } else {
      o.discount = o.lineDiscountTotal;
    }
    o.shipping = round2(o.shippingRaw || 0);
    o.tax = round2(o.taxRaw || 0);
    o.calculatedTotal = round2(o.itemsSubtotal - o.discount + o.shipping + o.tax);
    o.sourceTotal = o.sourceTotalRaw === null ? null : round2(o.sourceTotalRaw);
    o.total = o.sourceTotal !== null ? o.sourceTotal : o.calculatedTotal;
    o.variance = o.sourceTotal !== null ? round2(o.total - o.calculatedTotal) : 0;
    o.lineItemCount = o.items.length;
    o.totalQty = round2(qtySum);
    o.invoiceNumber = uniqueInvoiceNumber(prefix, o.orderId, usedNumbers);
    o.orderDate = o.orderDate || '';
    o.shippingCountry = o.shippingCountry || '';
  }

  /* =====================================================================
   * 5. Accounting summary CSV
   * ===================================================================== */

  function buildSummaryRows(orders) {
    var rows = [];
    var i, o;
    var byCur = {}, curOrder = [];
    for (i = 0; i < orders.length; i++) {
      o = orders[i];
      rows.push([
        o.invoiceNumber, displayOrderId(o.orderId), o.orderDate, o.status, o.customerName, o.customerEmail,
        o.shippingCountry, o.currency, o.lineItemCount, o.totalQty,
        amountString(o.itemsSubtotal, o.currency), amountString(o.discount, o.currency),
        amountString(o.shipping, o.currency), amountString(o.tax, o.currency),
        amountString(o.calculatedTotal, o.currency),
        o.sourceTotal === null ? '' : amountString(o.sourceTotal, o.currency),
        amountString(o.variance, o.currency), amountString(o.total, o.currency)
      ]);
      if (!byCur[o.currency]) {
        byCur[o.currency] = { count: 0, items: 0, qty: 0, subtotal: 0, discount: 0, shipping: 0, tax: 0, calc: 0, source: 0, variance: 0, total: 0, sourceCount: 0 };
        curOrder.push(o.currency);
      }
      var b = byCur[o.currency];
      b.count += 1;
      b.items += o.lineItemCount;
      b.qty += o.totalQty;
      b.subtotal += o.itemsSubtotal;
      b.discount += o.discount;
      b.shipping += o.shipping;
      b.tax += o.tax;
      b.calc += o.calculatedTotal;
      if (o.sourceTotal !== null) { b.source += o.sourceTotal; b.sourceCount += 1; } else { b.source += o.calculatedTotal; }
      b.variance += o.variance;
      b.total += o.total;
    }
    for (i = 0; i < curOrder.length; i++) {
      var cur = curOrder[i], g = byCur[cur];
      rows.push([
        'TOTAL (' + cur + ')', '', '', '', '', '', '', cur, g.items, round2(g.qty),
        amountString(g.subtotal, cur), amountString(g.discount, cur), amountString(g.shipping, cur),
        amountString(g.tax, cur), amountString(g.calc, cur), amountString(g.source, cur),
        amountString(g.variance, cur), amountString(g.total, cur)
      ]);
    }
    return rows;
  }

  function buildSummaryCSV(orders) {
    return encodeCSV(SUMMARY_HEADERS, buildSummaryRows(orders), { addUtf8Bom: true, neutralizeFormula: true });
  }

  function displayOrderId(orderId) {
    return String(orderId == null ? '' : orderId).replace(/^#+/, '');
  }

  /* =====================================================================
   * 6. Pure-JS PDF writer
   * ===================================================================== */

  var HELV_WIDTHS = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
    278, 278, 584, 584, 584, 556, 1015,
    667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
    278, 278, 278, 469, 556, 333,
    556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500,
    334, 260, 334, 350
  ];

  var WINANSI_EXTRA = {
    '\u20AC': 0x80, '\u201A': 0x82, '\u0192': 0x83, '\u201E': 0x84, '\u2026': 0x85,
    '\u2020': 0x86, '\u2021': 0x87, '\u02C6': 0x88, '\u2030': 0x89, '\u0160': 0x8A,
    '\u2039': 0x8B, '\u0152': 0x8C, '\u017D': 0x8E, '\u2018': 0x91, '\u2019': 0x92,
    '\u201C': 0x93, '\u201D': 0x94, '\u2022': 0x95, '\u2013': 0x96, '\u2014': 0x97,
    '\u02DC': 0x98, '\u2122': 0x99, '\u0161': 0x9A, '\u203A': 0x9B, '\u0153': 0x9C,
    '\u017E': 0x9E, '\u0178': 0x9F, '\u00A0': 0x20
  };

  function winAnsiCode(ch) {
    var code = ch.charCodeAt(0);
    if (code <= 0xFF) return code === 0xA0 ? 0x20 : code;
    var extra = WINANSI_EXTRA[ch];
    return extra != null ? extra : 0x3F;
  }

  function encodeWinAnsi(str) {
    var out = '';
    for (var i = 0; i < str.length; i++) out += String.fromCharCode(winAnsiCode(str.charAt(i)));
    return out;
  }

  function toHexString(str) {
    var bytes = encodeWinAnsi(str);
    var hex = '';
    for (var i = 0; i < bytes.length; i++) {
      var h = bytes.charCodeAt(i).toString(16);
      hex += h.length === 1 ? '0' + h : h;
    }
    return hex;
  }

  function charWidth(code) {
    if (code >= 32 && code <= 126) return HELV_WIDTHS[code - 32];
    if (code === 0x95) return 350;
    return 556;
  }

  function measureText(str, size) {
    var total = 0;
    for (var i = 0; i < str.length; i++) total += charWidth(winAnsiCode(str.charAt(i)));
    return total * size / 1000;
  }

  function fitText(str, size, maxWidth) {
    if (maxWidth == null || measureText(str, size) <= maxWidth) return str;
    var ell = '\u2026';
    var ellW = measureText(ell, size);
    var out = '';
    var w = 0;
    for (var i = 0; i < str.length; i++) {
      var cw = charWidth(winAnsiCode(str.charAt(i))) * size / 1000;
      if (w + cw + ellW > maxWidth) break;
      out += str.charAt(i);
      w += cw;
    }
    return out + ell;
  }

  function wrapLine(line, size, maxWidth) {
    var words = String(line).split(/\s+/).filter(function (w) { return w.length > 0; });
    if (!words.length) return [''];
    var lines = [], current = '';
    for (var i = 0; i < words.length; i++) {
      var word = words[i];
      var candidate = current ? current + ' ' + word : word;
      if (measureText(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) { lines.push(current); current = ''; }
      while (measureText(word, size) > maxWidth) {
        var cut = '';
        for (var j = 0; j < word.length; j++) {
          if (measureText(cut + word.charAt(j), size) > maxWidth) break;
          cut += word.charAt(j);
        }
        if (!cut) cut = word.charAt(0);
        lines.push(cut);
        word = word.slice(cut.length);
      }
      current = word;
    }
    if (current) lines.push(current);
    return lines;
  }

  function hexToRgb(hex) {
    var s = String(hex == null ? '' : hex).trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (!/^[0-9a-fA-F]{6}$/.test(s)) s = '059669';
    return [parseInt(s.slice(0, 2), 16) / 255, parseInt(s.slice(2, 4), 16) / 255, parseInt(s.slice(4, 6), 16) / 255];
  }

  function fmtNum(n) {
    var v = Math.round(n * 100) / 100;
    return String(v);
  }

  function PdfBuilder(pageSize) {
    var key = String(pageSize || 'A4').toUpperCase();
    var dims = PAGE_SIZES[key] || PAGE_SIZES.A4;
    this.W = dims[0];
    this.H = dims[1];
    this.pages = [];
    this.cur = null;
    this.addPage();
  }

  PdfBuilder.prototype.addPage = function () {
    this.cur = { W: this.W, H: this.H, ops: [] };
    this.pages.push(this.cur);
    return this.cur;
  };

  PdfBuilder.prototype._fill = function (color) {
    var c = hexToRgb(color);
    return fmtNum(c[0]) + ' ' + fmtNum(c[1]) + ' ' + fmtNum(c[2]) + ' rg';
  };

  PdfBuilder.prototype._stroke = function (color) {
    var c = hexToRgb(color);
    return fmtNum(c[0]) + ' ' + fmtNum(c[1]) + ' ' + fmtNum(c[2]) + ' RG';
  };

  PdfBuilder.prototype.rect = function (x, top, w, h, fill, stroke, lw) {
    var p = this.cur;
    var y = p.H - top - h;
    var ops = ['q'];
    if (fill) ops.push(this._fill(fill));
    if (stroke) { ops.push(this._stroke(stroke)); ops.push(fmtNum(lw || 1) + ' w'); }
    ops.push(fmtNum(x) + ' ' + fmtNum(y) + ' ' + fmtNum(w) + ' ' + fmtNum(h) + ' re');
    ops.push(fill && stroke ? 'B' : (fill ? 'f' : 'S'));
    ops.push('Q');
    p.ops.push(ops.join(' '));
  };

  PdfBuilder.prototype.line = function (x1, top1, x2, top2, color, lw) {
    var p = this.cur;
    var y1 = p.H - top1, y2 = p.H - top2;
    p.ops.push('q ' + this._stroke(color || '#CBD5E1') + ' ' + fmtNum(lw || 0.8) + ' w ' +
      fmtNum(x1) + ' ' + fmtNum(y1) + ' m ' + fmtNum(x2) + ' ' + fmtNum(y2) + ' l S Q');
  };

  PdfBuilder.prototype.text = function (str, x, top, opts) {
    opts = opts || {};
    var p = this.cur;
    var size = opts.size || 10;
    var font = opts.bold ? 'F2' : 'F1';
    var color = opts.color || '#0F172A';
    var raw = str == null ? '' : String(str).replace(/\r/g, '').replace(/\n/g, ' ');
    if (!raw) return 0;
    if (opts.maxWidth) raw = fitText(raw, size, opts.maxWidth);
    var w = measureText(raw, size);
    var dx = x;
    if (opts.align === 'right') dx = x - w;
    else if (opts.align === 'center') dx = x - w / 2;
    var baseTop = top + size * 0.80;
    var py = p.H - baseTop;
    var hexStr = toHexString(raw);
    if (!hexStr) return 0;
    var c = hexToRgb(color);
    p.ops.push('BT /' + font + ' ' + fmtNum(size) + ' Tf ' + fmtNum(c[0]) + ' ' + fmtNum(c[1]) + ' ' +
      fmtNum(c[2]) + ' rg 1 0 0 1 ' + fmtNum(dx) + ' ' + fmtNum(py) + ' Tm <' + hexStr + '> Tj ET');
    return w;
  };

  PdfBuilder.prototype.wrapText = function (str, x, top, maxWidth, opts) {
    opts = opts || {};
    var size = opts.size || 9;
    var color = opts.color || '#0F172A';
    var bold = !!opts.bold;
    var lineHeight = opts.lineHeight || size * 1.3;
    var maxLines = opts.maxLines || 999;
    var paragraphs = String(str == null ? '' : str).split(/\r?\n/);
    var allLines = [];
    for (var i = 0; i < paragraphs.length; i++) {
      var wrapped = wrapLine(paragraphs[i], size, maxWidth);
      for (var j = 0; j < wrapped.length; j++) allLines.push(wrapped[j]);
    }
    if (allLines.length > maxLines) {
      allLines = allLines.slice(0, maxLines);
      allLines[maxLines - 1] = fitText(allLines[maxLines - 1], size, maxWidth);
    }
    var y = top;
    for (var k = 0; k < allLines.length; k++) {
      this.text(allLines[k], x, y, { size: size, bold: bold, color: color, maxWidth: maxWidth });
      y += lineHeight;
    }
    return y;
  };

  PdfBuilder.prototype.build = function () {
    var pageCount = this.pages.length;
    var objects = [];
    var kids = [];
    var i;
    for (i = 0; i < pageCount; i++) kids.push(String(5 + i * 2) + ' 0 R');
    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pageCount + ' >>';
    objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    for (i = 0; i < pageCount; i++) {
      var page = this.pages[i];
      var pId = 5 + i * 2, cId = 6 + i * 2;
      objects[pId] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + fmtNum(page.W) + ' ' + fmtNum(page.H) +
        '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + cId + ' 0 R >>';
      var stream = page.ops.join('\n');
      objects[cId] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
    }
    var out = '%PDF-1.4\n%' + String.fromCharCode(0xE2, 0xE3, 0xCF, 0xD3) + '\n';
    var totalObjs = 4 + pageCount * 2;
    var offsets = [0];
    for (var id = 1; id <= totalObjs; id++) {
      offsets[id] = out.length;
      out += id + ' 0 obj\n' + objects[id] + '\nendobj\n';
    }
    var xrefPos = out.length;
    out += 'xref\n0 ' + (totalObjs + 1) + '\n';
    out += '0000000000 65535 f \n';
    for (id = 1; id <= totalObjs; id++) {
      var off = String(offsets[id]);
      while (off.length < 10) off = '0' + off;
      out += off + ' 00000 n \n';
    }
    out += 'trailer\n<< /Size ' + (totalObjs + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n';
    var bytes = new Uint8Array(out.length);
    for (var k = 0; k < out.length; k++) bytes[k] = out.charCodeAt(k) & 0xFF;
    return bytes;
  };

  /* ------------------------- invoice rendering ------------------------- */

  function normalizeSettings(settings) {
    settings = settings || {};
    var out = {
      storeName: String(settings.storeName == null ? '' : settings.storeName).trim() || DEFAULT_SETTINGS.storeName,
      taxId: String(settings.taxId == null ? '' : settings.taxId).trim(),
      logoText: String(settings.logoText == null ? '' : settings.logoText).trim(),
      accentColor: String(settings.accentColor == null ? '' : settings.accentColor).trim() || DEFAULT_SETTINGS.accentColor,
      invoicePrefix: settings.invoicePrefix == null ? DEFAULT_SETTINGS.invoicePrefix : String(settings.invoicePrefix),
      pageSize: String(settings.pageSize || DEFAULT_SETTINGS.pageSize).toUpperCase() === 'LETTER' ? 'LETTER' : 'A4'
    };
    if (!/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(out.accentColor)) out.accentColor = DEFAULT_SETTINGS.accentColor;
    return out;
  }

  function defaultLogoText(storeName) {
    var words = String(storeName || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'OD';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
  }

  function partyLines(name, email, address) {
    var lines = [];
    var addrLines = String(address || '').split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var cleanName = String(name || '').trim();
    if (cleanName && addrLines.length && addrLines[0].toLowerCase() === cleanName.toLowerCase()) {
      lines.push(addrLines.shift());
    } else if (cleanName) {
      lines.push(cleanName);
    }
    if (email) lines.push(email);
    for (var i = 0; i < addrLines.length; i++) lines.push(addrLines[i]);
    return lines.join('\n') || '\u2014';
  }

  function drawItemsHeader(pdf, y, accent, layout) {
    pdf.rect(layout.M, y, layout.contentW, 20, accent);
    pdf.text('#', layout.M + 6, y + 6, { size: 7.6, bold: true, color: '#FFFFFF' });
    pdf.text('DESCRIPTION', layout.descX, y + 6, { size: 7.6, bold: true, color: '#FFFFFF' });
    pdf.text('SKU', layout.skuX, y + 6, { size: 7.6, bold: true, color: '#FFFFFF', maxWidth: layout.skuW });
    pdf.text('QTY', layout.qtyRight, y + 6, { size: 7.6, bold: true, color: '#FFFFFF', align: 'right' });
    pdf.text('UNIT PRICE', layout.unitRight, y + 6, { size: 7.6, bold: true, color: '#FFFFFF', align: 'right' });
    pdf.text('AMOUNT', layout.amountRight, y + 6, { size: 7.6, bold: true, color: '#FFFFFF', align: 'right' });
  }

  function renderInvoiceInto(pdf, order, settings) {
    var s = normalizeSettings(settings);
    var W = pdf.cur.W, H = pdf.cur.H;
    var M = 42, contentW = W - M * 2, right = W - M;
    var accent = s.accentColor;
    var dark = '#0F172A', body = '#334155', muted = '#475569', light = '#64748B', border = '#E2E8F0', soft = '#F1F5F9';
    var startPage = pdf.pages.length - 1;

    // Top accent bar
    pdf.rect(0, 0, W, 8, accent);

    // Logo mark
    var logoText = s.logoText || defaultLogoText(s.storeName);
    if (logoText.length > 4) logoText = logoText.slice(0, 4);
    var logoSize = 44, lx = M, ly = 30;
    pdf.rect(lx, ly, logoSize, logoSize, accent);
    var logoFont = logoText.length <= 2 ? 18 : (logoText.length === 3 ? 14 : 11.5);
    pdf.text(logoText, lx + logoSize / 2, ly + (logoSize - logoFont * 0.82) / 2, {
      size: logoFont, bold: true, color: '#FFFFFF', align: 'center', maxWidth: logoSize - 6
    });

    // Store identity
    var sx = lx + logoSize + 14;
    pdf.text(s.storeName, sx, 31, { size: 17, bold: true, color: dark, maxWidth: contentW * 0.52 });
    pdf.text('Tax ID / VAT: ' + (s.taxId || '\u2014'), sx, 54, { size: 8.8, color: muted });
    pdf.text('Seller invoice', sx, 66, { size: 8, color: light });

    // Invoice meta (right)
    pdf.text('TAX INVOICE', right, 29, { size: 20, bold: true, color: accent, align: 'right' });
    pdf.text('Invoice #: ' + order.invoiceNumber, right, 56, { size: 9.5, bold: true, color: dark, align: 'right' });
    pdf.text('Order #: ' + displayOrderId(order.orderId), right, 69, { size: 9, color: muted, align: 'right' });
    pdf.text('Date: ' + (order.orderDate || '\u2014'), right, 82, { size: 9, color: muted, align: 'right' });
    pdf.text('Currency: ' + order.currency, right, 95, { size: 9, color: muted, align: 'right' });

    // Divider
    var y = 108;
    pdf.line(M, y, right, y, border, 1);

    // Bill To / Ship To
    y = 120;
    var colW = (contentW - 24) / 2;
    var shipX = M + colW + 24;
    pdf.text('BILL TO', M, y, { size: 8.2, bold: true, color: accent });
    pdf.text('SHIP TO', shipX, y, { size: 8.2, bold: true, color: accent });
    var billY = pdf.wrapText(partyLines(order.customerName, order.customerEmail, order.billingAddress), M, y + 14, colW, {
      size: 9.2, color: dark, lineHeight: 11.8, maxLines: 7
    });
    var shipY = pdf.wrapText(partyLines(order.customerName, '', order.shippingAddress), shipX, y + 14, colW, {
      size: 9.2, color: dark, lineHeight: 11.8, maxLines: 7
    });
    y = Math.max(billY, shipY) + 14;

    // Table layout
    var layout = {
      M: M, contentW: contentW, right: right,
      descX: M + 26,
      amountRight: right - 2
    };
    layout.descW = Math.round(contentW * 0.36 * 100) / 100;
    layout.unitRight = layout.amountRight - contentW * 0.18;
    layout.qtyRight = layout.unitRight - contentW * 0.15;
    layout.skuX = layout.descX + layout.descW + 8;
    layout.skuW = Math.max(36, layout.qtyRight - layout.skuX - 8);

    drawItemsHeader(pdf, y, accent, layout);
    y += 20;
    var bottomLimit = H - 232;

    if (!order.items.length) {
      pdf.rect(M, y, contentW, 22, soft);
      pdf.text('No line items found in this order \u2014 totals below are taken from the order record.', M + 8, y + 7, { size: 8.4, color: muted, maxWidth: contentW - 16 });
      y += 22;
    } else {
      for (var i = 0; i < order.items.length; i++) {
        var item = order.items[i];
        var descLines = wrapLine(item.title, 8.8, layout.descW);
        var descMax = 2;
        if (descLines.length > descMax) {
          descLines = descLines.slice(0, descMax);
          descLines[descMax - 1] = fitText(descLines[descMax - 1] + ' \u2026', 8.8, layout.descW);
        }
        var skuText = item.sku || '\u2014';
        var skuLines = wrapLine(skuText, 8, layout.skuW);
        if (skuLines.length > 2) {
          skuLines = skuLines.slice(0, 2);
          skuLines[1] = fitText(skuLines[1] + ' \u2026', 8, layout.skuW);
        }
        var lineCount = Math.max(descLines.length, skuLines.length, 1);
        var rowH = Math.max(19, lineCount * 10.6 + 8.5);

        if (y + rowH > bottomLimit) {
          pdf.addPage();
          pdf.rect(0, 0, W, 8, accent);
          pdf.text(s.storeName, M, 24, { size: 11, bold: true, color: dark, maxWidth: contentW * 0.58 });
          pdf.text('Invoice ' + order.invoiceNumber + ' (continued)', right, 25, { size: 8.8, color: muted, align: 'right' });
          y = 48;
          drawItemsHeader(pdf, y, accent, layout);
          y += 20;
        }

        if (i % 2 === 1) pdf.rect(M, y, contentW, rowH, '#F8FAFC');
        pdf.text(String(i + 1), M + 6, y + 5.5, { size: 8.4, color: light });
        for (var d = 0; d < descLines.length; d++) {
          pdf.text(descLines[d], layout.descX, y + 5.5 + d * 10.6, { size: 8.8, color: dark, maxWidth: layout.descW });
        }
        for (var k = 0; k < skuLines.length; k++) {
          pdf.text(skuLines[k], layout.skuX, y + 5.8 + k * 10.2, { size: 8, color: muted, maxWidth: layout.skuW });
        }
        pdf.text(String(item.qty), layout.qtyRight, y + 5.5, { size: 8.8, color: body, align: 'right' });
        pdf.text(formatMoney(item.unitPrice, order.currency), layout.unitRight, y + 5.5, { size: 8.8, color: body, align: 'right' });
        pdf.text(formatMoney(item.lineTotal, order.currency), layout.amountRight, y + 5.5, { size: 8.8, bold: true, color: dark, align: 'right' });
        y += rowH;
        pdf.line(M, y, right, y, border, 0.6);
      }
    }

    // Totals block
    var boxTop = y + 12;
    var rows = [
      ['Subtotal', formatMoney(order.itemsSubtotal, order.currency)],
      ['Discount', order.discount > 0 ? '-' + formatMoney(order.discount, order.currency) : formatMoney(0, order.currency)],
      ['Shipping', formatMoney(order.shipping, order.currency)],
      ['Tax', formatMoney(order.tax, order.currency)]
    ];
    if (Math.abs(order.variance) >= 0.005) rows.push(['Adjustment', formatMoney(order.variance, order.currency)]);
    var totalsW = 208;
    var tx = right - totalsW;
    var rowsH = rows.length * 14 + 10;
    var barH = 24;
    var boxH = rowsH + barH;
    pdf.rect(tx, boxTop, totalsW, boxH, '#F8FAFC', border, 0.8);
    var ty = boxTop + 7;
    for (var r = 0; r < rows.length; r++) {
      pdf.text(rows[r][0], tx + 10, ty, { size: 9, color: muted });
      pdf.text(rows[r][1], tx + totalsW - 10, ty, { size: 9, color: dark, align: 'right' });
      ty += 14;
    }
    var barTop = boxTop + rowsH;
    pdf.rect(tx, barTop, totalsW, barH, accent);
    pdf.text('TOTAL', tx + 10, barTop + 7, { size: 10, bold: true, color: '#FFFFFF' });
    pdf.text(formatMoney(order.total, order.currency), tx + totalsW - 10, barTop + 6.5, { size: 10.5, bold: true, color: '#FFFFFF', align: 'right' });

    // Left-side notes next to totals
    var noteY = boxTop + 6;
    pdf.text('Items: ' + order.lineItemCount + '  \u00B7  Total Qty: ' + order.totalQty, M, noteY, { size: 8.8, color: muted });
    pdf.text('Amounts in ' + order.currency, M, noteY + 13, { size: 8.8, color: muted });
    if (order.status) pdf.text('Order status: ' + order.status, M, noteY + 26, { size: 8.8, color: muted, maxWidth: contentW - totalsW - 16 });
    if (Math.abs(order.variance) >= 0.005) {
      pdf.text('Adjustment reconciles this invoice with the source order total.', M, noteY + 39, { size: 7.8, color: light, maxWidth: contentW - totalsW - 16 });
    }
    pdf.text('Thank you for your business.', M, boxTop + boxH - 10, { size: 9, bold: true, color: accent });

    // Page footers for every page this invoice spans
    var endPage = pdf.pages.length - 1;
    var saved = pdf.cur;
    for (var pi = startPage; pi <= endPage; pi++) {
      pdf.cur = pdf.pages[pi];
      pdf.line(M, H - 50, right, H - 50, border, 0.8);
      var footLeft = s.storeName + (s.taxId ? '  \u00B7  Tax ID / VAT: ' + s.taxId : '');
      pdf.text(footLeft, M, H - 43, { size: 7.4, color: light, maxWidth: contentW * 0.68 });
      pdf.text('Invoice ' + order.invoiceNumber + '  \u00B7  Page ' + (pi - startPage + 1) + ' of ' + (endPage - startPage + 1), right, H - 43, { size: 7.4, color: light, align: 'right' });
      pdf.text('Generated offline with OrderDocs CSV Studio', M + contentW / 2, H - 30, { size: 6.6, color: '#94A3B8', align: 'center' });
    }
    pdf.cur = saved;
  }

  function renderInvoicePdf(order, settings) {
    var s = normalizeSettings(settings);
    var pdf = new PdfBuilder(s.pageSize);
    renderInvoiceInto(pdf, order, s);
    return pdf.build();
  }

  function renderMergedPdf(orders, settings) {
    var s = normalizeSettings(settings);
    var pdf = new PdfBuilder(s.pageSize);
    for (var i = 0; i < orders.length; i++) {
      if (i > 0) pdf.addPage();
      renderInvoiceInto(pdf, orders[i], s);
    }
    return pdf.build();
  }

  /* =====================================================================
   * 7. Stored ZIP writer
   * ===================================================================== */

  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8Encode(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code < 0x80) out.push(code);
      else if (code < 0x800) out.push(0xC0 | (code >> 6), 0x80 | (code & 63));
      else out.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    }
    return new Uint8Array(out);
  }

  function buildZip(files, date) {
    var now = date || new Date();
    var dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
    var dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
    var locals = [], centrals = [], offset = 0;

    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var nameBytes = utf8Encode(file.name);
      var data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
      var crc = crc32(data);

      var local = new Uint8Array(30 + nameBytes.length);
      var ldv = new DataView(local.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(6, 0x0800, true);
      ldv.setUint16(8, 0, true);
      ldv.setUint16(10, dosTime, true);
      ldv.setUint16(12, dosDate, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, data.length, true);
      ldv.setUint32(22, data.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      locals.push(local, data);

      var central = new Uint8Array(46 + nameBytes.length);
      var cdv = new DataView(central.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, dosTime, true);
      cdv.setUint16(14, dosDate, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, data.length, true);
      cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      central.set(nameBytes, 46);
      centrals.push(central);

      offset += local.length + data.length;
    }

    var centralSize = 0;
    for (var c = 0; c < centrals.length; c++) centralSize += centrals[c].length;
    var eocd = new Uint8Array(22);
    var edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, files.length, true);
    edv.setUint16(10, files.length, true);
    edv.setUint32(12, centralSize, true);
    edv.setUint32(16, offset, true);
    edv.setUint16(20, 0, true);

    var total = offset + centralSize + eocd.length;
    var out = new Uint8Array(total);
    var pos = 0;
    for (var l = 0; l < locals.length; l++) { out.set(locals[l], pos); pos += locals[l].length; }
    for (var m = 0; m < centrals.length; m++) { out.set(centrals[m], pos); pos += centrals[m].length; }
    out.set(eocd, pos);
    return out;
  }

  function safeFilename(name) {
    return String(name == null ? '' : name).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'invoice';
  }

  function buildInvoicesZip(orders, settings) {
    var files = [];
    for (var i = 0; i < orders.length; i++) {
      var order = orders[i];
      files.push({
        name: 'invoices/' + safeFilename(order.invoiceNumber) + '.pdf',
        data: renderInvoicePdf(order, settings)
      });
    }
    return buildZip(files);
  }

  return {
    VERSION: VERSION,
    PAGE_SIZES: PAGE_SIZES,
    SUMMARY_HEADERS: SUMMARY_HEADERS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    FIELD_LABELS: FIELD_LABELS,
    FIELD_ORDER: FIELD_ORDER,
    parseCSV: parseCSV,
    escapeCSVCell: escapeCSVCell,
    encodeCSV: encodeCSV,
    detectFormat: detectFormat,
    detectAddressGroup: detectAddressGroup,
    autoMapColumns: autoMapColumns,
    composeAddressParts: composeAddressParts,
    parseNumber: parseNumber,
    normalizeDate: normalizeDate,
    formatMoney: formatMoney,
    amountString: amountString,
    parseOrders: parseOrders,
    buildSummaryRows: buildSummaryRows,
    buildSummaryCSV: buildSummaryCSV,
    renderInvoicePdf: renderInvoicePdf,
    renderMergedPdf: renderMergedPdf,
    buildInvoicesZip: buildInvoicesZip,
    buildZip: buildZip,
    crc32: crc32
  };
});
