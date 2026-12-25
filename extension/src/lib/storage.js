/**
 * Local-only storage layer for IPCrazy Proxy.
 * - Local profiles, saved dynamic exit rules, recent history, and settings live
 *   strictly in `chrome.storage.local` (never synced to Chrome Sync or cloud).
 * - Platform proxy credentials (fetched on demand from ipcrazy.com) live strictly
 *   in `chrome.storage.session` (in-memory only, cleared when the browser closes).
 */

import { challengerMatchesProxy, DEFAULT_BYPASS_LIST } from './proxy-config.js';

const LOCAL_DEFAULTS = {
  localProxies: [],
  dynamicRules: [],
  mobileRules: [],
  bandwidthRules: [],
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
    mobileRules: Array.isArray(data.mobileRules) ? data.mobileRules : [],
    bandwidthRules: Array.isArray(data.bandwidthRules) ? data.bandwidthRules : [],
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

// Serial queue for sessionCreds read-modify-write operations so concurrent
// callers never clobber sibling cache keys or commit superseded writes.
let sessionCredsQueue = Promise.resolve();

function requireSessionStorage(purpose) {
  if (!chrome.storage?.session) {
    throw new Error(`chrome.storage.session is unavailable (${purpose})`);
  }
  return chrome.storage.session;
}

export async function getSessionCredentials(key) {
  const store = requireSessionStorage('session credentials');
  const res = await store.get('sessionCreds');
  const map = res.sessionCreds || {};
  return key ? map[key] || null : map;
}

export function setSessionCredentials(key, creds, shouldCommit = null) {
  const run = sessionCredsQueue.then(async () => {
    if (typeof shouldCommit === 'function' && !shouldCommit()) {
      return false;
    }
    const store = requireSessionStorage('session credentials');
    const res = await store.get('sessionCreds');
    // Re-check supersession right after async read, immediately before write
    if (typeof shouldCommit === 'function' && !shouldCommit()) {
      return false;
    }
    const map = { ...(res.sessionCreds || {}) };
    if (creds === null) {
      delete map[key];
    } else {
      map[key] = creds;
    }
    await store.set({ sessionCreds: map });
    return true;
  });
  sessionCredsQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function getActiveCredentials() {
  const store = requireSessionStorage('active credentials');
  const [{ activeProxy, localProxies }, res] = await Promise.all([
    getLocalState(),
    store.get('activeCreds'),
  ]);
  // Never serve stale session credentials when disconnected or on an anonymous proxy
  if (!activeProxy || activeProxy.hasAuth === false) {
    return null;
  }
  const sessionCreds = res.activeCreds;
  if (
    sessionCreds &&
    (sessionCreds.username || sessionCreds.password) &&
    challengerMatchesProxy(
      { host: sessionCreds.effectiveHost || sessionCreds.host, port: sessionCreds.port },
      activeProxy
    )
  ) {
    return sessionCreds;
  }
  if (activeProxy.source === 'local') {
    const found = localProxies.find((p) => p.id === activeProxy.id);
    if (found && (found.username || found.password)) {
      return {
        host: found.host,
        effectiveHost: activeProxy.effectiveHost || found.host,
        port: Number(found.port),
        protocol: found.protocol,
        username: found.username || '',
        password: found.password || '',
      };
    }
  }
  return null;
}

export async function setActiveCredentials(creds) {
  const store = requireSessionStorage('active credentials');
  if (creds) {
    await store.set({ activeCreds: creds });
  } else {
    await store.remove('activeCreds');
  }
}

/**
 * In-memory session FQDN slot map (`host` vs `host.`) and managed proxy registry
 * stored strictly in `chrome.storage.session` (cleared on browser restart).
 * Reads/writes fail closed (throw) if `chrome.storage.session` is unavailable
 * or errors so auth isolation and auth cancellation can never silently fail open.
 */
export async function getFqdnSlotState(slotKey) {
  if (!slotKey) return null;
  const store = requireSessionStorage('proxy auth slot isolation');
  const res = await store.get('fqdnAuthSlots');
  const map = res.fqdnAuthSlots || {};
  return map[slotKey] || null;
}

export async function setFqdnSlotState(slotKey, slotState) {
  if (!slotKey) return;
  const store = requireSessionStorage('proxy auth slot isolation');
  const res = await store.get('fqdnAuthSlots');
  const map = { ...(res.fqdnAuthSlots || {}) };
  if (slotState === null || slotState === undefined) {
    delete map[slotKey];
  } else {
    map[slotKey] = slotState;
  }
  await store.set({ fqdnAuthSlots: map });
}

export async function recordManagedProxyEndpoint(host, port) {
  if (!host || !port || !chrome.storage?.session) return;
  try {
    const key = `${String(host).trim().replace(/^\[|\]$/g, '').toLowerCase()}:${Number(port)}`;
    const res = await chrome.storage.session.get('managedProxyEndpoints');
    const set = new Set(Array.isArray(res.managedProxyEndpoints) ? res.managedProxyEndpoints : []);
    set.add(key);
    await chrome.storage.session.set({ managedProxyEndpoints: Array.from(set).slice(-32) });
  } catch {
    // Non-critical telemetry/cleanup registry write
  }
}

export async function isManagedProxyEndpoint(host, port) {
  if (!host || !port) return false;
  const store = requireSessionStorage('managed proxy registry');
  const key = `${String(host).trim().replace(/^\[|\]$/g, '').toLowerCase()}:${Number(port)}`;
  const res = await store.get('managedProxyEndpoints');
  const list = Array.isArray(res.managedProxyEndpoints) ? res.managedProxyEndpoints : [];
  return list.includes(key);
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
