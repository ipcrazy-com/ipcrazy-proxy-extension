/**
 * Official IPCrazy API client for Chrome Extension.
 * Reuses the user's existing authenticated session on https://ipcrazy.com.
 */

export const IPCRAZY_ORIGIN = 'https://ipcrazy.com';

const ALLOWED_BRIDGE_PATH =
  /^\/api\/v1\/(?:dynamic\/subaccounts\/[0-9a-f-]{36}|static\/resources\/[0-9a-f-]{36})\/credentials$/i;

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

async function fetchJson(path, init = {}) {
  const url = `${IPCRAZY_ORIGIN}${path}`;
  let response;
  try {
    response = await fetch(url, {
      credentials: 'include',
      cache: 'no-store',
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Unable to reach ipcrazy.com');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      payload?.error?.code || payload?.code || 'UNAVAILABLE',
      payload?.error?.message || `HTTP ${response.status}`
    );
  }
  return payload;
}

/**
 * Check signed-in IPCrazy account (returns null if signed out).
 */
export async function fetchMe() {
  try {
    const res = await fetchJson('/api/v1/me');
    return res?.data || null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

/**
 * Fetch user's Dynamic Residential sub-accounts and remaining GB.
 */
export async function fetchDynamicOverview() {
  const res = await fetchJson('/api/v1/dynamic');
  return res?.data || { subaccounts: [], remaining_gb: '0.000000', credentials_enabled: false };
}

/**
 * Fetch Dynamic Residential region hierarchy (COUNTRY / PROVINCE / CITY).
 */
export async function fetchDynamicRegions({ level = 'COUNTRY', countryCode, provinceCode } = {}) {
  const params = new URLSearchParams({ level });
  if (countryCode) params.set('country_code', countryCode);
  if (provinceCode) params.set('province_code', provinceCode);
  const res = await fetchJson(`/api/v1/dynamic/regions?${params.toString()}`);
  return Array.isArray(res?.data) ? res.data : [];
}

/**
 * Fetch active Static ISP / Native ISP / Carrier Native resources.
 */
export async function fetchStaticResources(pageSize = 100) {
  const res = await fetchJson(`/api/v1/static/resources?status=active&page_size=${pageSize}`);
  return Array.isArray(res?.data?.items) ? res.data.items : [];
}

/**
 * Relay a same-origin POST credential request via an open ipcrazy.com tab
 * when the backend CSRF origin check rejects extension-origin POSTs.
 */
async function postViaOpenTabBridge(path, body) {
  if (!ALLOWED_BRIDGE_PATH.test(path)) {
    throw new ApiError(400, 'INVALID_PATH', 'Disallowed bridge path');
  }
  const tabs = await chrome.tabs.query({ url: `${IPCRAZY_ORIGIN}/*` });
  for (const tab of tabs) {
    if (!tab.id) continue;
    try {
      const result = await chrome.tabs.sendMessage(tab.id, {
        type: 'IPCRAZY_BRIDGE_POST',
        path,
        body,
      });
      if (result?.ok) return result.payload;
      if (result && !result.ok) {
        throw new ApiError(result.status || 400, result.code || 'UNAVAILABLE', result.message);
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      // Content script might not be loaded in an old tab; try next tab
    }
  }
  throw new ApiError(
    403,
    'OPEN_DASHBOARD_REQUIRED',
    'Open an ipcrazy.com tab once so the extension can fetch your proxy credentials securely.'
  );
}

async function postCredentialRoute(path, body = undefined) {
  try {
    return await fetchJson(path, {
      method: 'POST',
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN') {
      return await postViaOpenTabBridge(path, body);
    }
    throw err;
  }
}

/**
 * Generate live Dynamic Residential credentials for a sub-account + exit rule.
 */
export async function fetchDynamicCredentials(subaccountId, rule) {
  const body = {
    ...(rule.countryCode ? { country_code: rule.countryCode } : {}),
    ...(rule.provinceCode ? { province_code: rule.provinceCode } : {}),
    ...(rule.cityCode ? { city_code: rule.cityCode } : {}),
    rotation_type: rule.rotationType === 'STICKY' ? 'STICKY' : 'ROTATING',
    ...(rule.rotationType === 'STICKY'
      ? { session_duration_minutes: Number(rule.durationMinutes) || 10 }
      : {}),
  };
  const res = await postCredentialRoute(`/api/v1/dynamic/subaccounts/${subaccountId}/credentials`, body);
  return res?.data || null;
}

/**
 * Reveal live Static ISP credentials for a customer's static resource.
 */
export async function fetchStaticCredentials(resourceId) {
  const res = await postCredentialRoute(`/api/v1/static/resources/${resourceId}/credentials`);
  return res?.data || null;
}

/**
 * Check current browser exit IP, geolocation, ISP/ASN, and round-trip latency
 * via IPCrazy's first-party endpoint (routed through whichever proxy is active).
 */
export async function checkLiveExitIp() {
  const started = Date.now();
  const res = await fetch(`${IPCRAZY_ORIGIN}/api/tools/my-ip?_t=${started}`, {
    cache: 'no-store',
    credentials: 'omit',
    headers: { Accept: 'application/json' },
  });
  const latencyMs = Math.max(1, Date.now() - started);
  if (!res.ok) {
    throw new ApiError(res.status, 'IP_CHECK_FAILED', `HTTP ${res.status}`);
  }
  const payload = await res.json();
  const geo = payload?.geo || {};
  return {
    ip: geo.ip || '',
    country: geo.country || '',
    countryCode: (geo.countryCode || '').toUpperCase(),
    region: geo.region || '',
    city: geo.city || '',
    isp: geo.isp || geo.org || '',
    asn: geo.asn || '',
    hosting: Boolean(geo.hosting),
    latencyMs,
    checkedAt: Date.now(),
  };
}
