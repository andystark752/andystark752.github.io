/* Shared helpers: country selects, clipboard, small DOM utilities. */

(function () {
  "use strict";

  var GROUPS = [
    { key: "EU", label: "European Union" },
    { key: "UK", label: "United Kingdom" },
    { key: "US", label: "United States" },
    { key: "NON_EU", label: "Rest of the world" }
  ];

  function groupLabel(r) {
    for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i].key === r) return GROUPS[i].label;
    return "Other";
  }

  function fillCountries(select, selected) {
    if (!select) return;
    var frag = document.createDocumentFragment();
    GROUPS.forEach(function (g) {
      var group = document.createElement("optgroup");
      group.label = g.label;
      window.COUNTRIES.filter(function (c) { return c.r === g.key; })
        .sort(function (a, b) { return a.n.localeCompare(b.n); })
        .forEach(function (c) {
          var o = document.createElement("option");
          o.value = c.c;
          o.textContent = c.n + " (" + c.c + ")";
          if (c.c === selected) o.selected = true;
          group.appendChild(o);
        });
      if (group.children.length) frag.appendChild(group);
    });
    select.innerHTML = "";
    select.appendChild(frag);
  }

  function copy(text, onDone) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (onDone) onDone(ok);
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { if (onDone) onDone(true); }, fallback);
    } else {
      fallback();
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function money(x, currency) {
    if (x === null || x === undefined || !isFinite(x)) return "—";
    var cur = currency || "USD";
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency: cur, maximumFractionDigits: 2 }).format(x);
    } catch (e) {
      return "$" + Number(x).toFixed(2);
    }
  }

  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  window.UI = { fillCountries: fillCountries, copy: copy, esc: esc, money: money, debounce: debounce };
})();
