import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

import {
  isValidHost,
  isValidPort,
  normalizeProtocol,
  parseBulkProxies,
  smartParseProxy,
} from '../extension/src/lib/parser.js';
import {
  AUTH_SLOT_EXHAUSTED_CODE,
  buildAuthSlotKey,
  buildChromeProxyConfig,
  challengerMatchesProxy,
  createTransitionController,
  DEFAULT_BYPASS_LIST,
  INVALID_PROXY_ENDPOINT_CODE,
  normalizeProxyHost,
  parseBypassInput,
  parseStrictPort,
  reconcileRestoredSlotState,
  selectEffectiveProxyHost,
  supportsFqdnAlias,
  UNKNOWN_OCCUPIED_SLOT,
} from '../extension/src/lib/proxy-config.js';
import {
  getActiveCredentials,
  getSessionCredentials,
  setActiveCredentials,
  setSessionCredentials,
} from '../extension/src/lib/storage.js';
import {
  ALLOWED_BRIDGE_PATH,
  fetchBandwidthAccounts,
  fetchBandwidthCredentials,
  fetchBandwidthExitRegions,
  fetchMobileCredentials,
  fetchMobileOverview,
  fetchMobileRegions,
} from '../extension/src/lib/api.js';
import { MESSAGES, SUPPORTED_LOCALES } from '../extension/src/lib/i18n.js';

test('smartParseProxy parses standard URL with auth and #remark', () => {
  const res = smartParseProxy('https://alice:s3cr3t@static.ipcrazy.com:6616#US-Shop');
  assert.deepEqual(res, {
    protocol: 'https',
    host: 'static.ipcrazy.com',
    port: 6616,
    username: 'alice',
    password: 's3cr3t',
    remark: 'US-Shop',
  });
});

test('smartParseProxy normalizes socks5h:// scheme to socks5', () => {
  const res = smartParseProxy('socks5h://u1:p1@gate.ipcrazy.com:2000#Tokyo');
  assert.equal(res.protocol, 'socks5');
  assert.equal(res.host, 'gate.ipcrazy.com');
  assert.equal(res.port, 2000);
  assert.equal(res.username, 'u1');
  assert.equal(res.password, 'p1');
  assert.equal(res.remark, 'Tokyo');
});

test('smartParseProxy parses host:port:user:pass format', () => {
  const res = smartParseProxy('static.ipcrazy.com:6616:myuser:mypa:ss');
  assert.deepEqual(res, {
    protocol: 'http',
    host: 'static.ipcrazy.com',
    port: 6616,
    username: 'myuser',
    password: 'mypa:ss',
    remark: '',
  });
});

test('smartParseProxy parses user:pass@host:port without scheme', () => {
  const res = smartParseProxy('bob:pass123@203.0.113.10:8080');
  assert.equal(res.protocol, 'http');
  assert.equal(res.host, '203.0.113.10');
  assert.equal(res.port, 8080);
  assert.equal(res.username, 'bob');
  assert.equal(res.password, 'pass123');
});

test('smartParseProxy parses cURL commands with -x and -U', () => {
  const res = smartParseProxy(
    'curl -x "http://gate.ipcrazy.com:2000" -U "sub_us_10m:pw999" https://ipcrazy.com/api/v1/ip'
  );
  assert.deepEqual(res, {
    protocol: 'http',
    host: 'gate.ipcrazy.com',
    port: 2000,
    username: 'sub_us_10m',
    password: 'pw999',
    remark: '',
  });
});

test('smartParseProxy parses multi-line key-value blocks (EN & ZH)', () => {
  const res = smartParseProxy(`
    协议: HTTPS
    主机: static.ipcrazy.com
    端口: 6616
    用户名: testuser
    密码: testpass
    备注: Sydney ISP
  `);
  assert.deepEqual(res, {
    protocol: 'https',
    host: 'static.ipcrazy.com',
    port: 6616,
    username: 'testuser',
    password: 'testpass',
    remark: 'Sydney ISP',
  });
});

test('smartParseProxy rejects invalid host or port', () => {
  assert.equal(smartParseProxy('not a proxy at all'), null);
  assert.equal(smartParseProxy('example.com:99999'), null);
  assert.equal(smartParseProxy('999.999.1.1:8080'), null);
  assert.equal(isValidHost('192.168.1.1'), true);
  assert.equal(isValidPort(65535), true);
  assert.equal(isValidPort(0), false);
});

test('parseBulkProxies parses mixed TXT + deduplicates against existing', () => {
  const existing = [{ protocol: 'http', host: 'static.ipcrazy.com', port: 6616, username: 'u1' }];
  const input = [
    '# Comment line',
    'static.ipcrazy.com:6616:u1:p1',
    'http://u2:p2@gate.ipcrazy.com:2000#US-Dyn',
    'http://u2:p2@gate.ipcrazy.com:2000#US-Dyn-Duplicate',
    'socks5://198.51.100.2:1080',
    'bad-line-here',
  ].join('\n');

  const out = parseBulkProxies(input, existing);
  assert.equal(out.items.length, 2);
  assert.equal(out.duplicates, 2);
  assert.equal(out.invalid.length, 1);
  assert.equal(out.items[0].remark, 'US-Dyn');
  assert.equal(out.items[1].protocol, 'socks5');
});

test('parseBulkProxies supports CSV with headers', () => {
  const csv = [
    'host,port,username,password,protocol,remark',
    'static.ipcrazy.com,6616,alice,secret,http,Sydney',
    'gate.ipcrazy.com,2000,bob,pw2,https,US-Rot',
  ].join('\n');
  const out = parseBulkProxies(csv, []);
  assert.equal(out.items.length, 2);
  assert.equal(out.items[0].remark, 'Sydney');
  assert.equal(out.items[1].protocol, 'https');
});

test('buildChromeProxyConfig produces valid fixed_servers config and bypass list', () => {
  const cfg = buildChromeProxyConfig(
    { protocol: 'socks5h', host: 'static.ipcrazy.com', port: 6616 },
    ['*.internal.local']
  );
  assert.equal(cfg.mode, 'fixed_servers');
  assert.equal(cfg.rules.singleProxy.scheme, 'socks5');
  assert.equal(cfg.rules.singleProxy.host, 'static.ipcrazy.com');
  assert.equal(cfg.rules.singleProxy.port, 6616);
  assert.ok(cfg.rules.bypassList.includes('localhost'));
  assert.ok(cfg.rules.bypassList.includes('*.internal.local'));
  assert.deepEqual(buildChromeProxyConfig(null), { mode: 'direct' });
  assert.ok(parseBypassInput('foo.local\nbar.test').includes(DEFAULT_BYPASS_LIST[0]));
  assert.equal(normalizeProtocol('SOCKS5H'), 'socks5');
});

