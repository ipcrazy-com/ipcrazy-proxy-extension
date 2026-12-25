/**
 * Smart proxy string parser & bulk TXT/CSV importer for IPCrazy Proxy.
 *
 * Supported single-line formats:
 * 1. Standard URL:    http://user:pass@host:port#Remark
 *                     https://user:pass@host:port
 *                     socks5://host:port
 *                     socks5h://user:pass@host:port#Tokyo
 * 2. Colon 4-tuple:   host:port:user:pass
 *                     host:port:user:pass:remark (when remark contains no colons, or #remark suffix)
 * 3. User@Host:       user:pass@host:port
 * 4. Host:Port:       host:port
 * 5. cURL command:    curl -x http://host:port -U user:pass https://...
 *                     curl --proxy socks5h://user:pass@host:port ...
 * 6. Key-value block: Host: static.ipcrazy.com / Port: 6616 / Username: ... / Password: ... / Protocol: HTTP
 */

const VALID_PROTOCOLS = new Set(['http', 'https', 'socks5']);

export function normalizeProtocol(raw) {
  if (!raw) return 'http';
  const s = String(raw).trim().toLowerCase().replace(/:\/\/$/, '');
  if (s === 'https' || s === 'ssl' || s === 'tls') return 'https';
  if (s === 'socks' || s === 'socks5' || s === 'socks5h' || s === 'socks4') return 'socks5';
  return 'http';
}

