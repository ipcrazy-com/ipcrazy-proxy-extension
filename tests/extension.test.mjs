import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  isValidHost,
  isValidPort,
  normalizeProtocol,
  parseBulkProxies,
  smartParseProxy,
} from '../extension/src/lib/parser.js';
import {
  buildChromeProxyConfig,
  DEFAULT_BYPASS_LIST,
  parseBypassInput,
} from '../extension/src/lib/proxy-config.js';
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

test('all 8 UI locales have complete translation keys', () => {
  assert.equal(SUPPORTED_LOCALES.length, 8);
  const enKeys = Object.keys(MESSAGES.en).sort();
  for (const { code } of SUPPORTED_LOCALES) {
    assert.ok(MESSAGES[code], `Missing MESSAGES.${code}`);
    assert.deepEqual(Object.keys(MESSAGES[code]).sort(), enKeys, `Locale ${code} key mismatch`);
  }
});

test('manifest.json and all 8 Chrome _locales are valid and icons exist', () => {
  const extDir = path.resolve('extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('proxy'));
  assert.ok(manifest.permissions.includes('webRequestAuthProvider'));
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