test('normalizeProxyHost, parseStrictPort, and FQDN slot selection isolate same-host HTTP credentials cleanly', () => {
  assert.equal(normalizeProxyHost('STATIC.IPCRAZY.COM'), 'static.ipcrazy.com');
  assert.equal(normalizeProxyHost('2001:db8::1'), '2001:db8::1');
  assert.equal(normalizeProxyHost('[2001:db8::1]'), '2001:db8::1');
  assert.equal(normalizeProxyHost('127.0.0.1'), '127.0.0.1');
  assert.equal(normalizeProxyHost('static.ipcrazy.com.', { allowTrailingDot: true }), 'static.ipcrazy.com.');
  assert.equal(normalizeProxyHost('static.ipcrazy.com.'), null);
  assert.equal(normalizeProxyHost('bad/host'), null);
  assert.equal(normalizeProxyHost('foo..bar'), null);
  assert.equal(normalizeProxyHost('.'), null);
  assert.equal(normalizeProxyHost('0177.0.0.1'), null);
  assert.equal(normalizeProxyHost('127.1'), null);
  assert.equal(normalizeProxyHost('2130706433'), null);
  assert.equal(normalizeProxyHost('fe80::1%eth0'), null);
  assert.equal(normalizeProxyHost(':::'), null);
  assert.equal(normalizeProxyHost('[2001:db8::1'), null);
  assert.equal(normalizeProxyHost('example.com:8080'), null);

  assert.equal(parseStrictPort(6616), 6616);
  assert.equal(parseStrictPort('443'), 443);
  assert.equal(parseStrictPort(true), null);
  assert.equal(parseStrictPort('0x50'), null);
  assert.equal(parseStrictPort('8e1'), null);
  assert.equal(parseStrictPort(1.5), null);
  assert.equal(parseStrictPort(0), null);
  assert.equal(parseStrictPort(65536), null);

  const proxy = { protocol: 'http', host: 'static.ipcrazy.com', port: 6616 };
  assert.equal(buildAuthSlotKey(proxy), 'http://static.ipcrazy.com:6616');
  assert.equal(buildAuthSlotKey({ protocol: 'https', host: 'static.ipcrazy.com', port: 6616 }), 'https://static.ipcrazy.com:6616');
  assert.equal(buildAuthSlotKey({ protocol: 'socks5', host: 'static.ipcrazy.com', port: 6616 }), null);
  assert.equal(buildAuthSlotKey({ protocol: 'http', host: '127.0.0.1', port: 6616 }), 'http://127.0.0.1:6616');
  assert.equal(supportsFqdnAlias(proxy), true);
  assert.equal(supportsFqdnAlias({ protocol: 'https', host: 'static.ipcrazy.com', port: 6616 }), false);
  assert.equal(supportsFqdnAlias({ protocol: 'http', host: '127.0.0.1', port: 6616 }), false);

  // Anonymous before any auth -> bare host, does not lock slot
  const anon0 = selectEffectiveProxyHost(proxy, '', null);
  assert.equal(anon0.ok, true);
  assert.equal(anon0.effectiveHost, 'static.ipcrazy.com');
  assert.equal(anon0.nextSlotState.bare, null);

  // Slot 1: Canada -> bare host
  const s1 = selectEffectiveProxyHost(proxy, 'hash_ca', anon0.nextSlotState);
  assert.equal(s1.ok, true);
  assert.equal(s1.effectiveHost, 'static.ipcrazy.com');

  // Authenticated -> Anonymous uses unoccupied fqdn slot (never leaks Canada creds!)
  const anon1 = selectEffectiveProxyHost(proxy, '', s1.nextSlotState);
  assert.equal(anon1.ok, true);
  assert.equal(anon1.effectiveHost, 'static.ipcrazy.com.');
  assert.equal(anon1.nextSlotState.fqdn, null);

  // Slot 2: Australia on same host:port -> trailing-dot FQDN
  const s2 = selectEffectiveProxyHost(proxy, 'hash_au', s1.nextSlotState);
  assert.equal(s2.ok, true);
  assert.equal(s2.effectiveHost, 'static.ipcrazy.com.');

  // Switch back to Canada -> reuses bare host slot
  const s3 = selectEffectiveProxyHost(proxy, 'hash_ca', s2.nextSlotState);
  assert.equal(s3.ok, true);
  assert.equal(s3.effectiveHost, 'static.ipcrazy.com');

  // 3rd distinct account C on same host:port -> FAIL CLOSED (never silently reuse A!)
  const sThird = selectEffectiveProxyHost(proxy, 'hash_de', s2.nextSlotState);
  assert.equal(sThird.ok, false);
  assert.equal(sThird.code, AUTH_SLOT_EXHAUSTED_CODE);

  // Anonymous after both slots locked -> FAIL CLOSED (never send A or B creds!)
  const anonExhausted = selectEffectiveProxyHost(proxy, '', s2.nextSlotState);
  assert.equal(anonExhausted.ok, false);
  assert.equal(anonExhausted.code, AUTH_SLOT_EXHAUSTED_CODE);

  // Single-slot IP literal or HTTPS: 1st account OK, 2nd account or anonymous FAIL CLOSED
  const ipProxy = { protocol: 'http', host: '127.0.0.1', port: 8080 };
  const ip1 = selectEffectiveProxyHost(ipProxy, 'hash_a', null);
  assert.equal(ip1.ok, true);
  assert.equal(ip1.effectiveHost, '127.0.0.1');
  assert.equal(selectEffectiveProxyHost(ipProxy, 'hash_b', ip1.nextSlotState).ok, false);
  assert.equal(selectEffectiveProxyHost(ipProxy, '', ip1.nextSlotState).ok, false);
});

