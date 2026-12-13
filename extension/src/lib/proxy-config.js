/**
 * Chrome MV3 proxy.settings configuration builder.
 */

import { normalizeProtocol } from './parser.js';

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
 * Build a valid `chrome.proxy.ProxyConfig` object for `fixed_servers`.
 */
export function buildChromeProxyConfig(proxy, customBypass = []) {
  if (!proxy || !proxy.host || !proxy.port) {
    return { mode: 'direct' };
  }
  const scheme = normalizeProtocol(proxy.protocol);
  const port = Number(proxy.port);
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
        host: String(proxy.host).trim(),
        port,
      },
      bypassList,
    },
  };
}
