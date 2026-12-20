/* =====================================================================
   InvoiceLedger Mini — core/excel.js
   Builds the standardized 3-sheet .xlsx ledger (Summary, Line_Items,
   Audit_Log) with SheetJS, in the browser. Includes Excel formula
   injection protection on every text cell.
   ===================================================================== */
(function (global) {
  'use strict';

  const IL = (global.InvoiceLedger = global.InvoiceLedger || {});

  const FORMULA_DANGEROUS_PREFIXES = ['=', '+', '-', '@', '\t', '\r'];
  const ILLEGAL_XML_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f]/g;

  function sanitizeExcelText(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    if (typeof value === 'number') return isFinite(value) ? value : '';

    let text = String(value).replace(ILLEGAL_XML_CHARS_RE, '');
    if (!text) return '';

    function startsDangerous(s) {
      for (let i = 0; i < FORMULA_DANGEROUS_PREFIXES.length; i++) {
        if (s.startsWith(FORMULA_DANGEROUS_PREFIXES[i])) return true;
      }
      return false;
    }
    const stripped = text.replace(/^[ \t\r\n]+/, '');
    if (startsDangerous(text) || startsDangerous(stripped)) {
      const body = text.replace(/^[\t\r\n]+/, '');
      if (body.startsWith("'")) return body;
      return "'" + body;
    }
    return text;
  }

  const SUMMARY_HEADERS = [
    'Source File', 'Doc Type', 'Status', 'Invoice Number', 'Packing List No', 'Issue Date', 'Due Date',
    'Vendor Name', 'Bill To', 'PO Number', 'Currency', 'Subtotal', 'Tax/VAT', 'Discount/Shipping',
    'Grand Total', 'Line Items Sum', 'Shipper', 'Consignee', 'Total Packages', 'Total Net Weight',
    'Total Gross Weight', 'Total Volume (CBM)', 'Pages', 'Audit Notes',
  ];

  const LINE_ITEM_HEADERS = [
    'Source File', 'Doc Type', 'Invoice / PL No', 'Page', 'Line #', 'SKU/Item', 'Description', 'Currency',
    'Qty', 'Unit Price', 'Line Total', 'Cartons', 'Net Weight', 'Gross Weight', 'Volume (CBM)',
  ];

  const AUDIT_HEADERS = [
    'Timestamp', 'Source File', 'Doc Type', 'Document Number', 'Severity', 'Category', 'Field / Check',
    'Expected', 'Actual', 'Reason & Recommended Action',
  ];

  const FMT_CURRENCY = '#,##0.00';
  const FMT_INTEGER = '#,##0';
  const FMT_VOLUME = '#,##0.000';

  function summaryRow(doc) {
    const docType = doc.doc_type === 'packing_list' ? 'Packing List' : 'Invoice';
    const notes = doc.audit_notes && doc.audit_notes.length ? doc.audit_notes.join(' | ') : '';
    return [
      doc.source_file, docType, doc.status, doc.invoice_number, doc.packing_list_no, doc.issue_date, doc.due_date,
      doc.vendor_name, doc.bill_to, doc.po_number, doc.currency, doc.subtotal, doc.tax_vat, doc.discount_shipping,
      doc.grand_total, doc.line_items_sum === undefined ? null : doc.line_items_sum, doc.shipper, doc.consignee,
      doc.total_packages, doc.total_net_weight, doc.total_gross_weight, doc.total_volume_cbm, doc.page_count, notes,
    ].map(sanitizeExcelText);
  }

  function lineItemRows(doc) {
    const docType = doc.doc_type === 'packing_list' ? 'Packing List' : 'Invoice';
    const refNo = doc.document_number || '';
    const rows = [];
    for (let i = 0; i < doc.line_items.length; i++) {
      const item = doc.line_items[i];
      rows.push(
        [
          doc.source_file, docType, refNo, item.page, item.line_no, item.sku, item.description, doc.currency,
          item.qty, item.unit_price, item.line_total, item.cartons, item.net_weight, item.gross_weight, item.volume_cbm,
        ].map(sanitizeExcelText)
      );
    }
    return rows;
  }

  function auditRows(auditLog) {
    return auditLog.map(function (a) {
      return [
        a.timestamp, a.source_file, a.doc_type, a.document_number, a.severity, a.category, a.field_or_check,
        a.expected, a.actual, a.reason,
      ].map(sanitizeExcelText);
    });
  }

  function applyNumberFormats(ws, formatByCol) {
    if (!ws || !ws['!ref']) return;
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let r = 1; r <= range.e.r; r++) {
      for (const colKey in formatByCol) {
        const c = Number(colKey);
        const addr = XLSX.utils.encode_cell({ r: r, c: c });
        const cell = ws[addr];
        if (cell && cell.t === 'n') cell.z = formatByCol[colKey];
      }
    }
  }

  function setWidths(ws, headers, rows, minW, maxW) {
    const cols = [];
    for (let c = 0; c < headers.length; c++) {
      let maxLen = String(headers[c] === undefined ? '' : headers[c]).length;
      for (let r = 0; r < rows.length && r < 500; r++) {
        const v = rows[r][c];
        if (v === null || v === undefined) continue;
        let rendered;
        if (typeof v === 'number') rendered = v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        else rendered = String(v);
        if (rendered.length > maxLen) maxLen = rendered.length;
      }
      const width = Math.max(minW, Math.min(maxLen + 4, maxW));
      cols.push({ wch: width });
    }
    ws['!cols'] = cols;
    const lastCol = XLSX.utils.encode_col(headers.length - 1);
    const lastRow = Math.max(1, rows.length + 1);
    ws['!autofilter'] = { ref: 'A1:' + lastCol + lastRow };
  }

  function buildWorkbook(result) {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Summary
    const sumRows = result.documents.map(summaryRow);
    const wsSummary = XLSX.utils.aoa_to_sheet([SUMMARY_HEADERS].concat(sumRows));
    applyNumberFormats(wsSummary, {
      11: FMT_CURRENCY, 12: FMT_CURRENCY, 13: FMT_CURRENCY, 14: FMT_CURRENCY, 15: FMT_CURRENCY,
      18: FMT_INTEGER, 19: FMT_CURRENCY, 20: FMT_CURRENCY, 21: FMT_VOLUME, 22: FMT_INTEGER,
    });
    setWidths(wsSummary, SUMMARY_HEADERS, sumRows, 11, 44);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

    // Sheet 2: Line_Items
    let itemRows = [];
    for (let i = 0; i < result.documents.length; i++) {
      itemRows = itemRows.concat(lineItemRows(result.documents[i]));
    }
    const wsItems = XLSX.utils.aoa_to_sheet([LINE_ITEM_HEADERS].concat(itemRows));
    applyNumberFormats(wsItems, {
      8: FMT_CURRENCY, 9: FMT_CURRENCY, 10: FMT_CURRENCY, 11: FMT_INTEGER, 12: FMT_CURRENCY, 13: FMT_CURRENCY, 14: FMT_VOLUME,
    });
    setWidths(wsItems, LINE_ITEM_HEADERS, itemRows, 11, 44);
    XLSX.utils.book_append_sheet(wb, wsItems, 'Line_Items');

    // Sheet 3: Audit_Log
    const aRows = auditRows(result.audit_log || []);
    const wsAudit = XLSX.utils.aoa_to_sheet([AUDIT_HEADERS].concat(aRows));
    setWidths(wsAudit, AUDIT_HEADERS, aRows, 12, 58);
    XLSX.utils.book_append_sheet(wb, wsAudit, 'Audit_Log');

    return wb;
  }

  function workbookToArrayBuffer(result) {
    const wb = buildWorkbook(result);
    return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  }

  function defaultFilename() {
    const d = new Date();
    const p = function (n) { return String(n).padStart(2, '0'); };
    return 'InvoiceLedger_' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + '.xlsx';
  }

  IL.sanitizeExcelText = sanitizeExcelText;
  IL.buildWorkbook = buildWorkbook;
  IL.workbookToArrayBuffer = workbookToArrayBuffer;
  IL.defaultFilename = defaultFilename;
  IL.FORMULA_DANGEROUS_PREFIXES = FORMULA_DANGEROUS_PREFIXES;
})(typeof window !== 'undefined' ? window : globalThis);