test('setSessionCredentials serializes concurrent RMW and aborts superseded writes after async get', async () => {
  const prevChrome = globalThis.chrome;
  const backing = {};
  let releaseFirstGet;
  let getCount = 0;

  globalThis.chrome = {
    storage: {
      session: {
        async get(key) {
          getCount += 1;
          if (getCount === 1) {
            await new Promise((r) => {
              releaseFirstGet = r;
            });
          }
          return { [key]: backing[key] ? structuredClone(backing[key]) : undefined };
        },
        async set(patch) {
          Object.assign(backing, structuredClone(patch));
        },
      },
    },
  };

  try {
    let staleValid = true;
    const pStale = setSessionCredentials('k1', { username: 'stale' }, () => staleValid);
    const pFresh = setSessionCredentials('k2', { username: 'fresh' }, () => true);

    // Wait a microtask so pStale is paused inside store.get(), then supersede it
    await new Promise((r) => setTimeout(r, 5));
    staleValid = false;
    releaseFirstGet();

    const [rStale, rFresh] = await Promise.all([pStale, pFresh]);
    assert.equal(rStale, false);
    assert.equal(rFresh, true);
    assert.equal(await getSessionCredentials('k1'), null);
    assert.deepEqual(await getSessionCredentials('k2'), { username: 'fresh' });
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('service-worker rolls back activeProxy & activeCreds when chrome.proxy.settings.set or clear rejects', async () => {
  const prevChrome = globalThis.chrome;
  const localStore = {
    localProxies: [
      { id: 'pA', remark: 'A', protocol: 'http', host: 'proxy-a.example', port: 8080, username: 'ua', password: 'pa' },
      { id: 'pB', remark: 'B', protocol: 'http', host: 'proxy-b.example', port: 8080, username: 'ub', password: 'pb' },
    ],
    dynamicRules: [],
    recent: [],
    activeProxy: null,
    lastExitCheck: null,
    settings: { locale: 'en', bypassList: ['localhost'] },
  };
  const sessionStore = {};
  let failSet = false;
  let failClear = false;
  let messageHandler = null;

  globalThis.chrome = {
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const k of Array.isArray(keys) ? keys : [keys]) out[k] = structuredClone(localStore[k]);
          return out;
        },
        async set(patch) {
          Object.assign(localStore, structuredClone(patch));
        },
        async remove(key) {
          delete localStore[key];
        },
      },
      session: {
        async get(key) {
          return { [key]: sessionStore[key] ? structuredClone(sessionStore[key]) : undefined };
        },
        async set(patch) {
          Object.assign(sessionStore, structuredClone(patch));
        },
        async remove(key) {
          delete sessionStore[key];
        },
      },
    },
    proxy: {
      settings: {
        async set() {
          if (failSet) throw new Error('settings.set rejected');
        },
        async clear() {
          if (failClear) throw new Error('settings.clear rejected');
        },
      },
      onProxyError: { addListener() {} },
    },
    action: {
      async setBadgeText() {
        if (pauseBadge) {
          if (badgeEntered) badgeEntered();
          await new Promise((r) => {
            releaseBadge = r;
          });
        }
      },
      async setBadgeBackgroundColor() {},
      async setBadgeTextColor() {},
      async setTitle() {},
    },
    webRequest: { onAuthRequired: { addListener() {} } },
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: {
        addListener(fn) {
          messageHandler = fn;
        },
      },
    },
  };

  const sendMsg = (msg) =>
    new Promise((resolve) => {
      messageHandler(msg, {}, resolve);
    });

  try {
    await import(`../extension/src/background/service-worker.js?test=${Date.now()}`);
    assert.ok(messageHandler, 'onMessage listener should register');

    // Connect A succeeds
    const resA = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pA' });
    assert.equal(resA.ok, true);
    assert.equal(localStore.activeProxy.id, 'pA');
    assert.equal(sessionStore.activeCreds.username, 'ua');

    // Connect B fails in chrome.proxy.settings.set -> must roll back to A!
    failSet = true;
    const resB = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pB' });
    assert.equal(resB.ok, false);
    assert.equal(localStore.activeProxy.id, 'pA');
    assert.equal(sessionStore.activeCreds.username, 'ua');
    failSet = false;

    // Disconnect fails in chrome.proxy.settings.clear -> must roll back to A!
    failClear = true;
    const resDisc = await sendMsg({ type: 'DISCONNECT' });
    assert.equal(resDisc.ok, false);
    assert.equal(localStore.activeProxy.id, 'pA');
    assert.equal(sessionStore.activeCreds.username, 'ua');
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('reconcileRestoredSlotState preserves effectiveHost on update and resets cleanly on startup', () => {
  const proxy = { protocol: 'http', host: 'static.ipcrazy.com', port: 6616 };

  // Extension update while B is active on trailing-dot slot and session ledger was wiped
  const updB = reconcileRestoredSlotState(proxy, 'hash_b', 'static.ipcrazy.com.', null, {
    preserveSessionHistory: true,
  });
  assert.equal(updB.ok, true);
  assert.equal(updB.effectiveHost, 'static.ipcrazy.com.');
  assert.deepEqual(updB.nextSlotState, { bare: UNKNOWN_OCCUPIED_SLOT, fqdn: 'hash_b' });
  // Subsequent 3rd account or anonymous must fail closed
  assert.equal(selectEffectiveProxyHost(proxy, 'hash_c', updB.nextSlotState).code, AUTH_SLOT_EXHAUSTED_CODE);
  assert.equal(selectEffectiveProxyHost(proxy, '', updB.nextSlotState).code, AUTH_SLOT_EXHAUSTED_CODE);

  // Extension update while Anonymous is active on trailing-dot slot
  const updAnon = reconcileRestoredSlotState(proxy, '', 'static.ipcrazy.com.', null, {
    preserveSessionHistory: true,
  });
  assert.equal(updAnon.ok, true);
  assert.equal(updAnon.effectiveHost, 'static.ipcrazy.com.');
  assert.deepEqual(updAnon.nextSlotState, { bare: UNKNOWN_OCCUPIED_SLOT, fqdn: null });

  // Extension update while A is active on bare slot -> conservatively locks fqdn slot
  const updA = reconcileRestoredSlotState(proxy, 'hash_a', 'static.ipcrazy.com', null, {
    preserveSessionHistory: true,
  });
  assert.equal(updA.ok, true);
  assert.equal(updA.effectiveHost, 'static.ipcrazy.com');
  assert.deepEqual(updA.nextSlotState, { bare: 'hash_a', fqdn: UNKNOWN_OCCUPIED_SLOT });

  // Fresh browser startup -> Chrome HttpAuthCache is empty, resets to bare slot cleanly
  const bootB = reconcileRestoredSlotState(proxy, 'hash_b', 'static.ipcrazy.com.', null, {
    preserveSessionHistory: false,
  });
  assert.equal(bootB.ok, true);
  assert.equal(bootB.effectiveHost, 'static.ipcrazy.com');
  assert.deepEqual(bootB.nextSlotState, { bare: 'hash_b', fqdn: null });
});

test('service-worker preserves slot on onInstalled update, fails closed on session storage error, and rolls back boot restore', async () => {
  const prevChrome = globalThis.chrome;
  const localStore = {
    localProxies: [
      { id: 'pA', remark: 'A', protocol: 'http', host: 'static.ipcrazy.com', port: 6616, username: 'ua', password: 'pa' },
      { id: 'pB', remark: 'B', protocol: 'http', host: 'static.ipcrazy.com', port: 6616, username: 'ub', password: 'pb' },
      { id: 'pC', remark: 'C', protocol: 'http', host: 'static.ipcrazy.com', port: 6616, username: 'uc', password: 'pc' },
      { id: 'pAnon', remark: 'Anon', protocol: 'http', host: 'static.ipcrazy.com', port: 6616, username: '', password: '' },
    ],
    dynamicRules: [],
    recent: [],
    activeProxy: null,
    lastExitCheck: null,
    settings: { locale: 'en', bypassList: ['localhost'] },
  };
  let sessionStore = {};
  let failSessionSetKey = null;
  let disableSession = false;
  let failSet = false;
  let failClear = false;
  const appliedConfigs = [];
  let messageHandler = null;
  let installedHandler = null;
  let startupHandler = null;

  const sessionApi = {
    async get(key) {
      return { [key]: sessionStore[key] ? structuredClone(sessionStore[key]) : undefined };
    },
    async set(patch) {
      if (failSessionSetKey && Object.prototype.hasOwnProperty.call(patch, failSessionSetKey)) {
        throw new Error(`session.set rejected for ${failSessionSetKey}`);
      }
      Object.assign(sessionStore, structuredClone(patch));
    },
    async remove(key) {
      delete sessionStore[key];
    },
  };

  globalThis.chrome = {
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const k of Array.isArray(keys) ? keys : [keys]) out[k] = structuredClone(localStore[k]);
          return out;
        },
        async set(patch) {
          Object.assign(localStore, structuredClone(patch));
        },
        async remove(key) {
          delete localStore[key];
        },
      },
      get session() {
        return disableSession ? undefined : sessionApi;
      },
    },
    proxy: {
      settings: {
        async set(arg) {
          if (failSet) throw new Error('settings.set rejected');
          appliedConfigs.push(structuredClone(arg));
        },
        async clear() {
          if (failClear) throw new Error('settings.clear rejected');
        },
      },
      onProxyError: { addListener() {} },
    },
    action: {
      async setBadgeText() {
        if (pauseBadge) {
          if (badgeEntered) badgeEntered();
          await new Promise((r) => {
            releaseBadge = r;
          });
        }
      },
      async setBadgeBackgroundColor() {},
      async setBadgeTextColor() {},
      async setTitle() {},
    },
    webRequest: { onAuthRequired: { addListener() {} } },
    runtime: {
      onInstalled: {
        addListener(fn) {
          installedHandler = fn;
        },
      },
      onStartup: {
        addListener(fn) {
          startupHandler = fn;
        },
      },
      onMessage: {
        addListener(fn) {
          messageHandler = fn;
        },
      },
    },
  };

  const sendMsg = (msg) =>
    new Promise((resolve) => {
      messageHandler(msg, {}, resolve);
    });

  try {
    // Load instance 1 to connect A (bare) -> B (trailing-dot)
    await import(`../extension/src/background/service-worker.js?r5a=${Date.now()}`);
    assert.equal((await sendMsg({ type: 'CONNECT_LOCAL', id: 'pA' })).data.effectiveHost, 'static.ipcrazy.com');
    assert.equal((await sendMsg({ type: 'CONNECT_LOCAL', id: 'pB' })).data.effectiveHost, 'static.ipcrazy.com.');

    // Simulate extension update while Chrome stays open: session storage wiped, fresh SW module loaded
    sessionStore = {};
    appliedConfigs.length = 0;
    await import(`../extension/src/background/service-worker.js?r5b=${Date.now()}`);
    installedHandler({ reason: 'update' });
    await new Promise((r) => setTimeout(r, 40));

    // Must keep B on 'static.ipcrazy.com.' (NEVER remap back to bare 'static.ipcrazy.com'!)
    assert.equal(appliedConfigs.at(-1).value.rules.singleProxy.host, 'static.ipcrazy.com.');
    assert.equal(localStore.activeProxy.effectiveHost, 'static.ipcrazy.com.');
    assert.equal(sessionStore.fqdnAuthSlots['http://static.ipcrazy.com:6616'].bare, UNKNOWN_OCCUPIED_SLOT);

    // After update restore, C and Anonymous MUST fail closed (cannot steal unknown bare slot)
    const cAfterUpd = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pC' });
    assert.equal(cAfterUpd.ok, false);
    assert.equal(cAfterUpd.code, AUTH_SLOT_EXHAUSTED_CODE);
    const anonAfterUpd = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pAnon' });
    assert.equal(anonAfterUpd.ok, false);
    assert.equal(anonAfterUpd.code, AUTH_SLOT_EXHAUSTED_CODE);

    // Simulate boot restore failure (settings.set rejects) -> must roll back activeProxy, creds & slot ledger
    sessionStore = {};
    localStore.activeProxy = {
      id: 'pB',
      source: 'local',
      name: 'B',
      protocol: 'http',
      host: 'static.ipcrazy.com',
      port: 6616,
      effectiveHost: 'static.ipcrazy.com.',
      hasAuth: true,
    };
    await import(`../extension/src/background/service-worker.js?r5c=${Date.now()}`);
    failSet = true;
    installedHandler({ reason: 'update' });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(localStore.activeProxy.effectiveHost, 'static.ipcrazy.com.');
    assert.equal(sessionStore.fqdnAuthSlots?.['http://static.ipcrazy.com:6616'], undefined);
    failSet = false;

    // Simulate deleted local profile on boot when settings.clear rejects -> must roll back activeProxy!
    localStore.activeProxy = {
      id: 'deleted-id',
      source: 'local',
      name: 'Deleted',
      protocol: 'http',
      host: 'static.ipcrazy.com',
      port: 6616,
      hasAuth: false,
    };
    failClear = true;
    startupHandler();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(localStore.activeProxy.id, 'deleted-id');
    failClear = false;

    // Simulate missing/failing chrome.storage.session -> CONNECT_LOCAL MUST fail closed without calling settings.set!
    localStore.activeProxy = null;
    sessionStore = {};
    appliedConfigs.length = 0;
    disableSession = true;
    const resNoSession = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pA' });
    assert.equal(resNoSession.ok, false);
    assert.equal(appliedConfigs.length, 0);
    assert.equal(localStore.activeProxy, null);
    disableSession = false;

    // Simulate fqdnAuthSlots write failure -> MUST fail closed without calling settings.set!
    failSessionSetKey = 'fqdnAuthSlots';
    const resSlotFail = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pA' });
    assert.equal(resSlotFail.ok, false);
    assert.equal(appliedConfigs.length, 0);
    assert.equal(localStore.activeProxy, null);

    // Simulate activeCreds write failure -> MUST roll back fqdnAuthSlots & activeProxy without calling settings.set!
    failSessionSetKey = 'activeCreds';
    const resCredsFail = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pA' });
    assert.equal(resCredsFail.ok, false);
    assert.equal(appliedConfigs.length, 0);
    assert.equal(localStore.activeProxy, null);
    assert.equal(sessionStore.fqdnAuthSlots?.['http://static.ipcrazy.com:6616'], undefined);
    failSessionSetKey = null;
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('storage & auth handler never fall back to local storage, reject stale creds after disconnect, fail closed on storage errors, and survive pushRecent failure', async () => {
  const prevChrome = globalThis.chrome;
  const localStore = {
    localProxies: [
      { id: 'pSocks', remark: 'Socks', protocol: 'socks5', host: 'gate.ipcrazy.com', port: 2000, username: 'us', password: 'ps' },
      { id: 'pHttp', remark: 'Http', protocol: 'http', host: 'static.ipcrazy.com', port: 6616, username: 'ua', password: 'pa' },
    ],
    dynamicRules: [],
    recent: [],
    activeProxy: null,
    lastExitCheck: null,
    settings: { locale: 'en', bypassList: ['localhost'] },
  };
  const sessionStore = {};
  let disableSession = false;
  let failSessionGetKey = null;
  let failRecentWrite = false;
  const localWrites = [];
  const appliedConfigs = [];
  let messageHandler = null;
  let authHandler = null;

  const sessionApi = {
    async get(key) {
      if (failSessionGetKey && key === failSessionGetKey) {
        throw new Error(`session.get failed for ${key}`);
      }
      return { [key]: sessionStore[key] ? structuredClone(sessionStore[key]) : undefined };
    },
    async set(patch) {
      Object.assign(sessionStore, structuredClone(patch));
    },
    async remove(key) {
      delete sessionStore[key];
    },
  };

  globalThis.chrome = {
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const k of Array.isArray(keys) ? keys : [keys]) out[k] = structuredClone(localStore[k]);
          return out;
        },
        async set(patch) {
          if (failRecentWrite && Object.prototype.hasOwnProperty.call(patch, 'recent')) {
            throw new Error('quota exceeded writing recent');
          }
          localWrites.push(structuredClone(patch));
          Object.assign(localStore, structuredClone(patch));
        },
        async remove(key) {
          delete localStore[key];
        },
      },
      get session() {
        return disableSession ? undefined : sessionApi;
      },
    },
    proxy: {
      settings: {
        async set(arg) {
          appliedConfigs.push(structuredClone(arg));
        },
        async clear() {},
      },
      onProxyError: { addListener() {} },
    },
    action: {
      async setBadgeText() {
        if (pauseBadge) {
          if (badgeEntered) badgeEntered();
          await new Promise((r) => {
            releaseBadge = r;
          });
        }
      },
      async setBadgeBackgroundColor() {},
      async setBadgeTextColor() {},
      async setTitle() {},
    },
    webRequest: {
      onAuthRequired: {
        addListener(fn) {
          authHandler = fn;
        },
      },
    },
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: {
        addListener(fn) {
          messageHandler = fn;
        },
      },
    },
  };

  const sendMsg = (msg) =>
    new Promise((resolve) => {
      messageHandler(msg, {}, resolve);
    });

  const triggerAuth = (details) =>
    new Promise((resolve) => {
      authHandler(details, resolve);
    });

  try {
    await import(`../extension/src/background/service-worker.js?r6=${Date.now()}`);
    assert.ok(authHandler, 'onAuthRequired listener should register');

    // 1. Missing chrome.storage.session must NEVER write credentials to chrome.storage.local (including SOCKS5!)
    disableSession = true;
    await assert.rejects(() => getSessionCredentials('k'), /session/i);
    await assert.rejects(() => setSessionCredentials('k', { username: 'u' }), /session/i);
    await assert.rejects(() => setActiveCredentials({ username: 'u', password: 'p' }), /session/i);
    await assert.rejects(() => getActiveCredentials(), /session/i);
    const socksRes = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pSocks' });
    assert.equal(socksRes.ok, false);
    assert.equal(appliedConfigs.length, 0);
    assert.equal(localStore.activeCreds, undefined);
    assert.equal(localStore.sessionCreds, undefined);
    assert.equal(localWrites.some((w) => 'activeCreds' in w || 'sessionCreds' in w), false);
    disableSession = false;

    // 2. Post-commit pushRecent() failure must NOT report connection failure after proxy is committed
    failRecentWrite = true;
    const httpRes = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pHttp' });
    assert.equal(httpRes.ok, true);
    assert.equal(appliedConfigs.length, 1);
    assert.equal(localStore.activeProxy.id, 'pHttp');
    failRecentWrite = false;

    // 3. Stale session.activeCreds left after activeProxy cleared must NOT be served; managed endpoint cancels
    localStore.activeProxy = null;
    assert.equal(await getActiveCredentials(), null);
    const staleAuth = await triggerAuth({
      isProxy: true,
      requestId: 'req-stale-1',
      challenger: { host: 'static.ipcrazy.com', port: 6616 },
    });
    assert.deepEqual(staleAuth, { cancel: true });

    // Unmanaged 3rd-party proxy with healthy storage still passes through `{}`
    const thirdPartyAuth = await triggerAuth({
      isProxy: true,
      requestId: 'req-corp-1',
      challenger: { host: 'corp-proxy.internal', port: 3128 },
    });
    assert.deepEqual(thirdPartyAuth, {});

    // 4. Storage read failures in onAuthRequired (activeCreds or managedProxyEndpoints) MUST fail closed ({ cancel: true })
    failSessionGetKey = 'activeCreds';
    const errCredsAuth = await triggerAuth({
      isProxy: true,
      requestId: 'req-err-1',
      challenger: { host: 'static.ipcrazy.com', port: 6616 },
    });
    assert.deepEqual(errCredsAuth, { cancel: true });

    failSessionGetKey = 'managedProxyEndpoints';
    const errManagedAuth = await triggerAuth({
      isProxy: true,
      requestId: 'req-err-2',
      challenger: { host: 'static.ipcrazy.com', port: 6616 },
    });
    assert.deepEqual(errManagedAuth, { cancel: true });
    failSessionGetKey = null;
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('challengerMatchesProxy binds 407 auth strictly to active effective host and port', () => {
  const activeBare = { host: 'static.ipcrazy.com', effectiveHost: 'static.ipcrazy.com', port: 6616 };
  const activeFqdn = { host: 'static.ipcrazy.com', effectiveHost: 'static.ipcrazy.com.', port: 6616 };
  assert.equal(challengerMatchesProxy({ host: 'STATIC.IPCRAZY.COM', port: 6616 }, activeBare), true);
  assert.equal(challengerMatchesProxy({ host: 'static.ipcrazy.com.', port: 6616 }, activeBare), false);
  assert.equal(challengerMatchesProxy({ host: 'static.ipcrazy.com.', port: 6616 }, activeFqdn), true);
  assert.equal(challengerMatchesProxy({ host: 'gate.ipcrazy.com', port: 6616 }, activeBare), false);
  assert.equal(challengerMatchesProxy({ host: 'static.ipcrazy.com', port: 2000 }, activeBare), false);
  assert.equal(
    challengerMatchesProxy({ host: '[2001:db8::1]', port: 8080 }, { host: '2001:db8::1', port: 8080 }),
    true
  );
  assert.equal(challengerMatchesProxy(null, activeBare), false);
});

test('createTransitionController serializes transitions and invalidates superseded intents', async () => {
  const ctrl = createTransitionController();
  const events = [];
  const g1 = ctrl.nextIntent();
  const p1 = ctrl.enqueue(async () => {
    events.push('start-1');
    await new Promise((r) => setTimeout(r, 25));
    events.push(`end-1:current=${ctrl.isCurrent(g1)}`);
  });
  const g2 = ctrl.nextIntent();
  const p2 = ctrl.enqueue(async () => {
    events.push(`run-2:current=${ctrl.isCurrent(g2)}`);
  });
  await Promise.all([p1, p2]);
  assert.deepEqual(events, ['start-1', 'end-1:current=false', 'run-2:current=true']);
  assert.equal(ctrl.hasUserIntent(), true);

  // A failing queued transition must not poison subsequent transitions
  await assert.rejects(() => ctrl.enqueue(async () => { throw new Error('boom'); }), /boom/);
  const ok = await ctrl.enqueue(async () => 'recovered');
  assert.equal(ok, 'recovered');
});

test('all 8 UI locales have complete translation keys', () => {
  assert.equal(SUPPORTED_LOCALES.length, 8);
  const enKeys = Object.keys(MESSAGES.en).sort();
  for (const { code } of SUPPORTED_LOCALES) {
    assert.ok(MESSAGES[code], `Missing MESSAGES.${code}`);
    assert.deepEqual(Object.keys(MESSAGES[code]).sort(), enKeys, `Locale ${code} key mismatch`);
  }
});

test('manifest.json and all 8 Chrome _locales are valid and icons exist', () => {
  const extDir = path.join(REPO_ROOT, 'extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.equal(manifest.version, pkg.version, 'manifest.json and package.json versions must match');
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('proxy'));
  assert.ok(manifest.permissions.includes('webRequestAuthProvider'));
  assert.ok(!manifest.permissions.includes('browsingData'), 'Must not require browsingData permission');
  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(extDir, iconPath)), `Missing icon ${iconPath}`);
  }
  const localeDirs = fs.readdirSync(path.join(extDir, '_locales'));
  assert.equal(localeDirs.length, 8);
  for (const loc of localeDirs) {
    const msgs = JSON.parse(fs.readFileSync(path.join(extDir, '_locales', loc, 'messages.json'), 'utf8'));
    assert.ok(msgs.extName?.message);
    assert.ok(msgs.extName.message.length <= 75, `${loc} extName exceeds 75 chars`);
    assert.ok(msgs.extDescription?.message);
    assert.ok(msgs.extDescription.message.length <= 132, `${loc} extDescription exceeds 132 chars`);
  }
});

