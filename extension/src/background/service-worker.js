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
  fetchDynamicCredentials,
  fetchDynamicOverview,
  fetchDynamicRegions,
  fetchMe,
  fetchStaticCredentials,
  fetchStaticResources,
} from '../lib/api.js';
import { normalizeProtocol } from '../lib/parser.js';
import { buildChromeProxyConfig } from '../lib/proxy-config.js';
import {
  getActiveCredentials,
  getLocalState,
  getSessionCredentials,
  pushRecent,
  setActiveCredentials,
  setLocalFields,
  setSessionCredentials,
} from '../lib/storage.js';

// In-memory retry counter per requestId to prevent infinite 407 auth loops
const authAttempts = new Map();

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

async function applyProxyConnection(activeProxy, creds) {
  const state = await getLocalState();
  const config = buildChromeProxyConfig(activeProxy, state.settings.bypassList);
  await setActiveCredentials(creds && (creds.username || creds.password) ? creds : null);
  await chrome.proxy.settings.set({ value: config, scope: 'regular' });
  await setLocalFields({ activeProxy, lastExitCheck: null });
  await updateBadge(activeProxy, false);
  await pushRecent({
    id: activeProxy.id,
    source: activeProxy.source,
    name: activeProxy.name,
    subtitle: activeProxy.subtitle || `${activeProxy.host}:${activeProxy.port}`,
    protocol: activeProxy.protocol,
    host: activeProxy.host,
    port: activeProxy.port,
    countryCode: activeProxy.countryCode || '',
    meta: activeProxy.meta || null,
  });
}

async function disconnectProxy() {
  await chrome.proxy.settings.clear({ scope: 'regular' });
  await setActiveCredentials(null);
  await setLocalFields({ activeProxy: null, lastExitCheck: null });
  await updateBadge(null);
}

async function restoreProxyOnBoot() {
  const { activeProxy, localProxies, settings } = await getLocalState();
  if (!activeProxy) {
    await updateBadge(null);
    return;
  }
  if (activeProxy.source === 'local') {
    const profile = localProxies.find((p) => p.id === activeProxy.id);
    if (profile) {
      const config = buildChromeProxyConfig(profile, settings.bypassList);
      await setActiveCredentials(
        profile.username || profile.password
          ? { username: profile.username || '', password: profile.password || '' }
          : null
      );
      await chrome.proxy.settings.set({ value: config, scope: 'regular' });
      await updateBadge(activeProxy, false);
      return;
    }
  }
  // Platform session credentials do not persist across browser restarts — fail open cleanly
  const creds = await getActiveCredentials();
  if (activeProxy.hasAuth && !creds) {
    await disconnectProxy();
  } else {
    const config = buildChromeProxyConfig(activeProxy, settings.bypassList);
    await chrome.proxy.settings.set({ value: config, scope: 'regular' });
    await updateBadge(activeProxy, false);
  }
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

    getActiveCredentials()
      .then((creds) => {
        if (creds && (creds.username || creds.password)) {
          callback({
            authCredentials: {
              username: creds.username || '',
              password: creds.password || '',
            },
          });
        } else {
          callback({});
        }
      })
      .catch(() => callback({}));
  },
  { urls: ['<all_urls>'] },
  ['asyncBlocking']
);

chrome.runtime.onInstalled.addListener(() => {
  restoreProxyOnBoot();
});

chrome.runtime.onStartup.addListener(() => {
  restoreProxyOnBoot();
});

