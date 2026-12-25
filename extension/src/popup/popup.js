import { createTranslator, resolveLocale, SUPPORTED_LOCALES } from '../lib/i18n.js';

const IPCRAZY_URL = 'https://ipcrazy.com';

const state = {
  locale: 'en',
  t: createTranslator('en'),
  tab: 'recent',
  search: '',
  local: {
    localProxies: [],
    dynamicRules: [],
    mobileRules: [],
    bandwidthRules: [],
    recent: [],
    activeProxy: null,
    lastExitCheck: null,
    settings: { locale: 'auto', bypassList: [] },
  },
  account: {
    signedIn: false,
    user: null,
    dynamic: null,
    mobile: null,
    bandwidth: { credentials_enabled: false, items: [] },
    staticResources: [],
    synced: false,
  },
  busyId: null,
};

function sendBg(msg) {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      resolve({ ok: false, error: 'Preview mode' });
      return;
    }
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(res || { ok: false, error: 'No response' });
      }
    });
  });
}

function ccBadgeHtml(cc) {
  if (!cc || cc.length !== 2) return '';
  return `<span class="cc-badge">${escapeHtml(cc.toUpperCase())}</span>`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openWorkspace(hash = '') {
  const target = chrome.runtime.getURL(`src/workspace/workspace.html${hash ? '#' + hash : ''}`);
  chrome.tabs.create({ url: target });
}

function showAlert(text, actionLabel = '', actionCb = null) {
  const el = document.getElementById('alertBanner');
  if (!text) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  el.classList.remove('hidden');
  el.innerHTML = `<span>${escapeHtml(text)}</span>`;
  if (actionLabel && actionCb) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-sm';
    btn.textContent = actionLabel;
    btn.onclick = actionCb;
    el.appendChild(btn);
  }
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = state.t(key);
  });
  document.getElementById('searchInput').placeholder = state.t('searchPlaceholder');
}

function renderLangSelector() {
  const select = document.getElementById('langSelect');
  const shortLabels = { en: 'EN', zh: '中文', es: 'ES', de: 'DE', fr: 'FR', ja: 'JA', pt: 'PT', ko: 'KO' };
  select.innerHTML = SUPPORTED_LOCALES.map(
    (l) => `<option value="${l.code}" ${l.code === state.locale ? 'selected' : ''}>${shortLabels[l.code] || l.code.toUpperCase()}</option>`
  ).join('');
}

function renderHeader() {
  const pill = document.getElementById('accountPill');
  if (state.account.signedIn && state.account.user) {
    pill.classList.add('is-signed-in');
    pill.querySelector('.account-text').textContent = state.account.user.email;
    pill.title = state.account.user.email;
  } else {
    pill.classList.remove('is-signed-in');
    pill.querySelector('.account-text').textContent = state.t('signIn');
    pill.title = state.t('signIn');
  }
}

function renderStatus() {
  const card = document.getElementById('statusCard');
  const dot = document.getElementById('statusDot');
  const nameEl = document.getElementById('statusName');
  const subEl = document.getElementById('statusSub');
  const discBtn = document.getElementById('disconnectBtn');
  const exitBar = document.getElementById('exitIpBar');
  const active = state.local.activeProxy;

  if (active) {
    card.classList.remove('is-idle');
    card.classList.add('is-connected');
    dot.className = 'dot dot-ok';
    nameEl.textContent = active.name;
    subEl.textContent = `${active.protocol.toUpperCase()} · ${active.host}:${active.port}`;
    discBtn.classList.remove('hidden');
  } else {
    card.classList.remove('is-connected');
    card.classList.add('is-idle');
    dot.className = 'dot dot-muted';
    nameEl.textContent = state.t('disconnected');
    subEl.textContent = 'ipcrazy.com';
    discBtn.classList.add('hidden');
  }

  const check = state.local.lastExitCheck;
  if (check && check.ip) {
    exitBar.classList.remove('hidden');
    const loc = [check.city, check.country].filter(Boolean).join(', ');
    exitBar.innerHTML = `
      <div class="exit-ip-meta">
        ${ccBadgeHtml(check.countryCode)}
        <span class="exit-ip-primary">${escapeHtml(check.ip)}</span>
        <span>${escapeHtml(loc || check.isp || '')}</span>
      </div>
      <span class="pill pill-muted">${check.latencyMs} ms</span>
    `;
  } else {
    exitBar.classList.add('hidden');
    exitBar.innerHTML = '';
  }
}

