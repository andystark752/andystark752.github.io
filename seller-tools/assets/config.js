/**
 * SellerSheet Tools - Global Site & Monetization Configuration
 * Update these constants before deploying to your custom domain.
 */
(function (root) {
  'use strict';

  var SITE_BASE_URL = 'https://andystark752.github.io/seller-tools';
  var FIVERR_GIG_URL = 'https://www.fiverr.com/andystrat/convert-pdf-invoices-and-packing-lists-to-reconciled-excel';
  var GUMROAD_PRODUCT_URL = 'https://neomark7.gumroad.com/l/ecom-profit-kit';

  var CONFIG = {
    SITE_BASE_URL: SITE_BASE_URL,
    FIVERR_GIG_URL: FIVERR_GIG_URL,
    GUMROAD_PRODUCT_URL: GUMROAD_PRODUCT_URL,
    SITE_NAME: 'SellerSheet Tools',
    VERSION: '1.0.0'
  };

  function hydrateMonetizationLinks() {
    if (typeof document === 'undefined') return;
    var fiverrLinks = document.querySelectorAll('[data-cta="fiverr"]');
    for (var i = 0; i < fiverrLinks.length; i++) {
      fiverrLinks[i].setAttribute('href', CONFIG.FIVERR_GIG_URL);
      fiverrLinks[i].setAttribute('target', '_blank');
      fiverrLinks[i].setAttribute('rel', 'noopener noreferrer sponsored');
    }
    var gumroadLinks = document.querySelectorAll('[data-cta="gumroad"]');
    for (var j = 0; j < gumroadLinks.length; j++) {
      gumroadLinks[j].setAttribute('href', CONFIG.GUMROAD_PRODUCT_URL);
      gumroadLinks[j].setAttribute('target', '_blank');
      gumroadLinks[j].setAttribute('rel', 'noopener noreferrer sponsored');
    }
  }

  function triggerDownload(content, filename, mimeType) {
    var blob;
    if (content instanceof Uint8Array) {
      blob = new Blob([content], { type: mimeType || 'application/octet-stream' });
    } else {
      blob = new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

  function showToast(message, type) {
    if (typeof document === 'undefined') return;
    var existing = document.getElementById('ss-toast');
    if (existing) existing.remove();
    var toast = document.createElement('div');
    toast.id = 'ss-toast';
    toast.className = 'ss-toast ss-toast-' + (type || 'success');
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(function () {
      toast.classList.add('ss-toast-visible');
    }, 10);
    setTimeout(function () {
      toast.classList.remove('ss-toast-visible');
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 250);
    }, 3200);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', hydrateMonetizationLinks);
    } else {
      hydrateMonetizationLinks();
    }
  }

  var api = {
    CONFIG: CONFIG,
    SITE_BASE_URL: SITE_BASE_URL,
    FIVERR_GIG_URL: FIVERR_GIG_URL,
    GUMROAD_PRODUCT_URL: GUMROAD_PRODUCT_URL,
    triggerDownload: triggerDownload,
    showToast: showToast,
    escapeHtml: escapeHtml
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SellerSheet = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
