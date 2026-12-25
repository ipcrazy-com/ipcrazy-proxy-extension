import { createTranslator, resolveLocale, SUPPORTED_LOCALES } from '../lib/i18n.js';
import {
  isValidHost,
  isValidPort,
  normalizeProtocol,
  parseBulkProxies,
  smartParseProxy,
} from '../lib/parser.js';
import { parseBypassInput, parseStrictPort } from '../lib/proxy-config.js';

const IPCRAZY_URL = 'https://ipcrazy.com';

const ws = {
  locale: 'en',
  t: createTranslator('en'),
  section: 'platform',
  platformTab: 'dynamic',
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
  },
  regions: {
    dynamic: { countries: [], provinces: [], cities: [], loadedLocale: '', countrySeq: 0, provinceSeq: 0, citySeq: 0 },
    mobile: { countries: [], provinces: [], cities: [], loadedLocale: '', countrySeq: 0, provinceSeq: 0, citySeq: 0 },
    bandwidth: { countries: [], provinces: [], cities: [], loadedLocale: '', countrySeq: 0, provinceSeq: 0, citySeq: 0 },
  },
  bulkParsed: { items: [], duplicates: 0, invalid: [] },
};

const REGION_DOM = {
  dynamic: { country: 'ruleCountry', province: 'ruleProvince', city: 'ruleCity' },
  mobile: { country: 'mobileRuleCountry', province: 'mobileRuleProvince', city: 'mobileRuleCity' },
  bandwidth: { country: 'bwRuleCountry', province: 'bwRuleProvince', city: 'bwRuleCity' },
};

function apiRegionLocale() {
  return ws.locale === 'zh' ? 'zh' : 'en';
}

function formatStickyMode(rotationType, durationMinutes, maxMinutes = 120) {
  if (rotationType !== 'STICKY') return ws.t('rotating');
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
  return ws.locale === 'zh'
    ? acc.gateway_region_name_zh || acc.gateway_region_name_en || acc.gateway_region_code
    : acc.gateway_region_name_en || acc.gateway_region_name_zh || acc.gateway_region_code;
}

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

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ccBadgeHtml(cc) {
  if (!cc || cc.length !== 2) return '';
  return `<span class="cc-badge">${escapeHtml(cc.toUpperCase())}</span> `;
}

async function disconnectActiveProxy() {
  const res = await sendBg({ type: 'DISCONNECT' });
  if (!res?.ok) {
    showAlert(res?.error || 'Disconnect failed');
    return false;
  }
  showAlert('');
  return true;
}

function showAlert(msg, actionLabel = '', actionCb = null) {
  const box = document.getElementById('wsAlert');
  if (!msg) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  box.classList.remove('hidden');
  box.innerHTML = `<span>${escapeHtml(msg)}</span>`;
  if (actionLabel && actionCb) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-sm';
    btn.textContent = actionLabel;
    btn.onclick = actionCb;
    box.appendChild(btn);
  }
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const k = el.getAttribute('data-i18n');
    if (k) el.textContent = ws.t(k);
  });
  document.getElementById('smartParseInput').placeholder = ws.t('smartParsePlaceholder');
  document.getElementById('bulkTextInput').placeholder = ws.t('bulkPlaceholder');
}

function renderLangSelect() {
  const el = document.getElementById('wsLangSelect');
  el.innerHTML = SUPPORTED_LOCALES.map(
    (l) => `<option value="${l.code}" ${l.code === ws.locale ? 'selected' : ''}>${l.label}</option>`
  ).join('');
}

function switchSection(name) {
  ws.section = name;
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('is-active', b.dataset.section === name));
  document.querySelectorAll('.section-view').forEach((sec) => {
    sec.classList.toggle('hidden', sec.id !== `sec-${name}`);
  });
  if (location.hash !== `#${name}`) {
    history.replaceState(null, '', `#${name}`);
  }
}

function renderTopStatus() {
  const dot = document.getElementById('topDot');
  const txt = document.getElementById('topStatusText');
  const disc = document.getElementById('topDisconnectBtn');
  const exitBadge = document.getElementById('topExitBadge');
  const active = ws.local.activeProxy;

  if (active) {
    dot.className = 'dot dot-ok';
    txt.textContent = `${active.name} (${active.protocol.toUpperCase()} · ${active.host}:${active.port})`;
    disc.classList.remove('hidden');
  } else {
    dot.className = 'dot dot-muted';
    txt.textContent = ws.t('disconnected');
    disc.classList.add('hidden');
  }

  const chk = ws.local.lastExitCheck;
  if (chk?.ip) {
    exitBadge.classList.remove('hidden');
    exitBadge.textContent = `${chk.countryCode ? chk.countryCode + ' · ' : ''}${chk.ip} · ${chk.latencyMs}ms`;
  } else {
    exitBadge.classList.add('hidden');
  }

  document.getElementById('sidebarEmail').textContent = ws.account.signedIn
    ? ws.account.user?.email || 'IPCrazy'
    : 'Local Mode';

  const activeDynCount = (ws.account.dynamic?.subaccounts || []).filter((s) => s.status === 'active' && s.enabled).length;
  const activeMobCount = (ws.account.mobile?.subaccounts || []).filter((s) => s.status === 'active' && s.enabled).length;
  const activeBwCount = (ws.account.bandwidth?.items || []).filter(isActiveBandwidthAccount).length;
  const platformCount =
    activeDynCount +
    (ws.local.dynamicRules?.length || 0) +
    activeMobCount +
    (ws.local.mobileRules?.length || 0) +
    activeBwCount +
    (ws.local.bandwidthRules?.length || 0) +
    (ws.account.staticResources?.length || 0);
  document.getElementById('navPlatformCount').textContent = String(platformCount);
  document.getElementById('navLocalCount').textContent = String(ws.local.localProxies.length);
}

