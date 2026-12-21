/*!
 * OrderDocs CSV Studio v1.0 — UI wiring
 * Works on the SellerSheet Tools web page and inside the standalone offline HTML.
 */
(function () {
  'use strict';

  var OD = window.OrderDocs;
  if (!OD) return;

  var state = {
    parsed: null,
    headers: [],
    mapping: null,
    orders: [],
    format: '',
    fileName: '',
    previewIndex: 0,
    settings: {
      storeName: OD.DEFAULT_SETTINGS.storeName,
      taxId: OD.DEFAULT_SETTINGS.taxId,
      logoText: OD.DEFAULT_SETTINGS.logoText,
      accentColor: OD.DEFAULT_SETTINGS.accentColor,
      invoicePrefix: OD.DEFAULT_SETTINGS.invoicePrefix,
      pageSize: OD.DEFAULT_SETTINGS.pageSize
    }
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(msg, type) {
    if (window.SellerSheet && typeof window.SellerSheet.showToast === 'function') {
      window.SellerSheet.showToast(msg, type);
      return;
    }
    var existing = document.getElementById('od-toast');
    if (existing) existing.remove();
    var el = document.createElement('div');
    el.id = 'od-toast';
    el.className = 'ss-toast' + (type === 'error' ? ' ss-toast-error' : '');
    el.setAttribute('role', 'status');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.classList.add('ss-toast-visible'); }, 10);
    setTimeout(function () {
      el.classList.remove('ss-toast-visible');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 250);
    }, 3200);
  }

  function stamp() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
  }

  function downloadBytes(bytes, filename, mime) {
    var blob = new Blob([bytes], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
  }

  function formatLabel(fmt) {
    if (fmt === 'shopify') return 'Shopify Orders CSV detected';
    if (fmt === 'etsy') return 'Etsy Orders CSV detected';
    return 'Generic order CSV detected';
  }

  function normalizeHex(v) {
    var s = String(v == null ? '' : v).trim();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
      s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    }
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
    return null;
  }

  function initials(name) {
    var words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'OD';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
  }

  /* ------------------------------ mapping UI ------------------------------ */

  function renderMapping() {
    var grid = $('oi-mapping-grid');
    grid.innerHTML = '';
    var billingGroup = OD.detectAddressGroup(state.headers, 'billing');
    var shippingGroup = OD.detectAddressGroup(state.headers, 'shipping');
    OD.FIELD_ORDER.forEach(function (field) {
      var wrap = document.createElement('div');
      wrap.className = 'field';
      var label = document.createElement('label');
      label.setAttribute('for', 'oi-map-' + field);
      label.textContent = OD.FIELD_LABELS[field];
      var sel = document.createElement('select');
      sel.id = 'oi-map-' + field;
      sel.setAttribute('data-field', field);
      sel.add(new Option('— Not in file —', '-1'));
      if (field === 'billingAddress' || field === 'shippingAddress') {
        if (billingGroup) sel.add(new Option('Compose: ' + billingGroup.label, '@billing'));
        if (shippingGroup) sel.add(new Option('Compose: ' + shippingGroup.label, '@shipping'));
      }
      for (var i = 0; i < state.headers.length; i++) {
        var h = state.headers[i] || ('Column ' + (i + 1));
        sel.add(new Option((i + 1) + '. ' + h, String(i)));
      }
      var cur = state.mapping[field];
      sel.value = cur == null ? '-1' : String(cur);
      sel.addEventListener('change', function () {
        var v = sel.value;
        state.mapping[field] = (v === '@billing' || v === '@shipping') ? v : parseInt(v, 10);
        recompute();
      });
      wrap.appendChild(label);
      wrap.appendChild(sel);
      grid.appendChild(wrap);
    });
  }

  /* ------------------------------ results UI ------------------------------ */

  function partyHtml(name, email, address) {
    var addr = String(address || '').split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var nm = String(name || '').trim();
    var html = '';
    if (nm && addr.length && addr[0].toLowerCase() === nm.toLowerCase()) {
      html += '<div>' + esc(addr.shift()) + '</div>';
    } else if (nm) {
      html += '<div>' + esc(nm) + '</div>';
    }
    if (email) html += '<div class="od-inv-party-email">' + esc(email) + '</div>';
    addr.forEach(function (l) { html += '<div>' + esc(l) + '</div>'; });
    return html || '&mdash;';
  }

  function buildPreviewHtml(order, settings) {
    var storeName = String(settings.storeName || '').trim() || 'Your Store Name';
    var accent = normalizeHex(settings.accentColor) || '#059669';
    var logoText = String(settings.logoText || '').trim() || initials(storeName);
    var taxId = String(settings.taxId || '').trim();
    var rowsHtml = '';
    if (!order.items.length) {
      rowsHtml = '<tr><td colspan="6">No line items found in this order &mdash; totals are taken from the order record.</td></tr>';
    } else {
      order.items.forEach(function (item, idx) {
        rowsHtml += '<tr>' +
          '<td>' + (idx + 1) + '</td>' +
          '<td>' + esc(item.title) + '</td>' +
          '<td class="sku">' + esc(item.sku || '—') + '</td>' +
          '<td class="r">' + esc(item.qty) + '</td>' +
          '<td class="r">' + esc(OD.formatMoney(item.unitPrice, order.currency)) + '</td>' +
          '<td class="r"><strong>' + esc(OD.formatMoney(item.lineTotal, order.currency)) + '</strong></td>' +
          '</tr>';
      });
    }
    var totals = '';
    function trow(label, value) {
      totals += '<div class="od-inv-total-row"><span>' + esc(label) + '</span><span>' + esc(value) + '</span></div>';
    }
    trow('Subtotal', OD.formatMoney(order.itemsSubtotal, order.currency));
    trow('Discount', order.discount > 0 ? '-' + OD.formatMoney(order.discount, order.currency) : OD.formatMoney(0, order.currency));
    trow('Shipping', OD.formatMoney(order.shipping, order.currency));
    trow('Tax', OD.formatMoney(order.tax, order.currency));
    if (Math.abs(order.variance) >= 0.005) trow('Adjustment', OD.formatMoney(order.variance, order.currency));

    var html = '' +
      '<div class="od-inv-bar"></div>' +
      '<div class="od-inv-header">' +
        '<div class="od-inv-brand">' +
          '<div class="od-inv-logo">' + esc(logoText.slice(0, 4)) + '</div>' +
          '<div>' +
            '<div class="od-inv-store">' + esc(storeName) + '</div>' +
            '<div class="od-inv-sub">Tax ID / VAT: ' + esc(taxId || '—') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="od-inv-meta">' +
          '<div class="od-inv-meta-title">TAX INVOICE</div>' +
          '<div class="od-inv-no">Invoice #: ' + esc(order.invoiceNumber) + '</div>' +
          '<div>Order #: ' + esc(String(order.orderId).replace(/^#+/, '')) + '</div>' +
          '<div>Date: ' + esc(order.orderDate || '—') + '</div>' +
          '<div>Currency: ' + esc(order.currency) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="od-inv-parties">' +
        '<div><div class="od-inv-party-label">Bill To</div><div class="od-inv-party-body">' + partyHtml(order.customerName, order.customerEmail, order.billingAddress) + '</div></div>' +
        '<div><div class="od-inv-party-label">Ship To</div><div class="od-inv-party-body">' + partyHtml(order.customerName, '', order.shippingAddress) + '</div></div>' +
      '</div>' +
      '<div class="od-inv-table-wrap"><table class="od-inv-table">' +
        '<thead><tr><th>#</th><th>Description</th><th>SKU</th><th class="r">Qty</th><th class="r">Unit Price</th><th class="r">Amount</th></tr></thead>' +
        '<tbody>' + rowsHtml + '</tbody>' +
      '</table></div>' +
      '<div class="od-inv-totals-wrap">' +
        '<div class="od-inv-notes">' +
          '<div>Items: ' + esc(order.lineItemCount) + ' &middot; Total Qty: ' + esc(order.totalQty) + '</div>' +
          '<div>Amounts in ' + esc(order.currency) + '</div>' +
          (order.status ? '<div>Order status: ' + esc(order.status) + '</div>' : '') +
          '<div class="od-inv-thanks">Thank you for your business.</div>' +
        '</div>' +
        '<div class="od-inv-totals">' + totals +
          '<div class="od-inv-grand"><span>TOTAL</span><span>' + esc(OD.formatMoney(order.total, order.currency)) + '</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="od-inv-foot"><span>' + esc(storeName) + (taxId ? ' &middot; Tax ID / VAT: ' + esc(taxId) : '') + '</span><span>Invoice ' + esc(order.invoiceNumber) + '</span></div>';

    return '<div class="od-invoice-preview" data-accent="' + esc(accent) + '" style="--od-accent:' + esc(accent) + '">' + html + '</div>';
  }

  function renderPreview() {
    var host = $('oi-invoice-preview');
    var order = state.orders[state.previewIndex] || state.orders[0];
    if (!order) { host.innerHTML = ''; return; }
    host.innerHTML = buildPreviewHtml(order, state.settings);
    var sel = $('oi-preview-select');
    if (sel) sel.value = String(state.previewIndex);
    var rows = document.querySelectorAll('#oi-order-tbody tr');
    for (var i = 0; i < rows.length; i++) {
      rows[i].classList.toggle('od-row-active', parseInt(rows[i].getAttribute('data-index'), 10) === state.previewIndex);
    }
  }

  function renderResults() {
    var orders = state.orders;
    $('oi-results').classList.remove('hidden');

    // KPIs
    var lineItems = 0, qty = 0;
    var byCur = {}, curOrder = [];
    for (var i = 0; i < orders.length; i++) {
      var o = orders[i];
      lineItems += o.lineItemCount;
      qty += o.totalQty;
      if (!byCur[o.currency]) { byCur[o.currency] = 0; curOrder.push(o.currency); }
      byCur[o.currency] += o.total;
    }
    $('oi-kpi-orders').textContent = String(orders.length);
    $('oi-kpi-orders-sub').textContent = orders.length === 1 ? '1 invoice' : orders.length + ' invoices';
    $('oi-kpi-items').textContent = String(lineItems);
    $('oi-kpi-items-sub').textContent = 'Total qty ' + (Math.round(qty * 100) / 100);

    if (curOrder.length === 1) {
      $('oi-kpi-total').textContent = OD.formatMoney(byCur[curOrder[0]], curOrder[0]);
      $('oi-kpi-total-sub').textContent = 'All invoices in ' + curOrder[0];
    } else {
      $('oi-kpi-total').textContent = curOrder.length + ' currencies';
      $('oi-kpi-total-sub').textContent = curOrder.join(' · ');
    }

    var flagged = [];
    for (i = 0; i < orders.length; i++) if (Math.abs(orders[i].variance) >= 0.005) flagged.push(orders[i]);
    var vCard = $('oi-kpi-variance-card');
    $('oi-kpi-variance').textContent = String(flagged.length);
    $('oi-kpi-variance-sub').textContent = flagged.length ? 'orders need review' : 'all totals reconcile';
    if (vCard) {
      vCard.classList.remove('kpi-good', 'kpi-warn', 'kpi-error');
      vCard.classList.add(flagged.length ? 'kpi-warn' : 'kpi-good');
    }
    var note = $('oi-variance-note');
    if (flagged.length) {
      note.classList.remove('hidden');
      note.textContent = flagged.length + ' order' + (flagged.length > 1 ? 's have' : ' has') +
        ' a source total that differs from line-item math: ' +
        flagged.map(function (f) { return f.invoiceNumber + ' (' + OD.formatMoney(f.variance, f.currency) + ')'; }).join(', ') +
        '. The accounting CSV keeps both figures (Variance column) and the invoice shows an "Adjustment" line so the totals add up.';
    } else {
      note.classList.add('hidden');
      note.textContent = '';
    }

    // Order table
    var tbody = $('oi-order-tbody');
    var rowsHtml = '';
    for (i = 0; i < orders.length; i++) {
      o = orders[i];
      var hasVar = Math.abs(o.variance) >= 0.005;
      rowsHtml += '<tr class="od-row-clickable' + (i === state.previewIndex ? ' od-row-active' : '') + '" data-index="' + i + '">' +
        '<td><strong>' + esc(o.invoiceNumber) + '</strong></td>' +
        '<td>' + esc(String(o.orderId).replace(/^#+/, '')) + '</td>' +
        '<td>' + esc(o.orderDate || '—') + '</td>' +
        '<td class="od-cust">' + esc(o.customerName || '—') + '</td>' +
        '<td class="num">' + esc(o.lineItemCount) + '</td>' +
        '<td class="num">' + esc(OD.formatMoney(o.total, o.currency)) + '</td>' +
        '<td>' + (hasVar
          ? '<span class="badge badge-warning">' + esc(OD.formatMoney(o.variance, o.currency)) + '</span>'
          : '<span class="badge badge-ok">OK</span>') + '</td>' +
        '</tr>';
    }
    tbody.innerHTML = rowsHtml;

    // Preview picker
    var sel = $('oi-preview-select');
    sel.innerHTML = '';
    for (i = 0; i < orders.length; i++) {
      o = orders[i];
      sel.add(new Option(o.invoiceNumber + ' — ' + (o.customerName || 'Customer'), String(i)));
    }
    sel.value = String(state.previewIndex);

    renderPreview();
  }

  function debounce(fn, ms) {
    var t = null;
    return function () {
      if (t) clearTimeout(t);
      t = setTimeout(function () { t = null; fn(); }, ms);
    };
  }

  function recompute() {
    if (!state.parsed) return;
    state.orders = OD.parseOrders(state.parsed, state.mapping, { invoicePrefix: state.settings.invoicePrefix });
    if (state.previewIndex >= state.orders.length) state.previewIndex = 0;
    renderResults();
  }

  /* ------------------------------ settings ------------------------------ */

  function readSettingsFromInputs() {
    state.settings.storeName = $('oi-store-name').value;
    state.settings.taxId = $('oi-tax-id').value;
    state.settings.logoText = $('oi-logo-text').value;
    state.settings.taxId = $('oi-tax-id').value;
    var hex = normalizeHex($('oi-accent-hex').value) || normalizeHex($('oi-accent-color').value) || '#059669';
    state.settings.accentColor = hex;
    state.settings.invoicePrefix = $('oi-prefix').value;
    state.settings.pageSize = $('oi-page-size').value;
  }

  var applySettingsDebounced = debounce(function () {
    readSettingsFromInputs();
    recompute();
  }, 60);

  function bindSettings() {
    ['oi-store-name', 'oi-tax-id', 'oi-logo-text', 'oi-prefix'].forEach(function (id) {
      $(id).addEventListener('input', applySettingsDebounced);
    });
    $('oi-page-size').addEventListener('change', function () {
      readSettingsFromInputs();
      recompute();
    });
    $('oi-accent-color').addEventListener('input', function () {
      $('oi-accent-hex').value = $('oi-accent-color').value.toUpperCase();
      readSettingsFromInputs();
      recompute();
    });
    $('oi-accent-hex').addEventListener('input', function () {
      var hex = normalizeHex($('oi-accent-hex').value);
      if (hex) {
        $('oi-accent-color').value = hex;
        readSettingsFromInputs();
        recompute();
      }
    });
  }

  /* ------------------------------ CSV loading ------------------------------ */

  function showError(msg) {
    var box = $('oi-error');
    if (!box) return;
    if (msg) { box.textContent = msg; box.classList.remove('hidden'); }
    else { box.textContent = ''; box.classList.add('hidden'); }
  }

  function loadCSVText(text, name) {
    try {
      var parsed = OD.parseCSV(text);
      if (!parsed.headers.length || !parsed.rows.length) {
        throw new Error('No data rows were found in this CSV. Check that the file contains a header row and at least one order.');
      }
      if (!parsed.headers.some(function (h) { return h.trim() !== ''; })) {
        throw new Error('The CSV header row is empty.');
      }
      state.parsed = parsed;
      state.headers = parsed.headers;
      state.mapping = OD.autoMapColumns(parsed.headers);
      state.format = OD.detectFormat(parsed.headers);
      state.fileName = name || 'order-export.csv';
      state.previewIndex = 0;

      var badge = $('oi-format-badge');
      badge.textContent = formatLabel(state.format);
      badge.className = 'badge ' + (state.format === 'generic' ? 'badge-warning' : 'badge-ok');
      $('oi-mapping-details').classList.remove('hidden');
      $('oi-file-meta').textContent = state.fileName + ' · ' + parsed.rows.length + ' rows · ' + parsed.headers.length + ' columns';
      $('oi-format-note').textContent = formatLabel(state.format);
      showError('');
      renderMapping();
      recompute();
      return true;
    } catch (err) {
      showError(err && err.message ? err.message : 'Could not read this CSV file.');
      return false;
    }
  }

  function loadSample() {
    var csv = window.OrderDocsSampleCSV || '';
    if (!csv) { showError('Sample data is unavailable in this build.'); return false; }
    var ok = loadCSVText(csv, 'sample_shopify_orders.csv');
    if (ok) toast('Sample loaded: 6 Shopify orders ready to invoice');
    return ok;
  }

  function clearAll() {
    state.parsed = null;
    state.headers = [];
    state.mapping = null;
    state.orders = [];
    state.format = '';
    state.fileName = '';
    state.previewIndex = 0;
    $('oi-results').classList.add('hidden');
    $('oi-mapping-details').classList.add('hidden');
    $('oi-file-meta').textContent = '';
    $('oi-invoice-preview').innerHTML = '';
    $('oi-order-tbody').innerHTML = '';
    $('oi-mapping-grid').innerHTML = '';
    showError('');
    toast('Cleared');
  }

  /* ------------------------------ downloads ------------------------------ */

  function requireOrders() {
    if (!state.parsed || !state.orders.length) { toast('Load an order CSV first', 'error'); return false; }
    return true;
  }

  function downloadMerged() {
    if (!requireOrders()) return;
    var bytes = OD.renderMergedPdf(state.orders, state.settings);
    downloadBytes(bytes, 'OrderDocs_Invoices_' + stamp() + '.pdf', 'application/pdf');
    toast('Merged PDF downloaded (' + state.orders.length + ' invoice' + (state.orders.length > 1 ? 's' : '') + ')');
  }

  function downloadZip() {
    if (!requireOrders()) return;
    var bytes = OD.buildInvoicesZip(state.orders, state.settings);
    downloadBytes(bytes, 'OrderDocs_Invoices_' + stamp() + '.zip', 'application/zip');
    toast('ZIP downloaded (' + state.orders.length + ' individual PDFs)');
  }

  function downloadCSV() {
    if (!requireOrders()) return;
    var res = OD.buildSummaryCSV(state.orders);
    downloadBytes(res.bytes, 'OrderDocs_Accounting_Summary_' + stamp() + '.csv', 'text/csv;charset=utf-8');
    toast('Accounting CSV downloaded (UTF-8 BOM, ' + res.neutralizedCount + ' formula-safe cell' + (res.neutralizedCount === 1 ? '' : 's') + ')');
  }

  /* ------------------------------ init ------------------------------ */

  function init() {
    if (!$('oi-app')) return;

    var dropzone = $('oi-dropzone');
    var fileInput = $('oi-file-input');
    dropzone.addEventListener('click', function () { fileInput.click(); });
    dropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      dropzone.addEventListener(evt, function (e) { e.preventDefault(); dropzone.classList.add('drag-over'); });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      dropzone.addEventListener(evt, function (e) { e.preventDefault(); dropzone.classList.remove('drag-over'); });
    });
    dropzone.addEventListener('drop', function (e) {
      var files = e.dataTransfer && e.dataTransfer.files;
      if (!files || !files.length) return;
      readFile(files[0]);
    });
    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      if (f) readFile(f);
      fileInput.value = '';
    });
    $('oi-sample-btn').addEventListener('click', loadSample);
    $('oi-clear-btn').addEventListener('click', clearAll);
    $('oi-btn-merged-pdf').addEventListener('click', downloadMerged);
    $('oi-btn-zip').addEventListener('click', downloadZip);
    $('oi-btn-csv').addEventListener('click', downloadCSV);
    $('oi-preview-select').addEventListener('change', function () {
      state.previewIndex = parseInt($('oi-preview-select').value, 10) || 0;
      renderPreview();
    });
    $('oi-order-tbody').addEventListener('click', function (e) {
      var tr = e.target && e.target.closest ? e.target.closest('tr[data-index]') : null;
      if (!tr) return;
      state.previewIndex = parseInt(tr.getAttribute('data-index'), 10) || 0;
      renderPreview();
    });
    bindSettings();
    readSettingsFromInputs();
  }

  function readFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var ok = loadCSVText(String(reader.result || ''), file.name);
      if (ok) toast('Loaded ' + file.name);
    };
    reader.onerror = function () { showError('Could not read the selected file.'); };
    reader.readAsText(file, 'utf-8');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.OrderDocsApp = {
    state: state,
    loadCSVText: loadCSVText,
    loadSample: loadSample,
    clear: clearAll,
    recompute: recompute,
    buildPreviewHtml: buildPreviewHtml
  };
})();