chrome.proxy.onProxyError.addListener((details) => {
  if (details?.fatal) {
    getLocalState().then(({ activeProxy }) => {
      if (activeProxy) updateBadge(activeProxy, true);
    });
  }
});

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
          const { localProxies } = await getLocalState();
          const profile = localProxies.find((p) => p.id === message.id);
          if (!profile) throw new Error('Local proxy profile not found');
          const activeProxy = {
            id: profile.id,
            source: 'local',
            name: profile.remark || `${profile.host}:${profile.port}`,
            subtitle: `${profile.protocol.toUpperCase()} · ${profile.host}:${profile.port}`,
            protocol: normalizeProtocol(profile.protocol),
            host: profile.host,
            port: Number(profile.port),
            countryCode: '',
            hasAuth: Boolean(profile.username || profile.password),
            connectedAt: Date.now(),
          };
          await applyProxyConnection(activeProxy, {
            username: profile.username || '',
            password: profile.password || '',
          });
          sendResponse({ ok: true, data: activeProxy });
          return;
        }

        case 'CONNECT_STATIC_PLATFORM': {
          const resource = message.resource;
          if (!resource?.id) throw new Error('Missing static resource');
          const cacheKey = `static:${resource.id}`;
          let creds = await getSessionCredentials(cacheKey);
          if (!creds) {
            creds = await fetchStaticCredentials(resource.id);
            if (!creds) throw new Error('Unable to load credentials');
            await setSessionCredentials(cacheKey, creds);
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
          const activeProxy = {
            id: `static:${resource.id}`,
            source: 'platform-static',
            name: `${creds.host}:${creds.port}`,
            subtitle: `${typeLabel} · ${resource.region_code || cc}`,
            protocol: proto,
            host: creds.host,
            port: Number(creds.port),
            countryCode: cc,
            hasAuth: true,
            connectedAt: Date.now(),
            meta: { resource },
          };
          await applyProxyConnection(activeProxy, {
            username: creds.username,
            password: creds.password,
          });
          sendResponse({ ok: true, data: activeProxy });
          return;
        }

        case 'CONNECT_DYNAMIC_RULE': {
          const rule = message.rule;
          if (!rule?.subaccountId) throw new Error('Missing dynamic sub-account');
          const cacheKey = `dyn:${rule.id || `${rule.subaccountId}:${rule.countryCode || 'ANY'}:${rule.rotationType}:${rule.durationMinutes || 0}`}`;
          let creds = message.forceRefresh ? null : await getSessionCredentials(cacheKey);
          if (!creds) {
            creds = await fetchDynamicCredentials(rule.subaccountId, rule);
            if (!creds) throw new Error('Unable to generate dynamic credentials');
            await setSessionCredentials(cacheKey, creds);
          }
          const proto = normalizeProtocol(rule.protocol || 'http');
          const port = proto === 'socks5' ? creds.socks5_port : creds.http_port;
          const cc = String(rule.countryCode || creds.country_code || '').slice(0, 2).toUpperCase();
          const modeLabel =
            rule.rotationType === 'STICKY'
              ? `Sticky ${rule.durationMinutes || 10}m`
              : 'Rotating';
          const activeProxy = {
            id: rule.id ? `dyn:${rule.id}` : `dyn:${rule.subaccountId}:${cc}:${modeLabel}`,
            source: 'platform-dynamic',
            name: rule.name || `${rule.countryName || cc || 'Global'} · ${modeLabel}`,
            subtitle: `Dynamic Residential · ${rule.countryName || cc || 'Auto'} · ${modeLabel}`,
            protocol: proto,
            host: creds.host,
            port: Number(port),
            countryCode: cc,
            hasAuth: true,
            connectedAt: Date.now(),
            meta: { rule },
          };
          await applyProxyConnection(activeProxy, {
            username: creds.username,
            password: creds.password,
          });
          sendResponse({ ok: true, data: activeProxy });
          return;
        }

        case 'DISCONNECT': {
          await disconnectProxy();
          sendResponse({ ok: true });
          return;
        }

        case 'SYNC_ACCOUNT': {
          const user = await fetchMe();
          if (!user) {
            sendResponse({ ok: true, data: { signedIn: false, user: null, dynamic: null, staticResources: [] } });
            return;
          }
          const [dynamic, staticResources] = await Promise.all([
            fetchDynamicOverview().catch(() => ({ subaccounts: [], remaining_gb: '0.000000', credentials_enabled: false })),
            fetchStaticResources(100).catch(() => []),
          ]);
          sendResponse({
            ok: true,
            data: {
              signedIn: true,
              user,
              dynamic,
              staticResources,
            },
          });
          return;
        }

        case 'GET_REGIONS': {
          const regions = await fetchDynamicRegions(message.query || {});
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
          const { activeProxy, settings } = await getLocalState();
          const nextSettings = { ...settings, bypassList: message.bypassList };
          await setLocalFields({ settings: nextSettings });
          if (activeProxy) {
            const config = buildChromeProxyConfig(activeProxy, nextSettings.bypassList);
            await chrome.proxy.settings.set({ value: config, scope: 'regular' });
          }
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