function renderPlatformSection() {
  const signedOut = document.getElementById('platformSignedOut');
  const signedIn = document.getElementById('platformSignedIn');
  const subtitle = document.getElementById('platformSubtitle');

  if (!ws.account.signedIn) {
    signedOut.classList.remove('hidden');
    signedIn.classList.add('hidden');
    subtitle.textContent = ws.t('signInCardDesc');
    return;
  }

  signedOut.classList.add('hidden');
  signedIn.classList.remove('hidden');
  subtitle.textContent = `${ws.account.user?.email || ''}`;

  const remGb = Number(ws.account.dynamic?.remaining_gb || 0).toFixed(2);
  document.getElementById('dynamicRemainingPill').textContent = `${ws.t('remaining')}: ${remGb} GB`;

  // Populate Dynamic Residential subaccounts dropdown
  const subs = (ws.account.dynamic?.subaccounts || []).filter((s) => s.status === 'active' && s.enabled);
  const subSel = document.getElementById('ruleSubaccount');
  const prevSub = subSel.value;
  subSel.innerHTML = subs.length
    ? subs.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${Number(s.remaining_gb).toFixed(2)} GB)</option>`).join('')
    : `<option value="">—</option>`;
  if (prevSub && subs.some((s) => s.id === prevSub)) subSel.value = prevSub;

  // Populate Mobile 4G/5G subaccounts dropdown
  const mobRemGb = Number(ws.account.mobile?.remaining_gb || 0).toFixed(2);
  document.getElementById('mobileRemainingPill').textContent = `${ws.t('remaining')}: ${mobRemGb} GB`;
  const mobSubs = (ws.account.mobile?.subaccounts || []).filter((s) => s.status === 'active' && s.enabled);
  const mobSel = document.getElementById('mobileRuleSubaccount');
  const prevMob = mobSel.value;
  mobSel.innerHTML = mobSubs.length
    ? mobSubs.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${Number(s.remaining_gb).toFixed(2)} GB)</option>`).join('')
    : `<option value="">—</option>`;
  if (prevMob && mobSubs.some((s) => s.id === prevMob)) mobSel.value = prevMob;

  // Populate Unlimited Bandwidth accounts dropdown
  const bwActive = (ws.account.bandwidth?.items || []).filter(isActiveBandwidthAccount);
  const totalMbps = bwActive.reduce((sum, a) => sum + (Number(a.bandwidth_mbps) || 0), 0);
  document.getElementById('bandwidthSummaryPill').textContent = `${ws.t('activePlans')}: ${bwActive.length}${totalMbps ? ` · ${totalMbps} Mbps` : ''}`;
  const bwSel = document.getElementById('bwRuleAccount');
  const prevBw = bwSel.value;
  bwSel.innerHTML = bwActive.length
    ? bwActive
        .map((a) => {
          const label = a.note
            ? `${a.note} · ${a.bandwidth_mbps} Mbps (${bandwidthRegionLabel(a)})`
            : `${bandwidthRegionLabel(a)} · ${a.bandwidth_mbps} Mbps`;
          return `<option value="${escapeHtml(a.id)}">${escapeHtml(label)}</option>`;
        })
        .join('')
    : `<option value="">—</option>`;
  if (prevBw && bwActive.some((a) => a.id === prevBw)) bwSel.value = prevBw;

  renderSavedRulesTable();
  renderSubaccountsTable();
  renderSavedMobileRulesTable();
  renderMobileSubaccountsTable();
  renderSavedBandwidthRulesTable();
  renderBandwidthAccountsTable();
  renderStaticTable();
}

