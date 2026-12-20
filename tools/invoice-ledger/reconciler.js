/* =====================================================================
   InvoiceLedger Mini — core/reconciler.js
   Financial math reconciliation, missing-field auditing and batch
   duplicate detection (SHA-256 + duplicate document numbers).
   ===================================================================== */
(function (global) {
  'use strict';

  const IL = (global.InvoiceLedger = global.InvoiceLedger || {});
  const DEFAULT_TOLERANCE = 0.02;

  function fmtNum(v, decimals) {
    const d = decimals === undefined ? 2 : decimals;
    const neg = v < 0;
    const s = Math.abs(v).toFixed(d);
    const parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    let out = parts.join('.');
    if (neg) out = '-' + out;
    return out;
  }

  function fmtSigned(v, decimals) {
    const s = fmtNum(v, decimals);
    return v > 0 ? '+' + s : s;
  }

  function fmtCompact(v, decimals) {
    // Python `:,.3f` then strip trailing zeros & dot
    let s = fmtNum(v, decimals === undefined ? 3 : decimals);
    if (s.indexOf('.') !== -1) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }

  function fmtQty(v) {
    if (v === null || v === undefined) return '';
    return String(Math.round(v * 1e6) / 1e6);
  }

  function nowUtcString() {
    const d = new Date();
    const p = function (n) {
      return String(n).padStart(2, '0');
    };
    return (
      d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) +
      ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()) + ' UTC'
    );
  }

  function reconcile(documents, tolerance) {
    const tol = tolerance === undefined ? DEFAULT_TOLERANCE : tolerance;
    const nowStr = nowUtcString();
    const auditLog = [];
    const seenSha = {};
    const seenNumbers = {};
    let okCount = 0;
    let warningCount = 0;
    let errorCount = 0;
    let totalLineItems = 0;

    for (let di = 0; di < documents.length; di++) {
      const doc = documents[di];
      doc.audit_notes = [];
      const docLabel = doc.doc_type === 'packing_list' ? 'Packing List' : 'Invoice';
      totalLineItems += doc.line_items.length;

      let hasError = false;
      let hasMathMismatch = false;
      let hasDuplicate = false;
      let hasMissingField = false;

      function recordIssue(severity, category, fieldOrCheck, expected, actual, reason) {
        doc.audit_notes.push('[' + category + '] ' + reason);
        auditLog.push({
          timestamp: nowStr,
          source_file: doc.source_file,
          doc_type: docLabel,
          document_number: doc.document_number || 'N/A',
          severity: severity,
          category: category,
          field_or_check: fieldOrCheck,
          expected: expected,
          actual: actual,
          reason: reason,
        });
      }

      // 1. Corrupt / unreadable PDF
      if (doc.parse_error) {
        recordIssue('ERROR', 'PARSE_ERROR', 'PDF Readability', 'Valid PDF stream', 'Corrupt / Unreadable', doc.parse_error);
        doc.status = 'ERROR';
        errorCount++;
        continue;
      }

      // 2. Scanned / image-only PDF
      if (doc.is_scanned) {
        recordIssue(
          'ERROR',
          'OCR_REQUIRED',
          'PDF Text Layer',
          'Extractable digital text (>= 20 chars)',
          'Image-only / Blank PDF',
          'No extractable text found in PDF. This file appears to be a scanned image; please pre-process with offline OCR before importing.'
        );
        doc.status = 'ERROR';
        errorCount++;
        continue;
      }

      // 3. Duplicate binary SHA-256
      if (doc.sha256) {
        if (Object.prototype.hasOwnProperty.call(seenSha, doc.sha256)) {
          hasDuplicate = true;
          recordIssue(
            'WARNING',
            'DUPLICATE_SHA256',
            'File SHA-256 Hash',
            'Unique PDF file binary',
            doc.sha256.slice(0, 16) + '...',
            "Identical SHA-256 hash matches earlier file '" + seenSha[doc.sha256] + "' in this batch."
          );
        } else {
          seenSha[doc.sha256] = doc.source_file;
        }
      }

      // 4. Duplicate invoice / packing list number
      const normNum = (doc.document_number || '').trim().toUpperCase();
      if (normNum) {
        const dupKey = doc.doc_type + '::' + normNum;
        if (Object.prototype.hasOwnProperty.call(seenNumbers, dupKey)) {
          hasDuplicate = true;
          recordIssue(
            'WARNING',
            'DUPLICATE_INVOICE',
            docLabel + ' Number',
            'Unique document number',
            doc.document_number,
            'Duplicate ' + docLabel + " Number '" + doc.document_number + "' already processed from '" + seenNumbers[dupKey] + "'."
          );
        } else {
          seenNumbers[dupKey] = doc.source_file;
        }
      }

      if (doc.doc_type === 'invoice') {
        if (doc.grand_total === null && !doc.line_items.length) {
          hasError = true;
          recordIssue(
            'ERROR',
            'MISSING_FIELD',
            'Grand Total & Line Items',
            'Numeric Grand Total or Line Items',
            'None extracted',
            'Failed to extract both Grand Total and Line Items; check template layout.'
          );
        } else {
          const required = [
            ['Invoice Number', doc.invoice_number],
            ['Issue Date', doc.issue_date],
            ['Vendor Name', doc.vendor_name],
            ['Grand Total', doc.grand_total],
          ];
          for (let r = 0; r < required.length; r++) {
            const label = required[r][0];
            const val = required[r][1];
            if (val === null || val === undefined || (typeof val === 'string' && !val.trim())) {
              hasMissingField = true;
              recordIssue('WARNING', 'MISSING_FIELD', label, 'Non-empty ' + label, 'Missing', "Key invoice field '" + label + "' could not be located.");
            }
          }
        }

        // Per-line Qty * Unit Price ≈ Line Total
        for (let i = 0; i < doc.line_items.length; i++) {
          const item = doc.line_items[i];
          if (item.qty !== null && item.unit_price !== null && item.line_total !== null) {
            const expectedLine = IL.round2(item.qty * item.unit_price);
            if (Math.abs(expectedLine - item.line_total) > tol) {
              hasMathMismatch = true;
              recordIssue(
                'WARNING',
                'MATH_MISMATCH',
                'Line #' + item.line_no + ' Extension',
                fmtNum(expectedLine, 2),
                fmtNum(item.line_total, 2),
                'Line #' + item.line_no + ' (' + (item.sku || (item.description || '').slice(0, 24)) + '): Qty (' + fmtQty(item.qty) +
                  ') * Unit Price (' + fmtNum(item.unit_price, 2) + ') = ' + fmtNum(expectedLine, 2) + ' != Line Total (' + fmtNum(item.line_total, 2) + ').'
              );
            }
          }
        }

        // Sum(Line Total) ≈ Subtotal
        const lineTotals = doc.line_items
          .map(function (it) { return it.line_total; })
          .filter(function (v) { return v !== null; });
        if (lineTotals.length && doc.subtotal !== null) {
          const linesSum = IL.round2(lineTotals.reduce(function (a, b) { return a + b; }, 0));
          const diffSub = IL.round2(linesSum - doc.subtotal);
          if (Math.abs(diffSub) > tol) {
            hasMathMismatch = true;
            recordIssue(
              'WARNING',
              'MATH_MISMATCH',
              'Sum(Line Items) vs Subtotal',
              fmtNum(doc.subtotal, 2),
              fmtNum(linesSum, 2),
              'Sum of ' + lineTotals.length + ' line items (' + fmtNum(linesSum, 2) + ') does not match Subtotal (' + fmtNum(doc.subtotal, 2) +
                '); discrepancy = ' + fmtSigned(diffSub, 2) + ' (tolerance ±' + tol.toFixed(2) + ').'
            );
          }
        }

        // Subtotal + Tax - Discount + Shipping ≈ Grand Total
        if (doc.subtotal !== null && doc.grand_total !== null) {
          const tax = doc.tax_vat || 0;
          const disc = doc.discount || 0;
          const ship = doc.shipping || 0;
          const expectedGrand = IL.round2(doc.subtotal + tax - disc + ship);
          const diffGrand = IL.round2(doc.grand_total - expectedGrand);
          if (Math.abs(diffGrand) > tol) {
            hasMathMismatch = true;
            recordIssue(
              'WARNING',
              'MATH_MISMATCH',
              'Subtotal + Tax - Discount + Shipping vs Grand Total',
              fmtNum(expectedGrand, 2),
              fmtNum(doc.grand_total, 2),
              'Subtotal (' + fmtNum(doc.subtotal, 2) + ') + Tax/VAT (' + fmtNum(tax, 2) + ') - Discount (' + fmtNum(disc, 2) + ') + Shipping (' +
                fmtNum(ship, 2) + ') = ' + fmtNum(expectedGrand, 2) + ', but printed Grand Total is ' + fmtNum(doc.grand_total, 2) +
                ' (diff = ' + fmtSigned(diffGrand, 2) + ', tolerance ±' + tol.toFixed(2) + ').'
            );
          }
        }
      } else {
        // Packing List checks
        if (doc.total_packages === null && doc.total_gross_weight === null && !doc.line_items.length) {
          hasError = true;
          recordIssue(
            'ERROR',
            'MISSING_FIELD',
            'Packing Totals & Line Items',
            'Packages/Weight totals or Line Items',
            'None extracted',
            'Failed to extract packing list totals and item rows.'
          );
        } else {
          const required = [
            ['Packing List No', doc.packing_list_no],
            ['Shipper', doc.shipper],
            ['Total Packages', doc.total_packages],
            ['Total Gross Weight', doc.total_gross_weight],
          ];
          for (let r = 0; r < required.length; r++) {
            const label = required[r][0];
            const val = required[r][1];
            if (val === null || val === undefined || (typeof val === 'string' && !val.trim())) {
              hasMissingField = true;
              recordIssue('WARNING', 'MISSING_FIELD', label, 'Non-empty ' + label, 'Missing', "Key packing list field '" + label + "' could not be located.");
            }
          }
        }

        const plChecks = [
          ['Cartons Sum vs Total Packages', 'cartons', doc.total_packages],
          ['Net Weight Sum vs Total Net Weight', 'net_weight', doc.total_net_weight],
          ['Gross Weight Sum vs Total Gross Weight', 'gross_weight', doc.total_gross_weight],
          ['Volume Sum vs Total Volume (CBM)', 'volume_cbm', doc.total_volume_cbm],
        ];
        for (let k = 0; k < plChecks.length; k++) {
          const checkLabel = plChecks[k][0];
          const attr = plChecks[k][1];
          const declared = plChecks[k][2];
          const vals = doc.line_items
            .map(function (it) { return it[attr]; })
            .filter(function (v) { return v !== null && v !== undefined; });
          if (vals.length && declared !== null) {
            const colSum = Math.round(vals.reduce(function (a, b) { return a + b; }, 0) * 1000) / 1000;
            if (Math.abs(colSum - declared) > tol) {
              hasMathMismatch = true;
              recordIssue(
                'WARNING',
                'MATH_MISMATCH',
                checkLabel,
                fmtCompact(declared, 3),
                fmtCompact(colSum, 3),
                'Line items sum (' + fmtNum(colSum, 3) + ') does not match declared ' + checkLabel.split(' vs ').pop() + ' (' + fmtNum(declared, 3) + ').'
              );
            }
          }
        }

        if (doc.total_net_weight !== null && doc.total_gross_weight !== null && doc.total_gross_weight + tol < doc.total_net_weight) {
          hasMathMismatch = true;
          recordIssue(
            'WARNING',
            'MATH_MISMATCH',
            'Gross Weight >= Net Weight',
            '>= ' + fmtNum(doc.total_net_weight, 2),
            fmtNum(doc.total_gross_weight, 2),
            'Declared Total Gross Weight is less than Total Net Weight.'
          );
        }
      }

      if (hasError) {
        doc.status = 'ERROR';
        errorCount++;
      } else if (hasMathMismatch) {
        doc.status = 'WARNING: Math Mismatch';
        warningCount++;
      } else if (hasDuplicate) {
        doc.status = 'WARNING: Duplicate';
        warningCount++;
      } else if (hasMissingField) {
        doc.status = 'WARNING: Missing Fields';
        warningCount++;
      } else {
        doc.status = 'OK';
        okCount++;
      }
    }

    return {
      documents: documents,
      audit_log: auditLog,
      ok_count: okCount,
      warning_count: warningCount,
      error_count: errorCount,
      total_line_items: totalLineItems,
      summary: {
        total_files: documents.length,
        ok_count: okCount,
        warning_count: warningCount,
        error_count: errorCount,
        total_line_items: totalLineItems,
      },
    };
  }

  IL.reconcile = reconcile;
  IL.fmtNum = fmtNum;
  IL.fmtSigned = fmtSigned;
  IL.fmtQty = fmtQty;
})(typeof window !== 'undefined' ? window : globalThis);
