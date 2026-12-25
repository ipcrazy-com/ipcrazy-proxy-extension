/**
 * Chrome MV3 proxy.settings configuration builder & auth isolation helpers.
 */

import { isValidHost, normalizeProtocol } from './parser.js';

export const DEFAULT_BYPASS_LIST = [
  'localhost',
  '127.0.0.1',
  '::1',
  '<local>',
];

export function parseBypassInput(text) {
  if (!text || typeof text !== 'string') return [...DEFAULT_BYPASS_LIST];
  const entries = text
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const merged = new Set([...DEFAULT_BYPASS_LIST, ...entries]);
  return Array.from(merged);
}

/**
 * Strictly parse an integer TCP port (1..65535), rejecting booleans, hex/scientific
 * notation, floats, whitespace-padded strings, and out-of-range numbers.
 */
export function parseStrictPort(port) {
  if (typeof port === 'number') {
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
  }
  if (typeof port === 'string' && /^\d{1,5}$/.test(port)) {
    const n = Number(port);
    return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
  }
  return null;
}

/**
 * Check if a normalized host string is an IPv4 or IPv6 literal (not a DNS name).
 */
export function isIpLiteralHost(host) {
  if (!host || typeof host !== 'string') return false;
  if (host.includes(':')) return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

/**
 * Normalize and strictly validate a proxy host (IPv4 without leading-zero octets,
 * RFC-valid IPv6 bare or bracketed without zone IDs, or canonical DNS hostname).
 * When `allowTrailingDot` is true, permits a single RFC 1034 root dot on DNS names
 * (used when matching Chromium `details.challenger.host` for FQDN-aliased HTTP proxies).
 */
export function normalizeProxyHost(rawHost, { allowTrailingDot = false } = {}) {
  if (typeof rawHost !== 'string') return null;
  const trimmed = rawHost.trim();
  if (!trimmed || /[\s/@?#\\%,]/.test(trimmed)) return null;

  let unbracketed = trimmed;
  if (trimmed.startsWith('[') || trimmed.endsWith(']')) {
    if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null;
    unbracketed = trimmed.slice(1, -1);
    if (!unbracketed.includes(':')) return null;
  }

  let hasTrailingDot = false;
  if (allowTrailingDot && unbracketed.endsWith('.') && !unbracketed.endsWith('..')) {
    hasTrailingDot = true;
    unbracketed = unbracketed.slice(0, -1);
  }

  if (!isValidHost(unbracketed)) return null;

  if (unbracketed.includes(':')) {
    if (hasTrailingDot) return null;
    // Validate IPv6 syntax strictly via WHATWG URL parser (rejects ':::', etc.)
    try {
      const parsed = new URL(`http://[${unbracketed}]`);
      return parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    } catch {
      return null;
    }
  }

  // Reject non-canonical IPv4 forms (octal 0177.0.0.1, short 127.1, hex 0x7f.0.0.1, integer 2130706433)
  const labels = unbracketed.split('.');
  const lastLabel = labels[labels.length - 1];
  if (/^(?:\d+|0x[0-9a-f]+)$/i.test(lastLabel)) {
    if (hasTrailingDot || labels.length !== 4) return null;
    const validCanonicalV4 = labels.every(
      (o) => /^(?:0|[1-9]\d{0,2})$/.test(o) && Number(o) <= 255
    );
    if (!validCanonicalV4) return null;
  }

  const lower = unbracketed.toLowerCase();
  return hasTrailingDot ? `${lower}.` : lower;
}

/**
 * Build a valid `chrome.proxy.ProxyConfig` object for `fixed_servers`.
 */
export function buildChromeProxyConfig(proxy, customBypass = [], hostOverride = null) {
  if (!proxy || !proxy.host || !proxy.port) {
    return { mode: 'direct' };
  }
  const scheme = normalizeProtocol(proxy.protocol);
  const port = Number(proxy.port);
  const effectiveHost = String(hostOverride || proxy.host).trim();
  const bypassList = Array.from(
    new Set([
      ...DEFAULT_BYPASS_LIST,
      ...(Array.isArray(customBypass) ? customBypass.filter(Boolean) : []),
    ])
  );

  return {
    mode: 'fixed_servers',
    rules: {
      singleProxy: {
        scheme,
        host: effectiveHost,
        port,
      },
      bypassList,
    },
  };
}

/**
 * Canonical slot key (`http://host:port` or `https://host:port`) for HTTP/HTTPS
 * proxies whose Chromium `HttpAuthCache` is keyed by `(scheme, host, port)`.
 * Plain HTTP DNS hostnames have 2 isolated slots (`host` and `host.`); HTTPS
 * proxies and IP literals have 1 slot (`host` only).
 */
export function buildAuthSlotKey(proxy) {
  if (!proxy || typeof proxy !== 'object') return null;
  const rawProto = String(proxy.protocol ?? '').trim().toLowerCase();
  if (rawProto !== 'http' && rawProto !== 'https') return null;
  const port = parseStrictPort(proxy.port);
  if (port === null) return null;
  const host = normalizeProxyHost(proxy.host);
  if (!host) return null;
  const hostForUrl = host.includes(':') ? `[${host}]` : host;
  return `${rawProto}://${hostForUrl}:${port}`;
}

export function supportsFqdnAlias(proxy) {
  if (!proxy || typeof proxy !== 'object') return false;
  const rawProto = String(proxy.protocol ?? '').trim().toLowerCase();
  if (rawProto !== 'http') return false;
  const host = normalizeProxyHost(proxy.host);
  return Boolean(host && !isIpLiteralHost(host));
}

export const AUTH_SLOT_EXHAUSTED_CODE = 'AUTH_SLOT_EXHAUSTED';
export const INVALID_PROXY_ENDPOINT_CODE = 'INVALID_PROXY_ENDPOINT';
export const UNKNOWN_OCCUPIED_SLOT = '__UNKNOWN_OCCUPIED__';

/**
 * Select a collision-free effective proxy hostname (`host` or `host.`) for the
 * requested credential identity without deleting any browser cookies.
 *
 * Fail-closed guarantee:
 * - Authenticated identities (`credHash` non-empty) lock their assigned slot
 *   for the current browser session because Chromium retains `HttpAuthCache`.
 * - Anonymous connections (`credHash === ''`) never lock a slot, but MUST NOT
 *   reuse a slot already locked by an authenticated identity (otherwise Chrome
 *   would silently send the cached credentials).
 * - If no unconflicted slot is available (e.g., 3rd distinct account on the
 *   same HTTP DNS `host:port`, or 2nd account on an IP/HTTPS proxy), returns
 *   `{ ok: false, code: 'AUTH_SLOT_EXHAUSTED', error: ... }` instead of
 *   silently routing through the wrong account.
 */
export function selectEffectiveProxyHost(proxy, credHash, currentSlotState = null) {
  const canonicalHost = normalizeProxyHost(String(proxy?.host ?? ''));
  const port = parseStrictPort(proxy?.port);
  if (!canonicalHost || port === null) {
    return {
      ok: false,
      code: INVALID_PROXY_ENDPOINT_CODE,
      error: 'Invalid proxy host or port.',
    };
  }
  const slotKey = buildAuthSlotKey({ ...proxy, host: canonicalHost, port });
  if (!slotKey) {
    // Only non-HTTP/HTTPS protocols (e.g., SOCKS5) bypass Chromium HttpAuthCache slot tracking
    return { ok: true, effectiveHost: canonicalHost, nextSlotState: currentSlotState };
  }

  const canUseFqdn = supportsFqdnAlias(proxy);
  const isAuthenticated = Boolean(credHash);
  const state = {
    bare: currentSlotState?.bare || null,
    fqdn: currentSlotState?.fqdn || null,
  };

  if (!isAuthenticated) {
    // Anonymous request must land on a slot with NO cached auth credentials
    if (!state.bare) {
      return { ok: true, effectiveHost: canonicalHost, nextSlotState: state };
    }
    if (canUseFqdn && !state.fqdn) {
      return { ok: true, effectiveHost: `${canonicalHost}.`, nextSlotState: state };
    }
    return {
      ok: false,
      code: AUTH_SLOT_EXHAUSTED_CODE,
      error:
        'Chrome has already cached authenticated credentials for this proxy endpoint in the current session. Restart Chrome or use a distinct hostname/port before switching to an unauthenticated profile.',
    };
  }

  // Authenticated request: reuse matching slot if already assigned to this identity
  if (state.bare === credHash) {
    return { ok: true, effectiveHost: canonicalHost, nextSlotState: state };
  }
  if (canUseFqdn && state.fqdn === credHash) {
    return { ok: true, effectiveHost: `${canonicalHost}.`, nextSlotState: state };
  }

  // Otherwise assign a free slot
  if (!state.bare) {
    return {
      ok: true,
      effectiveHost: canonicalHost,
      nextSlotState: { ...state, bare: credHash },
    };
  }
  if (canUseFqdn && !state.fqdn) {
    return {
      ok: true,
      effectiveHost: `${canonicalHost}.`,
      nextSlotState: { ...state, fqdn: credHash },
    };
  }

  // All isolated slots are occupied by other authenticated identities -> fail closed
  return {
    ok: false,
    code: AUTH_SLOT_EXHAUSTED_CODE,
    error: canUseFqdn
      ? 'Chrome already cached 2 other authenticated accounts on this HTTP proxy host:port in the current session. Restart Chrome or use a distinct hostname/port to switch to a 3rd account safely.'
      : 'Chrome already cached another authenticated account on this proxy endpoint in the current session. Restart Chrome or use a distinct hostname/port to switch accounts safely.',
  };
}

/**
 * Reconstruct a conservative, fail-closed slot assignment when restoring an
 * active proxy on `onInstalled` (where Chrome may retain `HttpAuthCache` even
 * if `chrome.storage.session` was cleared) vs `onStartup` (fresh browser boot).
 */
export function reconcileRestoredSlotState(
  proxy,
  credHash,
  persistedEffectiveHost,
  currentSlotState = null,
  { preserveSessionHistory = true } = {}
) {
  const canonicalHost = normalizeProxyHost(String(proxy?.host ?? ''));
  const port = parseStrictPort(proxy?.port);
  if (!canonicalHost || port === null) {
    return {
      ok: false,
      code: INVALID_PROXY_ENDPOINT_CODE,
      error: 'Invalid proxy host or port.',
    };
  }
  const slotKey = buildAuthSlotKey({ ...proxy, host: canonicalHost, port });
  if (!slotKey) {
    return { ok: true, effectiveHost: canonicalHost, nextSlotState: currentSlotState };
  }

  if (!preserveSessionHistory) {
    return selectEffectiveProxyHost(proxy, credHash, null);
  }

  const canUseFqdn = supportsFqdnAlias(proxy);
  const isAuthenticated = Boolean(credHash);
  const persisted = normalizeProxyHost(String(persistedEffectiveHost ?? ''), {
    allowTrailingDot: true,
  });
  const fqdnHost = `${canonicalHost}.`;
  const hasExistingLedger = Boolean(
    currentSlotState && (currentSlotState.bare || currentSlotState.fqdn)
  );

  // If the session ledger survived the reload/update, honor it and keep the persisted
  // slot whenever it is compatible with the current credential identity.
  if (hasExistingLedger) {
    const state = {
      bare: currentSlotState.bare || null,
      fqdn: currentSlotState.fqdn || null,
    };
    if (canUseFqdn && persisted === fqdnHost) {
      if (!isAuthenticated && !state.fqdn) {
        return { ok: true, effectiveHost: fqdnHost, nextSlotState: state };
      }
      if (isAuthenticated && (state.fqdn === credHash || !state.fqdn)) {
        return {
          ok: true,
          effectiveHost: fqdnHost,
          nextSlotState: { ...state, fqdn: credHash },
        };
      }
    }
    if (persisted === canonicalHost) {
      if (!isAuthenticated && !state.bare) {
        return { ok: true, effectiveHost: canonicalHost, nextSlotState: state };
      }
      if (isAuthenticated && (state.bare === credHash || !state.bare)) {
        return {
          ok: true,
          effectiveHost: canonicalHost,
          nextSlotState: { ...state, bare: credHash },
        };
      }
    }
    return selectEffectiveProxyHost(proxy, credHash, state);
  }

  // Session ledger was cleared while Chrome remained open (e.g. extension update/reload):
  // keep the active proxy on its exact persisted slot and conservatively mark the sibling
  // slot occupied so no future switch can collide with unknown cached browser auth.
  if (canUseFqdn && persisted === fqdnHost) {
    return {
      ok: true,
      effectiveHost: fqdnHost,
      nextSlotState: {
        bare: UNKNOWN_OCCUPIED_SLOT,
        fqdn: isAuthenticated ? credHash : null,
      },
    };
  }

  return {
    ok: true,
    effectiveHost: canonicalHost,
    nextSlotState: {
      bare: isAuthenticated ? credHash : null,
      fqdn: canUseFqdn ? UNKNOWN_OCCUPIED_SLOT : null,
    },
  };
}

/**
 * Verify that an `onAuthRequired` `details.challenger` matches the expected
 * proxy `(host, port)` before supplying credentials, preventing cross-proxy
 * credential leaks during rapid switches.
 */
export function challengerMatchesProxy(challenger, proxy) {
  if (!challenger || !proxy) return false;
  const chHost = normalizeProxyHost(String(challenger.host ?? ''), { allowTrailingDot: true });
  const pxHost = normalizeProxyHost(String(proxy.effectiveHost || proxy.host || ''), {
    allowTrailingDot: true,
  });
  const chPort = parseStrictPort(challenger.port);
  const pxPort = parseStrictPort(proxy.port);
  if (!chHost || !pxHost || chPort === null || pxPort === null) return false;
  return chHost === pxHost && chPort === pxPort;
}

/**
 * Single-writer serial transition queue with monotonic intent generation IDs
 * so rapid Connect/Disconnect/Restore calls never interleave or commit stale state.
 */
export function createTransitionController() {
  let queue = Promise.resolve();
  let intentGen = 0;

  return {
    nextIntent() {
      intentGen += 1;
      return intentGen;
    },
    isCurrent(gen) {
      return gen === intentGen;
    },
    hasUserIntent() {
      return intentGen > 0;
    },
    enqueue(task) {
      const run = queue.then(task, task);
      queue = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
  };
}
