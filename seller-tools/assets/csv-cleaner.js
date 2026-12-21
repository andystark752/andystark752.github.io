/**
 * SellerSheet Tools - CSV Excel Cleaner & Formula Injection Sanitizer
 * 100% client-side, UMD-compatible for browser and Node.js self-tests.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    var csvCore = require('./csv-core.js');
    module.exports = factory(csvCore);
  } else {
    root.CsvExcelCleaner = factory(root.SellerSheetCSV);
  }
})(typeof window !== 'undefined' ? window : globalThis, function (CSV) {
  'use strict';

  var FORMULA_PREFIX_REGEX = /^[=+\-@]/;

  var SAMPLE_DIRTY_CSV = [
    'Order ID,Customer Name,Product Title,Buyer Note,Total',
    '1001,  Müller Café  ,"龙井绿茶 250g (Longjing Tea)",=cmd|\' /C calc\'!A0,45.00',
    '1002,François Léger,"Crème Brûlée Gift Set",+SUM(E2:E5),62.50',
    '   ,  ,  ,  ,  ',
    '1003,  Hannah O\'Connor  ,"Matcha Whisk — 竹製茶筅",-2+3*4,28.90',
    '1004,José García,"Español Espresso Beans",@IMPORTXML("https://example.com"),34.00',
    '',
    '1005,Satoshi Tanaka,"Kyoto Ceramic Cup, 8oz","  Please gift wrap  ",19.99'
  ].join('\n');

  function isBlankRow(row) {
    for (var i = 0; i < row.length; i++) {
      if (String(row[i] || '').trim() !== '') return false;
    }
    return true;
  }

  /**
   * Clean and sanitize CSV data according to user-selected options.
   * @param {string} rawText
   * @param {{
   *   addUtf8Bom?: boolean,
   *   normalizeCrlf?: boolean,
   *   trimWhitespace?: boolean,
   *   removeBlankRows?: boolean,
   *   sanitizeFormulaInjection?: boolean
   * }} options
   */
  function cleanCSV(rawText, options) {
    var opts = Object.assign({
      addUtf8Bom: true,
      normalizeCrlf: true,
      trimWhitespace: true,
      removeBlankRows: true,
      sanitizeFormulaInjection: true
    }, options || {});

    var eolInfo = CSV.detectLineEndings(rawText);
    var parsed = CSV.parseCSV(rawText);
    var originalRows = parsed.rows;
    var cleanedRows = [];
    var changedCells = [];

    var blankRowsRemoved = 0;
    var cellsTrimmed = 0;
    var formulasSanitized = 0;

    for (var r = 0; r < originalRows.length; r++) {
      var origRow = originalRows[r];
      if (opts.removeBlankRows && isBlankRow(origRow)) {
        blankRowsRemoved++;
        continue;
      }

      var newRow = [];
      for (var c = 0; c < origRow.length; c++) {
        var origVal = String(origRow[c] == null ? '' : origRow[c]);
        var val = origVal;
        var reasons = [];

        if (opts.trimWhitespace) {
          var trimmed = val.trim();
          if (trimmed !== val) {
            val = trimmed;
            cellsTrimmed++;
            reasons.push('trimmed');
          }
        }

        if (opts.sanitizeFormulaInjection && FORMULA_PREFIX_REGEX.test(val)) {
          val = "'" + val;
          formulasSanitized++;
          reasons.push('formula-escaped');
        }

        if (reasons.length > 0) {
          changedCells.push({
            row: cleanedRows.length + 1,
            col: c + 1,
            before: origVal,
            after: val,
            reasons: reasons
          });
        }

        newRow.push(val);
      }

      cleanedRows.push(newRow);
    }

    var targetLineEnding = opts.normalizeCrlf ? '\r\n' : '\n';
    var cleanedText = CSV.serializeCSV(cleanedRows, {
      lineEnding: targetLineEnding,
      includeBOM: opts.addUtf8Bom
    });
    var cleanedBytes = CSV.encodeUTF8Bytes(cleanedText, opts.addUtf8Bom);

    return {
      cleanedText: cleanedText,
      cleanedBytes: cleanedBytes,
      originalRows: originalRows,
      cleanedRows: cleanedRows,
      changedCells: changedCells,
      stats: {
        originalRowCount: originalRows.length,
        cleanedRowCount: cleanedRows.length,
        blankRowsRemoved: blankRowsRemoved,
        cellsTrimmed: cellsTrimmed,
        formulasSanitized: formulasSanitized,
        lineEndingBefore: eolInfo.dominant,
        lineEndingAfter: opts.normalizeCrlf ? 'CRLF (\\r\\n)' : 'LF (\\n)',
        bomHeader: opts.addUtf8Bom ? 'EF BB BF (UTF-8 BOM)' : 'None (Plain UTF-8)'
      }
    };
  }

  // Browser UI Controller
  function initUI() {
    if (typeof document === 'undefined') return;
    var dropzone = document.getElementById('cleaner-dropzone');
    var fileInput = document.getElementById('cleaner-file-input');
    if (!dropzone || !fileInput) return;

    var pasteBox = document.getElementById('cleaner-paste-input');
    var chkBom = document.getElementById('opt-utf8-bom');
    var chkCrlf = document.getElementById('opt-crlf');
    var chkTrim = document.getElementById('opt-trim');
    var chkBlank = document.getElementById('opt-blank-rows');
    var chkFormula = document.getElementById('opt-formula');
    var resultsSection = document.getElementById('cleaner-results');
    var downloadBtn = document.getElementById('btn-download-clean');
    var loadSampleBtn = document.getElementById('btn-cleaner-sample');
    var clearBtn = document.getElementById('btn-cleaner-clear');

    var currentRawText = '';
    var currentFileName = 'cleaned-excel-ready.csv';
    var latestOutput = null;

    function getOptions() {
      return {
        addUtf8Bom: chkBom.checked,
        normalizeCrlf: chkCrlf.checked,
        trimWhitespace: chkTrim.checked,
        removeBlankRows: chkBlank.checked,
        sanitizeFormulaInjection: chkFormula.checked
      };
    }

    function renderPreview(result) {
      var esc = window.SellerSheet.escapeHtml;
      var st = result.stats;

      document.getElementById('stat-rows').textContent = st.originalRowCount + ' → ' + st.cleanedRowCount;
      document.getElementById('stat-blanks').textContent = String(st.blankRowsRemoved);
      document.getElementById('stat-trimmed').textContent = String(st.cellsTrimmed);
      document.getElementById('stat-formulas').textContent = String(st.formulasSanitized);
      document.getElementById('stat-encoding-meta').textContent =
        'Output: ' + st.bomHeader + ' · Line Endings: ' + st.lineEndingBefore + ' → ' + st.lineEndingAfter;

      // Render cell diff table (up to 50 changed cells)
      var diffBody = document.getElementById('cleaner-diff-body');
      if (result.changedCells.length === 0) {
        diffBody.innerHTML = '<tr><td colspan="4"><span class="badge badge-ok">No Cell Edits</span> File structure/encoding will still be normalized on download.</td></tr>';
      } else {
        var rowsHtml = '';
        var limit = Math.min(result.changedCells.length, 50);
        for (var i = 0; i < limit; i++) {
          var ch = result.changedCells[i];
          rowsHtml +=
            '<tr>' +
            '<td class="mono">R' + ch.row + 'C' + ch.col + '</td>' +
            '<td><span class="badge ' + (ch.reasons.indexOf('formula-escaped') !== -1 ? 'badge-error' : 'badge-warning') + '">' + esc(ch.reasons.join(', ')) + '</span></td>' +
            '<td class="mono cell-before">' + esc(JSON.stringify(ch.before)) + '</td>' +
            '<td class="mono cell-changed">' + esc(JSON.stringify(ch.after)) + '</td>' +
            '</tr>';
        }
        diffBody.innerHTML = rowsHtml;
      }

      // Raw preview (first 15 lines)
      var beforeLines = currentRawText.split(/\r\n|\n|\r/).slice(0, 15).join('\n');
      var afterPreviewText = result.cleanedText.charCodeAt(0) === 0xFEFF
        ? '[EF BB BF UTF-8 BOM]\n' + result.cleanedText.slice(1)
        : result.cleanedText;
      var afterLines = afterPreviewText.split(/\r\n|\n|\r/).slice(0, 16).join('\n');

      document.getElementById('preview-raw-before').textContent = beforeLines;
      document.getElementById('preview-raw-after').textContent = afterLines;

      resultsSection.classList.remove('hidden');
      downloadBtn.disabled = false;
    }

    function processCurrent() {
      if (!currentRawText) {
        resultsSection.classList.add('hidden');
        downloadBtn.disabled = true;
        return;
      }
      latestOutput = cleanCSV(currentRawText, getOptions());
      renderPreview(latestOutput);
    }

    function handleFile(file) {
      if (!file) return;
      currentFileName = file.name.replace(/\.csv$/i, '') + '-excel-clean.csv';
      var reader = new FileReader();
      reader.onload = function (e) {
        var bytes = new Uint8Array(e.target.result);
        var inspected = CSV.inspectBytes(bytes);
        currentRawText = inspected.text;
        pasteBox.value = currentRawText.slice(0, 8000);
        processCurrent();
        window.SellerSheet.showToast('Loaded ' + file.name + ' (' + inspected.detectedEncoding + ')');
      };
      reader.readAsArrayBuffer(file);
    }

    dropzone.addEventListener('click', function () { fileInput.click(); });
    dropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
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

    pasteBox.addEventListener('input', function () {
      currentRawText = pasteBox.value;
      currentFileName = 'cleaned-excel-ready.csv';
      processCurrent();
    });

    var checkboxes = [chkBom, chkCrlf, chkTrim, chkBlank, chkFormula];
    for (var i = 0; i < checkboxes.length; i++) {
      checkboxes[i].addEventListener('change', processCurrent);
    }

    loadSampleBtn.addEventListener('click', function () {
      currentRawText = SAMPLE_DIRTY_CSV;
      currentFileName = 'sample-orders-excel-clean.csv';
      pasteBox.value = SAMPLE_DIRTY_CSV;
      processCurrent();
      window.SellerSheet.showToast('Loaded sample CSV with accents, blank rows & formula payloads.');
    });

    clearBtn.addEventListener('click', function () {
      currentRawText = '';
      latestOutput = null;
      pasteBox.value = '';
      fileInput.value = '';
      resultsSection.classList.add('hidden');
      downloadBtn.disabled = true;
    });

    downloadBtn.addEventListener('click', function () {
      if (!latestOutput) return;
      window.SellerSheet.triggerDownload(latestOutput.cleanedBytes, currentFileName, 'text/csv;charset=utf-8');
      window.SellerSheet.showToast('Downloaded ' + currentFileName);
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initUI);
    } else {
      initUI();
    }
  }

  return {
    FORMULA_PREFIX_REGEX: FORMULA_PREFIX_REGEX,
    SAMPLE_DIRTY_CSV: SAMPLE_DIRTY_CSV,
    cleanCSV: cleanCSV
  };
});
