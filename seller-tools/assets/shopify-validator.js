/**
 * SellerSheet Tools - Shopify CSV Product Import Validator & Auto-Fixer
 * 100% client-side, UMD-compatible for browser and Node.js self-tests.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    var csvCore = require('./csv-core.js');
    module.exports = factory(csvCore);
  } else {
    root.ShopifyValidator = factory(root.SellerSheetCSV);
  }
})(typeof window !== 'undefined' ? window : globalThis, function (CSV) {
  'use strict';

  var REQUIRED_HEADERS = ['Handle', 'Title', 'Variant Price', 'Variant SKU'];
  var RECOMMENDED_HEADERS = ['Body (HTML)', 'Vendor', 'Option1 Name', 'Option1 Value', 'Status'];

  var SAMPLE_SHOPIFY_CSV = [
    'Handle,Title,Body (HTML),Vendor,Option1 Name,Option1 Value,Variant SKU,Variant Price,Status',
    'classic-cotton-tee,Classic Cotton Tee,"<p>Soft 100% combed cotton t-shirt, pre-shrunk.</p>",Northwind Apparel,Size,Small,TEE-BLK-S,24.99,active',
    'classic-cotton-tee,, ,Northwind Apparel,Size,Medium,TEE-BLK-M,$24.99,active',
    'classic-cotton-tee,,,Northwind Apparel,Size,Large,TEE-BLK-M,26.50,active',
    ',Ceramic Pour-Over Mug,"<p>Hand-glazed 12oz mug.</p>",Kiln Studio,Color,Slate,MUG-SLT-01,TBD,active',
    'linen-tote-bag ,Everyday Linen Tote,"<p>Heavyweight woven tote.</p>",Northwind Apparel,Color,Natural, TOTE-NAT-01 ,-15.00,draft',
    ',,,,,,,,',
    'merino-beanie,Merino Wool Beanie,"<p>Warm rib-knit beanie.</p>",Northwind Apparel,Color,Forest,BEAN-FOR-01,32.00,active'
  ].join('\n');

  function slugify(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function isBlankRow(row) {
    for (var i = 0; i < row.length; i++) {
      if (String(row[i] || '').trim() !== '') return false;
    }
    return true;
  }

  function parseNumericPrice(val) {
    var trimmed = String(val == null ? '' : val).trim();
    if (trimmed === '') return { empty: true, valid: false, numeric: null };
    var strictRegex = /^\d+(?:\.\d{1,4})?$/;
    if (strictRegex.test(trimmed)) {
      return { empty: false, valid: true, numeric: parseFloat(trimmed) };
    }
    return { empty: false, valid: false, numeric: null };
  }

  function cleanPriceValue(val) {
    var trimmed = String(val == null ? '' : val).trim();
    if (trimmed === '') return { value: '', changed: false };
    if (/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return { value: trimmed, changed: false };
    // Strip common currency symbols, commas, and whitespace
    var stripped = trimmed.replace(/[$£€¥₹,\s]/g, '').replace(/^(USD|EUR|GBP|AUD|CAD)/i, '');
    var num = parseFloat(stripped);
    if (!isNaN(num) && isFinite(num)) {
      if (num < 0) num = Math.abs(num);
      return { value: num.toFixed(2), changed: true, recovered: true };
    }
    return { value: '0.00', changed: true, recovered: false };
  }

  /**
   * Validate Shopify Product CSV text and optional raw byte encoding report.
   */
  function validateShopifyCSV(rawText, byteReport) {
    var issues = [];
    var parsed = CSV.parseCSV(rawText);
    var rows = parsed.rows;
    var rowMeta = parsed.rowMeta;

    if (byteReport) {
      if (!byteReport.isValidUtf8 || byteReport.hasUtf16Bom) {
        issues.push({
          severity: 'error',
          row: 1,
          column: 'File Encoding',
          code: 'NON_UTF8',
          message: 'Non-UTF-8 encoding detected (' + byteReport.detectedEncoding + '). Shopify requires UTF-8 encoded CSV files.'
        });
      }
      if (byteReport.hasReplacementChar || byteReport.hasMojibake) {
        issues.push({
          severity: 'warning',
          row: 1,
          column: 'File Encoding',
          code: 'MOJIBAKE',
          message: 'Corrupted or replacement characters (U+FFFD / mojibake) detected. Re-exporting as clean UTF-8 is recommended.'
        });
      }
    }

    for (var w = 0; w < parsed.parseWarnings.length; w++) {
      issues.push({
        severity: 'error',
        row: parsed.parseWarnings[w].rowNumber,
        column: 'CSV Syntax',
        code: 'UNCLOSED_QUOTE',
        message: parsed.parseWarnings[w].message
      });
    }

    if (rows.length === 0) {
      issues.push({
        severity: 'error',
        row: 1,
        column: 'File',
        code: 'EMPTY_FILE',
        message: 'CSV file is empty. Upload or paste a Shopify product export with a header row.'
      });
      return {
        valid: false,
        totalRows: 0,
        dataRows: 0,
        errorCount: issues.length,
        warningCount: 0,
        headers: [],
        issues: issues,
        rows: []
      };
    }

    var headers = rows[0];
    var headerIndex = {};
    var lowerHeaderIndex = {};

    for (var h = 0; h < headers.length; h++) {
      var rawHeader = headers[h];
      var trimmedHeader = rawHeader.trim();
      if (rawHeader !== trimmedHeader) {
        issues.push({
          severity: 'warning',
          row: 1,
          column: trimmedHeader || ('Col ' + (h + 1)),
          code: 'HEADER_WHITESPACE',
          message: 'Header "' + rawHeader + '" has extra leading or trailing whitespace.'
        });
      }
      if (headerIndex[trimmedHeader] === undefined) {
        headerIndex[trimmedHeader] = h;
      }
      var lower = trimmedHeader.toLowerCase();
      if (lowerHeaderIndex[lower] === undefined) {
        lowerHeaderIndex[lower] = { index: h, actual: trimmedHeader };
      }
    }

    // Check required headers
    for (var r = 0; r < REQUIRED_HEADERS.length; r++) {
      var req = REQUIRED_HEADERS[r];
      if (headerIndex[req] === undefined) {
        var ciMatch = lowerHeaderIndex[req.toLowerCase()];
        if (ciMatch) {
          issues.push({
            severity: 'error',
            row: 1,
            column: ciMatch.actual,
            code: 'HEADER_CASE_MISMATCH',
            message: 'Header "' + ciMatch.actual + '" has incorrect casing; Shopify expects exact header "' + req + '".'
          });
          headerIndex[req] = ciMatch.index;
        } else {
          issues.push({
            severity: 'error',
            row: 1,
            column: req,
            code: 'MISSING_HEADER',
            message: 'Missing required Shopify header "' + req + '".'
          });
        }
      }
    }

    // Check recommended headers
    for (var recIdx = 0; recIdx < RECOMMENDED_HEADERS.length; recIdx++) {
      var rec = RECOMMENDED_HEADERS[recIdx];
      if (headerIndex[rec] === undefined && !lowerHeaderIndex[rec.toLowerCase()]) {
        issues.push({
          severity: 'warning',
          row: 1,
          column: rec,
          code: 'MISSING_RECOMMENDED_HEADER',
          message: 'Recommended Shopify column "' + rec + '" is not present.'
        });
      }
    }

    var idxHandle = headerIndex['Handle'];
    var idxTitle = headerIndex['Title'];
    var idxPrice = headerIndex['Variant Price'];
    var idxSku = headerIndex['Variant SKU'];

    var seenHandles = {};
    var seenSkus = {};
    var expectedCols = headers.length;
    var dataRowsCount = Math.max(0, rows.length - 1);

    for (var i = 1; i < rows.length; i++) {
      var row = rows[i];
      var rowNum = rowMeta[i] ? rowMeta[i].rowNumber : (i + 1);

      if (isBlankRow(row)) {
        issues.push({
          severity: 'warning',
          row: rowNum,
          column: 'Row',
          code: 'BLANK_ROW',
          message: 'Blank row detected. Empty rows can cause Shopify import errors or skipped products.'
        });
        continue;
      }

      if (row.length !== expectedCols) {
        issues.push({
          severity: 'error',
          row: rowNum,
          column: 'Columns',
          code: 'COLUMN_MISMATCH',
          message: 'Expected ' + expectedCols + ' columns to match header, found ' + row.length + '.'
        });
      }

      // Validate Handle
      if (idxHandle !== undefined) {
        var rawHandle = row[idxHandle] != null ? row[idxHandle] : '';
        var handle = rawHandle.trim();
        if (handle === '') {
          issues.push({
            severity: 'error',
            row: rowNum,
            column: 'Handle',
            code: 'MISSING_HANDLE',
            message: 'Missing Handle. Every row in a Shopify CSV must include a product Handle.'
          });
        } else {
          if (rawHandle !== handle) {
            issues.push({
              severity: 'warning',
              row: rowNum,
              column: 'Handle',
              code: 'HANDLE_WHITESPACE',
              message: 'Handle "' + rawHandle + '" contains leading or trailing spaces.'
            });
          }
          if (!/^[a-z0-9-]+$/.test(handle)) {
            issues.push({
              severity: 'warning',
              row: rowNum,
              column: 'Handle',
              code: 'HANDLE_FORMAT',
              message: 'Handle "' + handle + '" should use lowercase letters, numbers, and hyphens only.'
            });
          }

          // Check Title on first appearance of Handle
          if (!seenHandles[handle]) {
            seenHandles[handle] = rowNum;
            if (idxTitle !== undefined) {
              var titleVal = (row[idxTitle] != null ? row[idxTitle] : '').trim();
              if (titleVal === '') {
                issues.push({
                  severity: 'warning',
                  row: rowNum,
                  column: 'Title',
                  code: 'MISSING_PRIMARY_TITLE',
                  message: 'Primary row for Handle "' + handle + '" has an empty Title.'
                });
              }
            }
          }
        }
      }

      // Validate Variant SKU
      if (idxSku !== undefined) {
        var rawSku = row[idxSku] != null ? row[idxSku] : '';
        var sku = rawSku.trim();
        if (sku === '') {
          issues.push({
            severity: 'warning',
            row: rowNum,
            column: 'Variant SKU',
            code: 'EMPTY_SKU',
            message: 'Variant SKU is blank. Adding unique SKUs prevents fulfillment and inventory sync errors.'
          });
        } else {
          if (rawSku !== sku) {
            issues.push({
              severity: 'warning',
              row: rowNum,
              column: 'Variant SKU',
              code: 'SKU_WHITESPACE',
              message: 'Variant SKU "' + rawSku + '" has leading or trailing spaces.'
            });
          }
          if (seenSkus[sku] !== undefined) {
            issues.push({
              severity: 'error',
              row: rowNum,
              column: 'Variant SKU',
              code: 'DUPLICATE_SKU',
              message: 'Duplicate SKU "' + sku + '" (already used on row ' + seenSkus[sku] + ').'
            });
          } else {
            seenSkus[sku] = rowNum;
          }
        }
      }

      // Validate Variant Price
      if (idxPrice !== undefined) {
        var rawPrice = row[idxPrice] != null ? row[idxPrice] : '';
        var priceCheck = parseNumericPrice(rawPrice);
        if (priceCheck.empty) {
          issues.push({
            severity: 'warning',
            row: rowNum,
            column: 'Variant Price',
            code: 'EMPTY_PRICE',
            message: 'Variant Price is empty (acceptable only on image-only rows).'
          });
        } else if (!priceCheck.valid) {
          issues.push({
            severity: 'error',
            row: rowNum,
            column: 'Variant Price',
            code: 'INVALID_PRICE',
            message: 'Invalid Variant Price "' + rawPrice + '". Must be a plain positive number without currency symbols (e.g., 24.99).'
          });
        }
      }
    }

    var errorCount = 0;
    var warningCount = 0;
    for (var k = 0; k < issues.length; k++) {
      if (issues[k].severity === 'error') errorCount++;
      else warningCount++;
    }

    return {
      valid: errorCount === 0,
      totalRows: rows.length,
      dataRows: dataRowsCount,
      errorCount: errorCount,
      warningCount: warningCount,
      headers: headers,
      issues: issues,
      rows: rows
    };
  }

  /**
   * Auto-fix common Shopify CSV issues and return clean RFC 4180 UTF-8 CSV.
   */
  function autoFixShopifyCSV(rawText) {
    var parsed = CSV.parseCSV(rawText);
    var rows = parsed.rows;
    var fixes = [];

    if (rows.length === 0) {
      return { csvText: '', fixes: ['File was empty; nothing to fix.'], rows: [] };
    }

    var headers = rows[0].map(function (h) {
      return String(h == null ? '' : h).trim();
    });

    // Normalize required header casing
    var lowerReq = {};
    for (var r = 0; r < REQUIRED_HEADERS.length; r++) {
      lowerReq[REQUIRED_HEADERS[r].toLowerCase()] = REQUIRED_HEADERS[r];
    }
    for (var h = 0; h < headers.length; h++) {
      var canonical = lowerReq[headers[h].toLowerCase()];
      if (canonical && headers[h] !== canonical) {
        fixes.push('Renamed header "' + headers[h] + '" to "' + canonical + '".');
        headers[h] = canonical;
      }
    }

    // Ensure required headers exist
    for (var rq = 0; rq < REQUIRED_HEADERS.length; rq++) {
      if (headers.indexOf(REQUIRED_HEADERS[rq]) === -1) {
        headers.push(REQUIRED_HEADERS[rq]);
        fixes.push('Added missing required header "' + REQUIRED_HEADERS[rq] + '".');
      }
    }

    var idxHandle = headers.indexOf('Handle');
    var idxTitle = headers.indexOf('Title');
    var idxPrice = headers.indexOf('Variant Price');
    var idxSku = headers.indexOf('Variant SKU');

    var cleanedRows = [headers];
    var skuCounts = {};
    var lastHandle = '';
    var blankRemoved = 0;
    var handlesFixed = 0;
    var skusDeduped = 0;
    var pricesFixed = 0;
    var colsNormalized = 0;

    for (var i = 1; i < rows.length; i++) {
      var row = rows[i].slice();
      if (isBlankRow(row)) {
        blankRemoved++;
        continue;
      }

      if (row.length !== headers.length) {
        colsNormalized++;
        while (row.length < headers.length) row.push('');
        if (row.length > headers.length) row = row.slice(0, headers.length);
      }

      // Fix Handle
      var rawHandle = String(row[idxHandle] || '').trim();
      var cleanHandle = slugify(rawHandle);
      if (cleanHandle === '') {
        var titleCandidate = idxTitle !== -1 ? String(row[idxTitle] || '').trim() : '';
        if (titleCandidate !== '') {
          cleanHandle = slugify(titleCandidate);
        } else if (lastHandle !== '') {
          cleanHandle = lastHandle;
        } else {
          cleanHandle = 'product-row-' + (i + 1);
        }
        handlesFixed++;
      } else if (cleanHandle !== row[idxHandle]) {
        handlesFixed++;
      }
      row[idxHandle] = cleanHandle;
      lastHandle = cleanHandle;

      // Fix SKU whitespace & duplicates
      var rawSku = String(row[idxSku] || '');
      var trimmedSku = rawSku.trim();
      if (trimmedSku !== '') {
        if (skuCounts[trimmedSku] === undefined) {
          skuCounts[trimmedSku] = 1;
          row[idxSku] = trimmedSku;
        } else {
          skuCounts[trimmedSku]++;
          var candidate = trimmedSku + '-' + skuCounts[trimmedSku];
          while (skuCounts[candidate] !== undefined) {
            skuCounts[trimmedSku]++;
            candidate = trimmedSku + '-' + skuCounts[trimmedSku];
          }
          skuCounts[candidate] = 1;
          row[idxSku] = candidate;
          skusDeduped++;
        }
      } else {
        row[idxSku] = '';
      }

      // Fix Variant Price
      var priceResult = cleanPriceValue(row[idxPrice]);
      if (priceResult.changed) {
        row[idxPrice] = priceResult.value;
        pricesFixed++;
      }

      cleanedRows.push(row);
    }

    if (blankRemoved > 0) fixes.push('Removed ' + blankRemoved + ' blank row(s).');
    if (colsNormalized > 0) fixes.push('Normalized column count on ' + colsNormalized + ' row(s).');
    if (handlesFixed > 0) fixes.push('Generated or normalized ' + handlesFixed + ' product Handle(s).');
    if (skusDeduped > 0) fixes.push('Deduplicated ' + skusDeduped + ' duplicate Variant SKU(s).');
    if (pricesFixed > 0) fixes.push('Cleaned ' + pricesFixed + ' non-numeric or formatted Variant Price value(s).');
    if (fixes.length === 0) fixes.push('Re-encoded as clean RFC 4180 UTF-8 CSV.');

    var csvText = CSV.serializeCSV(cleanedRows, { lineEnding: '\r\n', includeBOM: false });
    return {
      csvText: csvText,
      fixes: fixes,
      rows: cleanedRows
    };
  }

  // Browser UI Controller
  function initUI() {
    if (typeof document === 'undefined') return;
    var dropzone = document.getElementById('shopify-dropzone');
    var fileInput = document.getElementById('shopify-file-input');
    if (!dropzone || !fileInput) return;

    var loadSampleBtn = document.getElementById('btn-load-sample');
    var downloadSampleBtn = document.getElementById('btn-download-sample');
    var autoFixBtn = document.getElementById('btn-autofix-export');
    var clearBtn = document.getElementById('btn-clear-shopify');
    var resultsSection = document.getElementById('shopify-results');
    var issuesBody = document.getElementById('shopify-issues-body');
    var filterTabs = document.querySelectorAll('#shopify-filter-tabs .tab-btn');
    var fixLogEl = document.getElementById('shopify-fix-log');
    var fileLabelEl = document.getElementById('shopify-file-label');

    var currentRawText = '';
    var currentFileName = 'shopify-products.csv';
    var currentReport = null;
    var currentFilter = 'all';

    function renderIssues() {
      if (!currentReport) return;
      var esc = window.SellerSheet.escapeHtml;
      var filtered = currentReport.issues.filter(function (item) {
        if (currentFilter === 'all') return true;
        return item.severity === currentFilter;
      });

      if (filtered.length === 0) {
        issuesBody.innerHTML =
          '<tr><td colspan="4"><span class="badge badge-ok">Clean</span> No ' +
          (currentFilter === 'all' ? 'errors or warnings' : currentFilter + 's') +
          ' found in this CSV.</td></tr>';
        return;
      }

      var html = '';
      for (var i = 0; i < filtered.length; i++) {
        var it = filtered[i];
        var rowCls = it.severity === 'error' ? 'row-error' : 'row-warning';
        var badgeCls = it.severity === 'error' ? 'badge-error' : 'badge-warning';
        html +=
          '<tr class="' + rowCls + '">' +
          '<td><span class="badge ' + badgeCls + '">' + esc(it.severity) + '</span></td>' +
          '<td class="mono">Row ' + esc(it.row) + '</td>' +
          '<td class="mono">' + esc(it.column) + '</td>' +
          '<td>' + esc(it.message) + '</td>' +
          '</tr>';
      }
      issuesBody.innerHTML = html;
    }

    function runValidation(rawText, byteReport, filename) {
      currentRawText = rawText;
      currentFileName = filename || 'shopify-products.csv';
      currentReport = validateShopifyCSV(rawText, byteReport);

      fileLabelEl.textContent = 'File: ' + currentFileName + ' (' + (byteReport ? byteReport.detectedEncoding : 'UTF-8') + ')';
      document.getElementById('kpi-total-rows').textContent = String(currentReport.dataRows);
      document.getElementById('kpi-error-count').textContent = String(currentReport.errorCount);
      document.getElementById('kpi-warning-count').textContent = String(currentReport.warningCount);
      document.getElementById('kpi-status').textContent = currentReport.valid ? 'Ready' : 'Needs Fix';

      var errCard = document.getElementById('kpi-card-errors');
      var warnCard = document.getElementById('kpi-card-warnings');
      var statusCard = document.getElementById('kpi-card-status');
      errCard.className = 'kpi-card ' + (currentReport.errorCount > 0 ? 'kpi-error' : 'kpi-good');
      warnCard.className = 'kpi-card ' + (currentReport.warningCount > 0 ? 'kpi-warn' : '');
      statusCard.className = 'kpi-card ' + (currentReport.valid ? 'kpi-good' : 'kpi-error');

      fixLogEl.classList.add('hidden');
      resultsSection.classList.remove('hidden');
      autoFixBtn.disabled = false;
      renderIssues();
    }

    function handleFile(file) {
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (e) {
        var bytes = new Uint8Array(e.target.result);
        var byteReport = CSV.inspectBytes(bytes);
        runValidation(byteReport.text, byteReport, file.name);
      };
      reader.readAsArrayBuffer(file);
    }

    dropzone.addEventListener('click', function () {
      fileInput.click();
    });
    dropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) {
        handleFile(fileInput.files[0]);
      }
    });
    dropzone.addEventListener('dragover', function (e) {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });
    dropzone.addEventListener('dragleave', function () {
      dropzone.classList.remove('drag-over');
    });
    dropzone.addEventListener('drop', function (e) {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFile(e.dataTransfer.files[0]);
      }
    });

    loadSampleBtn.addEventListener('click', function () {
      var bytes = CSV.encodeUTF8Bytes(SAMPLE_SHOPIFY_CSV, false);
      var byteReport = CSV.inspectBytes(bytes);
      runValidation(byteReport.text, byteReport, 'sample-shopify-products.csv');
      window.SellerSheet.showToast('Sample Shopify CSV loaded with test errors.');
    });

    downloadSampleBtn.addEventListener('click', function () {
      var bytes = CSV.encodeUTF8Bytes(SAMPLE_SHOPIFY_CSV, false);
      window.SellerSheet.triggerDownload(bytes, 'sample-shopify-products.csv', 'text/csv;charset=utf-8');
      window.SellerSheet.showToast('Downloaded sample-shopify-products.csv');
    });

    autoFixBtn.addEventListener('click', function () {
      if (!currentRawText) return;
      var fixed = autoFixShopifyCSV(currentRawText);
      var outBytes = CSV.encodeUTF8Bytes(fixed.csvText, false);
      var baseName = currentFileName.replace(/\.csv$/i, '');
      var outName = baseName + '-clean-utf8.csv';
      window.SellerSheet.triggerDownload(outBytes, outName, 'text/csv;charset=utf-8');

      // Re-validate fixed output so user sees green state immediately
      var newByteReport = CSV.inspectBytes(outBytes);
      runValidation(newByteReport.text, newByteReport, outName);

      var esc = window.SellerSheet.escapeHtml;
      fixLogEl.innerHTML =
        '<strong>Auto-Fix Applied &amp; Exported (' + esc(outName) + '):</strong><ul style="margin:6px 0 0;padding-left:18px;">' +
        fixed.fixes.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') +
        '</ul>';
      fixLogEl.classList.remove('hidden');
      window.SellerSheet.showToast('Clean UTF-8 Shopify CSV exported!');
    });

    clearBtn.addEventListener('click', function () {
      currentRawText = '';
      currentReport = null;
      fileInput.value = '';
      resultsSection.classList.add('hidden');
      autoFixBtn.disabled = true;
    });

    for (var t = 0; t < filterTabs.length; t++) {
      filterTabs[t].addEventListener('click', function (e) {
        for (var j = 0; j < filterTabs.length; j++) {
          filterTabs[j].classList.remove('active');
        }
        e.currentTarget.classList.add('active');
        currentFilter = e.currentTarget.getAttribute('data-filter') || 'all';
        renderIssues();
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initUI);
    } else {
      initUI();
    }
  }

  return {
    REQUIRED_HEADERS: REQUIRED_HEADERS,
    SAMPLE_SHOPIFY_CSV: SAMPLE_SHOPIFY_CSV,
    validateShopifyCSV: validateShopifyCSV,
    autoFixShopifyCSV: autoFixShopifyCSV
  };
});