function parseStrictDecimalPort(port) {
  if (typeof port === 'number') {
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
  }
  if (typeof port === 'string') {
    const trimmed = port.trim();
    if (!/^\d{1,5}$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return n >= 1 && n <= 65535 ? n : null;
  }
  return null;
}

export function isValidPort(port) {
  return parseStrictDecimalPort(port) !== null;
}

export function isValidHost(host) {
  if (!host || typeof host !== 'string') return false;
  const trimmed = host.trim().replace(/^\[|\]$/g, '');
  if (!trimmed || trimmed.length > 253 || /\s/.test(trimmed)) return false;
  // IPv4, IPv6, or domain
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(trimmed)) {
    return trimmed.split('.').every((octet) => {
      const n = Number(octet);
      return n >= 0 && n <= 255;
    });
  }
  if (/^[0-9a-f:]+$/i.test(trimmed) && trimmed.includes(':')) return true;
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(trimmed);
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isQualifiedHost(host) {
  if (!isValidHost(host)) return false;
  const trimmed = host.trim().replace(/^\[|\]$/g, '');
  return trimmed.includes('.') || trimmed.includes(':');
}

function buildResult({ protocol = 'http', host, port, username = '', password = '', remark = '' }) {
  const cleanHost = String(host || '').trim().replace(/^\[|\]$/g, '');
  const cleanPort = parseStrictDecimalPort(port);
  const cleanProto = VALID_PROTOCOLS.has(protocol) ? protocol : normalizeProtocol(protocol);
  if (!isValidHost(cleanHost) || cleanPort === null) return null;
  return {
    protocol: cleanProto,
    host: cleanHost,
    port: cleanPort,
    username: String(username || '').trim(),
    password: String(password || '').trim(),
    remark: String(remark || '').trim(),
  };
}

function parseCurlCommand(text) {
  if (!/\bcurl\b/i.test(text)) return null;
  const proxyMatch = text.match(/(?:^|\s)(?:-x|--proxy)\s+(?:"([^"]+)"|'([^']+)'|(\S+))/i);
  if (!proxyMatch) return null;
  const proxyRaw = proxyMatch[1] || proxyMatch[2] || proxyMatch[3];
  const parsed = parseSingleLine(proxyRaw);
  if (!parsed) return null;

  const authMatch = text.match(/(?:^|\s)(?:-U|--proxy-user)\s+(?:"([^"]+)"|'([^']+)'|(\S+))/);
  if (authMatch) {
    const authRaw = authMatch[1] || authMatch[2] || authMatch[3];
    const sep = authRaw.indexOf(':');
    if (sep > 0) {
      parsed.username = authRaw.slice(0, sep);
      parsed.password = authRaw.slice(sep + 1);
    } else if (authRaw) {
      parsed.username = authRaw;
    }
  }
  return parsed;
}

function parseKeyValueBlock(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const map = {};
  let matched = 0;
  for (const line of lines) {
    const m = line.match(/^([a-zA-Z\u4e00-\u9fa5_\-\s/]+?)\s*[:=：]\s*(.+)$/);
    if (!m) continue;
    const key = m[1].trim().toLowerCase();
    const val = m[2].trim().replace(/^["']|["']$/g, '');
    if (/^(host|ip|server|address|endpoint|主机|地址|服务器|出口)$/.test(key)) {
      map.host = val;
      matched++;
    } else if (/^(port|端口)$/.test(key)) {
      map.port = val;
      matched++;
    } else if (/^(user|username|account|login|账号|用户名)$/.test(key)) {
      map.username = val;
      matched++;
    } else if (/^(pass|password|pwd|secret|密码)$/.test(key)) {
      map.password = val;
      matched++;
    } else if (/^(proto|protocol|scheme|type|协议|类型)$/.test(key)) {
      map.protocol = normalizeProtocol(val);
      matched++;
    } else if (/^(name|remark|label|note|tag|备注|名称)$/.test(key)) {
      map.remark = val;
      matched++;
    }
  }
  if (matched < 2 || !map.host || !map.port) return null;
  return buildResult(map);
}

function parseSingleLine(rawLine) {
  let line = String(rawLine || '').trim();
  if (!line || line.startsWith('#') || line.startsWith('//')) return null;

  // Extract trailing #remark if present (outside URL credentials)
  let remark = '';
  const hashIdx = line.indexOf('#');
  if (hashIdx > 0) {
    remark = safeDecode(line.slice(hashIdx + 1).trim());
    line = line.slice(0, hashIdx).trim();
  }

  // Case 1: Explicit scheme URL (http://, https://, socks5://, socks5h://)
  const schemeMatch = line.match(/^([a-z0-9+.-]+):\/\//i);
  if (schemeMatch) {
    const protocol = normalizeProtocol(schemeMatch[1]);
    // Replace custom schemes like socks5h:// with http:// so URL() parses reliably
    const normalizedUrl = 'http://' + line.slice(schemeMatch[0].length);
    try {
      const u = new URL(normalizedUrl);
      const port = u.port || (protocol === 'https' ? 443 : 80);
      return buildResult({
        protocol,
        host: u.hostname,
        port,
        username: safeDecode(u.username),
        password: safeDecode(u.password),
        remark,
      });
    } catch {
      return null;
    }
  }

  // Case 2a: Qualified host:port:user:pass (must precede bare @ so passwords containing @ or
  // malformed ports like host:0b1010:u:ops@other.example:8080 are never reinterpreted via @)
  const colonParts = line.split(':');
  if (colonParts.length >= 4 && isQualifiedHost(colonParts[0])) {
    if (!isValidPort(colonParts[1])) return null;
    return buildResult({
      protocol: 'http',
      host: colonParts[0],
      port: colonParts[1],
      username: colonParts[2],
      password: colonParts.slice(3).join(':'),
      remark,
    });
  }

  // Case 2b: user:pass@host:port (no scheme)
  if (line.includes('@')) {
    const atIdx = line.lastIndexOf('@');
    const creds = line.slice(0, atIdx);
    const hostPort = line.slice(atIdx + 1);
    const hpMatch = hostPort.match(/^(\[[^\]]+\]|[^:]+):(\d+)$/);
    if (!hpMatch) return null;
    const colonIdx = creds.indexOf(':');
    const username = colonIdx >= 0 ? safeDecode(creds.slice(0, colonIdx)) : safeDecode(creds);
    const password = colonIdx >= 0 ? safeDecode(creds.slice(colonIdx + 1)) : '';
    return buildResult({
      protocol: 'http',
      host: hpMatch[1],
      port: hpMatch[2],
      username,
      password,
      remark,
    });
  }

  // Case 3: Delimited tokens: host:port or host:port:user:pass
  const parts = line.split(':');
  if (parts.length === 2) {
    return buildResult({
      protocol: 'http',
      host: parts[0],
      port: parts[1],
      remark,
    });
  }
  if (parts.length >= 4) {
    // Check if first two look like host:port
    if (isValidHost(parts[0]) && isValidPort(parts[1])) {
      return buildResult({
        protocol: 'http',
        host: parts[0],
        port: parts[1],
        username: parts[2],
        password: parts.slice(3).join(':'),
        remark,
      });
    }
    // If parts[0] is already a qualified host (IP/FQDN), treat strictly as host:port:user:pass
    // and reject invalid ports instead of reinterpreting the tail as user:pass:host:port
    if (isQualifiedHost(parts[0])) {
      return null;
    }
    // Check if last two look like host:port (user:pass:host:port) with a qualified IP/FQDN host
    const n = parts.length;
    if (isQualifiedHost(parts[n - 2]) && isValidPort(parts[n - 1])) {
      return buildResult({
        protocol: 'http',
        host: parts[n - 2],
        port: parts[n - 1],
        username: parts[0],
        password: parts.slice(1, n - 2).join(':'),
        remark,
      });
    }
  }

  return null;
}

/**
 * Smart-parse arbitrary user-pasted text into a single proxy entry.
 */
export function smartParseProxy(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. cURL command
  const curlResult = parseCurlCommand(trimmed);
  if (curlResult) return curlResult;

  // 2. Multi-line key-value block
  if (trimmed.includes('\n')) {
    const kvResult = parseKeyValueBlock(trimmed);
    if (kvResult) return kvResult;
  }

  // 3. Single line (or first valid line)
  const firstLine = trimmed.split(/\r?\n/).find((l) => l.trim());
  if (!firstLine) return null;
  return parseSingleLine(firstLine);
}

/**
 * Deduplication fingerprint for a proxy profile.
 */
export function proxyFingerprint(p) {
  return `${normalizeProtocol(p.protocol)}|${String(p.host || '').trim().toLowerCase()}|${Number(p.port)}|${String(p.username || '').trim()}`;
}

function splitCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

/**
 * Parse bulk TXT or CSV proxy lists with preview and deduplication.
 *
 * @param {string} rawText
 * @param {Array<object>} existingProxies
 * @returns {{ items: Array<object>, duplicates: number, invalid: Array<{ line: number, raw: string }> }}
 */
export function parseBulkProxies(rawText, existingProxies = []) {
  const existingKeys = new Set(existingProxies.map(proxyFingerprint));
  const seenKeys = new Set();
  const items = [];
  const invalid = [];
  let duplicates = 0;

  if (!rawText || typeof rawText !== 'string') {
    return { items, duplicates, invalid };
  }

  const lines = rawText.split(/\r?\n/);
  let csvHeaders = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const raw = lines[idx].trim();
    if (!raw || raw.startsWith('#') || raw.startsWith('//')) continue;

    // Detect CSV header row on first non-empty line
    if (csvHeaders === null && items.length === 0 && raw.includes(',')) {
      const cols = splitCsvLine(raw).map((c) => c.toLowerCase());
      if (cols.some((c) => ['host', 'ip', 'server', 'address'].includes(c)) &&
          cols.some((c) => ['port'].includes(c))) {
        csvHeaders = cols;
        continue;
      }
    }

    let parsed = null;
    let structuredCsvRow = false;
    if (csvHeaders) {
      structuredCsvRow = true;
      const cols = splitCsvLine(raw);
      const row = {};
      csvHeaders.forEach((h, i) => {
        const val = cols[i] ?? '';
        if (['host', 'ip', 'server', 'address'].includes(h)) row.host = val;
        else if (h === 'port') row.port = val;
        else if (['username', 'user', 'account'].includes(h)) row.username = val;
        else if (['password', 'pass', 'pwd'].includes(h)) row.password = val;
        else if (['protocol', 'scheme', 'type'].includes(h)) row.protocol = val;
        else if (['remark', 'name', 'label', 'note'].includes(h)) row.remark = val;
      });
      parsed = buildResult(row);
    } else if (raw.includes(',') && !/^[a-z0-9+.-]+:\/\//i.test(raw) && !/^curl\s+/i.test(raw)) {
      // Headerless CSV: host,port[,username,password[,protocol[,remark]]]
      // Treat comma-delimited lines strictly as CSV rows without falling back to parseSingleLine
      const cols = splitCsvLine(raw);
      if (cols.length >= 2) {
        structuredCsvRow = true;
        parsed = buildResult({
          host: cols[0],
          port: cols[1],
          username: cols[2] || '',
          password: cols[3] || '',
          protocol: cols[4] ? normalizeProtocol(cols[4]) : 'http',
          remark: cols[5] || '',
        });
      }
    }

    if (!parsed && !structuredCsvRow) {
      parsed = parseSingleLine(raw);
    }

    if (!parsed) {
      invalid.push({ line: lineNum, raw: raw.slice(0, 120) });
      continue;
    }

    const fp = proxyFingerprint(parsed);
    if (existingKeys.has(fp) || seenKeys.has(fp)) {
      duplicates++;
      continue;
    }
    seenKeys.add(fp);
    items.push(parsed);
  }

  return { items, duplicates, invalid };
}