test('api.js and bridge.js allowlists permit dynamic, mobile, bandwidth, and static credentials strictly', () => {
  const uuid = '11111111-2222-3333-4444-555555555555';
  const allowed = [
    `/api/v1/dynamic/subaccounts/${uuid}/credentials`,
    `/api/v1/mobile/subaccounts/${uuid}/credentials`,
    `/api/v1/bandwidth/accounts/${uuid}/credentials`,
    `/api/v1/static/resources/${uuid}/credentials`,
  ];
  const disallowed = [
    '/api/v1/wallet/topups',
    `/api/v1/mobile/subaccounts/not-a-uuid/credentials`,
    `/api/v1/mobile/subaccounts/------------------------------------/credentials`,
    `/api/v1/bandwidth/accounts/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/credentials`,
    `/api/v1/bandwidth/accounts/${uuid}/note`,
    `/api/v1/bandwidth/subaccounts/${uuid}/credentials`,
    `/api/v1/mobile/subaccounts/${uuid}/credentials?x=1`,
    `/api/v1/dynamic/subaccounts/../../admin/credentials`,
  ];

  const bridgeSrc = fs.readFileSync(path.join(REPO_ROOT, 'extension/src/content/bridge.js'), 'utf8');
  const match = bridgeSrc.match(/const ALLOWED_CREDENTIAL_ROUTE =\s*(\/[^\n]+\/i);/);
  assert.ok(match, 'bridge.js must define ALLOWED_CREDENTIAL_ROUTE');
  const bridgeRegex = new RegExp(match[1].slice(1, -2), 'i');

  for (const route of allowed) {
    assert.equal(ALLOWED_BRIDGE_PATH.test(route), true, `api.js should allow ${route}`);
    assert.equal(bridgeRegex.test(route), true, `bridge.js should allow ${route}`);
  }
  for (const route of disallowed) {
    assert.equal(ALLOWED_BRIDGE_PATH.test(route), false, `api.js must reject ${route}`);
    assert.equal(bridgeRegex.test(route), false, `bridge.js must reject ${route}`);
  }
});