function formatStickyMode(rotationType, durationMinutes, maxMinutes = 120) {
  if (rotationType !== 'STICKY') return 'Rotating';
  const mins = Math.min(maxMinutes, Math.max(1, Math.round(Number(durationMinutes) || 10)));
  return mins >= 60 && mins % 60 === 0 ? `Sticky ${mins / 60}h` : `Sticky ${mins}m`;
}

function isActiveBandwidthAccount(acc) {
  if (!acc || acc.status !== 'active') return false;
  if (!acc.expire_time) return true;
  const exp = new Date(acc.expire_time).getTime();
  return Number.isNaN(exp) || exp > Date.now();
}

function bandwidthRegionLabel(acc) {
  return state.locale === 'zh'
    ? acc.gateway_region_name_zh || acc.gateway_region_name_en || acc.gateway_region_code
    : acc.gateway_region_name_en || acc.gateway_region_name_zh || acc.gateway_region_code;
}

function renderCounts() {
  document.getElementById('countRecent').textContent = String(state.local.recent.length);
  const activeDynCount = (state.account.dynamic?.subaccounts || []).filter((s) => s.status === 'active' && s.enabled).length;
  const activeMobCount = (state.account.mobile?.subaccounts || []).filter((s) => s.status === 'active' && s.enabled).length;
  const activeBwCount = (state.account.bandwidth?.items || []).filter(isActiveBandwidthAccount).length;
  const platformCount =
    activeDynCount +
    (state.local.dynamicRules?.length || 0) +
    activeMobCount +
    (state.local.mobileRules?.length || 0) +
    activeBwCount +
    (state.local.bandwidthRules?.length || 0) +
    (state.account.staticResources?.length || 0);
  document.getElementById('countPlatform').textContent = String(platformCount);
  document.getElementById('countLocal').textContent = String(state.local.localProxies.length);
}

function matchesSearch(...fields) {
  const q = state.search.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => String(f || '').toLowerCase().includes(q));
}

function makeProxyCard({ id, title, subtitle, protocol, countryCode, isActive, onConnect }) {
  const card = document.createElement('div');
  card.className = `proxy-card${isActive ? ' is-active' : ''}`;
  const busy = state.busyId === id;
  card.innerHTML = `
    <div class="proxy-info">
      <div class="proxy-title-row">
        ${ccBadgeHtml(countryCode)}
        <span class="proxy-title">${escapeHtml(title)}</span>
        ${protocol ? `<span class="proto-tag">${escapeHtml(protocol)}</span>` : ''}
      </div>
      <div class="proxy-sub">${escapeHtml(subtitle)}</div>
    </div>
    <button class="btn btn-sm ${isActive ? 'btn-ok-soft' : ''}" type="button" ${busy ? 'disabled' : ''}>
      ${busy ? '…' : isActive ? `✓ ${escapeHtml(state.t('active'))}` : escapeHtml(state.t('connect'))}
    </button>
  `;
  const btn = card.querySelector('button');
  btn.addEventListener('click', () => {
    if (isActive) {
      handleDisconnect();
    } else {
      onConnect();
    }
  });
  return card;
}

