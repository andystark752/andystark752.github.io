/* =====================================================================
   InvoiceLedger Mini — app.js (UI controller + Telegram Stars unlock)
   ===================================================================== */
(function () {
  'use strict';

  var IL = window.InvoiceLedger;
  var API_BASE = 'https://invoice-mini-api.andystark752.workers.dev';
  var BOT_URL = 'https://t.me/invoice_excel_mini_bot';
  var FREE_BATCH_LIMIT = 2;
  var TG_SDK_URL = 'https://telegram.org/js/telegram-web-app.js';
  var ENT_CACHE_KEY = 'il_entitlement_v1';
  var DEMO_KEY = 'il_demo_pro';

  var state = {
    files: [],
    mode: 'auto',
    processing: false,
    result: null,
    ent: { pro: false, plan: 'free', expiresAt: null },
    demo: false,
    initData: '',
    inTelegram: false,
    tg: null,
    seq: 0,
  };

  /* ---------------- DOM helpers ---------------- */
  function $(id) {
    return document.getElementById(id);
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }
  function nextFrame() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  var el = {};
  function cacheEls() {
    el.planBadge = $('planBadge');
    el.upgradeBtn = $('upgradeBtn');
    el.modeGroup = $('modeGroup');
    el.batchMeta = $('batchMeta');
    el.dropzone = $('dropzone');
    el.fileInput = $('fileInput');
    el.freeLimitNote = $('freeLimitNote');
    el.progressWrap = $('progressWrap');
    el.progressLabel = $('progressLabel');
    el.progressPct = $('progressPct');
    el.progressBar = $('progressBar');
    el.notice = $('notice');
    el.results = $('results');
    el.summaryGrid = $('summaryGrid');
    el.resultsSub = $('resultsSub');
    el.clearBtn = $('clearBtn');
    el.downloadBtn = $('downloadBtn');
    el.docList = $('docList');
    el.auditWrap = $('auditWrap');
    el.auditCount = $('auditCount');
    el.auditList = $('auditList');
    el.freePlanBtn = $('freePlanBtn');
    el.pricingFoot = $('pricingFoot');
    el.pricing = $('pricing');
    el.toast = $('toast');
  }

  /* ---------------- Toast / notice ---------------- */
  var toastTimer = null;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('is-hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.add('is-hidden');
    }, 3400);
  }

  function showNotice(html, kind, action) {
    el.notice.className = 'notice' + (kind && kind !== 'warn' ? ' ' + kind : '');
    el.notice.innerHTML =
      '<span>' + html + '</span>' +
      (action ? '<button class="btn btn-outline btn-sm" type="button" id="noticeActionBtn">' + esc(action.label) + '</button>' : '');
    el.notice.classList.remove('is-hidden');
    if (action) {
      var b = $('noticeActionBtn');
      if (b) b.addEventListener('click', action.onClick);
    }
  }
  function hideNotice() {
    el.notice.classList.add('is-hidden');
    el.notice.innerHTML = '';
  }

  /* ---------------- Telegram context ---------------- */
  function detectTelegramHint() {
    var qs = new URLSearchParams(location.search);
    var hash = location.hash || '';
    var hashInit = '';
    var m = hash.match(/tgWebAppData=([^&]+)/);
    if (m) {
      try {
        hashInit = decodeURIComponent(m[1]);
      } catch (e) {
        hashInit = '';
      }
    }
    var requested = qs.get('tg') === '1' || !!hashInit || /telegram/i.test(document.referrer || '');
    return { requested: requested, hashInit: hashInit };
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(true); };
      s.onerror = function () { reject(new Error('script_load_failed')); };
      document.head.appendChild(s);
      setTimeout(function () { reject(new Error('script_timeout')); }, 5000);
    });
  }

  async function initTelegram() {
    var hint = detectTelegramHint();
    if (!hint.requested) return;
    state.inTelegram = true;
    var tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
    if (!tg) {
      try {
        await loadScript(TG_SDK_URL);
      } catch (e) {
        tg = null;
      }
      tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
    }
    if (tg) {
      state.tg = tg;
      try {
        tg.ready();
        if (typeof tg.expand === 'function') tg.expand();
      } catch (e) { /* ignore */ }
      if (tg.initData) state.initData = tg.initData;
    }
    if (!state.initData && hint.hashInit) state.initData = hint.hashInit;
    if (!state.initData) {
      // Opened with ?tg=1 but outside Telegram (or SDK blocked) -> graceful standalone behaviour
      state.inTelegram = false;
    }
  }

  function getTG() {
    return state.tg || (window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null);
  }

  /* ---------------- Entitlement ---------------- */
  function isProNow() {
    if (state.demo) return true;
    if (!state.ent || !state.ent.pro) return false;
    if (state.ent.expiresAt === null || state.ent.expiresAt === undefined) return true;
    return Number(state.ent.expiresAt) > Date.now();
  }

  function cacheEntitlement() {
    try {
      localStorage.setItem(
        ENT_CACHE_KEY,
        JSON.stringify({
          pro: state.ent.pro,
          plan: state.ent.plan,
          expiresAt: state.ent.expiresAt,
          checkedAt: Date.now(),
        })
      );
    } catch (e) { /* ignore */ }
  }

  function loadCachedEntitlement() {
    try {
      var raw = localStorage.getItem(ENT_CACHE_KEY);
      if (!raw) return null;
      var v = JSON.parse(raw);
      if (v && typeof v === 'object') return v;
    } catch (e) { /* ignore */ }
    return null;
  }

  async function refreshEntitlement() {
    if (!state.initData || !API_BASE) {
      if (state.demo) state.ent = { pro: true, plan: 'demo', expiresAt: null };
      applyEntitlementUI();
      return;
    }
    try {
      var res = await fetch(API_BASE + '/api/entitlement?initData=' + encodeURIComponent(state.initData), {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
      });
      var data = await res.json();
      if (res.ok && data && data.ok) {
        state.ent = { pro: !!data.pro, plan: data.plan || 'free', expiresAt: data.expiresAt === undefined ? null : data.expiresAt };
        cacheEntitlement();
      }
    } catch (e) {
      var cached = loadCachedEntitlement();
      if (cached && cached.pro) {
        state.ent = { pro: true, plan: cached.plan || 'day', expiresAt: cached.expiresAt === undefined ? null : cached.expiresAt };
      }
    }
    applyEntitlementUI();
  }

  async function waitForEntitlement() {
    for (var i = 0; i < 12; i++) {
      await sleep(1200);
      await refreshEntitlement();
      if (isProNow()) {
        onProActivated();
        return;
      }
    }
    toast('Payment received. Pro activation may take a moment — reopen this Mini App shortly.');
  }

  function onProActivated() {
    toast('Pro unlocked — thank you!');
    applyEntitlementUI();
    processQueue();
  }

  function applyEntitlementUI() {
    var pro = isProNow();
    var plan = state.demo ? 'demo' : state.ent.plan || 'free';

    // Top bar badge
    el.planBadge.setAttribute('data-plan', pro ? plan : 'free');
    if (state.demo) el.planBadge.textContent = 'Pro preview (demo)';
    else if (plan === 'lifetime' && pro) el.planBadge.textContent = 'Lifetime Pro';
    else if (plan === 'day' && pro) el.planBadge.textContent = 'Pro · Day Pass';
    else el.planBadge.textContent = 'Free plan';

    // Upgrade button
    if (plan === 'lifetime' && pro) {
      el.upgradeBtn.classList.add('is-hidden');
    } else {
      el.upgradeBtn.classList.remove('is-hidden');
      el.upgradeBtn.textContent = pro ? 'Get Lifetime' : 'Unlock Pro';
    }

    // Note under dropzone
    el.freeLimitNote.textContent = pro
      ? 'Pro active · unlimited PDFs per batch'
      : 'Free plan · up to 2 PDFs per batch';

    // Segmented control lock hint
    var plBtn = el.modeGroup.querySelector('[data-mode="packing_list"]');
    if (plBtn) plBtn.classList.toggle('is-locked', !pro);

    // Pricing buttons
    var buyBtns = document.querySelectorAll('.buy-btn');
    for (var i = 0; i < buyBtns.length; i++) {
      var b = buyBtns[i];
      var item = b.getAttribute('data-item');
      if (pro && ((item === 'life150' && plan === 'lifetime') || (item === 'day25' && plan === 'day' && !state.demo))) {
        b.disabled = true;
        b.textContent = 'Active — thank you!';
      } else {
        b.disabled = false;
        b.textContent = item === 'day25' ? 'Get Day Pass — 25 ★' : 'Get Lifetime Pro — 150 ★';
      }
    }
    if (el.freePlanBtn) {
      el.freePlanBtn.disabled = true;
      el.freePlanBtn.textContent = pro ? 'Included in Pro' : 'Current plan';
    }

    // Pricing footer
    if (state.demo) {
      el.pricingFoot.innerHTML =
        'Pro preview (demo) is on in this browser. Star checkout opens inside Telegram: ' +
        '<a href="' + BOT_URL + '" target="_blank" rel="noopener">@invoice_excel_mini_bot</a>. ' +
        '<button type="button" class="demo-link" id="exitDemoBtn">Exit demo preview</button>';
      var exitBtn = $('exitDemoBtn');
      if (exitBtn) exitBtn.addEventListener('click', exitDemo);
    } else if (!state.initData) {
      el.pricingFoot.innerHTML =
        'Stars checkout works inside Telegram — <a href="' + BOT_URL + '" target="_blank" rel="noopener">open @invoice_excel_mini_bot</a> and tap Open Converter. ' +
        '<button type="button" class="demo-link" id="demoPreviewBtn">Preview Pro features in this browser (demo)</button>';
      var demoBtn = $('demoPreviewBtn');
      if (demoBtn) demoBtn.addEventListener('click', enterDemo);
    } else {
      el.pricingFoot.textContent =
        'Payments are processed by Telegram Stars. Pro is tied to your Telegram account and restored on every reload.';
    }
  }

  function enterDemo() {
    state.demo = true;
    try { sessionStorage.setItem(DEMO_KEY, '1'); } catch (e) { /* ignore */ }
    state.ent = { pro: true, plan: 'demo', expiresAt: null };
    applyEntitlementUI();
    toast('Pro preview enabled in this browser (demo).');
    processQueue();
  }

  function exitDemo() {
    state.demo = false;
    try { sessionStorage.removeItem(DEMO_KEY); } catch (e) { /* ignore */ }
    state.ent = { pro: false, plan: 'free', expiresAt: null };
    applyEntitlementUI();
    toast('Demo preview off — back to Free plan.');
  }

  /* ---------------- Stars checkout ---------------- */
  async function createInvoice(itemId) {
    var res = await fetch(API_BASE + '/api/invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: itemId, initData: state.initData }),
    });
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || !data.ok || !data.invoiceLink) {
      throw new Error((data && data.error) || 'invoice_failed_' + res.status);
    }
    return data;
  }

  function openInvoice(url) {
    var tg = getTG();
    if (tg && typeof tg.openInvoice === 'function') {
      tg.openInvoice(url, function (status) {
        if (status === 'paid') {
          toast('Payment received — activating Pro…');
          waitForEntitlement();
        } else if (status === 'cancelled') {
          toast('Checkout closed. Nothing was charged.');
        } else if (status === 'failed') {
          toast('Payment failed. Nothing was charged.');
        }
      });
    } else {
      window.open(url, '_blank', 'noopener');
    }
  }

  async function handleBuy(btn) {
    var itemId = btn.getAttribute('data-item');
    if (state.ent.plan === 'lifetime' && isProNow() && !state.demo) {
      toast('You already have Lifetime Pro.');
      return;
    }
    if (!state.initData) {
      toast('Stars checkout is available inside Telegram — open @invoice_excel_mini_bot');
      el.pricing.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    var original = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Opening Stars checkout…';
    try {
      var data = await createInvoice(itemId);
      openInvoice(data.invoiceLink || data.invoice_link);
    } catch (e) {
      toast('Could not start checkout: ' + ((e && e.message) || e));
    } finally {
      btn.disabled = false;
      btn.textContent = original;
      applyEntitlementUI();
    }
  }

  /* ---------------- Mode switch ---------------- */
  function setMode(mode, silent) {
    if (mode === 'packing_list' && !isProNow()) {
      showNotice(
        'Packing List extraction (Cartons, Net/Gross Weight, CBM) is a <strong>Pro</strong> feature. Unlock it with a Day Pass or Lifetime Pro.',
        'warn',
        { label: 'See Pro plans', onClick: scrollToPricing }
      );
      return;
    }
    if (state.mode === mode) return;
    state.mode = mode;
    var btns = el.modeGroup.querySelectorAll('.seg-btn');
    for (var i = 0; i < btns.length; i++) {
      var active = btns[i].getAttribute('data-mode') === mode;
      btns[i].classList.toggle('is-active', active);
      btns[i].setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    // Re-run existing batch with the new mode
    if (state.files.length) {
      for (var f = 0; f < state.files.length; f++) {
        state.files[f].status = 'queued';
        state.files[f].doc = null;
      }
      processQueue();
    }
    if (!silent) toast('Mode: ' + modeLabel(mode));
  }

  function modeLabel(mode) {
    if (mode === 'invoice') return 'Invoice';
    if (mode === 'packing_list') return 'Packing List';
    return 'Auto-detect';
  }

  function scrollToPricing() {
    el.pricing.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---------------- File intake ---------------- */
  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var accepted = 0;
    var rejected = 0;
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var isPdf = (f.type && f.type === 'application/pdf') || /\.pdf$/i.test(f.name || '');
      if (!isPdf) {
        rejected++;
        continue;
      }
      state.seq++;
      state.files.push({
        id: state.seq,
        file: f,
        name: f.name,
        size: f.size,
        status: 'queued',
        doc: null,
        error: null,
      });
      accepted++;
    }
    if (rejected) toast(rejected + (rejected === 1 ? ' file skipped' : ' files skipped') + ' — only PDFs are supported.');
    if (accepted) processQueue();
  }

  function resetBatch() {
    if (state.processing) return;
    state.files = [];
    state.result = null;
    hideNotice();
    el.results.classList.add('is-hidden');
    el.docList.innerHTML = '';
    el.summaryGrid.innerHTML = '';
    el.auditList.innerHTML = '';
    el.auditWrap.classList.add('is-hidden');
    el.fileInput.value = '';
    updateBatchMeta();
  }

  function updateBatchMeta() {
    var n = state.files.length;
    if (!n) {
      el.batchMeta.textContent = 'No files yet';
      return;
    }
    el.batchMeta.textContent = n + (n === 1 ? ' file selected' : ' files selected');
  }

  /* ---------------- Processing ---------------- */
  function setProgressVisible(v) {
    el.progressWrap.classList.toggle('is-hidden', !v);
  }

  function updateProgress(done, total, label) {
    var pct = total ? Math.round((done / total) * 100) : 0;
    el.progressBar.style.width = pct + '%';
    el.progressPct.textContent = pct + '%';
    if (label) el.progressLabel.textContent = label;
  }

  async function processQueue() {
    if (state.processing) return;
    if (!window.pdfjsLib) {
      showNotice('PDF engine failed to load. Please reload the page.', 'err');
      return;
    }
    var pro = isProNow();
    if (pro) {
      for (var p = 0; p < state.files.length; p++) {
        var e0 = state.files[p];
        if (e0.status === 'locked-limit' || e0.status === 'locked-pro') {
          e0.status = 'queued';
          e0.doc = null;
        }
      }
    }
    if (!pro && state.mode === 'packing_list') setMode('auto', true);

    var queued = state.files.filter(function (f) { return f.status === 'queued'; });
    updateBatchMeta();
    if (!queued.length) {
      finalizeRender();
      return;
    }

    state.processing = true;
    hideNotice();
    setProgressVisible(true);
    updateProgress(0, queued.length, 'Reading PDFs on your device…');
    await nextFrame();

    var limit = isProNow() ? Infinity : FREE_BATCH_LIMIT;
    var doneCount = state.files.filter(function (f) { return f.status === 'done'; }).length;
    var completed = 0;

    try {
      for (var i = 0; i < queued.length; i++) {
        var entry = queued[i];
        if (entry.status !== 'queued') continue;

        if (!isProNow() && doneCount >= limit) {
          entry.status = 'locked-limit';
          completed++;
          updateProgress(completed, queued.length, 'Free plan limit reached');
          continue;
        }

        entry.status = 'processing';
        updateProgress(completed, queued.length, 'Reading ' + entry.name + '…');
        await nextFrame();

        try {
          var doc = await IL.extractDocument(window.pdfjsLib, entry.file, {
            mode: state.mode,
            onPage: function (page, totalPages) {
              updateProgress(completed, queued.length, 'Reading ' + entry.name + ' — page ' + page + ' of ' + totalPages);
            },
          });
          if (doc.doc_type === 'packing_list' && !isProNow()) {
            entry.doc = doc;
            entry.status = 'locked-pro';
          } else {
            entry.doc = doc;
            entry.status = 'done';
            doneCount++;
          }
        } catch (err) {
          entry.status = 'error';
          entry.error = String((err && err.message) || err);
        }
        completed++;
        updateProgress(completed, queued.length, entry.name);
        await nextFrame();
      }
    } finally {
      state.processing = false;
      setProgressVisible(false);
    }

    finalizeRender();
  }

  function finalizeRender() {
    updateBatchMeta();
    var doneEntries = state.files.filter(function (f) { return f.status === 'done'; });
    var docs = doneEntries.map(function (f) { return f.doc; });

    if (docs.length) {
      var result = IL.reconcile(docs);
      state.result = result;
      renderResults(result);
      el.results.classList.remove('is-hidden');
    } else {
      state.result = null;
      el.results.classList.add('is-hidden');
    }
    renderNotices();
  }

  function renderNotices() {
    if (state.processing) return;
    var lockedLimit = state.files.filter(function (f) { return f.status === 'locked-limit'; }).length;
    var lockedPro = state.files.filter(function (f) { return f.status === 'locked-pro'; }).length;
    var total = state.files.length;

    if (lockedLimit > 0) {
      showNotice(
        '<strong>Free plan limit:</strong> ' + FREE_BATCH_LIMIT + ' of ' + total + ' files converted this batch. ' +
          lockedLimit + (lockedLimit === 1 ? ' file is' : ' files are') + ' waiting — unlock Pro for unlimited PDFs per batch, or press Start over for a new free batch.',
        'warn',
        { label: 'Unlock unlimited', onClick: scrollToPricing }
      );
    } else if (lockedPro > 0) {
      showNotice(
        lockedPro + (lockedPro === 1 ? ' packing list was' : ' packing lists were') + ' detected. <strong>Packing List extraction is a Pro feature</strong> — unlock Day Pass (25★) or Lifetime Pro (150★).',
        'warn',
        { label: 'Unlock Packing List', onClick: scrollToPricing }
      );
    } else if (state.demo) {
      showNotice('Pro preview (demo) is on in this browser. In Telegram, Pro unlocks with Stars.', 'info');
    } else {
      hideNotice();
    }
  }

  /* ---------------- Rendering ---------------- */
  function statusClass(status) {
    if (status === 'OK') return 'ok';
    if (status === 'ERROR') return 'err';
    if (status && status.indexOf('WARNING') === 0) return 'warn';
    return 'ok';
  }
  function statusLabel(status) {
    if (status === 'OK') return 'OK';
    if (status === 'ERROR') return 'Error';
    if (status === 'WARNING: Math Mismatch') return 'Math mismatch';
    if (status === 'WARNING: Duplicate') return 'Duplicate';
    if (status === 'WARNING: Missing Fields') return 'Missing fields';
    return status || '';
  }

  function renderResults(result) {
    // Summary cards
    var cards = [
      { k: 'Files', v: result.summary.total_files, cls: '' },
      { k: 'Reconciled OK', v: result.ok_count, cls: 'ok' },
      { k: 'Warnings', v: result.warning_count, cls: result.warning_count ? 'warn' : '' },
      { k: 'Errors', v: result.error_count, cls: result.error_count ? 'err' : '' },
      { k: 'Line items', v: result.total_line_items, cls: '' },
    ];
    el.summaryGrid.innerHTML = cards
      .map(function (c) {
        return '<div class="sum-card ' + c.cls + '" data-k="' + esc(c.k) + '"><div class="k">' + esc(c.k) + '</div><div class="v">' + esc(c.v) + '</div></div>';
      })
      .join('');

    var mismatchCount = 0;
    for (var a = 0; a < result.audit_log.length; a++) {
      if (result.audit_log[a].category === 'MATH_MISMATCH') mismatchCount++;
    }
    el.resultsSub.textContent =
      result.summary.total_files + (result.summary.total_files === 1 ? ' document' : ' documents') +
      ' · ' + result.total_line_items + ' line items' +
      (mismatchCount ? ' · ' + mismatchCount + ' math issue' + (mismatchCount === 1 ? '' : 's') : '') +
      ' · checked ' + new Date().toLocaleTimeString();

    // Document cards (processed + locked + errors, preserving batch order)
    var html = [];
    for (var i = 0; i < state.files.length; i++) {
      var entry = state.files[i];
      if (entry.status === 'done') html.push(renderDocCard(entry.doc));
      else if (entry.status === 'locked-pro') html.push(renderLockedProCard(entry));
      else if (entry.status === 'locked-limit') html.push(renderLockedLimitCard(entry));
      else if (entry.status === 'error') html.push(renderErrorCard(entry));
    }
    el.docList.innerHTML = html.join('');

    // Audit log
    if (result.audit_log.length) {
      el.auditWrap.classList.remove('is-hidden');
      el.auditCount.textContent = String(result.audit_log.length);
      el.auditList.innerHTML = result.audit_log
        .map(function (issue) {
          return (
            '<li class="audit-item">' +
            '<div class="ai-head">' +
            '<span class="sev ' + esc(issue.severity) + '">' + esc(issue.severity) + '</span>' +
            '<span class="cat">' + esc(issue.category) + '</span>' +
            '<strong>' + esc(issue.field_or_check) + '</strong>' +
            '<span class="ai-file">' + esc(issue.source_file) + (issue.document_number && issue.document_number !== 'N/A' ? ' · ' + esc(issue.document_number) : '') + '</span>' +
            '</div>' +
            '<div class="ai-reason">' + esc(issue.reason) + '</div>' +
            '</li>'
          );
        })
        .join('');
    } else {
      el.auditWrap.classList.add('is-hidden');
      el.auditList.innerHTML = '';
    }
  }

  function fmtMoney(v, currency) {
    if (v === null || v === undefined) return '—';
    var num = IL.fmtNum(v, 2);
    return (currency ? currency + ' ' : '') + num;
  }

  function renderDocCard(doc) {
    var cls = statusClass(doc.status);
    var isPL = doc.doc_type === 'packing_list';
    var metaParts = [doc.page_count + (doc.page_count === 1 ? ' page' : ' pages'), isPL ? 'Packing List' : 'Invoice', doc.line_items.length + (doc.line_items.length === 1 ? ' line item' : ' line items')];
    if (doc.currency) metaParts.push(doc.currency);

    var fields = '';
    if (!isPL) {
      fields += fieldHtml('Invoice No', doc.invoice_number || '—');
      fields += fieldHtml('Vendor', doc.vendor_name || '—');
      fields += fieldHtml('Issue date', doc.issue_date || '—');
      fields += fieldHtml('Grand total', fmtMoney(doc.grand_total, doc.currency), 'num total');
    } else {
      fields += fieldHtml('Packing List No', doc.packing_list_no || '—');
      fields += fieldHtml('Shipper', doc.shipper || '—');
      fields += fieldHtml('Issue date', doc.issue_date || '—');
      fields += fieldHtml('Gross weight', doc.total_gross_weight === null ? '—' : IL.fmtNum(doc.total_gross_weight, 2) + ' kg', 'num total');
    }

    var warnings = '';
    var notes = doc.audit_notes || [];
    if (notes.length && doc.status !== 'OK') {
      warnings =
        '<div class="doc-warnings"><ul>' +
        notes
          .map(function (n) {
            return '<li>' + esc(n) + '</li>';
          })
          .join('') +
        '</ul></div>';
    }

    var table = renderItemsTable(doc);

    return (
      '<article class="doc-card status-' + cls + '" data-file="' + esc(doc.source_file) + '">' +
      '<div class="doc-head">' +
      '<div class="doc-file"><span class="file-ico">' + (isPL ? 'PL' : 'INV') + '</span>' +
      '<div><div class="doc-name">' + esc(doc.source_file) + '</div><div class="doc-meta">' + esc(metaParts.join(' · ')) + '</div></div></div>' +
      '<span class="status-pill ' + cls + '">' + esc(statusLabel(doc.status)) + '</span>' +
      '</div>' +
      '<div class="doc-fields">' + fields + '</div>' +
      warnings +
      table +
      '</article>'
    );
  }

  function fieldHtml(label, value, cls) {
    return '<div class="doc-field' + (cls ? ' ' + cls : '') + '"><span class="fk">' + esc(label) + '</span><span class="fv">' + esc(value) + '</span></div>';
  }

  function renderItemsTable(doc) {
    if (!doc.line_items || !doc.line_items.length) {
      return '<div class="doc-meta" style="margin-top:8px">No line items extracted for this document.</div>';
    }
    var isPL = doc.doc_type === 'packing_list';
    var head;
    var rows = doc.line_items
      .map(function (it) {
        if (!isPL) {
          return (
            '<tr>' +
            '<td class="num">' + esc(it.line_no) + '</td>' +
            '<td>' + esc(it.sku || '—') + '</td>' +
            '<td class="desc">' + esc(it.description || '') + '</td>' +
            '<td class="num">' + esc(it.qty === null ? '—' : IL.fmtQty(it.qty)) + '</td>' +
            '<td class="num">' + esc(it.unit_price === null ? '—' : IL.fmtNum(it.unit_price, 2)) + '</td>' +
            '<td class="num">' + esc(it.line_total === null ? '—' : IL.fmtNum(it.line_total, 2)) + '</td>' +
            '</tr>'
          );
        }
        return (
          '<tr>' +
          '<td class="num">' + esc(it.line_no) + '</td>' +
          '<td>' + esc(it.sku || '—') + '</td>' +
          '<td class="desc">' + esc(it.description || '') + '</td>' +
          '<td class="num">' + esc(it.qty === null ? '—' : IL.fmtQty(it.qty)) + '</td>' +
          '<td class="num">' + esc(it.cartons === null ? '—' : IL.fmtQty(it.cartons)) + '</td>' +
          '<td class="num">' + esc(it.net_weight === null ? '—' : IL.fmtNum(it.net_weight, 2)) + '</td>' +
          '<td class="num">' + esc(it.gross_weight === null ? '—' : IL.fmtNum(it.gross_weight, 2)) + '</td>' +
          '<td class="num">' + esc(it.volume_cbm === null ? '—' : IL.fmtNum(it.volume_cbm, 3)) + '</td>' +
          '</tr>'
        );
      })
      .join('');

    if (!isPL) {
      head = '<tr><th>#</th><th>SKU</th><th>Description</th><th style="text-align:right">Qty</th><th style="text-align:right">Unit price</th><th style="text-align:right">Line total</th></tr>';
    } else {
      head = '<tr><th>#</th><th>SKU</th><th>Description</th><th style="text-align:right">Qty</th><th style="text-align:right">Cartons</th><th style="text-align:right">Net kg</th><th style="text-align:right">Gross kg</th><th style="text-align:right">CBM</th></tr>';
    }
    return (
      '<details class="doc-items" open>' +
      '<summary>Preview ' + doc.line_items.length + (doc.line_items.length === 1 ? ' line item' : ' line items') + '</summary>' +
      '<div class="table-scroll"><table class="items-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>' +
      '</details>'
    );
  }

  function renderLockedProCard(entry) {
    return (
      '<article class="doc-card status-locked" data-file="' + esc(entry.name) + '">' +
      '<div class="doc-head">' +
      '<div class="doc-file"><span class="file-ico">PL</span>' +
      '<div><div class="doc-name">' + esc(entry.name) + '</div><div class="doc-meta">Packing List detected · not converted</div></div></div>' +
      '<span class="status-pill locked">PRO</span>' +
      '</div>' +
      '<div class="doc-warnings" style="background:#eef2f7;color:#334155"><ul><li>Packing List extraction (Cartons, Net/Gross Weight, CBM) is part of Pro. The file stays on your device and was not uploaded.</li></ul></div>' +
      '</article>'
    );
  }

  function renderLockedLimitCard(entry) {
    return (
      '<article class="doc-card status-locked" data-file="' + esc(entry.name) + '">' +
      '<div class="doc-head">' +
      '<div class="doc-file"><span class="file-ico">PDF</span>' +
      '<div><div class="doc-name">' + esc(entry.name) + '</div><div class="doc-meta">Waiting — Free plan converts up to ' + FREE_BATCH_LIMIT + ' PDFs per batch</div></div></div>' +
      '<span class="status-pill locked">LOCKED</span>' +
      '</div>' +
      '</article>'
    );
  }

  function renderErrorCard(entry) {
    return (
      '<article class="doc-card status-err" data-file="' + esc(entry.name) + '">' +
      '<div class="doc-head">' +
      '<div class="doc-file"><span class="file-ico">PDF</span>' +
      '<div><div class="doc-name">' + esc(entry.name) + '</div><div class="doc-meta">Could not be processed</div></div></div>' +
      '<span class="status-pill err">Error</span>' +
      '</div>' +
      '<div class="doc-warnings"><ul><li>' + esc(entry.error || 'Unknown error') + '</li></ul></div>' +
      '</article>'
    );
  }

  /* ---------------- Download ---------------- */
  function downloadXlsx() {
    if (!state.result) {
      toast('Nothing to download yet.');
      return;
    }
    try {
      var buf = IL.workbookToArrayBuffer(state.result);
      var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = IL.defaultFilename();
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
        if (a.parentNode) a.parentNode.removeChild(a);
      }, 60000);
      toast('Excel ledger downloaded — Summary, Line_Items, Audit_Log.');
    } catch (e) {
      toast('Export failed: ' + ((e && e.message) || e));
    }
  }

  /* ---------------- Wiring ---------------- */
  function wireEvents() {
    el.dropzone.addEventListener('click', function () {
      el.fileInput.click();
    });
    el.dropzone.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        el.fileInput.click();
      }
    });
    el.fileInput.addEventListener('change', function () {
      addFiles(el.fileInput.files);
      el.fileInput.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      el.dropzone.addEventListener(evt, function (ev) {
        ev.preventDefault();
        el.dropzone.classList.add('is-drag');
      });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      el.dropzone.addEventListener(evt, function (ev) {
        ev.preventDefault();
        el.dropzone.classList.remove('is-drag');
      });
    });
    el.dropzone.addEventListener('drop', function (ev) {
      if (ev.dataTransfer && ev.dataTransfer.files) addFiles(ev.dataTransfer.files);
    });
    // Stop the browser from navigating when a PDF is dropped outside the zone
    window.addEventListener('dragover', function (ev) { ev.preventDefault(); });
    window.addEventListener('drop', function (ev) { ev.preventDefault(); });

    el.modeGroup.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('.seg-btn') : null;
      if (!btn) return;
      setMode(btn.getAttribute('data-mode'));
    });

    el.downloadBtn.addEventListener('click', downloadXlsx);
    el.clearBtn.addEventListener('click', resetBatch);

    el.upgradeBtn.addEventListener('click', scrollToPricing);

    var buyBtns = document.querySelectorAll('.buy-btn');
    for (var i = 0; i < buyBtns.length; i++) {
      buyBtns[i].addEventListener('click', function () {
        handleBuy(this);
      });
    }
  }

  /* ---------------- Boot ---------------- */
  async function boot() {
    cacheEls();
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    try {
      if (sessionStorage.getItem(DEMO_KEY) === '1') state.demo = true;
    } catch (e) { /* ignore */ }
    wireEvents();
    await initTelegram();
    if (state.initData) {
      await refreshEntitlement();
    } else {
      applyEntitlementUI();
    }
    // Re-check a Day Pass expiry periodically
    setInterval(function () {
      if (state.ent.plan === 'day' && state.ent.expiresAt && Number(state.ent.expiresAt) <= Date.now() && !state.processing) {
        state.ent = { pro: false, plan: 'free', expiresAt: state.ent.expiresAt };
        applyEntitlementUI();
        toast('Day Pass expired — back to Free plan.');
      }
    }, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // Small surface for debugging / automated checks
  window.InvoiceLedgerApp = {
    state: state,
    addFiles: addFiles,
    resetBatch: resetBatch,
    refreshEntitlement: refreshEntitlement,
    enterDemo: enterDemo,
    exitDemo: exitDemo,
  };
})();