test('Mobile 4G/5G and Unlimited Bandwidth API clients clamp durations, validate UUIDs, and fall back to bridge on 403', async () => {
  const prevFetch = globalThis.fetch;
  const prevChrome = globalThis.chrome;
  const fetchCalls = [];
  const bridgeCalls = [];
  const subId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const bwId = '11111111-2222-3333-4444-555555555555';

  globalThis.fetch = async (url, init = {}) => {
    fetchCalls.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined });
    if (String(url).endsWith('/api/v1/mobile')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { data: { remaining_gb: '12.500000', credentials_enabled: true, subaccounts: [{ id: subId, name: 'mob-1', status: 'active', enabled: true, used_gb: '1.5', remaining_gb: '11.0' }] } };
        },
      };
    }
    if (String(url).includes('/api/v1/mobile/regions')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { data: [{ region_code: 'US', name: '美国', level: 'COUNTRY', has_children: true }] };
        },
      };
    }
    if (String(url).endsWith('/api/v1/bandwidth/accounts')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { data: { credentials_enabled: true, items: [{ id: bwId, gateway_region_code: 'US', gateway_region_name_en: 'United States', gateway_region_name_zh: '美国', bandwidth_mbps: 200, status: 'active', host: 'bw.ipcrazy.com', http_port: 8000, socks5_port: 9000, expire_time: '2099-01-01T00:00:00.000Z' }] } };
        },
      };
    }
    if (String(url).includes('/api/v1/bandwidth/exit-regions')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return { data: [{ region_code: 'JP', name: 'Japan', level: 'COUNTRY', has_children: true }] };
        },
      };
    }
    // Simulate backend CSRF origin check 403 FORBIDDEN on direct POST -> triggers tab bridge fallback
    if (init.method === 'POST') {
      return {
        ok: false,
        status: 403,
        async json() {
          return { error: { code: 'FORBIDDEN', message: 'Invalid origin' } };
        },
      };
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  globalThis.chrome = {
    tabs: {
      async query() {
        return [{ id: 77 }];
      },
      async sendMessage(_tabId, msg) {
        bridgeCalls.push(msg);
        if (msg.path.includes('/mobile/')) {
          return {
            ok: true,
            payload: {
              data: {
                host: 'mobile.ipcrazy.com',
                http_port: 2000,
                socks5_port: 3000,
                username: 'mob_u1',
                password: 'mob_p1',
                country_code: 'US',
                rotation_type: 'STICKY',
                session_duration_minutes: 1440,
              },
            },
          };
        }
        return {
          ok: true,
          payload: {
            data: {
              host: 'bw.ipcrazy.com',
              entry_ip: null,
              http_port: 8000,
              socks5_port: 9000,
              username: 'bw_u1',
              password: 'bw_p1',
            },
          },
        };
      },
    },
  };

  try {
    const mob = await fetchMobileOverview();
    assert.equal(mob.subaccounts.length, 1);
    const mobRegs = await fetchMobileRegions({ level: 'COUNTRY', locale: 'zh' });
    assert.equal(mobRegs[0].region_code, 'US');
    assert.ok(fetchCalls.some((c) => c.url.includes('/api/v1/mobile/regions?level=COUNTRY&locale=zh')));

    const bw = await fetchBandwidthAccounts();
    assert.equal(bw.items.length, 1);
    assert.equal(bw.items[0].bandwidth_mbps, 200);
    const bwRegs = await fetchBandwidthExitRegions({ level: 'COUNTRY', locale: 'en' });
    assert.equal(bwRegs[0].region_code, 'JP');

    // Mobile allows up to 1440m (clamps 2000 -> 1440) and uses bridge fallback
    const mobCreds = await fetchMobileCredentials(subId, {
      countryCode: 'US',
      rotationType: 'STICKY',
      durationMinutes: 2000,
    });
    assert.equal(mobCreds.host, 'mobile.ipcrazy.com');
    assert.equal(bridgeCalls[0].path, `/api/v1/mobile/subaccounts/${subId}/credentials`);
    assert.equal(bridgeCalls[0].body.session_duration_minutes, 1440);

    // Bandwidth clamps sticky duration to 120m and uses bridge fallback
    const bwCreds = await fetchBandwidthCredentials(bwId, {
      countryCode: 'JP',
      rotationType: 'STICKY',
      durationMinutes: 500,
    });
    assert.equal(bwCreds.host, 'bw.ipcrazy.com');
    assert.equal(bridgeCalls[1].path, `/api/v1/bandwidth/accounts/${bwId}/credentials`);
    assert.equal(bridgeCalls[1].body.session_duration_minutes, 120);

    // Invalid UUIDs rejected before any network call
    await assert.rejects(() => fetchMobileCredentials('bad-id', { rotationType: 'ROTATING' }), /Invalid mobile sub-account ID/);
    await assert.rejects(() => fetchBandwidthCredentials('../admin', { rotationType: 'ROTATING' }), /Invalid bandwidth account ID/);
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.chrome = prevChrome;
  }
});

