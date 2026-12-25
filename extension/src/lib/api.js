/**
 * Official IPCrazy API client for Chrome Extension.
 * Reuses the user's existing authenticated session on https://ipcrazy.com.
 */

export const IPCRAZY_ORIGIN = 'https://ipcrazy.com';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ALLOWED_BRIDGE_PATH =
  /^\/api\/v1\/(?:(?:dynamic|mobile)\/subaccounts|bandwidth\/accounts|static\/resources)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/credentials$/i;

function assertUuid(id, label) {
  if (typeof id !== 'string' || !UUID_PATTERN.test(id)) {
    throw new ApiError(400, 'INVALID_ID', `Invalid ${label} ID`);
  }
  return id;
}

function buildRegionParams({ level = 'COUNTRY', countryCode, provinceCode, locale } = {}) {
  const params = new URLSearchParams({ level });
  if (countryCode) params.set('country_code', countryCode);
  if (provinceCode) params.set('province_code', provinceCode);
  if (locale === 'zh' || locale === 'en') params.set('locale', locale);
  return params.toString();
}

function clampStickyMinutes(raw, maxMinutes) {
  const num = Math.round(Number(raw) || 10);
  return Math.min(maxMinutes, Math.max(1, num));
}

function buildCredentialPayload(rule, maxMinutes) {
  const isSticky = rule?.rotationType === 'STICKY';
  return {
    ...(rule?.countryCode ? { country_code: rule.countryCode } : {}),
    ...(rule?.provinceCode ? { province_code: rule.provinceCode } : {}),
    ...(rule?.cityCode ? { city_code: rule.cityCode } : {}),
    rotation_type: isSticky ? 'STICKY' : 'ROTATING',
    ...(isSticky ? { session_duration_minutes: clampStickyMinutes(rule?.durationMinutes, maxMinutes) } : {}),
  };
}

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
export async function fetchDynamicRegions(query = {}) {
  const res = await fetchJson(`/api/v1/dynamic/regions?${buildRegionParams(query)}`);
  return Array.isArray(res?.data) ? res.data : [];
}

/**
 * Fetch user's Mobile 4G/5G Dynamic sub-accounts and remaining GB.
 */
export async function fetchMobileOverview() {
  const res = await fetchJson('/api/v1/mobile');
  return res?.data || { subaccounts: [], remaining_gb: '0.000000', credentials_enabled: false };
}

/**
 * Fetch Mobile 4G/5G region hierarchy (COUNTRY / PROVINCE / CITY).
 */
export async function fetchMobileRegions(query = {}) {
  const res = await fetchJson(`/api/v1/mobile/regions?${buildRegionParams(query)}`);
  return Array.isArray(res?.data) ? res.data : [];
}

/**
 * Fetch user's Unlimited Bandwidth Dynamic accounts.
 */
export async function fetchBandwidthAccounts() {
  const res = await fetchJson('/api/v1/bandwidth/accounts');
  return {
    credentials_enabled: Boolean(res?.data?.credentials_enabled),
    items: Array.isArray(res?.data?.items) ? res.data.items : [],
  };
}

/**
 * Fetch Unlimited Bandwidth exit region hierarchy (229 countries, COUNTRY / PROVINCE / CITY).
 */
export async function fetchBandwidthExitRegions(query = {}) {
  const res = await fetchJson(`/api/v1/bandwidth/exit-regions?${buildRegionParams(query)}`);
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
  const id = assertUuid(subaccountId, 'dynamic sub-account');
  const body = buildCredentialPayload(rule, 120);
  const res = await postCredentialRoute(`/api/v1/dynamic/subaccounts/${id}/credentials`, body);
  return res?.data || null;
}

/**
 * Generate live Mobile 4G/5G Dynamic credentials (supports sticky sessions up to 1440 min / 24h).
 */
export async function fetchMobileCredentials(subaccountId, rule) {
  const id = assertUuid(subaccountId, 'mobile sub-account');
  const body = buildCredentialPayload(rule, 1440);
  const res = await postCredentialRoute(`/api/v1/mobile/subaccounts/${id}/credentials`, body);
  return res?.data || null;
}

/**
 * Generate live Unlimited Bandwidth Dynamic credentials for an active bandwidth account.
 */
export async function fetchBandwidthCredentials(accountId, rule) {
  const id = assertUuid(accountId, 'bandwidth account');
  const body = buildCredentialPayload(rule, 120);
  const res = await postCredentialRoute(`/api/v1/bandwidth/accounts/${id}/credentials`, body);
  return res?.data || null;
}

/**
 * Reveal live Static ISP credentials for a customer's static resource.
 */
export async function fetchStaticCredentials(resourceId) {
  const id = assertUuid(resourceId, 'static resource');
  const res = await postCredentialRoute(`/api/v1/static/resources/${id}/credentials`);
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
