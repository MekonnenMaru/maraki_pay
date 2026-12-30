(function () {
  const body = document.body;
  const toggle = document.getElementById('sidebarToggle');
  const backdrop = document.getElementById('sidebarBackdrop');
  const STORAGE_KEY = 'vp-sidebar-collapsed';

  function isMobile() {
    return window.matchMedia('(max-width: 900px)').matches;
  }

  function closeMobileSidebar() {
    body.classList.remove('sidebar-open');
  }

  function openMobileSidebar() {
    body.classList.add('sidebar-open');
  }

  function toggleSidebar() {
    if (isMobile()) {
      body.classList.toggle('sidebar-open');
      return;
    }
    body.classList.toggle('sidebar-collapsed');
    localStorage.setItem(STORAGE_KEY, body.classList.contains('sidebar-collapsed') ? '1' : '0');
  }

  if (!isMobile() && localStorage.getItem(STORAGE_KEY) === '1') {
    body.classList.add('sidebar-collapsed');
  }

  toggle?.addEventListener('click', toggleSidebar);
  backdrop?.addEventListener('click', closeMobileSidebar);

  window.addEventListener('resize', function () {
    if (!isMobile()) closeMobileSidebar();
  });

  // Theme toggle (persisted, mirrors the init script in <head>)
  const themeToggle = document.getElementById('themeToggle');
  themeToggle?.addEventListener('click', function () {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const next = isDark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('vp-theme', next);
  });

  const termPlanPicker = document.getElementById('termPlanPicker');
  termPlanPicker?.addEventListener('change', function () {
    if (termPlanPicker.form) {
      termPlanPicker.form.action = '/admin/settings/plans/' + termPlanPicker.value + '/terms';
    }
  });

  document.querySelectorAll('.sidebar .nav-link').forEach(function (link) {
    link.addEventListener('click', function () {
      if (isMobile()) closeMobileSidebar();
    });
  });

  // API key modal
  const modal = document.getElementById('keyModal');
  const keyInput = document.getElementById('generatedKeyValue');
  const copyBtn = document.getElementById('copyKeyBtn');
  const closeBtn = document.getElementById('closeKeyModal');
  const generatedKey = body.dataset.generatedKey;

  if (generatedKey && modal && keyInput) {
    keyInput.value = generatedKey;
    modal.classList.add('open');
  }

  copyBtn?.addEventListener('click', async function () {
    try {
      await navigator.clipboard.writeText(keyInput.value);
    } catch {
      keyInput.select();
      document.execCommand('copy');
    }
    copyBtn.textContent = 'Copied!';
    setTimeout(function () { copyBtn.textContent = 'Copy'; }, 2000);
  });

  closeBtn?.addEventListener('click', function () {
    modal?.classList.remove('open');
    delete body.dataset.generatedKey;
    if (window.history.replaceState) {
      window.history.replaceState({}, '', window.location.pathname + window.location.search);
    }
  });

  modal?.addEventListener('click', function (e) {
    if (e.target === modal) modal.classList.remove('open');
  });

  document.addEventListener('click', async function (event) {
    const btn = event.target.closest('[data-reveal-api-key]');
    if (!btn || !modal || !keyInput) return;

    const keyId = btn.getAttribute('data-reveal-api-key');
    if (!keyId) return;

    event.preventDefault();
    const prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Loading…';

    try {
      const response = await fetch('/admin/api-keys/' + encodeURIComponent(keyId) + '/secret', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) {
        const msg = payload.error?.message || 'Could not load API key';
        window.alert(msg);
        return;
      }
      keyInput.value = payload.data.key;
      modal.classList.add('open');
    } catch (_err) {
      window.alert('Could not load API key');
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  });

  // Profile edit modal
  const profileModal = document.getElementById('profileModal');
  const openProfileBtn = document.getElementById('openProfileModal');
  const closeProfileBtn = document.getElementById('closeProfileModal');
  const profilePanel = document.getElementById('profilePanel');
  const passwordPanel = document.getElementById('passwordPanel');
  const profileModalTitle = document.getElementById('profileModalTitle');
  const showPasswordBtn = document.getElementById('showPasswordPanel');
  const backToProfileBtn = document.getElementById('backToProfilePanel');

  function setReturnPaths() {
    const path = window.location.pathname + window.location.search;
    document.querySelectorAll('.js-return-to').forEach(function (input) {
      input.value = path;
    });
  }

  function showProfilePanel() {
    if (!profilePanel || !passwordPanel) return;
    profilePanel.hidden = false;
    passwordPanel.hidden = true;
    if (profileModalTitle) profileModalTitle.textContent = 'Edit profile';
  }

  function showPasswordPanel() {
    if (!profilePanel || !passwordPanel) return;
    profilePanel.hidden = true;
    passwordPanel.hidden = false;
    if (profileModalTitle) profileModalTitle.textContent = 'Change password';
  }

  function openProfileModal() {
    setReturnPaths();
    showProfilePanel();
    profileModal?.classList.add('open');
  }

  function closeProfileModal() {
    profileModal?.classList.remove('open');
    showProfilePanel();
  }

  openProfileBtn?.addEventListener('click', openProfileModal);
  closeProfileBtn?.addEventListener('click', closeProfileModal);
  showPasswordBtn?.addEventListener('click', showPasswordPanel);
  backToProfileBtn?.addEventListener('click', showProfilePanel);
  profileModal?.addEventListener('click', function (e) {
    if (e.target === profileModal) closeProfileModal();
  });

  // Catalog settings modals (plans / packs)
  function openModal(id) {
    document.getElementById(id)?.classList.add('open');
  }
  function closeModal(id) {
    document.getElementById(id)?.classList.remove('open');
  }

  // Delegated so buttons inside modal-loaded content work too.
  document.addEventListener('click', function (e) {
    const closer = e.target.closest('[data-close-modal]');
    if (closer) {
      const id = closer.getAttribute('data-close-modal');
      if (id === 'remoteModal') closeRemoteModal();
      else closeModal(id);
      return;
    }
    if (e.target.classList && e.target.classList.contains('modal-bg')) {
      if (e.target.id === 'remoteModal') closeRemoteModal();
      else if (e.target.id === 'confirmDialog') resolveConfirm(false);
      else e.target.classList.remove('open');
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    const top = Array.prototype.slice.call(document.querySelectorAll('.modal-bg.open')).pop();
    if (!top) return;
    if (top.id === 'remoteModal') closeRemoteModal();
    else if (top.id === 'confirmDialog') resolveConfirm(false);
    else top.classList.remove('open');
  });

  document.addEventListener('click', function (event) {
    const btn = event.target.closest('[data-open-modal]');
    if (!btn) return;
    (function () {
      const modalId = btn.getAttribute('data-open-modal');
      const mode = btn.getAttribute('data-mode') || '';

      if (modalId === 'planFormModal') {
        const form = document.getElementById('planForm');
        const codeGroup = document.getElementById('planCodeGroup');
        const codeInput = document.getElementById('planCode');
        if (!form) return;

        if (mode === 'edit') {
          document.getElementById('planFormTitle').textContent = 'Edit plan';
          document.getElementById('planFormSubmit').textContent = 'Save changes';
          form.action = '/admin/settings/plans/' + btn.getAttribute('data-id');
          codeGroup.hidden = true;
          codeInput.required = false;
          codeInput.value = btn.getAttribute('data-code') || '';
          document.getElementById('planLabel').value = btn.getAttribute('data-label') || '';
          document.getElementById('planMonthlyLimit').value = btn.getAttribute('data-monthly-limit') || '';
          document.getElementById('planPriceEtb').value = btn.getAttribute('data-price-etb') || '0';
          document.getElementById('planSortOrder').value = btn.getAttribute('data-sort-order') || '0';
          document.getElementById('planIsActive').checked = btn.getAttribute('data-active') === '1';
          document.getElementById('planIsDefault').checked = btn.getAttribute('data-default') === '1';
        } else {
          document.getElementById('planFormTitle').textContent = 'Add plan';
          document.getElementById('planFormSubmit').textContent = 'Add plan';
          form.action = '/admin/settings/plans';
          form.reset();
          codeGroup.hidden = false;
          codeInput.required = true;
          document.getElementById('planIsActive').checked = true;
          document.getElementById('planIsDefault').checked = false;
          document.getElementById('planMonthlyLimit').value = '1000';
          document.getElementById('planPriceEtb').value = '0';
          document.getElementById('planSortOrder').value = '0';
        }
      }

      if (modalId === 'planDeleteModal') {
        const form = document.getElementById('planDeleteForm');
        const name = (btn.getAttribute('data-label') || '') + ' (' + (btn.getAttribute('data-code') || '') + ')';
        document.getElementById('planDeleteName').textContent = name;
        form.action = '/admin/settings/plans/' + btn.getAttribute('data-id') + '/delete';
      }

      if (modalId === 'termFormModal') {
        const form = document.getElementById('termForm');
        if (!form) return;
        if (mode === 'edit') {
          document.getElementById('termFormTitle').textContent = 'Edit billing term';
          document.getElementById('termFormSubmit').textContent = 'Save changes';
          form.action = '/admin/settings/plan-terms/' + btn.getAttribute('data-id');
          document.getElementById('termPlanLabel').value = btn.getAttribute('data-plan-label') || '';
          document.getElementById('termCode').value = btn.getAttribute('data-code') || '';
          document.getElementById('termLabel').value = btn.getAttribute('data-label') || '';
          document.getElementById('termPriceEtb').value = btn.getAttribute('data-price-etb') || '0';
          document.getElementById('termPeriodDays').value = btn.getAttribute('data-period-days') || '30';
          document.getElementById('termSortOrder').value = btn.getAttribute('data-sort-order') || '0';
          document.getElementById('termIsActive').checked = btn.getAttribute('data-active') === '1';
          document.getElementById('termIsDefault').checked = btn.getAttribute('data-default') === '1';
        }
      }

      if (modalId === 'packFormModal') {
        const form = document.getElementById('packForm');
        if (!form) return;
        if (mode === 'edit') {
          document.getElementById('packFormTitle').textContent = 'Edit pack';
          document.getElementById('packFormSubmit').textContent = 'Save changes';
          form.action = '/admin/settings/packs/' + btn.getAttribute('data-id');
          document.getElementById('packLabel').value = btn.getAttribute('data-label') || '';
          document.getElementById('packCredits').value = btn.getAttribute('data-credits') || '';
          document.getElementById('packPriceEtb').value = btn.getAttribute('data-price-etb') || '0';
          document.getElementById('packSortOrder').value = btn.getAttribute('data-sort-order') || '0';
          document.getElementById('packIsActive').checked = btn.getAttribute('data-active') === '1';
        } else {
          document.getElementById('packFormTitle').textContent = 'Add pack';
          document.getElementById('packFormSubmit').textContent = 'Add pack';
          form.action = '/admin/settings/packs';
          form.reset();
          document.getElementById('packIsActive').checked = true;
          document.getElementById('packCredits').value = '250';
          document.getElementById('packPriceEtb').value = '99';
          document.getElementById('packSortOrder').value = '0';
        }
      }

      if (modalId === 'packDeleteModal') {
        const form = document.getElementById('packDeleteForm');
        document.getElementById('packDeleteName').textContent = btn.getAttribute('data-label') || '';
        form.action = '/admin/settings/packs/' + btn.getAttribute('data-id') + '/delete';
      }

      if (modalId === 'methodFormModal') {
        const form = document.getElementById('methodForm');
        const codeGroup = document.getElementById('methodCodeGroup');
        const codeInput = document.getElementById('methodCode');
        if (!form) return;

        if (mode === 'edit') {
          document.getElementById('methodFormTitle').textContent = 'Edit payment method';
          document.getElementById('methodFormSubmit').textContent = 'Save changes';
          form.action = '/admin/payment-methods/' + btn.getAttribute('data-id');
          if (codeGroup) codeGroup.hidden = true;
          if (codeInput) {
            codeInput.required = false;
            codeInput.value = btn.getAttribute('data-code') || '';
          }
          document.getElementById('methodLabel').value = btn.getAttribute('data-label') || '';
          document.getElementById('methodInstructions').value = btn.getAttribute('data-instructions') || '';
          document.getElementById('methodAccountName').value = btn.getAttribute('data-account-name') || '';
          document.getElementById('methodAccountNumber').value = btn.getAttribute('data-account-number') || '';
          document.getElementById('methodQrImageUrl').value = btn.getAttribute('data-qr-image-url') || '';
          document.getElementById('methodProviderCode').value = btn.getAttribute('data-provider-code') || '';
          document.getElementById('methodVerificationMode').value = btn.getAttribute('data-verification-mode') || 'MANUAL';
          document.getElementById('methodSortOrder').value = btn.getAttribute('data-sort-order') || '0';
          document.getElementById('methodIsActive').checked = btn.getAttribute('data-active') === '1';
        } else {
          document.getElementById('methodFormTitle').textContent = 'Add payment method';
          document.getElementById('methodFormSubmit').textContent = 'Add method';
          form.action = '/admin/payment-methods';
          form.reset();
          if (codeGroup) codeGroup.hidden = false;
          if (codeInput) codeInput.required = true;
          document.getElementById('methodIsActive').checked = true;
          document.getElementById('methodVerificationMode').value = 'MANUAL';
          document.getElementById('methodSortOrder').value = '0';
        }
      }

      if (modalId === 'methodDeleteModal') {
        const form = document.getElementById('methodDeleteForm');
        document.getElementById('methodDeleteName').textContent = btn.getAttribute('data-label') || '';
        form.action = '/admin/payment-methods/' + btn.getAttribute('data-id') + '/delete';
      }

      if (modalId === 'providerFormModal') {
        const form = document.getElementById('providerForm');
        const codeGroup = document.getElementById('providerCodeGroup');
        const codeInput = document.getElementById('providerCode');
        if (!form) return;

        if (mode === 'edit') {
          document.getElementById('providerFormTitle').textContent = 'Edit provider';
          document.getElementById('providerFormSubmit').textContent = 'Save changes';
          form.action = '/admin/providers/' + btn.getAttribute('data-id');
          if (codeGroup) codeGroup.hidden = true;
          if (codeInput) {
            codeInput.required = false;
            codeInput.value = btn.getAttribute('data-code') || '';
          }
          document.getElementById('providerName').value = btn.getAttribute('data-name') || '';
          document.getElementById('providerPriority').value = btn.getAttribute('data-priority') || '100';
          document.getElementById('providerTimeoutMs').value = btn.getAttribute('data-timeout-ms') || '10000';
        } else {
          document.getElementById('providerFormTitle').textContent = 'Add provider';
          document.getElementById('providerFormSubmit').textContent = 'Add provider';
          form.action = '/admin/providers';
          form.reset();
          if (codeGroup) codeGroup.hidden = false;
          if (codeInput) codeInput.required = true;
          document.getElementById('providerPriority').value = '100';
          document.getElementById('providerTimeoutMs').value = '10000';
        }
      }

      if (modalId === 'providerToggleModal') {
        const enable = btn.getAttribute('data-enable') === 'true';
        const name = btn.getAttribute('data-name') || 'this provider';
        document.getElementById('providerToggleTitle').textContent = enable ? 'Enable provider' : 'Disable provider';
        document.getElementById('providerToggleMessage').textContent = enable
          ? 'Enable “' + name + '” for verification requests?'
          : 'Disable “' + name + '”? New verifications for this provider will be blocked.';
        document.getElementById('providerToggleEnable').value = enable ? 'true' : 'false';
        document.getElementById('providerToggleSubmit').textContent = enable ? 'Enable' : 'Disable';
        document.getElementById('providerToggleSubmit').className = enable ? 'btn' : 'btn btn-danger';
        document.getElementById('providerToggleForm').action = '/admin/providers/' + btn.getAttribute('data-id') + '/toggle';
      }

      if (modalId === 'confirmActionModal') {
        const form = document.getElementById('confirmActionForm');
        const submitBtn = document.getElementById('confirmActionSubmit');
        const backInput = document.getElementById('confirmActionBack');
        if (!form) return;
        document.getElementById('confirmActionTitle').textContent = btn.getAttribute('data-title') || 'Confirm';
        document.getElementById('confirmActionMessage').textContent = btn.getAttribute('data-message') || 'Are you sure?';
        form.action = btn.getAttribute('data-action') || '#';
        submitBtn.textContent = btn.getAttribute('data-submit') || 'Confirm';
        submitBtn.className = btn.getAttribute('data-danger') === '1' ? 'btn btn-danger' : 'btn';
        const back = btn.getAttribute('data-back');
        if (backInput) {
          backInput.value = back || '';
          backInput.disabled = !back;
        }
      }

      if (modalId === 'verificationDetailModal') {
        const url = btn.getAttribute('data-detail-url');
        const titleEl = document.getElementById('verificationDetailTitle');
        const bodyEl = document.getElementById('verificationDetailBody');
        const reference = btn.getAttribute('data-reference') || 'Verification';
        if (titleEl) titleEl.textContent = reference;
        if (bodyEl) {
          bodyEl.innerHTML = '<p class="muted verification-modal-loading">Loading…</p>';
        }
        openModal(modalId);
        if (url && bodyEl) {
          fetch(url, {
            credentials: 'same-origin',
            headers: { 'X-Requested-With': 'XMLHttpRequest' },
          })
            .then(function (response) {
              return response.text().then(function (html) {
                if (!response.ok) throw new Error(html || 'Failed to load');
                return html;
              });
            })
            .then(function (html) {
              bodyEl.innerHTML = html;
            })
            .catch(function () {
              bodyEl.innerHTML = '<p class="empty">Could not load verification details.</p>';
            });
        }
        return;
      }

      openModal(modalId);
    })();
  });

  /* ── Client-side pagination: add data-paginate="10" to a <table> or a list ── */
  function paginateItems(el) {
    if (el.tagName === 'TABLE') return el.tBodies[0] ? Array.prototype.slice.call(el.tBodies[0].rows) : [];
    return Array.prototype.slice.call(el.children);
  }

  function pageNumbers(page, pages) {
    const out = [];
    for (let n = 1; n <= pages; n += 1) {
      if (n === 1 || n === pages || Math.abs(n - page) <= 1) out.push(n);
      else if (out[out.length - 1] !== '…') out.push('…');
    }
    return out;
  }

  function renderClientPage(el) {
    const per = parseInt(el.getAttribute('data-paginate'), 10) || 10;
    const all = paginateItems(el);
    const visible = all.filter(function (row) { return row.dataset.filteredOut !== '1'; });
    const pages = Math.max(1, Math.ceil(visible.length / per));
    const page = Math.min(pages, Math.max(1, parseInt(el.dataset.page || '1', 10) || 1));
    el.dataset.page = String(page);
    const start = (page - 1) * per;
    all.forEach(function (row) { row.hidden = true; });
    visible.slice(start, start + per).forEach(function (row) { row.hidden = false; });

    const anchor = el.closest('.table-scroll') || el;
    let nav = anchor.nextElementSibling;
    if (!nav || !nav.classList.contains('client-pagination')) {
      nav = document.createElement('nav');
      nav.className = 'pagination client-pagination';
      nav.setAttribute('aria-label', 'Pagination');
      anchor.parentNode.insertBefore(nav, anchor.nextSibling);
    }
    if (visible.length <= per) {
      nav.hidden = true;
      return;
    }
    nav.hidden = false;
    const to = Math.min(visible.length, start + per);
    let html = '<span class="pagination-meta">Showing <strong>' + (start + 1) + '–' + to + '</strong> of <strong>' +
      visible.length + '</strong></span><div class="pagination-pages">';
    html += '<button type="button" class="page-btn" data-page-to="' + (page - 1) + '"' + (page === 1 ? ' disabled' : '') + ' aria-label="Previous page">‹</button>';
    pageNumbers(page, pages).forEach(function (n) {
      if (n === '…') html += '<span class="page-gap">…</span>';
      else if (n === page) html += '<span class="page-btn is-current" aria-current="page">' + n + '</span>';
      else html += '<button type="button" class="page-btn" data-page-to="' + n + '">' + n + '</button>';
    });
    html += '<button type="button" class="page-btn" data-page-to="' + (page + 1) + '"' + (page === pages ? ' disabled' : '') + ' aria-label="Next page">›</button></div>';
    nav.innerHTML = html;
    nav._paginateTarget = el;
  }

  function initClientPagination(root) {
    (root || document).querySelectorAll('[data-paginate]').forEach(function (el) {
      if (!el.dataset.page) el.dataset.page = '1';
      renderClientPage(el);
    });
  }

  document.addEventListener('click', function (e) {
    const btn = e.target.closest('.client-pagination [data-page-to]');
    if (!btn || btn.disabled) return;
    const nav = btn.closest('.client-pagination');
    const el = nav && nav._paginateTarget;
    if (!el) return;
    el.dataset.page = btn.getAttribute('data-page-to');
    renderClientPage(el);
  });

  initClientPagination(document);

  /* ── Styled confirm dialog (replaces window.confirm) ── */
  const confirmDialog = document.getElementById('confirmDialog');
  let confirmResolver = null;

  function askConfirm(message, opts) {
    opts = opts || {};
    if (!confirmDialog) return Promise.resolve(window.confirm(message));
    document.getElementById('confirmDialogTitle').textContent = opts.title || 'Are you sure?';
    document.getElementById('confirmDialogMessage').textContent = message;
    const ok = document.getElementById('confirmDialogOk');
    ok.textContent = opts.okLabel || 'Confirm';
    ok.className = opts.danger ? 'btn btn-danger' : 'btn';
    confirmDialog.classList.add('open');
    setTimeout(function () { ok.focus(); }, 30);
    return new Promise(function (resolve) { confirmResolver = resolve; });
  }

  function resolveConfirm(value) {
    confirmDialog?.classList.remove('open');
    if (confirmResolver) {
      const r = confirmResolver;
      confirmResolver = null;
      r(value);
    }
  }

  document.getElementById('confirmDialogOk')?.addEventListener('click', function () { resolveConfirm(true); });
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-confirm-cancel]')) resolveConfirm(false);
  });

  function looksDangerous(text) {
    return /delete|remove|reject|disable|suspend|revoke|lock|cancel/i.test(text || '');
  }

  /* ── Remote modal: open any app page inside a modal ── */
  const remoteModal = document.getElementById('remoteModal');
  const remoteBody = document.getElementById('remoteModalBody');
  const remoteTitle = document.getElementById('remoteModalTitle');
  const remoteSubtitle = document.getElementById('remoteModalSubtitle');
  const remoteFull = document.getElementById('remoteModalFull');
  const remoteBack = document.getElementById('remoteModalBack');
  let remoteHistory = [];
  let remoteCurrentUrl = null;
  let remoteDirty = false;
  let remoteLastFocus = null;

  function samePath(a, b) {
    try {
      return new URL(a, window.location.href).pathname === new URL(b, window.location.href).pathname;
    } catch (_e) {
      return false;
    }
  }

  function showRemoteHtml(html, url) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const page = doc.querySelector('.modal-page');
    if (!page) return false;
    remoteTitle.textContent = page.getAttribute('data-modal-title') || '';
    const sub = page.getAttribute('data-modal-subtitle') || '';
    remoteSubtitle.textContent = sub;
    remoteSubtitle.hidden = !sub;
    remoteBody.innerHTML = page.innerHTML;
    initClientPagination(remoteBody);
    remoteBody.scrollTop = 0;
    // Clean the flash params out of the "open as page" link.
    const clean = new URL(url, window.location.href);
    clean.searchParams.delete('message');
    clean.searchParams.delete('error');
    remoteCurrentUrl = clean.pathname + clean.search;
    remoteFull.href = remoteCurrentUrl;
    remoteBack.hidden = remoteHistory.length === 0;
    const firstField = remoteBody.querySelector('input:not([type=hidden]):not([readonly]), select, textarea');
    if (firstField && remoteBody.querySelector('form[method="POST" i] input')) {
      // Only autofocus on edit-style pages (forms near the top).
      if (firstField.getBoundingClientRect().top - remoteBody.getBoundingClientRect().top < 200) firstField.focus();
    }
    return true;
  }

  function loadRemote(url, init) {
    remoteBody.setAttribute('aria-busy', 'true');
    remoteBody.classList.add('is-loading');
    const opts = Object.assign({ credentials: 'same-origin', redirect: 'follow' }, init || {});
    opts.headers = Object.assign({ 'X-Modal': '1', 'X-Requested-With': 'XMLHttpRequest' }, opts.headers || {});
    return fetch(url, opts)
      .then(function (res) {
        return res.text().then(function (html) { return { res: res, html: html }; });
      })
      .then(function (out) {
        // A redirect back to the page underneath: close and show it fresh (with its flash message).
        if (opts.method && opts.method !== 'GET' && samePath(out.res.url, window.location.href)) {
          window.location.href = out.res.url;
          return;
        }
        if (!showRemoteHtml(out.html, out.res.url)) {
          window.location.href = out.res.url;
        }
      })
      .catch(function () {
        remoteBody.innerHTML = '<div class="empty"><p>Could not load this page.</p><a class="btn btn-sm btn-outline" href="' + url + '">Open as page</a></div>';
      })
      .finally(function () {
        remoteBody.removeAttribute('aria-busy');
        remoteBody.classList.remove('is-loading');
      });
  }

  function openRemoteModal(url, title) {
    if (!remoteModal) {
      window.location.href = url;
      return;
    }
    if (!remoteModal.classList.contains('open')) {
      remoteHistory = [];
      remoteDirty = false;
      remoteLastFocus = document.activeElement;
      remoteBody.innerHTML = '<div class="remote-modal-skeleton"><span></span><span></span><span></span></div>';
      remoteTitle.textContent = title || 'Loading…';
      remoteSubtitle.hidden = true;
      remoteModal.classList.add('open');
      remoteModal.setAttribute('aria-hidden', 'false');
      document.body.classList.add('modal-open');
    } else if (remoteCurrentUrl) {
      remoteHistory.push(remoteCurrentUrl);
    }
    return loadRemote(url);
  }

  function closeRemoteModal() {
    if (!remoteModal) return;
    remoteModal.classList.remove('open');
    remoteModal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    remoteCurrentUrl = null;
    if (remoteDirty) {
      // Something changed inside the modal: refresh the list underneath (without old flash params).
      const url = new URL(window.location.href);
      url.searchParams.delete('message');
      url.searchParams.delete('error');
      window.location.href = url.pathname + url.search;
      return;
    }
    if (remoteLastFocus && remoteLastFocus.focus) remoteLastFocus.focus();
  }

  remoteBack?.addEventListener('click', function () {
    const prev = remoteHistory.pop();
    if (prev) loadRemote(prev);
  });

  document.addEventListener('click', function (e) {
    const link = e.target.closest('a[data-modal]');
    if (!link) return;
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openRemoteModal(link.getAttribute('href'), link.getAttribute('data-modal-title') || link.textContent.trim());
  });

  // One submit handler for the whole app: styled confirms, then modal forms post in the background.
  document.addEventListener('submit', function (e) {
    const form = e.target;
    const submitter = e.submitter || null;
    const message =
      (submitter && submitter.getAttribute('data-confirm')) || form.getAttribute('data-confirm');

    if (message && form.dataset.confirmed !== '1') {
      e.preventDefault();
      askConfirm(message, {
        danger: looksDangerous(message) || (submitter && /danger/.test(submitter.className)),
        okLabel: submitter ? submitter.textContent.trim() : 'Confirm',
      }).then(function (ok) {
        if (!ok) return;
        form.dataset.confirmed = '1';
        if (form.requestSubmit) form.requestSubmit(submitter || undefined);
        else form.submit();
        delete form.dataset.confirmed;
      });
      return;
    }

    const inRemote = remoteModal && remoteModal.classList.contains('open') &&
      (remoteModal.contains(form) || form.closest('#confirmActionModal'));
    const method = (form.getAttribute('method') || 'GET').toUpperCase();
    if (!inRemote || method !== 'POST' || form.hasAttribute('data-no-modal')) return;

    e.preventDefault();
    // A confirm-modal action that would land on some other list page (e.g. delete → logs):
    // send it back to the page underneath instead, so the modal closes onto fresh data.
    const backInput = form.querySelector('input[name="back"]');
    if (form.closest('#confirmActionModal') && backInput && !backInput.disabled && backInput.value &&
        remoteCurrentUrl && !samePath(backInput.value, remoteCurrentUrl)) {
      const here = new URL(window.location.href);
      here.searchParams.delete('message');
      here.searchParams.delete('error');
      backInput.value = here.pathname + here.search;
    }
    const data = submitter ? new FormData(form, submitter) : new FormData(form);
    const multipart = (form.getAttribute('enctype') || '').indexOf('multipart') === 0;
    const body = multipart ? data : new URLSearchParams(data);
    form.querySelectorAll('button[type="submit"], button:not([type])').forEach(function (b) { b.disabled = true; });
    closeModal('confirmActionModal');
    remoteDirty = true;
    if (remoteCurrentUrl) remoteHistory = [];
    loadRemote(form.action, { method: 'POST', body: body });
  });

  // Table filters
  const searchInput = document.getElementById('keySearch');
  const statusFilter = document.getElementById('statusFilter');
  const keysTable = document.getElementById('keysTable');

  function filterKeys() {
    if (!keysTable) return;
    const q = (searchInput?.value || '').toLowerCase();
    const status = statusFilter?.value || 'all';
    keysTable.querySelectorAll('tbody tr').forEach(function (row) {
      const name = row.dataset.name || '';
      const rowStatus = row.dataset.status || '';
      const match = (!q || name.includes(q)) && (status === 'all' || rowStatus === status);
      row.dataset.filteredOut = match ? '' : '1';
      if (!keysTable.hasAttribute('data-paginate')) row.style.display = match ? '' : 'none';
    });
    if (keysTable.hasAttribute('data-paginate')) {
      keysTable.dataset.page = '1';
      renderClientPage(keysTable);
    }
  }

  searchInput?.addEventListener('input', filterKeys);
  statusFilter?.addEventListener('change', filterKeys);

  const userSearch = document.getElementById('userSearch');
  const usersTable = document.getElementById('usersTable');
  userSearch?.addEventListener('input', function () {
    const q = userSearch.value.toLowerCase();
    usersTable?.querySelectorAll('tbody tr').forEach(function (row) {
      const text = row.dataset.search || '';
      row.style.display = !q || text.includes(q) ? '' : 'none';
    });
  });

  // Admin tabs
  const tabBtns = document.querySelectorAll('[data-tab]');
  const tabPanels = document.querySelectorAll('[data-tab-panel]');

  function activateTab(id) {
    tabBtns.forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.tab === id);
    });
    tabPanels.forEach(function (panel) {
      panel.classList.toggle('active', panel.dataset.tabPanel === id);
    });
    if (window.history.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', id);
      window.history.replaceState(null, '', url.pathname + url.search);
    }
  }

  tabBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activateTab(btn.dataset.tab);
    });
  });

  const urlParams = new URLSearchParams(window.location.search);
  const tabFromQuery = urlParams.get('tab');
  const hash = window.location.hash.replace('#', '');
  const initialTab = tabFromQuery || hash;
  if (initialTab && document.querySelector('[data-tab-panel="' + initialTab + '"]')) {
    activateTab(initialTab);
  } else if (tabBtns.length) {
    activateTab(tabBtns[0].dataset.tab);
  }

  document.querySelectorAll('form[data-submit-once]').forEach(function (form) {
    form.addEventListener('submit', function () {
      if (form.dataset.submitOnceLocked === '1') return;
      form.dataset.submitOnceLocked = '1';
      const btn = form.querySelector('button[type="submit"]');
      if (!btn || btn.disabled) return;
      const label = btn.getAttribute('data-submitting-text');
      if (label) btn.textContent = label;
      btn.disabled = true;
    });
  });

  // Compact filter "More" toggle
  const filterMoreToggle = document.getElementById('filterMoreToggle');
  const filterMore = document.getElementById('filterMore');
  filterMoreToggle?.addEventListener('click', function () {
    if (!filterMore) return;
    const open = filterMore.classList.toggle('open');
    filterMoreToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    filterMoreToggle.textContent = open ? 'Less' : 'More';
  });

  const verifyMoreToggle = document.getElementById('verifyMoreToggle');
  const verifyMoreOptions = document.getElementById('verifyMoreOptions');
  verifyMoreToggle?.addEventListener('click', function () {
    if (!verifyMoreOptions) return;
    const open = verifyMoreOptions.classList.toggle('open');
    verifyMoreToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    verifyMoreToggle.textContent = open ? 'Hide options' : 'More options';
    if (typeof saveVerifyFormDraft === 'function') saveVerifyFormDraft();
  });

  const verifyForm = document.getElementById('verifyForm');
  const verifyResultPanel = document.getElementById('verifyResultPanel');
  const verifySubmitBtn = document.getElementById('verifySubmitBtn');
  const verifyProvider = document.getElementById('verifyProvider');
  const verifyReference = document.getElementById('verifyReference');
  const verifyAmount = document.getElementById('verifyAmount');
  const verifySender = document.getElementById('verifySender');
  const verifyReceiver = document.getElementById('verifyReceiver');
  const VERIFY_FORM_STORAGE_KEY =
    (verifyForm && verifyForm.dataset.verifyDraftKey) || 'marakiPay.verifyForm.v1';
  const VERIFY_DEFAULT_PROVIDER = 'TELEBIRR';

  function readVerifyFormDraft() {
    try {
      const raw = localStorage.getItem(VERIFY_FORM_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      return null;
    }
  }

  function saveVerifyFormDraft() {
    if (!verifyForm) return;
    const draft = {
      provider: verifyProvider ? verifyProvider.value : '',
      reference: verifyReference ? verifyReference.value : '',
      amount: verifyAmount ? verifyAmount.value : '',
      sender: verifySender ? verifySender.value : '',
      receiver: verifyReceiver ? verifyReceiver.value : '',
      moreOpen: Boolean(verifyMoreOptions && verifyMoreOptions.classList.contains('open')),
    };
    try {
      localStorage.setItem(VERIFY_FORM_STORAGE_KEY, JSON.stringify(draft));
    } catch (_err) {
      /* ignore quota / private mode */
    }
  }

  function selectVerifyProvider(code) {
    if (!verifyProvider) return;
    const wanted = String(code || VERIFY_DEFAULT_PROVIDER).toUpperCase();
    for (let i = 0; i < verifyProvider.options.length; i++) {
      if (String(verifyProvider.options[i].value).toUpperCase() === wanted) {
        verifyProvider.selectedIndex = i;
        return;
      }
    }
    for (let j = 0; j < verifyProvider.options.length; j++) {
      if (String(verifyProvider.options[j].value).toUpperCase() === VERIFY_DEFAULT_PROVIDER) {
        verifyProvider.selectedIndex = j;
        return;
      }
    }
  }

  function restoreVerifyFormDraft() {
    if (!verifyForm) return;
    const draft = readVerifyFormDraft();
    selectVerifyProvider(draft && draft.provider ? draft.provider : VERIFY_DEFAULT_PROVIDER);
    if (draft) {
      if (verifyReference && draft.reference) verifyReference.value = draft.reference;
      if (verifyAmount && draft.amount) verifyAmount.value = draft.amount;
      if (verifySender && draft.sender) verifySender.value = draft.sender;
      if (verifyReceiver && draft.receiver) verifyReceiver.value = draft.receiver;
      if (draft.moreOpen && verifyMoreOptions && verifyMoreToggle) {
        verifyMoreOptions.classList.add('open');
        verifyMoreToggle.setAttribute('aria-expanded', 'true');
        verifyMoreToggle.textContent = 'Hide options';
      }
    }
  }

  restoreVerifyFormDraft();

  // Some banks need one more field. Show it only for that bank.
  function syncVerifyExtras() {
    const bank = verifyProvider ? verifyProvider.value.toUpperCase() : '';
    const bareFt = /^\s*FT[A-Z0-9]{10}\s*$/i.test(verifyReference ? verifyReference.value : '');
    document.querySelectorAll('[data-verify-extra]').forEach(function (group) {
      const show = group.dataset.verifyExtra === bank;
      const input = group.querySelector('input');
      group.hidden = !show;
      input.disabled = !show;
      input.required = show && bareFt;
    });
  }

  syncVerifyExtras();

  if (verifyForm) {
    verifyForm.addEventListener('input', saveVerifyFormDraft);
    verifyForm.addEventListener('change', saveVerifyFormDraft);
    verifyForm.addEventListener('input', syncVerifyExtras);
    verifyForm.addEventListener('change', syncVerifyExtras);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatVerifyDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
  }

  function renderVerifyResult(payload) {
    if (!verifyResultPanel) return;

    if (!payload || payload.success === false) {
      const err = payload?.error || {};
      verifyResultPanel.innerHTML =
        '<div class="alert alert-err">' + escapeHtml(err.message || 'Verification failed') + '</div>' +
        '<dl class="meta-list">' +
          '<div><dt>Error code</dt><dd>' + escapeHtml(err.code || 'VERIFICATION_FAILED') + '</dd></div>' +
          '<div><dt>Error message</dt><dd>' + escapeHtml(err.message || 'Verification failed') + '</dd></div>' +
        '</dl>';
      return;
    }

    const result = payload.data || {};
    let html = '';

    if (result.warning) {
      html += '<div class="alert alert-warn">' + escapeHtml(result.warning) + '</div>';
    }

    if (result.verified || result.success) {
      html += '<div class="alert alert-ok">Verified</div>' +
        '<dl class="meta-list">' +
          '<div><dt>Provider</dt><dd>' + escapeHtml(result.providerName || result.provider || '—') + '</dd></div>' +
          '<div><dt>Reference</dt><dd>' + escapeHtml(result.reference || '—') + '</dd></div>' +
          '<div><dt>Amount</dt><dd>' + (result.amount != null ? escapeHtml(result.amount + ' ' + (result.currency || 'ETB')) : '—') + '</dd></div>' +
          '<div><dt>Currency</dt><dd>' + escapeHtml(result.currency || '—') + '</dd></div>' +
          '<div><dt>Sender</dt><dd>' + escapeHtml(result.sender || '—') + '</dd></div>' +
          '<div><dt>Receiver</dt><dd>' + escapeHtml(result.receiver || '—') + '</dd></div>' +
          '<div><dt>Transaction date</dt><dd>' + escapeHtml(formatVerifyDate(result.transactionDate)) + '</dd></div>' +
          '<div><dt>Risk score</dt><dd>' + (result.riskScore == null ? '—' : escapeHtml(result.riskScore)) + '</dd></div>' +
          '<div><dt>Risk flags</dt><dd>' + escapeHtml((result.riskFlags && result.riskFlags.length) ? result.riskFlags.join(', ') : 'None') + '</dd></div>' +
          '<div><dt>Request ID</dt><dd><code>' + escapeHtml(result.requestId || '—') + '</code></dd></div>' +
        '</dl>';
    } else {
      html += '<div class="alert alert-err">' + escapeHtml(result.status || 'FAILED') + '</div>' +
        '<dl class="meta-list">' +
          '<div><dt>Error code</dt><dd>' + escapeHtml(result.errorCode || result.status || 'VERIFICATION_FAILED') + '</dd></div>' +
          '<div><dt>Error message</dt><dd>' + escapeHtml(result.errorMessage || 'Verification failed') + '</dd></div>' +
          (result.provider ? '<div><dt>Provider</dt><dd>' + escapeHtml(result.provider) + '</dd></div>' : '') +
          (result.reference ? '<div><dt>Reference</dt><dd>' + escapeHtml(result.reference) + '</dd></div>' : '') +
        '</dl>';
    }

    verifyResultPanel.innerHTML = html;
  }

  verifyForm?.addEventListener('submit', function (event) {
    event.preventDefault();
    if (!verifySubmitBtn) return;

    verifySubmitBtn.disabled = true;
    verifySubmitBtn.textContent = 'Verifying…';
    if (verifyResultPanel) {
      verifyResultPanel.innerHTML = '<p class="muted verify-loading">Running verification…</p>';
    }

    const formData = new FormData(verifyForm);
    const amountRaw = String(formData.get('amount') || '').trim();
    const payload = {
      provider: String(formData.get('provider') || '').trim(),
      reference: String(formData.get('reference') || '').trim(),
    };
    if (amountRaw) payload.amount = Number(amountRaw);
    const sender = String(formData.get('sender') || '').trim();
    const receiver = String(formData.get('receiver') || '').trim();
    if (sender) payload.sender = sender;
    if (receiver) payload.receiver = receiver;
    ['accountSuffix', 'phoneNumber'].forEach(function (name) {
      const value = String(formData.get(name) || '').trim();
      if (value) payload[name] = value;
    });

    saveVerifyFormDraft();

    const verifyEndpoint =
      (verifyForm && verifyForm.dataset.verifyEndpoint) || '/app/verify';

    fetch(verifyEndpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    })
      .then(function (response) {
        return response.text().then(function (text) {
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_err) {
            body = {
              success: false,
              error: { message: 'Unexpected server response', code: 'INVALID_RESPONSE' },
            };
          }
          return { ok: response.ok, body: body };
        });
      })
      .then(function (result) {
        if (result.ok && result.body.success) {
          renderVerifyResult(result.body);
        } else {
          renderVerifyResult(result.body);
        }
      })
      .catch(function () {
        renderVerifyResult({
          success: false,
          error: { message: 'Could not reach the server. Try again.', code: 'NETWORK_ERROR' },
        });
      })
      .finally(function () {
        verifySubmitBtn.disabled = false;
        verifySubmitBtn.textContent = 'Run verification';
      });
  });

  (function initPricingBillingToggle() {
    const root = document.querySelector('[data-pricing-page]');
    const toggle = root?.querySelector('[data-pricing-billing]');
    if (!root || !toggle) return;

    const cards = root.querySelectorAll('[data-pricing-card]');
    let period = 'monthly';

    function applyPeriod(next) {
      period = next;
      toggle.querySelectorAll('.pricing-billing-option').forEach(function (btn) {
        const on = btn.getAttribute('data-period') === period;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });

      cards.forEach(function (card) {
        const isFree = card.getAttribute('data-is-free') === '1';
        const priceEl = card.querySelector('[data-pricing-price]');
        const cta = card.querySelector('[data-pricing-cta]');
        const offerEl = card.querySelector('[data-pricing-offer]');
        const monthlyPrice = card.getAttribute('data-monthly-price') || '';
        const yearlyPrice = card.getAttribute('data-yearly-price') || '';
        const monthlyTerm = card.getAttribute('data-monthly-term') || '';
        const yearlyTerm = card.getAttribute('data-yearly-term') || '';

        if (priceEl) {
          if (isFree) priceEl.textContent = '0 ETB';
          else if (period === 'yearly' && yearlyPrice) priceEl.textContent = yearlyPrice;
          else priceEl.textContent = monthlyPrice;
        }

        if (offerEl) {
          const monthlyMsg = offerEl.getAttribute('data-offer-monthly') || '';
          let yearlyMsg = offerEl.getAttribute('data-offer-yearly') || '';
          const pct = offerEl.getAttribute('data-savings-pct');
          const etb = offerEl.getAttribute('data-savings-etb');
          if (pct && etb) {
            yearlyMsg =
              'Save ' +
              pct +
              '% (' +
              Number(etb).toLocaleString() +
              ' ETB) with yearly billing';
          }
          const showYearly = period === 'yearly' && yearlyMsg;
          offerEl.textContent = showYearly ? yearlyMsg : monthlyMsg;
          offerEl.classList.toggle('plan-offer-savings', Boolean(showYearly && pct && etb));
        }

        if (cta && cta.getAttribute('href') && cta.getAttribute('href').indexOf('/checkout/plan/') === 0) {
          const base = card.getAttribute('data-checkout-base') || cta.getAttribute('href').split('?')[0];
          const termId = period === 'yearly' ? yearlyTerm : monthlyTerm;
          cta.setAttribute('href', termId ? base + '?term=' + encodeURIComponent(termId) : base);
        }
      });
    }

    toggle.querySelectorAll('.pricing-billing-option').forEach(function (btn) {
      function select() {
        const next = btn.getAttribute('data-period');
        if (next === 'monthly' || next === 'yearly') applyPeriod(next);
      }
      btn.addEventListener('click', select);
      btn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          select();
        }
      });
    });
  })();

  const toastStack = document.getElementById('toastStack');
  document.querySelectorAll('[data-toast]').forEach(function (el) {
    if (!toastStack) return;
    const toast = document.createElement('div');
    toast.className = 'toast ' + el.getAttribute('data-toast');
    toast.textContent = el.textContent;
    toastStack.appendChild(toast);
    setTimeout(function () { toast.remove(); }, 4000);
  });

  function readJson(id) {
    const el = document.getElementById(id);
    if (!el) return null;
    try { return JSON.parse(el.textContent || 'null'); } catch { return null; }
  }

  function chartColor() {
    return getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#0d7a55';
  }

  function makeChart(canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;
    const brand = chartColor();
    const chartType = config.type || 'line';
    const isBar = chartType === 'bar';
    new Chart(canvas, {
      type: chartType,
      data: {
        labels: config.labels,
        datasets: config.datasets.map(function (ds, index) {
          const colors = [brand, '#64748b', '#dc2626', '#d97706'];
          const color = ds.color || colors[index % colors.length];
          const solid = ds.fill === false ? color : color;
          return {
            label: ds.label,
            data: ds.data,
            borderColor: color,
            backgroundColor: isBar ? solid : (ds.fill === false ? color : color + '33'),
            borderWidth: isBar ? 0 : 2,
            borderRadius: isBar ? 4 : 0,
            maxBarThickness: isBar ? 28 : undefined,
            tension: 0.3,
            fill: ds.fill !== false && !isBar,
            pointRadius: isBar ? 0 : 2,
            stack: config.stacked ? 'usage' : undefined,
          };
        }),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: config.datasets.length > 1 } },
        scales: chartType === 'doughnut' ? {} : {
          x: { stacked: !!config.stacked, grid: { display: false } },
          y: { stacked: !!config.stacked, beginAtZero: true, ticks: { precision: 0 } },
        },
      },
    });
  }

  function shortDayLabels(labels) {
    return (labels || []).map(function (key) {
      var d = new Date(key + 'T00:00:00');
      return isNaN(d.getTime()) ? key : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    });
  }

  function cssVar(name, fallback) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  }

  /** Dashboards. One stacked bar per day: passed vs failed. */
  function outcomeChart(canvasId, data) {
    var datasets = [
      { label: 'Passed', data: data.verified || [] },
      { label: 'Failed', data: data.failed || [], color: cssVar('--danger', '#dc2626') },
    ];
    if (data.other && data.other.some(function (n) { return n > 0; })) {
      datasets.push({ label: 'Pending / duplicate', data: data.other, color: cssVar('--muted', '#94a3b8') });
    }
    makeChart(canvasId, { type: 'bar', stacked: true, labels: shortDayLabels(data.labels), datasets: datasets });
  }

  const adminCharts = readJson('adminChartData');
  if (adminCharts) {
    outcomeChart('chartOutcome', adminCharts);
  }

  const usageCharts = readJson('usageChartData');
  if (usageCharts) {
    makeChart('chartUsage', {
      type: 'bar',
      stacked: true,
      labels: usageCharts.labels,
      datasets: [
        { label: 'Success', data: usageCharts.success },
        { label: 'Failed', data: usageCharts.failed, color: '#dc2626' },
      ],
    });
  }

  const subscriberCharts = readJson('subscriberChartData');
  if (subscriberCharts) {
    outcomeChart('chartSubscriberVerifications', subscriberCharts);
  }

  document.querySelectorAll('pre.landing-code, pre.code').forEach(function (pre) {
    if (pre.closest('.code-block')) return;

    var wrap = document.createElement('div');
    wrap.className = 'code-block';
    pre.parentNode.insertBefore(wrap, pre);
    wrap.appendChild(pre);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-copy-btn';
    btn.setAttribute('aria-label', 'Copy code');
    btn.textContent = 'Copy';
    wrap.insertBefore(btn, pre);

    btn.addEventListener('click', async function () {
      var text = pre.innerText || pre.textContent || '';
      try {
        await navigator.clipboard.writeText(text);
      } catch (_err) {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      btn.textContent = 'Copied';
      btn.classList.add('is-copied');
      setTimeout(function () {
        btn.textContent = 'Copy';
        btn.classList.remove('is-copied');
      }, 2000);
    });
  });

  const bankSelects = document.querySelectorAll('.docs-bank-select');
  const bankSamples = document.querySelectorAll('.docs-bank-sample');
  if (bankSelects.length && bankSamples.length) {
    function showDocsBank(bankId) {
      bankSamples.forEach(function (sample) {
        sample.classList.toggle('is-active', sample.getAttribute('data-bank') === bankId);
      });
      bankSelects.forEach(function (select) {
        if (select.value !== bankId) select.value = bankId;
      });
    }
    bankSelects.forEach(function (select) {
      select.addEventListener('change', function () {
        showDocsBank(select.value);
      });
    });
    showDocsBank(bankSelects[0].value || 'telebirr');
  }
})();
