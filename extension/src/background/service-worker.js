/**
 * IPCrazy Proxy — Manifest V3 Background Service Worker
 *
 * Responsibilities:
 * 1. Apply and clear Chrome `chrome.proxy.settings` cleanly.
 * 2. Answer HTTP/HTTPS proxy 407 authentication challenges automatically via
 *    `chrome.webRequest.onAuthRequired` with anti-loop retry protection.
 * 3. Maintain toolbar badge state (OFF / ON / country code / auth warning).
 * 4. Sync signed-in IPCrazy account resources & run live exit IP checks.
 */

import {
  ApiError,
  checkLiveExitIp,
  fetchBandwidthAccounts,
  fetchBandwidthCredentials,
  fetchBandwidthExitRegions,
  fetchDynamicCredentials,
  fetchDynamicOverview,
  fetchDynamicRegions,
  fetchMe,
  fetchMobileCredentials,
  fetchMobileOverview,
  fetchMobileRegions,
  fetchStaticCredentials,
  fetchStaticResources,
} from '../lib/api.js';
import { normalizeProtocol } from '../lib/parser.js';
import {
  buildAuthSlotKey,
  buildChromeProxyConfig,
  challengerMatchesProxy,
  createTransitionController,
  INVALID_PROXY_ENDPOINT_CODE,
  parseStrictPort,
  reconcileRestoredSlotState,
  selectEffectiveProxyHost,
} from '../lib/proxy-config.js';
import {
  getActiveCredentials,
  getFqdnSlotState,
  getLocalState,
  getSessionCredentials,
  isManagedProxyEndpoint,
  pushRecent,
  recordManagedProxyEndpoint,
  setActiveCredentials,
  setFqdnSlotState,
  setLocalFields,
  setSessionCredentials,
} from '../lib/storage.js';

// In-memory retry counter per requestId to prevent infinite 407 auth loops
const authAttempts = new Map();

// Serialize all proxy lifecycle mutations and drop superseded async connects
const transitions = createTransitionController();

// Monotonic epoch incremented on every connect/disconnect/restore to cancel stale onAuthRequired continuations
let authEpoch = 0;

