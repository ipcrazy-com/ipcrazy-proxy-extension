/**
 * First-party same-origin bridge scoped strictly to https://ipcrazy.com/*.
 * Relays credential POST requests only to IPCrazy's official credential routes
 * when invoked by this extension's background service worker.
 */

const ALLOWED_CREDENTIAL_ROUTE =
  /^\/api\/v1\/(?:(?:dynamic|mobile)\/subaccounts|bandwidth\/accounts|static\/resources)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/credentials$/i;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (!message || message.type !== 'IPCRAZY_BRIDGE_POST') return false;

  const { path, body } = message;
  if (typeof path !== 'string' || !ALLOWED_CREDENTIAL_ROUTE.test(path)) {
    sendResponse({ ok: false, status: 400, code: 'INVALID_PATH', message: 'Invalid path' });
    return false;
  }

  (async () => {
    try {
      const response = await fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        sendResponse({
          ok: false,
          status: response.status,
          code: payload?.error?.code || payload?.code || 'UNAVAILABLE',
          message: payload?.error?.message || `HTTP ${response.status}`,
        });
        return;
      }
      sendResponse({ ok: true, payload });
    } catch {
      sendResponse({ ok: false, status: 0, code: 'NETWORK', message: 'Network error' });
    }
  })();

  return true;
});