function renderList() {
  const container = document.getElementById('listContainer');
  container.innerHTML = '';
  const activeId = state.local.activeProxy?.id || null;

  if (state.tab === 'recent') {
    const items = state.local.recent.filter((r) => matchesSearch(r.name, r.subtitle, r.host, r.countryCode));
    if (!items.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-title">${escapeHtml(state.t('noRecentTitle'))}</div>
          <div class="empty-desc">${escapeHtml(state.t('noRecentDesc'))}</div>
          <button id="emptyAddBtn" class="btn btn-primary btn-sm" type="button">+ ${escapeHtml(state.t('addProxy'))}</button>
        </div>
      `;
      container.querySelector('#emptyAddBtn')?.addEventListener('click', () => openWorkspace('add'));
      return;
    }
    for (const item of items) {
      container.appendChild(
        makeProxyCard({
          id: item.id,
          title: item.name,
          subtitle: item.subtitle || `${item.host}:${item.port}`,
          protocol: item.protocol,
          countryCode: item.countryCode,
          isActive: activeId === item.id,
          onConnect: () => reconnectRecent(item),
        })
      );
    }
    return;
  }

  if (state.tab === 'local') {
    const items = state.local.localProxies.filter((p) => matchesSearch(p.remark, p.host, p.port, p.protocol));
    if (!items.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-title">${escapeHtml(state.t('noLocalTitle'))}</div>
          <div class="empty-desc">${escapeHtml(state.t('noLocalDesc'))}</div>
          <button id="emptyAddBtn" class="btn btn-primary btn-sm" type="button">+ ${escapeHtml(state.t('addProxy'))}</button>
        </div>
      `;
      container.querySelector('#emptyAddBtn')?.addEventListener('click', () => openWorkspace('add'));
      return;
    }
    for (const p of items) {
      container.appendChild(
        makeProxyCard({
          id: p.id,
          title: p.remark || `${p.host}:${p.port}`,
          subtitle: `${p.host}:${p.port}${p.username ? ` · ${p.username}` : ''}`,
          protocol: p.protocol,
          isActive: activeId === p.id,
          onConnect: () => connectLocal(p.id),
        })
      );
    }
    return;
  }

  // Platform tab (IPCrazy synced resources)
  if (!state.account.signedIn) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-title">${escapeHtml(state.t('signInCardTitle'))}</div>
        <div class="empty-desc">${escapeHtml(state.t('signInCardDesc'))}</div>
        <button id="openLoginBtn" class="btn btn-primary btn-sm" type="button">${escapeHtml(state.t('openDashboard'))}</button>
      </div>
    `;
    container.querySelector('#openLoginBtn')?.addEventListener('click', () => {
      chrome.tabs.create({ url: `${IPCRAZY_URL}/dashboard` });
    });
    return;
  }

  let rendered = 0;

  // 1. Saved Dynamic Residential Exit Rules
  const rules = (state.local.dynamicRules || []).filter((r) => matchesSearch(r.name, r.countryName, r.countryCode));
  if (rules.length) {
    const lbl = document.createElement('div');
    lbl.className = 'section-label';
    lbl.textContent = state.t('savedRules');
    container.appendChild(lbl);
    for (const rule of rules) {
      const id = `dyn:${rule.id}`;
      const cc = rule.countryCode || '';
      const mode = formatStickyMode(rule.rotationType, rule.durationMinutes, 120);
      container.appendChild(
        makeProxyCard({
          id,
          title: rule.name,
          subtitle: `${state.t('dynamicTraffic')} · ${rule.countryName || cc || 'Auto'} · ${mode}`,
          protocol: rule.protocol || 'http',
          countryCode: cc,
          isActive: activeId === id,
          onConnect: () => connectDynamicRule(rule),
        })
      );
      rendered++;
    }
  }

  // 2. Dynamic Residential Sub-Accounts (quick auto-connect)
  const subs = (state.account.dynamic?.subaccounts || []).filter(
    (s) => s.status === 'active' && s.enabled && matchesSearch(s.name)
  );
  if (subs.length) {
    const lbl = document.createElement('div');
    lbl.className = 'section-label';
    lbl.textContent = state.t('dynamicTraffic');
    container.appendChild(lbl);
    for (const sub of subs) {
      const id = `dyn:${sub.id}-quick`;
      container.appendChild(
        makeProxyCard({
          id,
          title: sub.name,
          subtitle: `${state.t('remaining')}: ${Number(sub.remaining_gb).toFixed(2)} GB`,
          protocol: 'http',
          isActive: activeId?.startsWith(`dyn:${sub.id}`),
          onConnect: () =>
            connectDynamicRule({
              id: `${sub.id}-quick`,
              subaccountId: sub.id,
              name: `${sub.name} · Auto`,
              rotationType: 'ROTATING',
              protocol: 'http',
            }),
        })
      );
      rendered++;
    }
  }

  // 3. Saved Mobile 4G/5G Exit Rules
  const mobileRules = (state.local.mobileRules || []).filter((r) => matchesSearch(r.name, r.countryName, r.countryCode, 'mobile 4g 5g'));
  if (mobileRules.length) {
    const lbl = document.createElement('div');
    lbl.className = 'section-label';
    lbl.textContent = state.t('savedMobileRules');
    container.appendChild(lbl);
    for (const rule of mobileRules) {
      const id = `mob:${rule.id}`;
      const cc = rule.countryCode || '';
      const mode = formatStickyMode(rule.rotationType, rule.durationMinutes, 1440);
      container.appendChild(
        makeProxyCard({
          id,
          title: rule.name,
          subtitle: `${state.t('mobileTraffic')} · ${rule.countryName || cc || 'Auto'} · ${mode}`,
          protocol: rule.protocol || 'http',
          countryCode: cc,
          isActive: activeId === id,
          onConnect: () => connectMobileRule(rule),
        })
      );
      rendered++;
    }
  }

  // 4. Mobile 4G/5G Sub-Accounts (quick auto-connect)
  const mobileSubs = (state.account.mobile?.subaccounts || []).filter(
    (s) => s.status === 'active' && s.enabled && matchesSearch(s.name, 'mobile 4g 5g')
  );
  if (mobileSubs.length) {
    const lbl = document.createElement('div');
    lbl.className = 'section-label';
    lbl.textContent = state.t('mobileTraffic');
    container.appendChild(lbl);
    for (const sub of mobileSubs) {
      const id = `mob:${sub.id}-quick`;
      container.appendChild(
        makeProxyCard({
          id,
          title: sub.name,
          subtitle: `${state.t('mobileTraffic')} · ${state.t('remaining')}: ${Number(sub.remaining_gb).toFixed(2)} GB`,
          protocol: 'http',
          isActive: activeId?.startsWith(`mob:${sub.id}`),
          onConnect: () =>
            connectMobileRule({
              id: `${sub.id}-quick`,
              subaccountId: sub.id,
              name: `${sub.name} · Mobile`,
              rotationType: 'ROTATING',
              protocol: 'http',
            }),
        })
      );
      rendered++;
    }
  }

  // 5. Saved Unlimited Bandwidth Exit Rules
  const bwRules = (state.local.bandwidthRules || []).filter((r) => matchesSearch(r.name, r.countryName, r.countryCode, 'unlimited bandwidth'));
  if (bwRules.length) {
    const lbl = document.createElement('div');
    lbl.className = 'section-label';
    lbl.textContent = state.t('savedBandwidthRules');
    container.appendChild(lbl);
    for (const rule of bwRules) {
      const id = `bw:${rule.id}`;
      const cc = rule.countryCode || '';
      const mode = formatStickyMode(rule.rotationType, rule.durationMinutes, 120);
      container.appendChild(
        makeProxyCard({
          id,
          title: rule.name,
          subtitle: `${state.t('bandwidthTraffic')} · ${rule.countryName || cc || 'Auto'} · ${mode}`,
          protocol: rule.protocol || 'http',
          countryCode: cc,
          isActive: activeId === id,
          onConnect: () => connectBandwidthRule(rule),
        })
      );
      rendered++;
    }
  }

  // 6. Active Unlimited Bandwidth Accounts (quick auto-connect)
  const bwAccounts = (state.account.bandwidth?.items || []).filter(
    (a) =>
      isActiveBandwidthAccount(a) &&
      matchesSearch(a.note, a.host, a.gateway_region_code, a.gateway_region_name_en, a.gateway_region_name_zh, `${a.bandwidth_mbps}mbps`, 'unlimited bandwidth')
  );
  if (bwAccounts.length) {
    const lbl = document.createElement('div');
    lbl.className = 'section-label';
    lbl.textContent = state.t('bandwidthTraffic');
    container.appendChild(lbl);
    for (const acc of bwAccounts) {
      const id = `bw:${acc.id}-quick`;
      const regName = bandwidthRegionLabel(acc);
      const title = acc.note ? `${acc.note} (${acc.bandwidth_mbps} Mbps)` : `${regName} · ${acc.bandwidth_mbps} Mbps`;
      container.appendChild(
        makeProxyCard({
          id,
          title,
          subtitle: `${acc.host}:${acc.http_port} · ${regName}`,
          protocol: 'http',
          isActive: activeId?.startsWith(`bw:${acc.id}`),
          onConnect: () =>
            connectBandwidthRule({
              id: `${acc.id}-quick`,
              accountId: acc.id,
              name: title,
              rotationType: 'ROTATING',
              protocol: 'http',
            }),
        })
      );
      rendered++;
    }
  }

  // 7. Static ISP / Native / Carrier Native resources
  const statics = (state.account.staticResources || []).filter((r) =>
    matchesSearch(r.host, r.ip, r.region_code, r.static_type)
  );
  if (statics.length) {
    const lbl = document.createElement('div');
    lbl.className = 'section-label';
    lbl.textContent = state.t('staticProxies');
    container.appendChild(lbl);
    for (const res of statics) {
      const id = `static:${res.id}`;
      const cc = String(res.region_code || '').slice(0, 2).toUpperCase();
      const typeTag =
        res.static_type === 'ISP_CARRIER_NATIVE'
          ? 'Carrier Native'
          : res.static_type === 'ISP_NATIVE'
            ? 'Native ISP'
            : 'Static ISP';
      container.appendChild(
        makeProxyCard({
          id,
          title: `${res.host}:${res.port}`,
          subtitle: `${typeTag} · ${res.region_code}`,
          protocol: 'http',
          countryCode: cc,
          isActive: activeId === id,
          onConnect: () => connectStaticPlatform(res),
        })
      );
      rendered++;
    }
  }

  if (rendered === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-title">${escapeHtml(state.account.user?.email || 'IPCrazy')}</div>
        <div class="empty-desc">${escapeHtml(state.t('noRecentDesc'))}</div>
        <button id="openBuyBtn" class="btn btn-primary btn-sm" type="button">${escapeHtml(state.t('openDashboard'))}</button>
      </div>
    `;
    container.querySelector('#openBuyBtn')?.addEventListener('click', () => {
      chrome.tabs.create({ url: `${IPCRAZY_URL}/dashboard` });
    });
  }
}