function renderSavedRulesFor({ containerId, rules, idPrefix, storageKey, connectType, maxMinutes }) {
  const wrap = document.getElementById(containerId);
  if (!rules.length) {
    wrap.innerHTML = `<p class="section-desc">${escapeHtml(ws.t('noRecentDesc'))}</p>`;
    return;
  }
  const activeId = ws.local.activeProxy?.id;
  wrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>${escapeHtml(ws.t('remark'))}</th>
          <th>${escapeHtml(ws.t('country'))}</th>
          <th>${escapeHtml(ws.t('sessionMode'))}</th>
          <th style="text-align:right">${escapeHtml(ws.t('action'))}</th>
        </tr>
      </thead>
      <tbody>
        ${rules
          .map((r) => {
            const isAct = activeId === `${idPrefix}:${r.id}`;
            const loc = [r.countryName || r.countryCode || ws.t('anyCountry'), r.provinceName, r.cityName]
              .filter(Boolean)
              .join(' / ');
            const mode = formatStickyMode(r.rotationType, r.durationMinutes, maxMinutes);
            return `
              <tr>
                <td><strong>${escapeHtml(r.name)}</strong></td>
                <td>${ccBadgeHtml(r.countryCode)}${escapeHtml(loc)}</td>
                <td><span class="pill pill-muted">${escapeHtml(mode)}</span></td>
                <td>
                  <div class="cell-actions">
                    <button class="btn btn-sm ${isAct ? 'btn-ok-soft' : 'btn-primary'}" data-act="connect-rule" data-id="${escapeHtml(r.id)}">
                      ${isAct ? `✓ ${escapeHtml(ws.t('active'))}` : escapeHtml(ws.t('connect'))}
                    </button>
                    <button class="btn btn-sm btn-danger-soft" data-act="del-rule" data-id="${escapeHtml(r.id)}">${escapeHtml(ws.t('delete'))}</button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;

  wrap.querySelectorAll('[data-act="connect-rule"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rule = rules.find((r) => r.id === btn.dataset.id);
      if (!rule) return;
      if (ws.local.activeProxy?.id === `${idPrefix}:${rule.id}`) {
        if (!(await disconnectActiveProxy())) return;
      } else {
        const res = await sendBg({ type: connectType, rule });
        handleConnectFeedback(res);
      }
      await loadState();
    });
  });

  wrap.querySelectorAll('[data-act="del-rule"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = rules.filter((r) => r.id !== btn.dataset.id);
      await chrome.storage.local.set({ [storageKey]: next });
      await loadState();
    });
  });
}

function renderSavedRulesTable() {
  renderSavedRulesFor({
    containerId: 'savedRulesTable',
    rules: ws.local.dynamicRules || [],
    idPrefix: 'dyn',
    storageKey: 'dynamicRules',
    connectType: 'CONNECT_DYNAMIC_RULE',
    maxMinutes: 120,
  });
}

function renderSavedMobileRulesTable() {
  renderSavedRulesFor({
    containerId: 'savedMobileRulesTable',
    rules: ws.local.mobileRules || [],
    idPrefix: 'mob',
    storageKey: 'mobileRules',
    connectType: 'CONNECT_MOBILE_RULE',
    maxMinutes: 1440,
  });
}

function renderSavedBandwidthRulesTable() {
  renderSavedRulesFor({
    containerId: 'savedBwRulesTable',
    rules: ws.local.bandwidthRules || [],
    idPrefix: 'bw',
    storageKey: 'bandwidthRules',
    connectType: 'CONNECT_BANDWIDTH_RULE',
    maxMinutes: 120,
  });
}

function renderSubaccountsFor({ containerId, subs, connectType, suffixLabel }) {
  const wrap = document.getElementById(containerId);
  if (!subs.length) {
    wrap.innerHTML = `<p class="section-desc">—</p>`;
    return;
  }
  wrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>${escapeHtml(ws.t('subaccount'))}</th>
          <th>${escapeHtml(ws.t('used'))}</th>
          <th>${escapeHtml(ws.t('remaining'))}</th>
          <th>${escapeHtml(ws.t('status'))}</th>
          <th style="text-align:right">${escapeHtml(ws.t('action'))}</th>
        </tr>
      </thead>
      <tbody>
        ${subs
          .map(
            (s) => `
          <tr>
            <td class="mono"><strong>${escapeHtml(s.name)}</strong></td>
            <td>${Number(s.used_gb).toFixed(2)} GB</td>
            <td>${Number(s.remaining_gb).toFixed(2)} GB</td>
            <td><span class="pill ${s.status === 'active' && s.enabled ? 'pill-ok' : 'pill-muted'}">${escapeHtml(s.status)}</span></td>
            <td>
              <div class="cell-actions">
                <button class="btn btn-sm btn-primary" data-sub-connect="${escapeHtml(s.id)}" ${s.status !== 'active' || !s.enabled ? 'disabled' : ''}>
                  ${escapeHtml(ws.t('connect'))}
                </button>
              </div>
            </td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;

  wrap.querySelectorAll('[data-sub-connect]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sub = subs.find((s) => s.id === btn.dataset.subConnect);
      if (!sub) return;
      const res = await sendBg({
        type: connectType,
        rule: {
          id: `${sub.id}-quick`,
          subaccountId: sub.id,
          name: `${sub.name} · ${suffixLabel}`,
          rotationType: 'ROTATING',
          protocol: 'http',
        },
      });
      handleConnectFeedback(res);
      await loadState();
    });
  });
}

function renderSubaccountsTable() {
  renderSubaccountsFor({
    containerId: 'subaccountsTable',
    subs: ws.account.dynamic?.subaccounts || [],
    connectType: 'CONNECT_DYNAMIC_RULE',
    suffixLabel: 'Auto',
  });
}

function renderMobileSubaccountsTable() {
  renderSubaccountsFor({
    containerId: 'mobileSubaccountsTable',
    subs: ws.account.mobile?.subaccounts || [],
    connectType: 'CONNECT_MOBILE_RULE',
    suffixLabel: 'Mobile',
  });
}