test('service-worker handles SYNC_ACCOUNT, GET_REGIONS, CONNECT_MOBILE_RULE, and CONNECT_BANDWIDTH_RULE end-to-end', async () => {
  const prevFetch = globalThis.fetch;
  const prevChrome = globalThis.chrome;
  const mobSubId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const bwAccId = '11111111-2222-3333-4444-555555555555';
  const localStore = {
    localProxies: [],
    dynamicRules: [],
    mobileRules: [],
    bandwidthRules: [],
    recent: [],
    activeProxy: null,
    lastExitCheck: null,
    settings: { locale: 'en', bypassList: ['localhost'] },
  };
  const sessionStore = {};
  const appliedConfigs = [];
  let messageHandler = null;
  let authHandler = null;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith('/api/v1/me')) {
      return { ok: true, status: 200, async json() { return { data: { id: 'u1', email: 'qa@ipcrazy.com' } }; } };
    }
    if (u.endsWith('/api/v1/dynamic')) {
      return { ok: true, status: 200, async json() { return { data: { remaining_gb: '5.0', subaccounts: [] } }; } };
    }
    if (u.endsWith('/api/v1/mobile')) {
      return { ok: true, status: 200, async json() { return { data: { remaining_gb: '9.5', subaccounts: [{ id: mobSubId, name: 'm-sub', status: 'active', enabled: true, used_gb: '0.5', remaining_gb: '9.5' }] } }; } };
    }
    if (u.endsWith('/api/v1/bandwidth/accounts')) {
      return { ok: true, status: 200, async json() { return { data: { credentials_enabled: true, items: [{ id: bwAccId, gateway_region_code: 'US', gateway_region_name_en: 'United States', gateway_region_name_zh: '美国', bandwidth_mbps: 200, status: 'active', host: 'bw.ipcrazy.com', http_port: 8000, socks5_port: 9000, expire_time: '2099-01-01T00:00:00.000Z' }] } }; } };
    }
    if (u.includes('/api/v1/static/resources')) {
      return { ok: true, status: 200, async json() { return { data: { items: [] } }; } };
    }
    if (u.includes('/api/v1/mobile/regions')) {
      return { ok: true, status: 200, async json() { return { data: [{ region_code: 'US', name: 'United States', level: 'COUNTRY', has_children: true }] }; } };
    }
    if (u.includes('/api/v1/bandwidth/exit-regions')) {
      return { ok: true, status: 200, async json() { return { data: [{ region_code: 'DE', name: 'Germany', level: 'COUNTRY', has_children: false }] }; } };
    }
    if (u.endsWith(`/api/v1/mobile/subaccounts/${mobSubId}/credentials`) && init.method === 'POST') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: {
              host: 'mobile.ipcrazy.com',
              http_port: 2000,
              socks5_port: 3000,
              username: 'mob_user_24h',
              password: 'mob_pass_24h',
              country_code: 'US',
              rotation_type: 'STICKY',
              session_duration_minutes: 1440,
            },
          };
        },
      };
    }
    if (u.endsWith(`/api/v1/bandwidth/accounts/${bwAccId}/credentials`) && init.method === 'POST') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: {
              host: 'bw.ipcrazy.com',
              entry_ip: null,
              http_port: 8000,
              socks5_port: 9000,
              username: 'bw_user_de',
              password: 'bw_pass_de',
            },
          };
        },
      };
    }
    throw new Error(`Unexpected fetch URL in SW test: ${u}`);
  };

  globalThis.chrome = {
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const k of Array.isArray(keys) ? keys : [keys]) out[k] = structuredClone(localStore[k]);
          return out;
        },
        async set(patch) {
          Object.assign(localStore, structuredClone(patch));
        },
        async remove(key) {
          delete localStore[key];
        },
      },
      session: {
        async get(key) {
          return { [key]: sessionStore[key] ? structuredClone(sessionStore[key]) : undefined };
        },
        async set(patch) {
          Object.assign(sessionStore, structuredClone(patch));
        },
        async remove(key) {
          delete sessionStore[key];
        },
      },
    },
    proxy: {
      settings: {
        async set(arg) {
          appliedConfigs.push(structuredClone(arg));
        },
        async clear() {},
      },
      onProxyError: { addListener() {} },
    },
    action: {
      async setBadgeText() {
        if (pauseBadge) {
          if (badgeEntered) badgeEntered();
          await new Promise((r) => {
            releaseBadge = r;
          });
        }
      },
      async setBadgeBackgroundColor() {},
      async setBadgeTextColor() {},
      async setTitle() {},
    },
    webRequest: {
      onAuthRequired: {
        addListener(fn) {
          authHandler = fn;
        },
      },
    },
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: {
        addListener(fn) {
          messageHandler = fn;
        },
      },
    },
  };

  const sendMsg = (msg) =>
    new Promise((resolve) => {
      messageHandler(msg, {}, resolve);
    });
  const triggerAuth = (details) =>
    new Promise((resolve) => {
      authHandler(details, resolve);
    });

  try {
    await import(`../extension/src/background/service-worker.js?v11=${Date.now()}`);

    // 1. SYNC_ACCOUNT returns all 4 resource categories
    const synced = await sendMsg({ type: 'SYNC_ACCOUNT' });
    assert.equal(synced.ok, true);
    assert.equal(synced.data.signedIn, true);
    assert.equal(synced.data.mobile.subaccounts.length, 1);
    assert.equal(synced.data.bandwidth.items.length, 1);

    // 2. GET_REGIONS routes mobile & bandwidth independently
    const mobRegRes = await sendMsg({ type: 'GET_REGIONS', product: 'mobile', query: { level: 'COUNTRY' } });
    assert.equal(mobRegRes.ok, true);
    assert.equal(mobRegRes.data[0].region_code, 'US');
    const bwRegRes = await sendMsg({ type: 'GET_REGIONS', product: 'bandwidth', query: { level: 'COUNTRY' } });
    assert.equal(bwRegRes.ok, true);
    assert.equal(bwRegRes.data[0].region_code, 'DE');

    // 3. CONNECT_MOBILE_RULE (24h sticky) applies proxy & answers 407 auth
    const mobRes = await sendMsg({
      type: 'CONNECT_MOBILE_RULE',
      rule: {
        id: 'rule-mob-1',
        subaccountId: mobSubId,
        name: 'US Mobile 24h',
        countryCode: 'US',
        countryName: 'United States',
        rotationType: 'STICKY',
        durationMinutes: 1440,
        protocol: 'http',
      },
    });
    assert.equal(mobRes.ok, true);
    assert.equal(mobRes.data.source, 'platform-mobile');
    assert.equal(mobRes.data.subtitle, 'Mobile 4G/5G · United States · Sticky 24h');
    assert.equal(appliedConfigs.at(-1).value.rules.singleProxy.host, 'mobile.ipcrazy.com');
    assert.equal(appliedConfigs.at(-1).value.rules.singleProxy.port, 2000);
    const mobAuth = await triggerAuth({
      isProxy: true,
      requestId: 'req-mob-1',
      challenger: { host: 'mobile.ipcrazy.com', port: 2000 },
    });
    assert.deepEqual(mobAuth, { authCredentials: { username: 'mob_user_24h', password: 'mob_pass_24h' } });

    // 4. CONNECT_BANDWIDTH_RULE (without country_code in API response) applies proxy & answers 407 auth
    const bwRes = await sendMsg({
      type: 'CONNECT_BANDWIDTH_RULE',
      rule: {
        id: 'rule-bw-1',
        accountId: bwAccId,
        name: 'DE Unlimited 30m',
        countryCode: 'DE',
        countryName: 'Germany',
        rotationType: 'STICKY',
        durationMinutes: 30,
        protocol: 'http',
      },
    });
    assert.equal(bwRes.ok, true);
    assert.equal(bwRes.data.source, 'platform-bandwidth');
    assert.equal(bwRes.data.countryCode, 'DE');
    assert.equal(bwRes.data.subtitle, 'Unlimited Bandwidth · Germany · Sticky 30m');
    assert.equal(appliedConfigs.at(-1).value.rules.singleProxy.host, 'bw.ipcrazy.com');
    assert.equal(appliedConfigs.at(-1).value.rules.singleProxy.port, 8000);
    const bwAuth = await triggerAuth({
      isProxy: true,
      requestId: 'req-bw-1',
      challenger: { host: 'bw.ipcrazy.com', port: 8000 },
    });
    assert.deepEqual(bwAuth, { authCredentials: { username: 'bw_user_de', password: 'bw_pass_de' } });
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.chrome = prevChrome;
  }
});