async function handleConnectResponse(res) {
  if (!res.ok) {
    if (res.code === 'OPEN_DASHBOARD_REQUIRED') {
      showAlert(state.t('openTabNeeded'), state.t('openTabBtn'), () => {
        chrome.tabs.create({ url: `${IPCRAZY_URL}/dashboard` });
      });
    } else {
      showAlert(res.error || 'Connection failed');
    }
    renderList();
    return;
  }
  showAlert('');
  await reloadLocalState();
}

async function connectLocal(id) {
  state.busyId = id;
  renderList();
  const res = await sendBg({ type: 'CONNECT_LOCAL', id });
  state.busyId = null;
  await handleConnectResponse(res);
}

async function connectStaticPlatform(resource) {
  state.busyId = `static:${resource.id}`;
  renderList();
  const res = await sendBg({ type: 'CONNECT_STATIC_PLATFORM', resource });
  state.busyId = null;
  await handleConnectResponse(res);
}

async function connectDynamicRule(rule) {
  state.busyId = rule.id ? `dyn:${rule.id}` : `dyn:${rule.subaccountId}`;
  renderList();
  const res = await sendBg({ type: 'CONNECT_DYNAMIC_RULE', rule });
  state.busyId = null;
  await handleConnectResponse(res);
}

async function connectMobileRule(rule) {
  state.busyId = rule.id ? `mob:${rule.id}` : `mob:${rule.subaccountId}`;
  renderList();
  const res = await sendBg({ type: 'CONNECT_MOBILE_RULE', rule });
  state.busyId = null;
  await handleConnectResponse(res);
}