async function hashCredentials(creds) {
  if (!creds || (!creds.username && !creds.password)) return '';
  const payload = `${creds.username || ''}\0${creds.password || ''}`;
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function pruneAuthAttempts() {
  const cutoff = Date.now() - 60_000;
  for (const [reqId, entry] of authAttempts.entries()) {
    if (entry.ts < cutoff) authAttempts.delete(reqId);
  }
}

async function updateBadge(activeProxy, warning = false) {
  try {
    if (!activeProxy) {
      await chrome.action.setBadgeText({ text: '' });
      await chrome.action.setTitle({ title: 'IPCrazy Proxy — Direct (Disconnected)' });
      return;
    }
    const label = warning
      ? '!'
      : activeProxy.countryCode && activeProxy.countryCode.length === 2
        ? activeProxy.countryCode.toUpperCase()
        : 'ON';
    await chrome.action.setBadgeText({ text: label });
    await chrome.action.setBadgeBackgroundColor({
      color: warning ? '#d97706' : '#059669',
    });
    if (chrome.action.setBadgeTextColor) {
      await chrome.action.setBadgeTextColor({ color: '#ffffff' });
    }
    await chrome.action.setTitle({
      title: `IPCrazy Proxy — ${activeProxy.name} (${activeProxy.host}:${activeProxy.port})`,
    });
  } catch {
    // Ignore badge API errors on older/restricted browsers
  }
}

async function commitProxyTransaction({
  resolvedProxy,
  lastExitCheck,
  config,
  boundCreds,
  slotKey,
  prevSlotState,
  nextSlotState,
  prevActiveProxy,
  prevLastExitCheck,
  prevActiveCreds,
}) {
  authEpoch += 1;
  authAttempts.clear();
  let slotWritten = false;
  let localWritten = false;
  let credsWritten = false;
  try {
    // Commit slot ledger BEFORE applying Chrome proxy settings so a failing
    // session storage backend fails closed before Chrome routes any traffic.
    if (slotKey && nextSlotState) {
      await setFqdnSlotState(slotKey, nextSlotState);
      slotWritten = true;
    }
    await setLocalFields({ activeProxy: resolvedProxy, lastExitCheck });
    localWritten = true;
    await setActiveCredentials(boundCreds);
    credsWritten = true;
    await chrome.proxy.settings.set({ value: config, scope: 'regular' });
  } catch (err) {
    authEpoch += 1;
    authAttempts.clear();
    if (slotWritten && slotKey) {
      await setFqdnSlotState(slotKey, prevSlotState).catch(() => {});
    }
    if (localWritten) {
      await setLocalFields({
        activeProxy: prevActiveProxy,
        lastExitCheck: prevLastExitCheck,
      }).catch(() => {});
    }
    if (credsWritten) {
      await setActiveCredentials(prevActiveCreds).catch(() => {});
    }
    throw err;
  }
}

async function clearProxyTransaction({ prevActiveProxy, prevLastExitCheck, prevActiveCreds }) {
  authEpoch += 1;
  authAttempts.clear();
  let localWritten = false;
  let credsCleared = false;
  try {
    // Clear activeProxy before clearing Chrome proxy settings so getActiveCredentials()
    // cannot fall back to localProxies during lingering in-flight 407 challenges.
    await setLocalFields({ activeProxy: null, lastExitCheck: null });
    localWritten = true;
    // Best-effort session credential cleanup: a failing chrome.storage.session
    // must NEVER prevent the user from disconnecting chrome.proxy.settings.
    try {
      await setActiveCredentials(null);
      credsCleared = true;
    } catch {
      // activeProxy is already null, so onAuthRequired refuses credentials regardless
    }
    await chrome.proxy.settings.clear({ scope: 'regular' });
  } catch (err) {
    authEpoch += 1;
    authAttempts.clear();
    if (localWritten) {
      await setLocalFields({
        activeProxy: prevActiveProxy,
        lastExitCheck: prevLastExitCheck,
      }).catch(() => {});
    }
    if (credsCleared) {
      await setActiveCredentials(prevActiveCreds).catch(() => {});
    }
    throw err;
  }
}

async function applyProxyConnection(activeProxy, creds, expectedGen) {
  return transitions.enqueue(async () => {
    if (expectedGen !== undefined && !transitions.isCurrent(expectedGen)) {
      return { superseded: true };
    }
    const state = await getLocalState();
    const prevActiveProxy = state.activeProxy;
    const prevLastExitCheck = state.lastExitCheck;
    const prevActiveCreds = await getActiveCredentials();

    const hasCreds = Boolean(creds && (creds.username || creds.password));
    const credHash = hasCreds ? await hashCredentials(creds) : '';

    // Isolate Chromium's HttpAuthCache across different accounts sharing the same
    // HTTP DNS hostname via RFC 1034 trailing-dot FQDN aliasing (`host` vs `host.`),
    // failing closed if all isolated slots are already occupied by other accounts.
    const slotKey = buildAuthSlotKey(activeProxy);
    const prevSlotState = slotKey ? await getFqdnSlotState(slotKey) : null;
    const selection = selectEffectiveProxyHost(activeProxy, credHash, prevSlotState);
    if (!selection.ok) {
      throw new ApiError(409, selection.code, selection.error);
    }

    const { effectiveHost, nextSlotState } = selection;
    const resolvedProxy = {
      ...activeProxy,
      effectiveHost,
    };
    const config = buildChromeProxyConfig(resolvedProxy, state.settings.bypassList, effectiveHost);
    const boundCreds = hasCreds
      ? {
          host: resolvedProxy.host,
          effectiveHost,
          port: Number(resolvedProxy.port),
          protocol: resolvedProxy.protocol,
          username: creds.username || '',
          password: creds.password || '',
        }
      : null;

    await commitProxyTransaction({
      resolvedProxy,
      lastExitCheck: null,
      config,
      boundCreds,
      slotKey,
      prevSlotState,
      nextSlotState,
      prevActiveProxy,
      prevLastExitCheck,
      prevActiveCreds,
    });

    await recordManagedProxyEndpoint(effectiveHost, resolvedProxy.port);
    await updateBadge(resolvedProxy, false);
    // Recent history is non-critical; never fail an already-committed proxy connection
    await pushRecent({
      id: resolvedProxy.id,
      source: resolvedProxy.source,
      name: resolvedProxy.name,
      subtitle: resolvedProxy.subtitle || `${resolvedProxy.host}:${resolvedProxy.port}`,
      protocol: resolvedProxy.protocol,
      host: resolvedProxy.host,
      port: resolvedProxy.port,
      countryCode: resolvedProxy.countryCode || '',
      meta: resolvedProxy.meta || null,
    }).catch(() => {});
    return { superseded: false, activeProxy: resolvedProxy };
  });
}

async function disconnectProxy(expectedGen) {
  return transitions.enqueue(async () => {
    if (expectedGen !== undefined && !transitions.isCurrent(expectedGen)) {
      return { superseded: true };
    }
    const state = await getLocalState();
    const prevActiveProxy = state.activeProxy;
    const prevLastExitCheck = state.lastExitCheck;
    const prevActiveCreds = await getActiveCredentials().catch(() => null);

    await clearProxyTransaction({
      prevActiveProxy,
      prevLastExitCheck,
      prevActiveCreds,
    });

    if (expectedGen !== undefined && !transitions.isCurrent(expectedGen)) {
      return { superseded: true };
    }

    await updateBadge(null);
    return { superseded: expectedGen !== undefined && !transitions.isCurrent(expectedGen) };
  });
}

async function restoreProxyOnBoot({ preserveSessionHistory = true } = {}) {
  return transitions.enqueue(async () => {
    if (transitions.hasUserIntent()) return;
    const state = await getLocalState();
    const { activeProxy, localProxies, settings, lastExitCheck } = state;
    if (!activeProxy) {
      await updateBadge(null);
      return;
    }
    const prevActiveCreds = await getActiveCredentials();

    if (activeProxy.source === 'local') {
      const profile = localProxies.find((p) => p.id === activeProxy.id);
      if (!profile) {
        // Saved local profile was deleted — fail open cleanly instead of re-applying stale config
        await clearProxyTransaction({
          prevActiveProxy: activeProxy,
          prevLastExitCheck: lastExitCheck,
          prevActiveCreds,
        });
        await updateBadge(null);
        return;
      }
      const hasCreds = Boolean(profile.username || profile.password);
      const credHash = hasCreds ? await hashCredentials(profile) : '';
      const slotKey = buildAuthSlotKey(profile);
      const prevSlotState = slotKey ? await getFqdnSlotState(slotKey) : null;
      const selection = reconcileRestoredSlotState(
        profile,
        credHash,
        activeProxy.effectiveHost,
        prevSlotState,
        { preserveSessionHistory }
      );
      if (!selection.ok) {
        await clearProxyTransaction({
          prevActiveProxy: activeProxy,
          prevLastExitCheck: lastExitCheck,
          prevActiveCreds,
        });
        await updateBadge(null);
        return;
      }
      const { effectiveHost, nextSlotState } = selection;
      const proto = normalizeProtocol(profile.protocol);
      const port = parseStrictPort(profile.port);
      if (port === null) {
        await clearProxyTransaction({
          prevActiveProxy: activeProxy,
          prevLastExitCheck: lastExitCheck,
          prevActiveCreds,
        });
        await updateBadge(null);
        return;
      }
      const restoredProxy = {
        ...activeProxy,
        name: profile.remark || `${profile.host}:${port}`,
        subtitle: `${proto.toUpperCase()} · ${profile.host}:${port}`,
        protocol: proto,
        host: profile.host,
        port,
        hasAuth: hasCreds,
        effectiveHost,
      };
      const config = buildChromeProxyConfig(restoredProxy, settings.bypassList, effectiveHost);
      const boundCreds = hasCreds
        ? {
            host: profile.host,
            effectiveHost,
            port,
            protocol: proto,
            username: profile.username || '',
            password: profile.password || '',
          }
        : null;
      await commitProxyTransaction({
        resolvedProxy: restoredProxy,
        lastExitCheck,
        config,
        boundCreds,
        slotKey,
        prevSlotState,
        nextSlotState,
        prevActiveProxy: activeProxy,
        prevLastExitCheck: lastExitCheck,
        prevActiveCreds,
      });
      await recordManagedProxyEndpoint(effectiveHost, profile.port);
      await updateBadge(restoredProxy, false);
      return;
    }

    // Platform session credentials do not persist across browser restarts — fail open cleanly
    if (activeProxy.hasAuth && !prevActiveCreds) {
      await clearProxyTransaction({
        prevActiveProxy: activeProxy,
        prevLastExitCheck: lastExitCheck,
        prevActiveCreds,
      });
      await updateBadge(null);
      return;
    }

    const hasCreds = Boolean(prevActiveCreds && (prevActiveCreds.username || prevActiveCreds.password));
    const credHash = hasCreds ? await hashCredentials(prevActiveCreds) : '';
    const slotKey = buildAuthSlotKey(activeProxy);
    const prevSlotState = slotKey ? await getFqdnSlotState(slotKey) : null;
    const selection = reconcileRestoredSlotState(
      activeProxy,
      credHash,
      activeProxy.effectiveHost,
      prevSlotState,
      { preserveSessionHistory }
    );
    if (!selection.ok) {
      await clearProxyTransaction({
        prevActiveProxy: activeProxy,
        prevLastExitCheck: lastExitCheck,
        prevActiveCreds,
      });
      await updateBadge(null);
      return;
    }
    const { effectiveHost, nextSlotState } = selection;
    const restoredProxy = { ...activeProxy, effectiveHost };
    const config = buildChromeProxyConfig(restoredProxy, settings.bypassList, effectiveHost);
    const boundCreds = hasCreds
      ? {
          host: restoredProxy.host,
          effectiveHost,
          port: Number(restoredProxy.port),
          protocol: restoredProxy.protocol,
          username: prevActiveCreds.username || '',
          password: prevActiveCreds.password || '',
        }
      : null;
    await commitProxyTransaction({
      resolvedProxy: restoredProxy,
      lastExitCheck,
      config,
      boundCreds,
      slotKey,
      prevSlotState,
      nextSlotState,
      prevActiveProxy: activeProxy,
      prevLastExitCheck: lastExitCheck,
      prevActiveCreds,
    });
    await recordManagedProxyEndpoint(effectiveHost, restoredProxy.port);
    await updateBadge(restoredProxy, false);
  });
}

// MV3 Automatic Proxy Authentication Handler
chrome.webRequest.onAuthRequired.addListener(
  (details, callback) => {
    if (!details.isProxy) {
      callback({});
      return;
    }
    pruneAuthAttempts();
    const prev = authAttempts.get(details.requestId) || { count: 0, ts: Date.now() };
    if (prev.count >= 2) {
      // Stop infinite auth prompt loops on invalid credentials
      getLocalState().then(({ activeProxy }) => updateBadge(activeProxy, true));
      callback({ cancel: true });
      return;
    }
    authAttempts.set(details.requestId, { count: prev.count + 1, ts: Date.now() });

    const observedEpoch = authEpoch;
    Promise.all([getLocalState(), getActiveCredentials()])
      .then(async ([{ activeProxy }, creds]) => {
        if (observedEpoch !== authEpoch) {
          // Active proxy transitioned while reading credentials — cancel stale 407 cleanly
          callback({ cancel: true });
          return;
        }
        if (
          activeProxy &&
          activeProxy.hasAuth !== false &&
          creds &&
          (creds.username || creds.password)
        ) {
          // Require challenger to match BOTH the current activeProxy and bound creds
          if (
            !challengerMatchesProxy(details.challenger, activeProxy) ||
            !challengerMatchesProxy(details.challenger, creds)
          ) {
            callback({ cancel: true });
            return;
          }
          callback({
            authCredentials: {
              username: creds.username || '',
              password: creds.password || '',
            },
          });
          return;
        }
        // Cancel lingering 407s from a proxy we recently disconnected from so
        // Chrome does not flash an interactive login prompt.
        const wasManaged = await isManagedProxyEndpoint(
          details.challenger?.host,
          details.challenger?.port
        );
        callback(wasManaged ? { cancel: true } : {});
      })
      // Fail closed on storage/auth-state read failures rather than delegating to Chrome
      .catch(() => callback({ cancel: true }));
  },
  { urls: ['<all_urls>'] },
  ['asyncBlocking']
);

chrome.runtime.onInstalled.addListener((details) => {
  const preserveSessionHistory = details?.reason !== 'install';
  restoreProxyOnBoot({ preserveSessionHistory }).catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  restoreProxyOnBoot({ preserveSessionHistory: false }).catch(() => {});
});

chrome.proxy.onProxyError.addListener((details) => {
  if (details?.fatal) {
    getLocalState().then(({ activeProxy }) => {
      if (activeProxy) updateBadge(activeProxy, true);
    });
  }
});

function formatStickyModeLabel(rotationType, durationMinutes, maxMinutes = 120) {
  if (rotationType !== 'STICKY') return 'Rotating';
  const mins = Math.min(maxMinutes, Math.max(1, Math.round(Number(durationMinutes) || 10)));
  if (mins >= 60 && mins % 60 === 0) return `Sticky ${mins / 60}h`;
  return `Sticky ${mins}m`;
}

function resolveCredentialPort(creds, proto) {
  const port = parseStrictPort(proto === 'socks5' ? creds?.socks5_port : creds?.http_port);
  if (port === null) {
    throw new ApiError(400, INVALID_PROXY_ENDPOINT_CODE, 'Proxy gateway returned an invalid port');
  }
  return port;
}

// Unified message router for Popup & Workspace UI
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  (async () => {
    try {
      switch (message.type) {
        case 'GET_STATE': {
          const local = await getLocalState();
          sendResponse({ ok: true, data: local });
          return;
        }

        case 'CONNECT_LOCAL': {
          const gen = transitions.nextIntent();
          const { localProxies } = await getLocalState();
          const profile = localProxies.find((p) => p.id === message.id);
          if (!profile) throw new Error('Local proxy profile not found');
          const port = parseStrictPort(profile.port);
          if (port === null) {
            throw new ApiError(400, INVALID_PROXY_ENDPOINT_CODE, 'Invalid proxy host or port.');
          }
          const activeProxy = {
            id: profile.id,
            source: 'local',
            name: profile.remark || `${profile.host}:${port}`,
            subtitle: `${profile.protocol.toUpperCase()} · ${profile.host}:${port}`,
            protocol: normalizeProtocol(profile.protocol),
            host: profile.host,
            port,
            countryCode: '',
            hasAuth: Boolean(profile.username || profile.password),
            connectedAt: Date.now(),
          };
          const res = await applyProxyConnection(
            activeProxy,
            {
              username: profile.username || '',
              password: profile.password || '',
            },
            gen
          );
          sendResponse({
            ok: true,
            data: res.superseded ? null : res.activeProxy,
            superseded: res.superseded,
          });
          return;
        }

        case 'CONNECT_STATIC_PLATFORM': {
          const gen = transitions.nextIntent();
          const resource = message.resource;
          if (!resource?.id) throw new Error('Missing static resource');
          const cacheKey = `static:${resource.id}`;
          let creds = await getSessionCredentials(cacheKey);
          if (!creds) {
            creds = await fetchStaticCredentials(resource.id);
            if (!creds) throw new Error('Unable to load credentials');
            if (!transitions.isCurrent(gen)) {
              sendResponse({ ok: true, data: null, superseded: true });
              return;
            }
            const committed = await setSessionCredentials(cacheKey, creds, () =>
              transitions.isCurrent(gen)
            );
            if (!committed || !transitions.isCurrent(gen)) {
              sendResponse({ ok: true, data: null, superseded: true });
              return;
            }
          }
          // Chrome proxy auth works reliably over HTTP/HTTPS; IPCrazy static ports speak HTTP & SOCKS5
          const proto = normalizeProtocol(
            message.protocol || (creds.protocol?.toLowerCase().includes('https') ? 'https' : 'http')
          );
          const cc = String(resource.region_code || '').slice(0, 2).toUpperCase();
          const typeLabel =
            resource.static_type === 'ISP_CARRIER_NATIVE'
              ? 'Carrier Native'
              : resource.static_type === 'ISP_NATIVE'
                ? 'Native ISP'
                : 'Static ISP';
          const port = parseStrictPort(creds.port);
          if (port === null) {
            throw new ApiError(400, INVALID_PROXY_ENDPOINT_CODE, 'Proxy gateway returned an invalid port');
          }
          const activeProxy = {
            id: `static:${resource.id}`,
            source: 'platform-static',
            name: `${creds.host}:${port}`,
            subtitle: `${typeLabel} · ${resource.region_code || cc}`,
            protocol: proto,
            host: creds.host,
            port,
            countryCode: cc,
            hasAuth: true,
            connectedAt: Date.now(),
            meta: { resource },
          };
          const res = await applyProxyConnection(
            activeProxy,
            {
              username: creds.username,
              password: creds.password,
            },
            gen
          );
          sendResponse({
            ok: true,
            data: res.superseded ? null : res.activeProxy,
            superseded: res.superseded,
          });
          return;
        }

        case 'CONNECT_DYNAMIC_RULE': {
          const gen = transitions.nextIntent();
          const rule = message.rule;
          if (!rule?.subaccountId) throw new Error('Missing dynamic sub-account');
          const cacheKey = `dyn:${rule.id || `${rule.subaccountId}:${rule.countryCode || 'ANY'}:${rule.rotationType}:${rule.durationMinutes || 0}`}`;
          let creds = message.forceRefresh ? null : await getSessionCredentials(cacheKey);
          if (!creds) {
            creds = await fetchDynamicCredentials(rule.subaccountId, rule);
            if (!creds) throw new Error('Unable to generate dynamic credentials');
            if (!transitions.isCurrent(gen)) {
              sendResponse({ ok: true, data: null, superseded: true });
              return;
            }
            const committed = await setSessionCredentials(cacheKey, creds, () =>
              transitions.isCurrent(gen)
            );
            if (!committed || !transitions.isCurrent(gen)) {
              sendResponse({ ok: true, data: null, superseded: true });
              return;
            }
          }
          const proto = normalizeProtocol(rule.protocol || 'http');
          const port = resolveCredentialPort(creds, proto);
          const cc = String(rule.countryCode || creds.country_code || '').slice(0, 2).toUpperCase();
          const modeLabel = formatStickyModeLabel(rule.rotationType, rule.durationMinutes, 120);
          const activeProxy = {
            id: rule.id ? `dyn:${rule.id}` : `dyn:${rule.subaccountId}:${cc}:${modeLabel}`,
            source: 'platform-dynamic',
            name: rule.name || `${rule.countryName || cc || 'Global'} · ${modeLabel}`,
            subtitle: `Dynamic Residential · ${rule.countryName || cc || 'Auto'} · ${modeLabel}`,
            protocol: proto,
            host: creds.host,
            port,
            countryCode: cc,
            hasAuth: true,
            connectedAt: Date.now(),
            meta: { rule },
          };
          const res = await applyProxyConnection(
            activeProxy,
            {
              username: creds.username,
              password: creds.password,
            },
            gen
          );
          sendResponse({
            ok: true,
            data: res.superseded ? null : res.activeProxy,
            superseded: res.superseded,
          });
          return;
        }

        case 'CONNECT_MOBILE_RULE': {
          const gen = transitions.nextIntent();
          const rule = message.rule;
          if (!rule?.subaccountId) throw new Error('Missing mobile sub-account');
          const cacheKey = `mob:${rule.id || `${rule.subaccountId}:${rule.countryCode || 'ANY'}:${rule.rotationType}:${rule.durationMinutes || 0}`}`;
          let creds = message.forceRefresh ? null : await getSessionCredentials(cacheKey);
          if (!creds) {
            creds = await fetchMobileCredentials(rule.subaccountId, rule);
            if (!creds) throw new Error('Unable to generate mobile credentials');
            if (!transitions.isCurrent(gen)) {
              sendResponse({ ok: true, data: null, superseded: true });
              return;
            }
            const committed = await setSessionCredentials(cacheKey, creds, () =>
              transitions.isCurrent(gen)
            );
            if (!committed || !transitions.isCurrent(gen)) {
              sendResponse({ ok: true, data: null, superseded: true });
              return;
            }
          }
          const proto = normalizeProtocol(rule.protocol || 'http');
          const port = resolveCredentialPort(creds, proto);
          const cc = String(rule.countryCode || creds.country_code || '').slice(0, 2).toUpperCase();
          const modeLabel = formatStickyModeLabel(rule.rotationType, rule.durationMinutes, 1440);
          const activeProxy = {
            id: rule.id ? `mob:${rule.id}` : `mob:${rule.subaccountId}:${cc}:${modeLabel}`,
            source: 'platform-mobile',
            name: rule.name || `${rule.countryName || cc || 'Global'} · ${modeLabel}`,
            subtitle: `Mobile 4G/5G · ${rule.countryName || cc || 'Auto'} · ${modeLabel}`,
            protocol: proto,
            host: creds.host,
            port,
            countryCode: cc,
            hasAuth: true,
            connectedAt: Date.now(),
            meta: { rule },
          };
          const res = await applyProxyConnection(
            activeProxy,
            {
              username: creds.username,
              password: creds.password,
            },
            gen
          );
          sendResponse({
            ok: true,
            data: res.superseded ? null : res.activeProxy,
            superseded: res.superseded,
          });
          return;
        }

        case 'CONNECT_BANDWIDTH_RULE': {
          const gen = transitions.nextIntent();
          const rule = message.rule;
          if (!rule?.accountId) throw new Error('Missing unlimited bandwidth account');
          const cacheKey = `bw:${rule.id || `${rule.accountId}:${rule.countryCode || 'ANY'}:${rule.provinceCode || ''}:${rule.cityCode || ''}:${rule.rotationType}:${rule.durationMinutes || 0}`}`;
          let creds = message.forceRefresh ? null : await getSessionCredentials(cacheKey);
          if (creds) {
            // Re-verify live account status and expire_time before reusing cached credentials
            const overview = await fetchBandwidthAccounts();
            if (!transitions.isCurrent(gen)) {
              sendResponse({ ok: true, data: null, superseded: true });
              return;
            }
            const account = (overview?.items || []).find((item) => item.id === rule.accountId);
            const expMs = account?.expire_time ? new Date(account.expire_time).getTime() : NaN;
            if (!account || account.status !== 'active' || !Number.isFinite(expMs) || expMs <= Date.now()) {
              await setSessionCredentials(cacheKey, null).catch(() => {});
              throw new ApiError(
                409,
                'CONFLICT',
                'This unlimited bandwidth plan has expired or is no longer active.'
              );
            }
          } else {
            creds = await fetchBandwidthCredentials(rule.accountId, rule);
            if (!creds) throw new Error('Unable to generate unlimited bandwidth credentials');
            if (!transitions.isCurrent(gen)) {
              sendResponse({ ok: true, data: null, superseded: true });
              return;
            }
            const committed = await setSessionCredentials(cacheKey, creds, () =>
              transitions.isCurrent(gen)
            );
            if (!committed || !transitions.isCurrent(gen)) {
              sendResponse({ ok: true, data: null, superseded: true });
              return;
            }
          }
          const proto = normalizeProtocol(rule.protocol || 'http');
          const port = resolveCredentialPort(creds, proto);
          const cc = String(rule.countryCode || '').slice(0, 2).toUpperCase();
          const modeLabel = formatStickyModeLabel(rule.rotationType, rule.durationMinutes, 120);
          const activeProxy = {
            id: rule.id ? `bw:${rule.id}` : `bw:${rule.accountId}:${cc || 'ANY'}:${modeLabel}`,
            source: 'platform-bandwidth',
            name: rule.name || `${rule.countryName || cc || 'Global'} · ${modeLabel}`,
            subtitle: `Unlimited Bandwidth · ${rule.countryName || cc || 'Auto'} · ${modeLabel}`,
            protocol: proto,
            host: creds.host,
            port,
            countryCode: cc,
            hasAuth: true,
            connectedAt: Date.now(),
            meta: { rule },
          };
          const res = await applyProxyConnection(
            activeProxy,
            {
              username: creds.username,
              password: creds.password,
            },
            gen
          );
          sendResponse({
            ok: true,
            data: res.superseded ? null : res.activeProxy,
            superseded: res.superseded,
          });
          return;
        }

        case 'DISCONNECT': {
          const gen = transitions.nextIntent();
          const res = await disconnectProxy(gen);
          if (res.superseded) {
            sendResponse({
              ok: false,
              code: 'SUPERSEDED',
              superseded: true,
              error: 'Disconnect was superseded by a newer proxy action',
            });
            return;
          }
          sendResponse({ ok: true });
          return;
        }

        case 'SYNC_ACCOUNT': {
          const user = await fetchMe();
          if (!user) {
            sendResponse({
              ok: true,
              data: {
                signedIn: false,
                user: null,
                dynamic: null,
                mobile: null,
                bandwidth: { credentials_enabled: false, items: [] },
                staticResources: [],
              },
            });
            return;
          }
          const [dynamic, mobile, bandwidth, staticResources] = await Promise.all([
            fetchDynamicOverview().catch(() => ({ subaccounts: [], remaining_gb: '0.000000', credentials_enabled: false })),
            fetchMobileOverview().catch(() => ({ subaccounts: [], remaining_gb: '0.000000', credentials_enabled: false })),
            fetchBandwidthAccounts().catch(() => ({ credentials_enabled: false, items: [] })),
            fetchStaticResources(100).catch(() => []),
          ]);
          sendResponse({
            ok: true,
            data: {
              signedIn: true,
              user,
              dynamic,
              mobile,
              bandwidth,
              staticResources,
            },
          });
          return;
        }

        case 'GET_REGIONS': {
          const product = message.product || 'dynamic';
          const query = message.query || {};
          const regions =
            product === 'mobile'
              ? await fetchMobileRegions(query)
              : product === 'bandwidth'
                ? await fetchBandwidthExitRegions(query)
                : await fetchDynamicRegions(query);
          sendResponse({ ok: true, data: regions });
          return;
        }

        case 'CHECK_EXIT_IP': {
          const info = await checkLiveExitIp();
          await setLocalFields({ lastExitCheck: info });
          const { activeProxy } = await getLocalState();
          if (activeProxy && info.countryCode && !activeProxy.countryCode) {
            const updated = { ...activeProxy, countryCode: info.countryCode };
            await setLocalFields({ activeProxy: updated });
            await updateBadge(updated, false);
          }
          sendResponse({ ok: true, data: info });
          return;
        }

        case 'UPDATE_BYPASS': {
          const nextSettings = await transitions.enqueue(async () => {
            const { activeProxy, settings } = await getLocalState();
            const updated = { ...settings, bypassList: message.bypassList };
            await setLocalFields({ settings: updated });
            if (activeProxy) {
              const config = buildChromeProxyConfig(
                activeProxy,
                updated.bypassList,
                activeProxy.effectiveHost || activeProxy.host
              );
              await chrome.proxy.settings.set({ value: config, scope: 'regular' });
            }
            return updated;
          });
          sendResponse({ ok: true, data: nextSettings });
          return;
        }

        default:
          sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
      }
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'ERROR';
      sendResponse({
        ok: false,
        code,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();

  return true;
});
