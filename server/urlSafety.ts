import dns from 'node:dns/promises';
import net from 'node:net';

export function parseUrlAndSecret(raw: string): [string, string] {
  const idx = raw.indexOf('|');
  if (idx > 0) {
    return [raw.slice(0, idx).trim(), raw.slice(idx + 1).trim()];
  }
  return [raw.trim(), ''];
}

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isPrivateOrLocalIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  const zoneIdx = ip.indexOf('%');
  const cleanIp = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip;

  const ipVersion = net.isIP(cleanIp);
  if (ipVersion === 4) {
    return isPrivateIPv4(cleanIp);
  }
  if (ipVersion === 6) {
    if (cleanIp === '::' || cleanIp === '::1') return true;
    // IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (cleanIp.startsWith('::ffff:')) {
      const rest = cleanIp.slice('::ffff:'.length);
      if (net.isIP(rest) === 4) {
        return isPrivateIPv4(rest);
      }
      const hexParts = rest.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (Number.isFinite(hi) && Number.isFinite(lo)) {
          const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          return isPrivateIPv4(ipv4);
        }
      }
      return true;
    }
    // Unique local addresses fc00::/7
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true;
    // Link-local fe80::/10
    if (/^fe[89ab]/.test(cleanIp)) return true;
    return false;
  }

  return true;
}

export function isBlockedHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return true;
  }
  if (net.isIP(host) !== 0) {
    return isPrivateOrLocalIp(host);
  }
  return false;
}

export function validatePublicHttpUrl(rawUrl: string): { ok: boolean; url?: URL; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'invalid url' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'only http/https urls are allowed' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'embedded url credentials are not allowed' };
  }
  if (isBlockedHostname(parsed.hostname)) {
    return { ok: false, reason: 'local or private network urls are blocked' };
  }
  return { ok: true, url: parsed };
}

export async function assertSafeRemoteUrl(rawUrl: string): Promise<{ ok: boolean; url?: URL; reason?: string }> {
  const syncCheck = validatePublicHttpUrl(rawUrl);
  if (!syncCheck.ok || !syncCheck.url) return syncCheck;

  const host = syncCheck.url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) !== 0) {
    return isPrivateOrLocalIp(host)
      ? { ok: false, reason: 'local or private network urls are blocked' }
      : syncCheck;
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (records.length === 0) {
      return { ok: false, reason: 'host could not be resolved' };
    }
    for (const rec of records) {
      if (isPrivateOrLocalIp(rec.address)) {
        return { ok: false, reason: 'url resolves to a blocked local or private address' };
      }
    }
    return syncCheck;
  } catch {
    return { ok: false, reason: 'host resolution failed' };
  }
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 12000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function safeRemoteFetch(
  rawUrl: string,
  init: RequestInit = {},
  timeoutMs = 12000,
  maxRedirects = 3
): Promise<Response> {
  let currentUrl = rawUrl;
  let currentInit: RequestInit = { ...init };
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await assertSafeRemoteUrl(currentUrl);
    if (!check.ok || !check.url) {
      throw new Error(check.reason || 'blocked url');
    }

    const resp = await fetchWithTimeout(
      check.url.toString(),
      { ...currentInit, redirect: 'manual' },
      timeoutMs
    );

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location || hop === maxRedirects) {
        return resp;
      }
      currentUrl = new URL(location, check.url).toString();
      const method = (currentInit.method || 'GET').toUpperCase();
      if (resp.status === 303 || ((resp.status === 301 || resp.status === 302) && method === 'POST')) {
        const nextHeaders = new Headers(currentInit.headers);
        nextHeaders.delete('content-type');
        nextHeaders.delete('content-length');
        currentInit = { ...currentInit, method: 'GET', body: undefined, headers: nextHeaders };
      }
      continue;
    }

    return resp;
  }
  throw new Error('too many redirects');
}