test('regression: invalid endpoints fail closed, expired bandwidth cannot reconnect from cache, disconnect survives session failure, and edited local profile refreshes metadata on boot', async () => {
  // 1. Invalid proxy endpoints fail closed in selectEffectiveProxyHost & reconcileRestoredSlotState
  for (const bad of [
    { protocol: 'http', host: 'bad/host', port: 8080 },
    { protocol: 'http', host: '', port: 8080 },
    { protocol: 'http', host: 'static.ipcrazy.com', port: 0 },
    { protocol: 'https', host: 'static.ipcrazy.com', port: 70000 },
    { protocol: 'socks5', host: 'bad host', port: 1080 },
  ]) {
    const sel = selectEffectiveProxyHost(bad, 'hash_a', null);
    assert.equal(sel.ok, false);
    assert.equal(sel.code, INVALID_PROXY_ENDPOINT_CODE);
    const rec = reconcileRestoredSlotState(bad, 'hash_a', '', null, { preserveSessionHistory: true });
    assert.equal(rec.ok, false);
    assert.equal(rec.code, INVALID_PROXY_ENDPOINT_CODE);
  }

  const prevFetch = globalThis.fetch;
  const prevChrome = globalThis.chrome;
  const bwAccId = '22222222-3333-4444-5555-666666666666';
  let bwExpired = false;
  let disableSession = false;
  let clearCalls = 0;
  let pauseClear = false;
  let releaseClear = null;
  let clearEntered = null;
  let pauseBadge = false;
  let releaseBadge = null;
  let badgeEntered = null;
  const localStore = {
    localProxies: [
      { id: 'pEdit', remark: 'Edited HTTPS', protocol: 'https', host: 'new.ipcrazy.com', port: 8443, username: 'u_new', password: 'p_new' },
    ],
    dynamicRules: [],
    mobileRules: [],
    bandwidthRules: [],
    recent: [],
    activeProxy: {
      id: 'pEdit',
      source: 'local',
      name: 'Old HTTP',
      subtitle: 'HTTP · old.ipcrazy.com:8080',
      protocol: 'http',
      host: 'old.ipcrazy.com',
      port: 8080,
      effectiveHost: 'old.ipcrazy.com',
      hasAuth: true,
    },
    lastExitCheck: null,
    settings: { locale: 'en', bypassList: ['localhost'] },
  };
  const sessionStore = {};
  let messageHandler = null;
  let startupHandler = null;
  let authHandler = null;

  const sessionApi = {
    async get(key) {
      return { [key]: sessionStore[key] ? structuredClone(sessionStore[key]) : undefined };
    },
    async set(patch) {
      Object.assign(sessionStore, structuredClone(patch));
    },
    async remove(key) {
      delete sessionStore[key];
    },
  };

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith('/api/v1/bandwidth/accounts')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: {
              credentials_enabled: true,
              items: [
                {
                  id: bwAccId,
                  gateway_region_code: 'US',
                  gateway_region_name_en: 'United States',
                  gateway_region_name_zh: '美国',
                  bandwidth_mbps: 200,
                  status: bwExpired ? 'expired' : 'active',
                  host: 'bw.ipcrazy.com',
                  http_port: 8000,
                  socks5_port: 9000,
                  expire_time: bwExpired ? '2020-01-01T00:00:00.000Z' : '2099-01-01T00:00:00.000Z',
                },
              ],
            },
          };
        },
      };
    }
    if (u.endsWith(`/api/v1/bandwidth/accounts/${bwAccId}/credentials`) && init.method === 'POST') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: {
              host: 'bw.ipcrazy.com',
              entry_ip: null,
              http_port: 8000,
              socks5_port: 9000,
              username: 'bw_cached_u',
              password: 'bw_cached_p',
            },
          };
        },
      };
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  };

  globalThis.chrome = {
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const k of Array.isArray(keys) ? keys : [keys]) out[k] = structuredClone(localStore[k]);
          return out;
        },
        async set(patch) {
          Object.assign(localStore, structuredClone(patch));
        },
        async remove(key) {
          delete localStore[key];
        },
      },
      get session() {
        return disableSession ? undefined : sessionApi;
      },
    },
    proxy: {
      settings: {
        async set() {},
        async clear() {
          clearCalls += 1;
          if (pauseClear) {
            if (clearEntered) clearEntered();
            await new Promise((r) => {
              releaseClear = r;
            });
          }
        },
      },
      onProxyError: { addListener() {} },
    },
    action: {
      async setBadgeText() {
        if (pauseBadge) {
          if (badgeEntered) badgeEntered();
          await new Promise((r) => {
            releaseBadge = r;
          });
        }
      },
      async setBadgeBackgroundColor() {},
      async setBadgeTextColor() {},
      async setTitle() {},
    },
    webRequest: {
      onAuthRequired: {
        addListener(fn) {
          authHandler = fn;
        },
      },
    },
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: {
        addListener(fn) {
          startupHandler = fn;
        },
      },
      onMessage: {
        addListener(fn) {
          messageHandler = fn;
        },
      },
    },
  };

  const sendMsg = (msg) =>
    new Promise((resolve) => {
      messageHandler(msg, {}, resolve);
    });
  const triggerAuth = (details) =>
    new Promise((resolve) => {
      authHandler(details, resolve);
    });

  try {
    await import(`../extension/src/background/service-worker.js?reg=${Date.now()}`);

    // 2. Boot restore of edited local profile updates activeProxy metadata so 407 matches new host:port
    startupHandler();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(localStore.activeProxy.host, 'new.ipcrazy.com');
    assert.equal(localStore.activeProxy.port, 8443);
    assert.equal(localStore.activeProxy.protocol, 'https');
    assert.equal(localStore.activeProxy.name, 'Edited HTTPS');
    const authRes = await triggerAuth({
      isProxy: true,
      requestId: 'req-edit-1',
      challenger: { host: 'new.ipcrazy.com', port: 8443 },
    });
    assert.deepEqual(authRes, { authCredentials: { username: 'u_new', password: 'p_new' } });

    // 3. Connect active bandwidth rule (caches creds), then expire account -> cached reconnect MUST fail & evict cache
    const rule = { id: 'bw-exp-1', accountId: bwAccId, name: 'BW US', countryCode: 'US', rotationType: 'ROTATING', protocol: 'http' };
    const bwOk = await sendMsg({ type: 'CONNECT_BANDWIDTH_RULE', rule });
    assert.equal(bwOk.ok, true);
    assert.ok(sessionStore.sessionCreds['bw:bw-exp-1']);

    bwExpired = true;
    const bwFail = await sendMsg({ type: 'CONNECT_BANDWIDTH_RULE', rule });
    assert.equal(bwFail.ok, false);
    assert.equal(bwFail.code, 'CONFLICT');
    assert.equal(sessionStore.sessionCreds['bw:bw-exp-1'], undefined);

    // 4. DISCONNECT must still succeed & call chrome.proxy.settings.clear() when chrome.storage.session is broken
    disableSession = true;
    clearCalls = 0;
    const disc = await sendMsg({ type: 'DISCONNECT' });
    assert.equal(disc.ok, true);
    assert.equal(clearCalls, 1);
    assert.equal(localStore.activeProxy, null);
    disableSession = false;

    // 5. CONNECT_LOCAL and parser input boundaries must reject malformed raw port strings like "8e3" / "0x50"
    assert.equal(isValidPort('8e3'), false);
    assert.equal(isValidPort('0x50'), false);
    assert.equal(smartParseProxy('static.ipcrazy.com:8e3:u:p'), null);
    assert.equal(smartParseProxy('test.example:8e3:user:1234'), null);
    assert.equal(smartParseProxy('test.example:0x50:user:1234'), null);
    assert.equal(smartParseProxy('test.example:0b1010:other.example:1234'), null);
    assert.equal(smartParseProxy('test.example:0b1010:u:ops@other.example:8080'), null);
    assert.equal(smartParseProxy('test.example:8e3:other.example:1234'), null);
    assert.equal(smartParseProxy('Host: static.ipcrazy.com\nPort: 8e3'), null);
    assert.equal(parseBulkProxies('host,port,username,password\nstatic.ipcrazy.com,8e3,u,p', []).items.length, 0);
    const badCsv = parseBulkProxies('host,port,remark\ntest.example,8e3,ops@other.example:8080', []);
    assert.equal(badCsv.items.length, 0);
    assert.equal(badCsv.invalid.length, 1);
    for (const badRow of [
      'test.example,8080x,u,ops@other.example:8080',
      'test.example,8080x,u,ops@other.example:8080#https://example.com',
      'curl.example,8080x,u,ops@other.example:8080#https://example.com',
      'test.example,,u,ops@other.example:8080',
      'localhost,8e3,u,ops@other.example:8080',
    ]) {
      const res = parseBulkProxies(badRow, []);
      assert.equal(res.items.length, 0, `Should reject malformed CSV row: ${badRow}`);
      assert.equal(res.invalid.length, 1);
    }
    const validCurlHostCsv = parseBulkProxies('curl.example,8080,u,p', []);
    assert.equal(validCurlHostCsv.items.length, 1);
    assert.equal(validCurlHostCsv.items[0].host, 'curl.example');
    assert.equal(validCurlHostCsv.items[0].port, 8080);
    localStore.localProxies.push({
      id: 'pSciPort',
      remark: 'Sci Port',
      protocol: 'http',
      host: 'static.ipcrazy.com',
      port: '8e3',
      username: 'u',
      password: 'p',
    });
    const badPortRes = await sendMsg({ type: 'CONNECT_LOCAL', id: 'pSciPort' });
    assert.equal(badPortRes.ok, false);
    assert.equal(badPortRes.code, INVALID_PROXY_ENDPOINT_CODE);
    assert.equal(localStore.activeProxy, null);

    // 6. Superseded DISCONNECT (both queued AND mid-flight while clear() is pending) must return ok: false
    const pFirst = sendMsg({ type: 'CONNECT_LOCAL', id: 'pEdit' });
    const pDisc = sendMsg({ type: 'DISCONNECT' });
    const pSecond = sendMsg({ type: 'CONNECT_LOCAL', id: 'pEdit' });
    const [, discRes, secondRes] = await Promise.all([pFirst, pDisc, pSecond]);
    assert.equal(discRes.ok, false);
    assert.equal(discRes.superseded, true);
    assert.equal(secondRes.ok, true);
    assert.equal(localStore.activeProxy.id, 'pEdit');

    // In-flight clear() paused while a reconnect arrives -> disconnect MUST return ok: false, superseded: true
    pauseClear = true;
    const clearStarted = new Promise((r) => {
      clearEntered = r;
    });
    const pInFlightDisc = sendMsg({ type: 'DISCONNECT' });
    await clearStarted;
    const pReconnect = sendMsg({ type: 'CONNECT_LOCAL', id: 'pEdit' });
    pauseClear = false;
    releaseClear();
    const [inFlightDiscRes, reconnectRes] = await Promise.all([pInFlightDisc, pReconnect]);
    assert.equal(inFlightDiscRes.ok, false);
    assert.equal(inFlightDiscRes.superseded, true);
    assert.equal(reconnectRes.ok, true);
    assert.equal(localStore.activeProxy.id, 'pEdit');

    // In-flight updateBadge(null) paused while a reconnect arrives -> disconnect MUST also return superseded: true
    pauseBadge = true;
    const badgeStarted = new Promise((r) => {
      badgeEntered = r;
    });
    const pBadgeDisc = sendMsg({ type: 'DISCONNECT' });
    await badgeStarted;
    const pBadgeReconnect = sendMsg({ type: 'CONNECT_LOCAL', id: 'pEdit' });
    pauseBadge = false;
    releaseBadge();
    const [badgeDiscRes, badgeReconnectRes] = await Promise.all([pBadgeDisc, pBadgeReconnect]);
    assert.equal(badgeDiscRes.ok, false);
    assert.equal(badgeDiscRes.superseded, true);
    assert.equal(badgeReconnectRes.ok, true);
    assert.equal(localStore.activeProxy.id, 'pEdit');
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.chrome = prevChrome;
  }
});