function renderBandwidthAccountsTable() {
  const wrap = document.getElementById('bandwidthAccountsTable');
  const items = ws.account.bandwidth?.items || [];
  if (!items.length) {
    wrap.innerHTML = `<p class="section-desc">—</p>`;
    return;
  }
  const activeId = ws.local.activeProxy?.id;
  wrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>${escapeHtml(ws.t('gatewayRegion'))}</th>
          <th>${escapeHtml(ws.t('bandwidthSpeed'))}</th>
          <th>${escapeHtml(ws.t('host'))}</th>
          <th>${escapeHtml(ws.t('expires'))}</th>
          <th>${escapeHtml(ws.t('status'))}</th>
          <th style="text-align:right">${escapeHtml(ws.t('action'))}</th>
        </tr>
      </thead>
      <tbody>
        ${items
          .map((a) => {
            const active = isActiveBandwidthAccount(a);
            const isAct = activeId?.startsWith(`bw:${a.id}`);
            const regName = bandwidthRegionLabel(a);
            const exp = a.expire_time ? new Date(a.expire_time).toLocaleDateString() : '—';
            return `
              <tr>
                <td>
                  <strong>${escapeHtml(a.note || regName)}</strong>
                  ${a.note ? `<div class="section-desc">${escapeHtml(regName)}</div>` : ''}
                </td>
                <td><span class="pill pill-brand">${Number(a.bandwidth_mbps)} Mbps</span></td>
                <td class="mono">${escapeHtml(a.host)}:${escapeHtml(a.http_port)}</td>
                <td>${escapeHtml(exp)}</td>
                <td><span class="pill ${active ? 'pill-ok' : 'pill-muted'}">${escapeHtml(a.status)}</span></td>
                <td>
                  <div class="cell-actions">
                    <button class="btn btn-sm ${isAct ? 'btn-ok-soft' : 'btn-primary'}" data-bw-connect="${escapeHtml(a.id)}" ${!active ? 'disabled' : ''}>
                      ${isAct ? `✓ ${escapeHtml(ws.t('active'))}` : escapeHtml(ws.t('connect'))}
                    </button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;

  wrap.querySelectorAll('[data-bw-connect]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const acc = items.find((a) => a.id === btn.dataset.bwConnect);
      if (!acc || !isActiveBandwidthAccount(acc)) return;
      if (ws.local.activeProxy?.id?.startsWith(`bw:${acc.id}`)) {
        if (!(await disconnectActiveProxy())) return;
      } else {
        const regName = bandwidthRegionLabel(acc);
        const res = await sendBg({
          type: 'CONNECT_BANDWIDTH_RULE',
          rule: {
            id: `${acc.id}-quick`,
            accountId: acc.id,
            name: acc.note ? `${acc.note} (${acc.bandwidth_mbps} Mbps)` : `${regName} · ${acc.bandwidth_mbps} Mbps`,
            rotationType: 'ROTATING',
            protocol: 'http',
          },
        });
        handleConnectFeedback(res);
      }
      await loadState();
    });
  });
}

function renderStaticTable() {
  const wrap = document.getElementById('staticTable');
  const list = ws.account.staticResources || [];
  if (!list.length) {
    wrap.innerHTML = `<p class="section-desc">—</p>`;
    return;
  }
  const activeId = ws.local.activeProxy?.id;
  wrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>${escapeHtml(ws.t('host'))}</th>
          <th>${escapeHtml(ws.t('country'))}</th>
          <th>Tier</th>
          <th>${escapeHtml(ws.t('expires'))}</th>
          <th style="text-align:right">${escapeHtml(ws.t('action'))}</th>
        </tr>
      </thead>
      <tbody>
        ${list
          .map((r) => {
            const isAct = activeId === `static:${r.id}`;
            const cc = String(r.region_code || '').slice(0, 2).toUpperCase();
            const tier =
              r.static_type === 'ISP_CARRIER_NATIVE'
                ? 'Carrier Native'
                : r.static_type === 'ISP_NATIVE'
                  ? 'Native ISP'
                  : 'Standard ISP';
            const exp = r.expire_time ? new Date(r.expire_time).toLocaleDateString() : '—';
            return `
              <tr>
                <td class="mono"><strong>${escapeHtml(r.host)}:${escapeHtml(r.port)}</strong></td>
                <td>${ccBadgeHtml(cc)}${escapeHtml(r.region_code)}</td>
                <td><span class="pill pill-brand">${escapeHtml(tier)}</span></td>
                <td>${escapeHtml(exp)}</td>
                <td>
                  <div class="cell-actions">
                    <button class="btn btn-sm ${isAct ? 'btn-ok-soft' : 'btn-primary'}" data-static-id="${escapeHtml(r.id)}">
                      ${isAct ? `✓ ${escapeHtml(ws.t('active'))}` : escapeHtml(ws.t('connect'))}
                    </button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;

  wrap.querySelectorAll('[data-static-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const resource = list.find((r) => r.id === btn.dataset.staticId);
      if (!resource) return;
      if (ws.local.activeProxy?.id === `static:${resource.id}`) {
        if (!(await disconnectActiveProxy())) return;
      } else {
        const res = await sendBg({ type: 'CONNECT_STATIC_PLATFORM', resource });
        handleConnectFeedback(res);
      }
      await loadState();
    });
  });
}

