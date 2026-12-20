/* =====================================================================
   InvoiceLedger Mini — core/parser.js
   100% in-browser PDF invoice & packing list extraction (pdf.js).
   Everything runs on the device: bytes never leave the browser.
   ===================================================================== */
(function (global) {
  'use strict';

  const IL = (global.InvoiceLedger = global.InvoiceLedger || {});
  const TEMPLATES = global.InvoiceLedgerTemplates;
  const LINE_TOL = 2.6;
  const ALNUM_MIN = 20;

  /* ------------------------------------------------------------------ */
  /* Text / number helpers                                              */
  /* ------------------------------------------------------------------ */

  function cleanCellText(text) {
    if (text === null || text === undefined) return '';
    return String(text)
      .replace(/\r\n/g, ' ')
      .replace(/\r/g, ' ')
      .replace(/\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseNumber(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'number') return isFinite(raw) ? raw : null;
    if (typeof raw === 'boolean') return null;

    let s = String(raw).trim();
    if (!s) return null;

    let isNegative = false;
    if ((s.startsWith('(') && s.endsWith(')')) || s.startsWith('-')) isNegative = true;

    s = s.replace(/\b(?:usd|eur|gbp|cny|rmb|jpy|cad|aud|chf|hkd|sgd|kgs?|lbs?|cbm|ctns?|pcs)\b/gi, '');
    s = s.replace(/[^0-9,.\-+]/g, '');
    s = s.replace(/^[+-]+/, '');
    if (!/[.,]\d+$/.test(s)) s = s.replace(/^[,.]|[,.]$/g, '');
    if (!s || !/\d/.test(s)) return null;

    if (s.indexOf(',') !== -1 && s.indexOf('.') !== -1) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(/,/g, '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (s.indexOf(',') !== -1) {
      const parts = s.split(',');
      if (parts.length === 2 && (parts[1].length === 1 || parts[1].length === 2)) {
        s = s.replace(/,/g, '.');
      } else {
        s = s.replace(/,/g, '');
      }
    }

    const value = parseFloat(s);
    if (!isFinite(value)) return null;
    return isNegative ? -value : value;
  }

  function round2(v) {
    return Math.round((v + Number.EPSILON) * 100) / 100;
  }

  function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /* ------------------------------------------------------------------ */
  /* PDF layout reconstruction (lines + cells)                          */
  /* ------------------------------------------------------------------ */

  function buildItems(textContent) {
    const items = [];
    const raw = (textContent && textContent.items) || [];
    for (let i = 0; i < raw.length; i++) {
      const it = raw[i];
      if (!it || typeof it.str !== 'string') continue;
      const str = it.str;
      if (!str || !str.trim()) continue;
      const tr = it.transform || [1, 0, 0, 1, 0, 0];
      const x = tr[4];
      const y = tr[5];
      const size = it.height || Math.hypot(tr[2], tr[3]) || 10;
      const width = typeof it.width === 'number' ? it.width : 0;
      items.push({ str: str, x: x, y: y, x1: x + width, size: size });
    }
    return items;
  }

  function buildLines(items) {
    // pdf.js transform y grows upward (PDF user space): sort top -> bottom
    const sorted = items.slice().sort(function (a, b) {
      return b.y - a.y || a.x - b.x;
    });
    const lines = [];
    for (let i = 0; i < sorted.length; i++) {
      const it = sorted[i];
      const last = lines.length ? lines[lines.length - 1] : null;
      const tol = Math.max(1.8, Math.min(last ? last.size : it.size, it.size) * 0.3);
      if (last && Math.abs(it.y - last.y) <= tol) {
        last.items.push(it);
        last.size = Math.min(last.size, it.size);
      } else {
        lines.push({ y: it.y, size: it.size, items: [it] });
      }
    }
    for (let l = 0; l < lines.length; l++) {
      lines[l].items.sort(function (a, b) {
        return a.x - b.x;
      });
      lines[l].cells = buildCells(lines[l]);
      lines[l].text = joinItemsText(lines[l].items);
    }
    return lines;
  }

  function joinItemsText(items) {
    let out = '';
    let prev = null;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const s = it.str;
      if (!s) continue;
      if (!out) {
        out = s;
        prev = it;
        continue;
      }
      const gap = it.x - prev.x1;
      const ref = Math.min(it.size || 10, prev.size || 10);
      if (/\s$/.test(out) || /^\s/.test(s)) out += s;
      else if (gap <= ref * 0.16) out += s;
      else out += ' ' + s;
      prev = it;
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  function buildCells(line) {
    const cells = [];
    let cur = null;
    for (let i = 0; i < line.items.length; i++) {
      const it = line.items[i];
      if (!cur) {
        cur = { x0: it.x, x1: it.x1, text: it.str, size: it.size || 10 };
        continue;
      }
      const ref = Math.min(it.size || 10, cur.size || 10);
      const gap = it.x - cur.x1;
      if (gap <= Math.max(4, ref * 0.72)) {
        let joined;
        if (/\s$/.test(cur.text) || /^\s/.test(it.str)) joined = cur.text + it.str;
        else if (gap <= ref * 0.16) joined = cur.text + it.str;
        else joined = cur.text + ' ' + it.str;
        cur.text = joined;
        cur.x1 = Math.max(cur.x1, it.x1);
        cur.size = Math.min(cur.size, it.size || 10);
      } else {
        cells.push(cur);
        cur = { x0: it.x, x1: it.x1, text: it.str, size: it.size || 10 };
      }
    }
    if (cur) cells.push(cur);
    const out = [];
    for (let c = 0; c < cells.length; c++) {
      const txt = cleanCellText(cells[c].text);
      if (txt) out.push({ x0: cells[c].x0, x1: cells[c].x1, text: txt });
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Header / column mapping                                            */
  /* ------------------------------------------------------------------ */

  function mapHeaderColumns(row, docType) {
    const colCfg = TEMPLATES.table_columns[docType];
    const mapping = {};
    const normalized = row.map(function (c) {
      return c.toLowerCase().replace(/[^a-z0-9/.#()\s]/g, '').replace(/\s+/g, ' ').trim();
    });
    for (let colIdx = 0; colIdx < normalized.length; colIdx++) {
      const cellNorm = normalized[colIdx];
      if (!cellNorm) continue;
      for (const fieldName in colCfg) {
        if (Object.prototype.hasOwnProperty.call(mapping, fieldName)) continue;
        const aliases = colCfg[fieldName];
        for (let a = 0; a < aliases.length; a++) {
          const alias = aliases[a];
          if (cellNorm === alias || (alias.length >= 4 && cellNorm.indexOf(alias) !== -1 && cellNorm.length <= 28)) {
            mapping[fieldName] = colIdx;
            break;
          }
        }
        if (mapping[fieldName] !== undefined) break; // one column maps to one field only
      }
    }
    if (docType === 'invoice') {
      const hasCore = mapping.description !== undefined || mapping.sku !== undefined;
      const hasNum = mapping.line_total !== undefined || mapping.unit_price !== undefined || mapping.qty !== undefined;
      if (hasCore && hasNum && Object.keys(mapping).length >= 2) return mapping;
    } else {
      const hasCore = mapping.description !== undefined || mapping.sku !== undefined;
      const hasLogistics =
        mapping.cartons !== undefined ||
        mapping.net_weight !== undefined ||
        mapping.gross_weight !== undefined ||
        mapping.volume_cbm !== undefined ||
        mapping.qty !== undefined;
      if (hasCore && hasLogistics && Object.keys(mapping).length >= 2) return mapping;
    }
    return null;
  }

  function computeBounds(headerCells) {
    const bounds = [];
    for (let i = 0; i < headerCells.length - 1; i++) {
      const a = headerCells[i];
      const b = headerCells[i + 1];
      const gap = b.x0 - a.x1;
      let pad;
      if (gap > 10) pad = Math.min(10, gap * 0.35);
      else pad = Math.max(0, gap * 0.5);
      bounds.push(b.x0 - pad);
    }
    return bounds;
  }

  function cellColumn(cell, bounds) {
    const center = (cell.x0 + cell.x1) / 2;
    for (let i = 0; i < bounds.length; i++) {
      if (center < bounds[i]) return i;
    }
    return bounds.length;
  }

  /* ------------------------------------------------------------------ */
  /* Stop-row detection                                                 */
  /* ------------------------------------------------------------------ */

  const STOP_KW_REGEXES = (TEMPLATES.summary_stop_keywords || []).map(function (kw) {
    return new RegExp('(^|\\b)' + escapeRegex(kw) + '(\\b|:)', 'i');
  });
  const EXTRA_LINE_START_STOP = new RegExp(
    '^(?:discount|less\\s*discount|shipping|freight|delivery|postage|tax|vat|sales\\s*tax|gst|hst|' +
      'total|subtotal|sub-total|grand\\s*total|balance|amount\\s*due|total\\s*due|balance\\s*due|' +
      'notes?|terms?|payment|bank|iban|swift|wire|thank|page\\s+\\d+\\s*(?:of|/)\\s*\\d+|page\\s+\\d+$)',
    'i'
  );
  const PAGE_OF_RE = /^page\s+\d+\s+(of|\/)\s+\d+$/i;

  function isStopOrFooterRow(joined) {
    const s = cleanCellText(joined).toLowerCase();
    if (!s) return false;
    if (PAGE_OF_RE.test(s)) return true;
    for (let i = 0; i < STOP_KW_REGEXES.length; i++) {
      if (STOP_KW_REGEXES[i].test(s)) return true;
    }
    if (EXTRA_LINE_START_STOP.test(s)) return true;
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* Line item stitching                                                */
  /* ------------------------------------------------------------------ */

  function newItem(lineNo, page, fields) {
    return {
      line_no: lineNo,
      page: page,
      sku: fields.sku || '',
      description: fields.description || '',
      qty: fields.qty === undefined ? null : fields.qty,
      unit_price: fields.unit_price === undefined ? null : fields.unit_price,
      line_total: fields.line_total === undefined ? null : fields.line_total,
      cartons: fields.cartons === undefined ? null : fields.cartons,
      net_weight: fields.net_weight === undefined ? null : fields.net_weight,
      gross_weight: fields.gross_weight === undefined ? null : fields.gross_weight,
      volume_cbm: fields.volume_cbm === undefined ? null : fields.volume_cbm,
    };
  }

  function stitchPages(pagesLines, docType) {
    const items = [];
    let activeMap = null;
    let bounds = [];
    let headerCount = 0;
    let tableOpen = false;
    let lastRowY = null;
    let rowSpacing = null;

    for (let p = 0; p < pagesLines.length; p++) {
      const pageNum = p + 1;
      const lines = pagesLines[p];
      activeMap = null;
      tableOpen = false;
      lastRowY = null;
      rowSpacing = null;

      for (let l = 0; l < lines.length; l++) {
        const line = lines[l];
        if (!line.cells.length) continue;

        // Header row (initial or repeated on continuation pages)
        const hm = mapHeaderColumns(
          line.cells.map(function (c) {
            return c.text;
          }),
          docType
        );
        if (hm) {
          activeMap = hm;
          bounds = computeBounds(line.cells);
          headerCount = line.cells.length;
          tableOpen = true;
          lastRowY = line.y;
          rowSpacing = null;
          continue;
        }

        if (!tableOpen || !activeMap) continue;

        const joined = line.cells
          .map(function (c) {
            return c.text;
          })
          .join(' ');
        if (isStopOrFooterRow(joined)) {
          tableOpen = false;
          activeMap = null;
          continue;
        }

        if (lastRowY !== null) {
          const gap = lastRowY - line.y;
          const gapLimit = rowSpacing ? Math.max(rowSpacing * 1.9, 30) : 60;
          if (gap > gapLimit) {
            tableOpen = false;
            activeMap = null;
            continue;
          }
        }

        // Assign cells to columns. When the row has as many (or more) cells as the
        // header, align 1:1 by index; when cells are missing (wrapped description
        // rows, blank middle cells), fall back to x-position against header bounds.
        const rowLen = Math.max(headerCount, line.cells.length);
        const row = new Array(rowLen).fill('');
        if (line.cells.length >= headerCount) {
          for (let c = 0; c < line.cells.length; c++) {
            row[c] = line.cells[c].text;
          }
        } else {
          for (let c = 0; c < line.cells.length; c++) {
            const idx = Math.min(cellColumn(line.cells[c], bounds), rowLen - 1);
            row[idx] = row[idx] ? row[idx] + ' ' + line.cells[c].text : line.cells[c].text;
          }
        }
        // Update spacing tracker (only for real table rows)
        if (lastRowY !== null) {
          const gap = lastRowY - line.y;
          if (gap > 0.5 && gap < 60) rowSpacing = rowSpacing ? Math.max(rowSpacing, gap) : gap;
        }
        lastRowY = line.y;

        function getCol(fieldKey) {
          const idx = activeMap[fieldKey];
          if (idx === undefined) return '';
          // Mapping index refers to header cell order, which equals column index
          return idx < row.length ? row[idx] : '';
        }

        const skuVal = getCol('sku');
        const descVal = getCol('description');
        const qtyVal = parseNumber(getCol('qty'));

        if (docType === 'invoice') {
          const unitVal = parseNumber(getCol('unit_price'));
          const totalVal = parseNumber(getCol('line_total'));
          const hasNumbers = qtyVal !== null || unitVal !== null || totalVal !== null;

          if (!hasNumbers && !skuVal && descVal && items.length) {
            items[items.length - 1].description = (items[items.length - 1].description + ' ' + descVal).trim();
            continue;
          }
          if (!hasNumbers && skuVal && !descVal && items.length && !items[items.length - 1].sku) {
            items[items.length - 1].sku = skuVal;
            continue;
          }
          if (!hasNumbers) continue;

          items.push(
            newItem(items.length + 1, pageNum, {
              sku: skuVal,
              description: descVal,
              qty: qtyVal,
              unit_price: unitVal,
              line_total: totalVal,
            })
          );
        } else {
          const cartonsVal = parseNumber(getCol('cartons'));
          const nwVal = parseNumber(getCol('net_weight'));
          const gwVal = parseNumber(getCol('gross_weight'));
          const cbmVal = parseNumber(getCol('volume_cbm'));
          const hasNumbers = qtyVal !== null || cartonsVal !== null || nwVal !== null || gwVal !== null || cbmVal !== null;

          if (!hasNumbers && !skuVal && descVal && items.length) {
            items[items.length - 1].description = (items[items.length - 1].description + ' ' + descVal).trim();
            continue;
          }
          if (!hasNumbers) continue;

          items.push(
            newItem(items.length + 1, pageNum, {
              sku: skuVal,
              description: descVal,
              qty: qtyVal,
              cartons: cartonsVal,
              net_weight: nwVal,
              gross_weight: gwVal,
              volume_cbm: cbmVal,
            })
          );
        }
      }
    }
    return items;
  }

  /* ------------------------------------------------------------------ */
  /* Plain-text fallback extraction                                     */
  /* ------------------------------------------------------------------ */

  function fallbackRegexLines(pagesText, docType) {
    const items = [];
    if (docType === 'invoice') {
      // SKU   Description   Qty   UnitPrice   LineTotal
      const re = /^\s*([A-Za-z0-9][A-Za-z0-9\-_]{1,20})\s+(.+?)\s+(\d+(?:\.\d+)?)\s+[€£$¥]?([\d,]+\.\d{2})\s+[€£$¥]?([\d,]+\.\d{2})\s*$/;
      for (let p = 0; p < pagesText.length; p++) {
        const lines = pagesText[p].split('\n');
        for (let i = 0; i < lines.length; i++) {
          const m = lines[i].match(re);
          if (m) {
            items.push(
              newItem(items.length + 1, p + 1, {
                sku: cleanCellText(m[1]),
                description: cleanCellText(m[2]),
                qty: parseNumber(m[3]),
                unit_price: parseNumber(m[4]),
                line_total: parseNumber(m[5]),
              })
            );
          }
        }
      }
    } else {
      // SKU   Description   Qty   Cartons   Net   Gross   CBM
      const re =
        /^\s*([A-Za-z0-9][A-Za-z0-9\-_]{1,20})\s+(.+?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s+([\d,]+\.?\d*)\s*$/;
      for (let p = 0; p < pagesText.length; p++) {
        const lines = pagesText[p].split('\n');
        for (let i = 0; i < lines.length; i++) {
          const m = lines[i].match(re);
          if (m) {
            items.push(
              newItem(items.length + 1, p + 1, {
                sku: cleanCellText(m[1]),
                description: cleanCellText(m[2]),
                qty: parseNumber(m[3]),
                cartons: parseNumber(m[4]),
                net_weight: parseNumber(m[5]),
                gross_weight: parseNumber(m[6]),
                volume_cbm: parseNumber(m[7]),
              })
            );
          }
        }
      }
    }
    return items;
  }

  /* ------------------------------------------------------------------ */
  /* Field extraction (ported from InvoiceLedger Local)                 */
  /* ------------------------------------------------------------------ */

  function detectMode(text, requestedMode) {
    const norm = (requestedMode || 'auto').trim().toLowerCase();
    if (norm === 'invoice' || norm === 'invoices') return 'invoice';
    if (norm === 'packing_list' || norm === 'packing' || norm === 'packinglist') return 'packing_list';

    const lower = text.toLowerCase();
    let plScore = 0;
    let invScore = 0;
    const det = TEMPLATES.mode_detection;
    for (let i = 0; i < det.packing_list_keywords.length; i++) {
      const kw = det.packing_list_keywords[i];
      if (lower.indexOf(kw) !== -1) plScore += kw.indexOf('packing') !== -1 ? 2 : 1;
    }
    for (let i = 0; i < det.invoice_keywords.length; i++) {
      const kw = det.invoice_keywords[i];
      if (lower.indexOf(kw) !== -1) invScore += kw.indexOf('invoice') !== -1 ? 2 : 1;
    }
    return plScore > invScore ? 'packing_list' : 'invoice';
  }

  function matchVendorProfile(text) {
    const lower = text.toLowerCase();
    const profiles = TEMPLATES.vendor_profiles || [];
    for (let i = 0; i < profiles.length; i++) {
      const profile = profiles[i];
      const keywords = profile.match_keywords || [];
      if (!keywords.length) continue;
      let allMatch = true;
      for (let k = 0; k < keywords.length; k++) {
        if (lower.indexOf(keywords[k].toLowerCase()) === -1) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) return profile;
    }
    return null;
  }

  function searchPatterns(patterns, text, lastMatch) {
    for (let i = 0; i < patterns.length; i++) {
      let re;
      try {
        re = new RegExp(patterns[i], 'gim');
      } catch (e) {
        continue;
      }
      let m;
      let chosen = null;
      while ((m = re.exec(text)) !== null) {
        if (m[0].length === 0) re.lastIndex++;
        chosen = m;
        if (!lastMatch) break;
      }
      if (chosen && chosen[1] !== undefined) {
        const val = cleanCellText(chosen[1]);
        if (val) return val;
      }
    }
    return '';
  }

  function detectCurrency(text, profile) {
    const curCfg = TEMPLATES.currencies;
    const normMap = curCfg.code_normalization || {};

    const explicit = text.match(/(?:Currency|Curr\.?)\s*[:\-]?\s*\b([A-Z]{3})\b/i);
    if (explicit) {
      const code = explicit[1].toUpperCase();
      if (curCfg.codes.indexOf(code) !== -1) return normMap[code] || code;
    }
    for (let i = 0; i < curCfg.codes.length; i++) {
      const code = curCfg.codes[i];
      if (new RegExp('\\b' + escapeRegex(code) + '\\b').test(text)) return normMap[code] || code;
    }
    for (let i = 0; i < curCfg.symbol_map.length; i++) {
      const sym = curCfg.symbol_map[i][0];
      const mapped = curCfg.symbol_map[i][1];
      if (text.indexOf(sym) !== -1) {
        if (sym === '¥' && /(china|shenzhen|shanghai|rmb|cny)/i.test(text)) return 'CNY';
        return mapped;
      }
    }
    if (profile && profile.default_currency) return String(profile.default_currency);
    return 'USD';
  }

  function extractInvoiceFields(doc, fullText, pagesText, profile) {
    const fieldsCfg = Object.assign({}, TEMPLATES.invoice_fields);
    if (profile && profile.invoice_fields) {
      for (const key in profile.invoice_fields) {
        fieldsCfg[key] = profile.invoice_fields[key].concat(fieldsCfg[key] || []);
      }
    }
    doc.invoice_number = searchPatterns(fieldsCfg.invoice_number, fullText, false);
    doc.issue_date = searchPatterns(fieldsCfg.issue_date, fullText, false);
    doc.due_date = searchPatterns(fieldsCfg.due_date, fullText, false);
    doc.vendor_name = searchPatterns(fieldsCfg.vendor_name, fullText, false);
    doc.bill_to = searchPatterns(fieldsCfg.bill_to, fullText, false);
    doc.po_number = searchPatterns(fieldsCfg.po_number, fullText, false);
    doc.currency = detectCurrency(fullText, profile);

    if (!doc.vendor_name && pagesText.length) {
      const lines = pagesText[0].split('\n');
      for (let i = 0; i < lines.length; i++) {
        const candidate = lines[i].trim();
        if (
          candidate &&
          candidate.length >= 3 &&
          !/^(commercial\s+)?(tax\s+)?invoice\b/i.test(candidate) &&
          !/^(page|date|invoice\s*#|invoice\s*no)/i.test(candidate)
        ) {
          doc.vendor_name = candidate.slice(0, 80);
          break;
        }
      }
    }

    const subRaw = searchPatterns(fieldsCfg.subtotal, fullText, true);
    const taxRaw = searchPatterns(fieldsCfg.tax_vat, fullText, true);
    const discRaw = searchPatterns(fieldsCfg.discount, fullText, true);
    const shipRaw = searchPatterns(fieldsCfg.shipping, fullText, true);
    const grandRaw = searchPatterns(fieldsCfg.grand_total, fullText, true);

    doc.subtotal = parseNumber(subRaw);
    doc.tax_vat = taxRaw ? parseNumber(taxRaw) : 0.0;
    if (doc.tax_vat === null) doc.tax_vat = taxRaw ? 0.0 : 0.0;
    const discVal = discRaw ? parseNumber(discRaw) : 0.0;
    doc.discount = Math.abs(discVal === null ? 0 : discVal);
    const shipVal = shipRaw ? parseNumber(shipRaw) : 0.0;
    doc.shipping = shipVal === null ? 0.0 : shipVal;
    doc.discount_shipping = round2((doc.shipping || 0) - (doc.discount || 0));
    doc.grand_total = parseNumber(grandRaw);
  }

  function extractPackingListFields(doc, fullText, pagesText, profile) {
    const fieldsCfg = Object.assign({}, TEMPLATES.packing_list_fields);
    if (profile && profile.packing_list_fields) {
      for (const key in profile.packing_list_fields) {
        fieldsCfg[key] = profile.packing_list_fields[key].concat(fieldsCfg[key] || []);
      }
    }
    doc.packing_list_no = searchPatterns(fieldsCfg.packing_list_no, fullText, false);
    doc.issue_date = searchPatterns(fieldsCfg.issue_date, fullText, false);
    doc.po_number = searchPatterns(fieldsCfg.po_number, fullText, false);
    doc.shipper = searchPatterns(fieldsCfg.shipper, fullText, false);
    doc.consignee = searchPatterns(fieldsCfg.consignee, fullText, false);

    if (!doc.shipper && pagesText.length) {
      const lines = pagesText[0].split('\n');
      for (let i = 0; i < lines.length; i++) {
        const candidate = lines[i].trim();
        if (candidate && !/^packing\s*(list|slip)/i.test(candidate)) {
          doc.shipper = candidate.slice(0, 80);
          break;
        }
      }
    }

    const pkgsRaw = searchPatterns(fieldsCfg.total_packages, fullText, true);
    const nwRaw = searchPatterns(fieldsCfg.total_net_weight, fullText, true);
    const gwRaw = searchPatterns(fieldsCfg.total_gross_weight, fullText, true);
    const cbmRaw = searchPatterns(fieldsCfg.total_volume_cbm, fullText, true);

    doc.total_packages = parseNumber(pkgsRaw);
    doc.total_net_weight = parseNumber(nwRaw);
    doc.total_gross_weight = parseNumber(gwRaw);
    doc.total_volume_cbm = parseNumber(cbmRaw);
  }

  /* ------------------------------------------------------------------ */
  /* SHA-256                                                            */
  /* ------------------------------------------------------------------ */

  async function sha256Hex(arrayBuffer) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
      const bytes = new Uint8Array(digest);
      let out = '';
      for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
      return out;
    } catch (e) {
      return '';
    }
  }

  /* ------------------------------------------------------------------ */
  /* Public: extract one PDF                                            */
  /* ------------------------------------------------------------------ */

  function blankDocument(sourceFile, sha256) {
    return {
      source_file: sourceFile,
      sha256: sha256 || '',
      doc_type: 'invoice',
      page_count: 0,
      is_scanned: false,
      parse_error: null,
      matched_profile: 'Standard Generic',
      invoice_number: '',
      issue_date: '',
      due_date: '',
      vendor_name: '',
      bill_to: '',
      po_number: '',
      currency: '',
      subtotal: null,
      tax_vat: null,
      discount: null,
      shipping: null,
      discount_shipping: null,
      grand_total: null,
      packing_list_no: '',
      shipper: '',
      consignee: '',
      total_packages: null,
      total_net_weight: null,
      total_gross_weight: null,
      total_volume_cbm: null,
      line_items: [],
      status: 'OK',
      audit_notes: [],
    };
  }

  function finalizeDocument(doc) {
    const isPL = doc.doc_type === 'packing_list';
    doc.document_number = isPL ? doc.packing_list_no : doc.invoice_number;
    doc.primary_party = isPL ? doc.shipper : doc.vendor_name;
    doc.counterparty = isPL ? doc.consignee : doc.bill_to;
    if (!doc.line_items.length) {
      doc.line_items_sum = null;
    } else if (isPL) {
      const vals = doc.line_items
        .map(function (it) {
          return it.gross_weight;
        })
        .filter(function (v) {
          return v !== null && v !== undefined;
        });
      doc.line_items_sum = vals.length ? round2(vals.reduce(function (a, b) { return a + b; }, 0)) : null;
    } else {
      const vals = doc.line_items
        .map(function (it) {
          return it.line_total;
        })
        .filter(function (v) {
          return v !== null && v !== undefined;
        });
      doc.line_items_sum = vals.length ? round2(vals.reduce(function (a, b) { return a + b; }, 0)) : null;
    }
    return doc;
  }

  async function extractDocument(pdfjsLib, file, options) {
    const opts = options || {};
    const mode = opts.mode || 'auto';
    const sourceName = opts.displayName || file.name;

    const arrayBuffer = await file.arrayBuffer();
    const sha256 = opts.sha256 !== undefined ? opts.sha256 : await sha256Hex(arrayBuffer.slice(0));
    const doc = blankDocument(sourceName, sha256);
    doc._size_bytes = file.size || arrayBuffer.byteLength;

    let pdf;
    try {
      pdf = await pdfjsLib.getDocument({
        data: new Uint8Array(arrayBuffer),
        isEvalSupported: false,
        useWorkerFetch: false,
        disableFontFace: true,
        verbosity: 0,
      }).promise;
    } catch (e) {
      doc.parse_error = 'Corrupt or unreadable PDF (' + ((e && e.message) || e) + ')';
      doc.status = 'ERROR';
      return finalizeDocument(doc);
    }

    const pagesLines = [];
    const pagesText = [];
    try {
      doc.page_count = pdf.numPages;
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const tc = await page.getTextContent();
        const items = buildItems(tc);
        const lines = buildLines(items);
        pagesLines.push(lines);
        pagesText.push(
          lines
            .map(function (l) {
              return l.text;
            })
            .filter(Boolean)
            .join('\n')
        );
        if (typeof opts.onPage === 'function') opts.onPage(p, pdf.numPages);
      }
    } catch (e) {
      doc.parse_error = 'Corrupt or unreadable PDF (' + ((e && e.message) || e) + ')';
      doc.status = 'ERROR';
      try { await pdf.destroy(); } catch (e2) { /* ignore */ }
      return finalizeDocument(doc);
    }
    try { await pdf.destroy(); } catch (e3) { /* ignore */ }

    const fullText = pagesText.join('\n');
    let alnum = 0;
    for (let i = 0; i < fullText.length; i++) {
      if (/[A-Za-z0-9]/.test(fullText[i])) alnum++;
    }
    if (doc.page_count === 0 || alnum < ALNUM_MIN) {
      doc.is_scanned = true;
      doc.status = 'ERROR';
      return finalizeDocument(doc);
    }

    const resolvedMode = detectMode(fullText, mode);
    doc.doc_type = resolvedMode;

    const profile = matchVendorProfile(fullText);
    if (profile) doc.matched_profile = profile.name || 'Custom Profile';
    doc._matched_profile_obj = profile;

    if (resolvedMode === 'packing_list') {
      extractPackingListFields(doc, fullText, pagesText, profile);
    } else {
      extractInvoiceFields(doc, fullText, pagesText, profile);
    }

    let items = stitchPages(pagesLines, resolvedMode);
    if (!items.length) items = fallbackRegexLines(pagesText, resolvedMode);
    doc.line_items = items;
    doc._full_text = fullText;
    return finalizeDocument(doc);
  }

  IL.cleanCellText = cleanCellText;
  IL.parseNumber = parseNumber;
  IL.round2 = round2;
  IL.extractDocument = extractDocument;
  IL.detectMode = detectMode;
  IL.sha256Hex = sha256Hex;
  IL._internals = {
    buildItems: buildItems,
    buildLines: buildLines,
    mapHeaderColumns: mapHeaderColumns,
    computeBounds: computeBounds,
    stitchPages: stitchPages,
    searchPatterns: searchPatterns,
    isStopOrFooterRow: isStopOrFooterRow,
  };
})(typeof window !== 'undefined' ? window : globalThis);