test('workspace regression: failed disconnect aborts local deletion and country change immediately clears dependent selectors', async () => {
  const wsSrc = fs.readFileSync(path.join(REPO_ROOT, 'extension/src/workspace/workspace.js'), 'utf8');
  // Verify no direct unchecked DISCONNECT calls remain in workspace.js outside disconnectActiveProxy()
  const directDisconnectMatches = wsSrc.match(/sendBg\(\{\s*type:\s*'DISCONNECT'\s*\}\)/g) || [];
  assert.equal(directDisconnectMatches.length, 1, 'All workspace disconnects must route through disconnectActiveProxy()');

  // Verify loadProvinces & loadCities immediately invoke resetDependentRegionSelects before awaiting GET_REGIONS
  const loadProvincesBody = wsSrc.slice(wsSrc.indexOf('async function loadProvinces'), wsSrc.indexOf('async function loadCities'));
  assert.ok(
    loadProvincesBody.indexOf('resetDependentRegionSelects(product, { clearProvince: true, clearCity: true })') <
      loadProvincesBody.indexOf("type: 'GET_REGIONS'"),
    'loadProvinces must clear province & city before awaiting GET_REGIONS'
  );
  const loadCitiesBody = wsSrc.slice(wsSrc.indexOf('async function loadCities'), wsSrc.indexOf('function readRuleFromForm'));
  assert.ok(
    loadCitiesBody.indexOf('resetDependentRegionSelects(product, { clearCity: true })') <
      loadCitiesBody.indexOf("type: 'GET_REGIONS'"),
    'loadCities must clear city before awaiting GET_REGIONS'
  );

  // Verify both single-delete and clear-all guard deletion behind disconnectActiveProxy()
  assert.ok(
    wsSrc.includes("if (ws.local.activeProxy?.id === id) {\n        if (!(await disconnectActiveProxy())) return;") ||
      wsSrc.includes("if (ws.local.activeProxy?.id === id) {\r\n        if (!(await disconnectActiveProxy())) return;"),
    'Single local delete must abort if disconnectActiveProxy() fails'
  );
  assert.ok(
    wsSrc.includes("if (ws.local.activeProxy?.source === 'local') {\n      if (!(await disconnectActiveProxy())) return;") ||
      wsSrc.includes("if (ws.local.activeProxy?.source === 'local') {\r\n      if (!(await disconnectActiveProxy())) return;"),
    'Clear-all local proxies must abort if disconnectActiveProxy() fails'
  );
});