async function connectBandwidthRule(rule) {
  state.busyId = rule.id ? `bw:${rule.id}` : `bw:${rule.accountId}`;
  renderList();
  const res = await sendBg({ type: 'CONNECT_BANDWIDTH_RULE', rule });
  state.busyId = null;
  await handleConnectResponse(res);
}

async function reconnectRecent(item) {
  if (item.source === 'local') {
    return connectLocal(item.id);
  }
  if (item.source === 'platform-static' && item.meta?.resource) {
    return connectStaticPlatform(item.meta.resource);
  }
  if (item.source === 'platform-dynamic' && item.meta?.rule) {
    return connectDynamicRule(item.meta.rule);
  }
  if (item.source === 'platform-mobile' && item.meta?.rule) {
    return connectMobileRule(item.meta.rule);
  }
  if (item.source === 'platform-bandwidth' && item.meta?.rule) {
    return connectBandwidthRule(item.meta.rule);
  }
  openWorkspace('platform');
}

async function handleDisconnect() {
  showAlert('');
  const res = await sendBg({ type: 'DISCONNECT' });
  if (!res?.ok) {
    showAlert(res?.error || 'Disconnect failed');
    return;
  }
  await reloadLocalState();
}

async function handleCheckIp() {
  const btn = document.getElementById('checkIpBtn');
  btn.disabled = true;
  btn.textContent = state.t('checkingIp');
  showAlert('');
  const res = await sendBg({ type: 'CHECK_EXIT_IP' });
  btn.disabled = false;
  btn.textContent = state.t('checkIp');
  if (!res.ok) {
    showAlert(res.error || 'Unable to verify exit IP');
    return;
  }
  await reloadLocalState();
}