function renderLocalTable() {
  const wrap = document.getElementById('localTable');
  const items = ws.local.localProxies || [];
  if (!items.length) {
    wrap.innerHTML = `<p class="section-desc">${escapeHtml(ws.t('noLocalDesc'))}</p>`;
    return;
  }
  const activeId = ws.local.activeProxy?.id;
  wrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>${escapeHtml(ws.t('remark'))}</th>
          <th>${escapeHtml(ws.t('protocol'))}</th>
          <th>${escapeHtml(ws.t('host'))}</th>
          <th>${escapeHtml(ws.t('username'))}</th>
          <th style="text-align:right">${escapeHtml(ws.t('action'))}</th>
        </tr>
      </thead>
      <tbody>
        ${items
          .map((p) => {
            const isAct = activeId === p.id;
            return `
              <tr>
                <td><strong>${escapeHtml(p.remark || `${p.host}:${p.port}`)}</strong></td>
                <td><span class="pill pill-muted">${escapeHtml(p.protocol.toUpperCase())}</span></td>
                <td class="mono">${escapeHtml(p.host)}:${escapeHtml(p.port)}</td>
                <td class="mono">${escapeHtml(p.username || '—')}</td>
                <td>
                  <div class="cell-actions">
                    <button class="btn btn-sm ${isAct ? 'btn-ok-soft' : 'btn-primary'}" data-local-connect="${escapeHtml(p.id)}">
                      ${isAct ? `✓ ${escapeHtml(ws.t('active'))}` : escapeHtml(ws.t('connect'))}
                    </button>
                    <button class="btn btn-sm" data-local-edit="${escapeHtml(p.id)}">${escapeHtml(ws.t('edit'))}</button>
                    <button class="btn btn-sm btn-danger-soft" data-local-del="${escapeHtml(p.id)}">${escapeHtml(ws.t('delete'))}</button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;

  wrap.querySelectorAll('[data-local-connect]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.localConnect;
      if (ws.local.activeProxy?.id === id) {
        if (!(await disconnectActiveProxy())) return;
      } else {
        const res = await sendBg({ type: 'CONNECT_LOCAL', id });
        handleConnectFeedback(res);
      }
      await loadState();
    });
  });

  wrap.querySelectorAll('[data-local-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = ws.local.localProxies.find((x) => x.id === btn.dataset.localEdit);
      if (!p) return;
      document.getElementById('editProxyId').value = p.id;
      document.getElementById('fRemark').value = p.remark || '';
      document.getElementById('fProtocol').value = p.protocol || 'http';
      document.getElementById('fHost').value = p.host || '';
      document.getElementById('fPort').value = String(p.port || '');
      document.getElementById('fUsername').value = p.username || '';
      document.getElementById('fPassword').value = p.password || '';
      updateSocks5Tip();
      switchSection('add');
    });
  });

  wrap.querySelectorAll('[data-local-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.localDel;
      if (ws.local.activeProxy?.id === id) {
        if (!(await disconnectActiveProxy())) return;
      }
      const next = ws.local.localProxies.filter((x) => x.id !== id);
      const nextRecent = ws.local.recent.filter((x) => x.id !== id);
      await chrome.storage.local.set({ localProxies: next, recent: nextRecent });
      await loadState();
    });
  });
}

function handleConnectFeedback(res) {
  if (!res?.ok) {
    if (res?.code === 'OPEN_DASHBOARD_REQUIRED') {
      showAlert(ws.t('openTabNeeded'), ws.t('openTabBtn'), () => {
        chrome.tabs.create({ url: `${IPCRAZY_URL}/dashboard` });
      });
    } else {
      showAlert(res?.error || 'Connection failed');
    }
  } else {
    showAlert('');
  }
}

function updateSocks5Tip() {
  const proto = document.getElementById('fProtocol').value;
  const hasAuth =
    document.getElementById('fUsername').value.trim().length > 0 ||
    document.getElementById('fPassword').value.trim().length > 0;
  document.getElementById('socks5Tip').classList.toggle('hidden', !(proto === 'socks5' && hasAuth));
}

function resetProxyForm() {
  document.getElementById('editProxyId').value = '';
  document.getElementById('smartParseInput').value = '';
  document.getElementById('smartParseStatus').textContent = '';
  document.getElementById('smartParseStatus').className = 'parse-status';
  document.getElementById('proxyForm').reset();
  updateSocks5Tip();
}

function renderBulkPreview() {
  const raw = document.getElementById('bulkTextInput').value;
  const result = parseBulkProxies(raw, ws.local.localProxies);
  ws.bulkParsed = result;

  const statsEl = document.getElementById('bulkStats');
  const previewEl = document.getElementById('bulkPreviewWrap');
  const importBtn = document.getElementById('bulkImportBtn');

  importBtn.disabled = result.items.length === 0;
  if (!raw.trim()) {
    statsEl.innerHTML = '';
    previewEl.innerHTML = '';
    return;
  }

  statsEl.innerHTML = `
    <span class="pill pill-ok">${escapeHtml(ws.t('previewReady'))}: ${result.items.length}</span>
    <span class="pill pill-muted">${escapeHtml(ws.t('duplicatesSkipped'))}: ${result.duplicates}</span>
    <span class="pill ${result.invalid.length ? 'pill-brand' : 'pill-muted'}">${escapeHtml(ws.t('invalidLines'))}: ${result.invalid.length}</span>
  `;

  if (!result.items.length) {
    previewEl.innerHTML = '';
    return;
  }

  previewEl.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>${escapeHtml(ws.t('protocol'))}</th>
          <th>${escapeHtml(ws.t('host'))}</th>
          <th>${escapeHtml(ws.t('port'))}</th>
          <th>${escapeHtml(ws.t('username'))}</th>
          <th>${escapeHtml(ws.t('remark'))}</th>
        </tr>
      </thead>
      <tbody>
        ${result.items
          .slice(0, 50)
          .map(
            (p) => `
          <tr>
            <td><span class="pill pill-muted">${escapeHtml(p.protocol.toUpperCase())}</span></td>
            <td class="mono">${escapeHtml(p.host)}</td>
            <td class="mono">${p.port}</td>
            <td class="mono">${escapeHtml(p.username || '—')}</td>
            <td>${escapeHtml(p.remark || '—')}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
}

function resetDependentRegionSelects(product, { clearProvince = false, clearCity = false } = {}) {
  const bucket = ws.regions[product];
  const ids = REGION_DOM[product];
  if (clearProvince) {
    bucket.provinces = [];
    const provSel = document.getElementById(ids.province);
    provSel.innerHTML = `<option value="">${escapeHtml(ws.t('anyOption'))}</option>`;
    provSel.value = '';
    provSel.disabled = true;
  }
  if (clearCity) {
    bucket.cities = [];
    const citySel = document.getElementById(ids.city);
    citySel.innerHTML = `<option value="">${escapeHtml(ws.t('anyOption'))}</option>`;
    citySel.value = '';
    citySel.disabled = true;
  }
}

async function loadCountries(product = 'dynamic', force = false) {
  const bucket = ws.regions[product];
  const ids = REGION_DOM[product];
  const loc = apiRegionLocale();
  if (!force && bucket.countries.length > 0 && bucket.loadedLocale === loc) return;
  const seq = ++bucket.countrySeq;
  bucket.provinceSeq += 1;
  bucket.citySeq += 1;
  resetDependentRegionSelects(product, { clearProvince: true, clearCity: true });
  const res = await sendBg({ type: 'GET_REGIONS', product, query: { level: 'COUNTRY', locale: loc } });
  if (seq !== bucket.countrySeq) return;
  bucket.countries = res.ok && Array.isArray(res.data) ? res.data : [];
  bucket.loadedLocale = loc;
  const sel = document.getElementById(ids.country);
  const prev = sel.value;
  sel.innerHTML =
    `<option value="">${escapeHtml(ws.t('anyCountry'))}</option>` +
    bucket.countries
      .map((c) => `<option value="${escapeHtml(c.region_code)}">${escapeHtml(c.name)} (${escapeHtml(c.region_code)})</option>`)
      .join('');
  if (prev && bucket.countries.some((c) => c.region_code === prev)) sel.value = prev;
  resetDependentRegionSelects(product, { clearProvince: true, clearCity: true });
}

async function loadProvinces(product, countryCode) {
  const bucket = ws.regions[product];
  const ids = REGION_DOM[product];
  const seq = ++bucket.provinceSeq;
  bucket.citySeq += 1;
  resetDependentRegionSelects(product, { clearProvince: true, clearCity: true });

  if (!countryCode) return;
  const cObj = bucket.countries.find((c) => c.region_code === countryCode);
  if (!cObj?.has_children) return;
  const res = await sendBg({
    type: 'GET_REGIONS',
    product,
    query: { level: 'PROVINCE', countryCode, locale: apiRegionLocale() },
  });
  if (seq !== bucket.provinceSeq) return;
  bucket.provinces = res.ok && Array.isArray(res.data) ? res.data : [];
  const provSel = document.getElementById(ids.province);
  provSel.disabled = bucket.provinces.length === 0;
  provSel.innerHTML =
    `<option value="">${escapeHtml(ws.t('anyOption'))}</option>` +
    bucket.provinces.map((p) => `<option value="${escapeHtml(p.region_code)}">${escapeHtml(p.name)}</option>`).join('');
}

async function loadCities(product, countryCode, provinceCode) {
  const bucket = ws.regions[product];
  const ids = REGION_DOM[product];
  const seq = ++bucket.citySeq;
  resetDependentRegionSelects(product, { clearCity: true });

  if (!countryCode || !provinceCode) return;
  const pObj = bucket.provinces.find((p) => p.region_code === provinceCode);
  if (!pObj?.has_children) return;
  const res = await sendBg({
    type: 'GET_REGIONS',
    product,
    query: { level: 'CITY', countryCode, provinceCode, locale: apiRegionLocale() },
  });
  if (seq !== bucket.citySeq) return;
  bucket.cities = res.ok && Array.isArray(res.data) ? res.data : [];
  const citySel = document.getElementById(ids.city);
  citySel.disabled = bucket.cities.length === 0;
  citySel.innerHTML =
    `<option value="">${escapeHtml(ws.t('anyOption'))}</option>` +
    bucket.cities.map((c) => `<option value="${escapeHtml(c.region_code)}">${escapeHtml(c.name)}</option>`).join('');
}

function readRuleFromForm(product = 'dynamic') {
  const bucket = ws.regions[product];
  const isMobile = product === 'mobile';
  const isBandwidth = product === 'bandwidth';
  const prefix = isMobile ? 'mobileRule' : isBandwidth ? 'bwRule' : 'rule';
  const targetId = document.getElementById(isBandwidth ? 'bwRuleAccount' : `${prefix}Subaccount`).value;
  const countryCode = document.getElementById(`${prefix}Country`).value;
  const provinceCode = document.getElementById(`${prefix}Province`).value;
  const cityCode = document.getElementById(`${prefix}City`).value;
  const rotationType = document.getElementById(`${prefix}Rotation`).value;
  const maxMinutes = isMobile ? 1440 : 120;
  const durationMinutes = Math.min(maxMinutes, Math.max(1, Math.round(Number(document.getElementById(`${prefix}Duration`).value) || 10)));
  const countryName = bucket.countries.find((c) => c.region_code === countryCode)?.name || '';
  const provinceName = bucket.provinces.find((p) => p.region_code === provinceCode)?.name || '';
  const cityName = bucket.cities.find((c) => c.region_code === cityCode)?.name || '';
  const rawName = document.getElementById(`${prefix}Name`).value.trim();
  const modeTxt = formatStickyMode(rotationType, durationMinutes, maxMinutes);
  const name = rawName || `${countryName || countryCode || 'Global'} · ${modeTxt}`;

  return {
    id: crypto.randomUUID(),
    name,
    ...(isBandwidth ? { accountId: targetId } : { subaccountId: targetId }),
    countryCode,
    countryName,
    provinceCode,
    provinceName,
    cityCode,
    cityName,
    rotationType,
    durationMinutes,
    protocol: 'http',
  };
}

async function loadState() {
  const res = await sendBg({ type: 'GET_STATE' });
  if (res.ok && res.data) {
    ws.local = res.data;
    ws.locale = resolveLocale(ws.local.settings?.locale);
    ws.t = createTranslator(ws.locale);
  }
  applyI18n();
  renderLangSelect();
  renderTopStatus();
  renderPlatformSection();
  renderLocalTable();
  document.getElementById('bypassTextarea').value = (ws.local.settings?.bypassList || []).join('\n');
}

async function syncAccount() {
  const btn = document.getElementById('wsSyncBtn');
  btn.disabled = true;
  const res = await sendBg({ type: 'SYNC_ACCOUNT' });
  btn.disabled = false;
  if (res.ok && res.data) {
    ws.account = res.data;
    if (ws.account.signedIn) {
      const targetTab = ['dynamic', 'mobile', 'bandwidth'].includes(ws.platformTab) ? ws.platformTab : 'dynamic';
      loadCountries(targetTab);
    }
  }
  renderTopStatus();
  renderPlatformSection();
}

function bindEvents() {
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.addEventListener('click', () => switchSection(b.dataset.section));
  });

  document.querySelectorAll('#platformTabs .seg-btn').forEach((b) => {
    b.addEventListener('click', () => {
      ws.platformTab = b.dataset.ptab;
      document.querySelectorAll('#platformTabs .seg-btn').forEach((x) => x.classList.toggle('is-active', x === b));
      for (const tab of ['dynamic', 'mobile', 'bandwidth', 'static']) {
        document.getElementById(`ptab-${tab}`).classList.toggle('hidden', ws.platformTab !== tab);
      }
      if (ws.account.signedIn && ['dynamic', 'mobile', 'bandwidth'].includes(ws.platformTab)) {
        loadCountries(ws.platformTab);
      }
    });
  });

  document.getElementById('wsSyncBtn').addEventListener('click', syncAccount);
  document.getElementById('retrySyncBtn').addEventListener('click', syncAccount);
  document.getElementById('goAddBtn').addEventListener('click', () => {
    resetProxyForm();
    switchSection('add');
  });
  document.getElementById('goBulkBtn').addEventListener('click', () => switchSection('bulk'));

  document.getElementById('topDisconnectBtn').addEventListener('click', async () => {
    if (!(await disconnectActiveProxy())) return;
    await loadState();
  });

  document.getElementById('topCheckIpBtn').addEventListener('click', async () => {
    const btn = document.getElementById('topCheckIpBtn');
    btn.disabled = true;
    btn.textContent = ws.t('checkingIp');
    const res = await sendBg({ type: 'CHECK_EXIT_IP' });
    btn.disabled = false;
    btn.textContent = ws.t('checkIp');
    if (!res.ok) showAlert(res.error || 'IP check failed');
    await loadState();
  });

  document.getElementById('wsLangSelect').addEventListener('change', async (e) => {
    const nextLocale = e.target.value;
    ws.locale = nextLocale;
    ws.t = createTranslator(nextLocale);
    const nextSettings = { ...ws.local.settings, locale: nextLocale };
    ws.local.settings = nextSettings;
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ settings: nextSettings });
    }
    applyI18n();
    renderTopStatus();
    renderPlatformSection();
    renderLocalTable();
    renderBulkPreview();
    if (ws.account.signedIn && ['dynamic', 'mobile', 'bandwidth'].includes(ws.platformTab)) {
      loadCountries(ws.platformTab, true);
    }
  });

  // Dynamic Residential, Mobile 4G/5G & Unlimited Bandwidth rule controls
  const ruleBindings = [
    {
      product: 'dynamic',
      prefix: 'rule',
      formId: 'dynamicRuleForm',
      connectBtnId: 'connectRuleNowBtn',
      storageKey: 'dynamicRules',
      connectType: 'CONNECT_DYNAMIC_RULE',
      idField: 'subaccountId',
    },
    {
      product: 'mobile',
      prefix: 'mobileRule',
      formId: 'mobileRuleForm',
      connectBtnId: 'connectMobileRuleNowBtn',
      storageKey: 'mobileRules',
      connectType: 'CONNECT_MOBILE_RULE',
      idField: 'subaccountId',
    },
    {
      product: 'bandwidth',
      prefix: 'bwRule',
      formId: 'bwRuleForm',
      connectBtnId: 'connectBwRuleNowBtn',
      storageKey: 'bandwidthRules',
      connectType: 'CONNECT_BANDWIDTH_RULE',
      idField: 'accountId',
    },
  ];

  for (const cfg of ruleBindings) {
    document.getElementById(`${cfg.prefix}Rotation`).addEventListener('change', (e) => {
      document.getElementById(`${cfg.prefix}DurationField`).classList.toggle('hidden', e.target.value !== 'STICKY');
    });
    document.getElementById(`${cfg.prefix}Country`).addEventListener('change', (e) => {
      loadProvinces(cfg.product, e.target.value);
    });
    document.getElementById(`${cfg.prefix}Province`).addEventListener('change', (e) => {
      loadCities(cfg.product, document.getElementById(`${cfg.prefix}Country`).value, e.target.value);
    });
    document.getElementById(cfg.formId).addEventListener('submit', async (e) => {
      e.preventDefault();
      const rule = readRuleFromForm(cfg.product);
      if (!rule[cfg.idField]) return;
      const next = [rule, ...(ws.local[cfg.storageKey] || [])];
      await chrome.storage.local.set({ [cfg.storageKey]: next });
      document.getElementById(`${cfg.prefix}Name`).value = '';
      await loadState();
    });
    document.getElementById(cfg.connectBtnId).addEventListener('click', async () => {
      const rule = readRuleFromForm(cfg.product);
      if (!rule[cfg.idField]) return;
      const res = await sendBg({ type: cfg.connectType, rule, forceRefresh: true });
      handleConnectFeedback(res);
      await loadState();
    });
  }

  // Smart parse & Add/Edit proxy form
  const runSmartParse = () => {
    const raw = document.getElementById('smartParseInput').value;
    const status = document.getElementById('smartParseStatus');
    const parsed = smartParseProxy(raw);
    if (!parsed) {
      status.textContent = ws.t('parseFail');
      status.className = 'parse-status is-err';
      return;
    }
    document.getElementById('fProtocol').value = parsed.protocol;
    document.getElementById('fHost').value = parsed.host;
    document.getElementById('fPort').value = String(parsed.port);
    document.getElementById('fUsername').value = parsed.username;
    document.getElementById('fPassword').value = parsed.password;
    if (parsed.remark) document.getElementById('fRemark').value = parsed.remark;
    status.textContent = `✓ ${ws.t('parsedOk')}`;
    status.className = 'parse-status is-ok';
    updateSocks5Tip();
  };

  document.getElementById('smartParseBtn').addEventListener('click', runSmartParse);
  document.getElementById('smartParseInput').addEventListener('paste', () => setTimeout(runSmartParse, 20));
  document.getElementById('fProtocol').addEventListener('change', updateSocks5Tip);
  document.getElementById('fUsername').addEventListener('input', updateSocks5Tip);
  document.getElementById('fPassword').addEventListener('input', updateSocks5Tip);

  document.getElementById('cancelProxyBtn').addEventListener('click', () => {
    resetProxyForm();
    switchSection('local');
  });

  document.getElementById('proxyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('editProxyId').value;
    const host = document.getElementById('fHost').value.trim();
    const port = parseStrictPort(document.getElementById('fPort').value);
    if (!isValidHost(host) || port === null) {
      showAlert(ws.t('parseFail'));
      return;
    }
    const entry = {
      id: editId || `local-${crypto.randomUUID()}`,
      remark: document.getElementById('fRemark').value.trim(),
      protocol: normalizeProtocol(document.getElementById('fProtocol').value),
      host,
      port,
      username: document.getElementById('fUsername').value.trim(),
      password: document.getElementById('fPassword').value.trim(),
      updatedAt: Date.now(),
    };
    const next = editId
      ? ws.local.localProxies.map((p) => (p.id === editId ? entry : p))
      : [entry, ...ws.local.localProxies];
    await chrome.storage.local.set({ localProxies: next });
    resetProxyForm();
    showAlert('');
    await loadState();
    switchSection('local');
  });

  // Bulk import
  document.getElementById('bulkTextInput').addEventListener('input', renderBulkPreview);
  document.getElementById('bulkFileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    document.getElementById('bulkTextInput').value = await file.text();
    renderBulkPreview();
  });

  document.getElementById('bulkImportBtn').addEventListener('click', async () => {
    if (!ws.bulkParsed.items.length) return;
    const additions = ws.bulkParsed.items.map((p) => ({
      ...p,
      id: `local-${crypto.randomUUID()}`,
      updatedAt: Date.now(),
    }));
    const next = [...additions, ...ws.local.localProxies];
    await chrome.storage.local.set({ localProxies: next });
    document.getElementById('bulkTextInput').value = '';
    renderBulkPreview();
    await loadState();
    switchSection('local');
  });

  // Settings
  document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
    const bypassList = parseBypassInput(document.getElementById('bypassTextarea').value);
    await sendBg({ type: 'UPDATE_BYPASS', bypassList });
    const note = document.getElementById('settingsSavedNote');
    note.classList.remove('hidden');
    setTimeout(() => note.classList.add('hidden'), 2000);
    await loadState();
  });

  document.getElementById('exportLocalBtn').addEventListener('click', () => {
    const lines = ws.local.localProxies.map((p) => {
      const auth = p.username ? `${encodeURIComponent(p.username)}:${encodeURIComponent(p.password || '')}@` : '';
      const tag = p.remark ? `#${encodeURIComponent(p.remark)}` : '';
      return `${p.protocol}://${auth}${p.host}:${p.port}${tag}`;
    });
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ipcrazy-local-proxies.txt';
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('clearLocalBtn').addEventListener('click', async () => {
    if (ws.local.activeProxy?.source === 'local') {
      if (!(await disconnectActiveProxy())) return;
    }
    await chrome.storage.local.set({
      localProxies: [],
      recent: ws.local.recent.filter((r) => r.source !== 'local'),
    });
    await loadState();
  });
}

async function init() {
  bindEvents();
  document.getElementById('ruleDurationField').classList.add('hidden');
  document.getElementById('mobileRuleDurationField').classList.add('hidden');
  document.getElementById('bwRuleDurationField').classList.add('hidden');
  const hash = location.hash.replace(/^#/, '');
  if (['platform', 'local', 'add', 'bulk', 'settings'].includes(hash)) {
    switchSection(hash);
  }
  await loadState();
  await syncAccount();
}

init();
