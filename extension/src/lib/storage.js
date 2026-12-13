/**
 * Local-only storage layer for IPCrazy Proxy.
 * - Local profiles, saved dynamic exit rules, recent history, and settings live
 *   strictly in `chrome.storage.local` (never synced to Chrome Sync or cloud).
 * - Platform proxy credentials (fetched on demand from ipcrazy.com) live strictly
 *   in `chrome.storage.session` (in-memory only, cleared when the browser closes).
 */

import { DEFAULT_BYPASS_LIST } from './proxy-config.js';

const LOCAL_DEFAULTS = {
  localProxies: [],
  dynamicRules: [],
  recent: [],
  activeProxy: null,
  lastExitCheck: null,
  settings: {
    locale: 'auto',
    bypassList: [...DEFAULT_BYPASS_LIST],
  },
};

export async function getLocalState() {
  const data = await chrome.storage.local.get(Object.keys(LOCAL_DEFAULTS));
  return {
    localProxies: Array.isArray(data.localProxies) ? data.localProxies : [],
    dynamicRules: Array.isArray(data.dynamicRules) ? data.dynamicRules : [],
    recent: Array.isArray(data.recent) ? data.recent : [],
    activeProxy: data.activeProxy || null,
    lastExitCheck: data.lastExitCheck || null,
    settings: {
      locale: data.settings?.locale || 'auto',
      bypassList: Array.isArray(data.settings?.bypassList)
        ? data.settings.bypassList
        : [...DEFAULT_BYPASS_LIST],
    },
  };
}

export async function setLocalFields(patch) {
  await chrome.storage.local.set(patch);
}

export async function getSessionCredentials(key) {
  try {
    const store = chrome.storage.session || chrome.storage.local;
    const res = await store.get('sessionCreds');
    const map = res.sessionCreds || {};
    return key ? map[key] || null : map;
  } catch {
    return key ? null : {};
  }
}

export async function setSessionCredentials(key, creds) {
  try {
    const store = chrome.storage.session || chrome.storage.local;
    const res = await store.get('sessionCreds');
    const map = res.sessionCreds || {};
    if (creds === null) {
      delete map[key];
    } else {
      map[key] = creds;
    }
    await store.set({ sessionCreds: map });
  } catch {
    // Ignore storage quota / restricted context errors
  }
}

export async function getActiveCredentials() {
  try {
    const store = chrome.storage.session || chrome.storage.local;
    const res = await store.get('activeCreds');
    if (res.activeCreds) return res.activeCreds;
  } catch {
    // Fallback below
  }
  const { activeProxy, localProxies } = await getLocalState();
  if (activeProxy?.source === 'local') {
    const found = localProxies.find((p) => p.id === activeProxy.id);
    if (found && (found.username || found.password)) {
      return { username: found.username || '', password: found.password || '' };
    }
  }
  return null;
}

export async function setActiveCredentials(creds) {
  try {
    const store = chrome.storage.session || chrome.storage.local;
    if (creds) {
      await store.set({ activeCreds: creds });
    } else {
      await store.remove('activeCreds');
    }
  } catch {
    // Ignore
  }
}

export async function pushRecent(entry) {
  const { recent } = await getLocalState();
  const filtered = recent.filter((r) => r.id !== entry.id);
  const next = [
    {
      ...entry,
      lastUsedAt: Date.now(),
    },
    ...filtered,
  ].slice(0, 12);
  await setLocalFields({ recent: next });
  return next;
}