async function reloadLocalState() {
  const res = await sendBg({ type: 'GET_STATE' });
  if (res.ok && res.data) {
    state.local = res.data;
    state.locale = resolveLocale(state.local.settings?.locale);
    state.t = createTranslator(state.locale);
  }
  applyI18n();
  renderLangSelector();
  renderHeader();
  renderStatus();
  renderCounts();
  renderList();
}

async function syncAccount() {
  const btn = document.getElementById('syncBtn');
  btn.disabled = true;
  const res = await sendBg({ type: 'SYNC_ACCOUNT' });
  btn.disabled = false;
  if (res.ok && res.data) {
    state.account = { ...res.data, synced: true };
  }
  renderHeader();
  renderCounts();
  renderList();
}

function bindEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderList();
    });
  });

  document.getElementById('searchInput').addEventListener('input', (e) => {
    state.search = e.target.value;
    renderList();
  });

  document.getElementById('disconnectBtn').addEventListener('click', handleDisconnect);
  document.getElementById('checkIpBtn').addEventListener('click', handleCheckIp);
  document.getElementById('syncBtn').addEventListener('click', syncAccount);
  document.getElementById('openWorkspaceBtn').addEventListener('click', () => openWorkspace('platform'));
  document.getElementById('footerWorkspaceBtn').addEventListener('click', () => openWorkspace('platform'));
  document.getElementById('quickAddBtn').addEventListener('click', () => openWorkspace('add'));

  document.getElementById('accountPill').addEventListener('click', () => {
    chrome.tabs.create({ url: `${IPCRAZY_URL}/dashboard` });
  });

  document.getElementById('langSelect').addEventListener('change', async (e) => {
    const nextLocale = e.target.value;
    state.locale = nextLocale;
    state.t = createTranslator(nextLocale);
    const nextSettings = { ...state.local.settings, locale: nextLocale };
    state.local.settings = nextSettings;
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ settings: nextSettings });
    }
    applyI18n();
    renderHeader();
    renderStatus();
    renderList();
  });
}

async function init() {
  bindEvents();
  await reloadLocalState();
  // Default to Local tab if user has local proxies but no recent yet
  if (state.local.recent.length === 0 && state.local.localProxies.length > 0) {
    state.tab = 'local';
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === 'local'));
    renderList();
  }
  await syncAccount();
}

init();
