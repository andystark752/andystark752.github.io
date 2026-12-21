/**
 * SellerSheet Tools - RFC 4180 CSV Core Parser, Serializer & Encoding Inspector
 * 100% client-side, zero external dependencies, UMD-compatible for browser & Node.js tests.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.SellerSheetCSV = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /**
   * Inspect raw bytes for BOM, strict UTF-8 validity, and common mojibake markers.
   * @param {Uint8Array} bytes
   */
  function inspectBytes(bytes) {
    var hasUtf8Bom = bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
    var hasUtf16LeBom = bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE;
    var hasUtf16BeBom = bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF;

    var isValidUtf8 = true;
    var decodedText = '';
    var detectedEncoding = hasUtf8Bom ? 'UTF-8 (with BOM)' : 'UTF-8';

    if (hasUtf16LeBom) {
      isValidUtf8 = false;
      detectedEncoding = 'UTF-16 LE';
      decodedText = new TextDecoder('utf-16le').decode(bytes);
    } else if (hasUtf16BeBom) {
      isValidUtf8 = false;
      detectedEncoding = 'UTF-16 BE';
      decodedText = new TextDecoder('utf-16be').decode(bytes);
    } else {
      try {
        var strictDecoder = new TextDecoder('utf-8', { fatal: true });
        decodedText = strictDecoder.decode(bytes);
      } catch (e) {
        isValidUtf8 = false;
        detectedEncoding = 'Non-UTF-8 (Windows-1252 / Latin-1 fallback)';
        try {
          decodedText = new TextDecoder('windows-1252').decode(bytes);
        } catch (e2) {
          decodedText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        }
      }
    }

    if (decodedText.charCodeAt(0) === 0xFEFF) {
      decodedText = decodedText.slice(1);
    }

    var hasReplacementChar = decodedText.indexOf('\uFFFD') !== -1;
    var mojibakeRegex = /(?:Ã[\x80-\xBF]|Â[\x80-\xBF]|â€[™œ”–—]|ï»¿)/;
    var hasMojibake = mojibakeRegex.test(decodedText);

    return {
      hasUtf8Bom: hasUtf8Bom,
      hasUtf16Bom: hasUtf16LeBom || hasUtf16BeBom,
      isValidUtf8: isValidUtf8 && !hasReplacementChar,
      hasReplacementChar: hasReplacementChar,
      hasMojibake: hasMojibake,
      detectedEncoding: detectedEncoding,
      text: decodedText
    };
  }

  /**
   * Detect line ending counts in raw text.
   * @param {string} text
   */
  function detectLineEndings(text) {
    var crlf = (text.match(/\r\n/g) || []).length;
    var withoutCrlf = text.replace(/\r\n/g, '');
    var lf = (withoutCrlf.match(/\n/g) || []).length;
    var cr = (withoutCrlf.match(/\r/g) || []).length;
    var dominant = 'None';
    if (crlf > 0 && lf === 0 && cr === 0) dominant = 'CRLF (\\r\\n)';
    else if (lf > 0 && crlf === 0 && cr === 0) dominant = 'LF (\\n)';
    else if (cr > 0 && crlf === 0 && lf === 0) dominant = 'CR (\\r)';
    else if (crlf + lf + cr > 0) dominant = 'Mixed';

    return { crlf: crlf, lf: lf, cr: cr, dominant: dominant };
  }

  /**
   * Full RFC 4180 CSV parser supporting quoted fields, escaped quotes (""),
   * embedded commas and newlines, and accurate row/line tracking.
   * @param {string} rawText
   * @param {string} [delimiter=',']
   */
  function parseCSV(rawText, delimiter) {
    var sep = delimiter || ',';
    var text = String(rawText == null ? '' : rawText);
    if (text.charCodeAt(0) === 0xFEFF) {
      text = text.slice(1);
    }

    var rows = [];
    var rowMeta = [];
    var parseWarnings = [];

    if (text.length === 0) {
      return { rows: rows, rowMeta: rowMeta, parseWarnings: parseWarnings };
    }

    var currentRow = [];
    var currentField = '';
    var inQuotes = false;
    var fieldStart = true;
    var lineNum = 1;
    var rowStartLine = 1;

    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      var next = text[i + 1];

      if (inQuotes) {
        if (ch === '"') {
          if (next === '"') {
            currentField += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          if (ch === '\r' && next === '\n') {
            currentField += '\r\n';
            i++;
            lineNum++;
          } else if (ch === '\n' || ch === '\r') {
            currentField += ch;
            lineNum++;
          } else {
            currentField += ch;
          }
        }
      } else {
        if (fieldStart && ch === '"') {
          inQuotes = true;
          fieldStart = false;
        } else if (ch === sep) {
          currentRow.push(currentField);
          currentField = '';
          fieldStart = true;
        } else if (ch === '\r' && next === '\n') {
          currentRow.push(currentField);
          rows.push(currentRow);
          rowMeta.push({ rowNumber: rows.length, startLine: rowStartLine, endLine: lineNum });
          currentRow = [];
          currentField = '';
          fieldStart = true;
          i++;
          lineNum++;
          rowStartLine = lineNum;
        } else if (ch === '\n' || ch === '\r') {
          currentRow.push(currentField);
          rows.push(currentRow);
          rowMeta.push({ rowNumber: rows.length, startLine: rowStartLine, endLine: lineNum });
          currentRow = [];
          currentField = '';
          fieldStart = true;
          lineNum++;
          rowStartLine = lineNum;
        } else {
          currentField += ch;
          fieldStart = false;
        }
      }
    }

    if (inQuotes) {
      parseWarnings.push({
        rowNumber: rows.length + 1,
        lineNumber: rowStartLine,
        message: 'Unclosed double quote detected before end of file.'
      });
    }

    // Push final row unless file ended cleanly with a trailing newline and empty buffer
    if (currentRow.length > 0 || currentField.length > 0) {
      currentRow.push(currentField);
      rows.push(currentRow);
      rowMeta.push({ rowNumber: rows.length, startLine: rowStartLine, endLine: lineNum });
    }

    return {
      rows: rows,
      rowMeta: rowMeta,
      parseWarnings: parseWarnings
    };
  }

  /**
   * Escape a single cell according to RFC 4180.
   */
  function escapeField(value, delimiter) {
    var sep = delimiter || ',';
    var str = String(value == null ? '' : value);
    var needsQuote =
      str.indexOf(sep) !== -1 ||
      str.indexOf('"') !== -1 ||
      str.indexOf('\n') !== -1 ||
      str.indexOf('\r') !== -1;
    if (needsQuote) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  /**
   * Serialize 2D array of rows into RFC 4180 CSV string.
   * @param {string[][]} rows
   * @param {{ delimiter?: string, lineEnding?: string, includeBOM?: boolean }} [options]
   */
  function serializeCSV(rows, options) {
    var opts = options || {};
    var sep = opts.delimiter || ',';
    var eol = opts.lineEnding != null ? opts.lineEnding : '\r\n';
    var lines = [];
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      var cells = [];
      for (var c = 0; c < row.length; c++) {
        cells.push(escapeField(row[c], sep));
      }
      lines.push(cells.join(sep));
    }
    var body = lines.join(eol);
    return (opts.includeBOM ? '\uFEFF' : '') + body;
  }

  /**
   * Encode string to UTF-8 Uint8Array with optional EF BB BF BOM prefix.
   */
  function encodeUTF8Bytes(text, includeBOM) {
    var encoder = new TextEncoder();
    var cleanText = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
    var bodyBytes = encoder.encode(cleanText);
    if (!includeBOM) return bodyBytes;
    var out = new Uint8Array(bodyBytes.length + 3);
    out[0] = 0xEF;
    out[1] = 0xBB;
    out[2] = 0xBF;
    out.set(bodyBytes, 3);
    return out;
  }

  return {
    inspectBytes: inspectBytes,
    detectLineEndings: detectLineEndings,
    parseCSV: parseCSV,
    escapeField: escapeField,
    serializeCSV: serializeCSV,
    encodeUTF8Bytes: encodeUTF8Bytes
  };
});
