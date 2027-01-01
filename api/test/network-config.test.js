import assert from 'node:assert/strict';
import test from 'node:test';
import { enforceOrigin } from '../src/security.js';
import { parseAllowedOrigins, parseNetworkConfig, parseTrustedProxyIps } from '../src/network-config.js';

test('combines exact plural origins with the legacy single origin', () => {
  const origins = parseAllowedOrigins({
    APP_ORIGIN: 'http://127.0.0.1:28766/',
    APP_ORIGINS: 'https://private.example, https://funnel.example',
  });
  assert.deepEqual([...origins], [
    'http://127.0.0.1:28766',
    'https://private.example',
    'https://funnel.example',
  ]);
});

test('requires at least one exact origin', () => {
  assert.throws(() => parseAllowedOrigins({ APP_ORIGINS: '  ', APP_ORIGIN: '' }), /at least one HTTP\(S\) origin/);
});

test('rejects wildcard, non-HTTP, credentialed, and path-bearing origins', () => {
  const invalid = [
    '*',
    'https://*.example.com',
    'ftp://app.example',
    'https://user:secret@app.example',
    'https://app.example/path',
    'https://app.example?mode=private',
    'https://app.example#fragment',
    'null',
  ];
  for (const origin of invalid) {
    assert.throws(() => parseAllowedOrigins({ APP_ORIGIN: origin }), undefined, origin);
  }
});

test('rejects malformed comma-separated origin lists and comma lists in legacy vars', () => {
  assert.throws(() => parseAllowedOrigins({ APP_ORIGINS: 'https://one.example,,https://two.example' }), /empty entries/);
  assert.throws(() => parseAllowedOrigins({ APP_ORIGIN: 'https://one.example,https://two.example' }), /use APP_ORIGINS/);
});

test('origin middleware uses exact allowlist matches and preserves missing-origin Fetch Metadata checks', () => {
  const allowed = new Set(['http://127.0.0.1:28766', 'https://funnel.example']);
  const invoke = (method, headers) => {
    let nextCalled = false;
    let error;
    const req = {
      method,
      get(name) {
        return headers[name.toLowerCase()];
      },
    };
    enforceOrigin(req, {}, (cause) => {
      nextCalled = true;
      error = cause;
    }, allowed);
    return { nextCalled, error };
  };

  assert.deepEqual(invoke('POST', { origin: 'https://funnel.example' }), { nextCalled: true, error: undefined });
  assert.equal(invoke('POST', { origin: 'https://funnel.example/' }).error?.code, 'invalid_origin');
  assert.equal(invoke('POST', { origin: 'https://other.example' }).error?.code, 'invalid_origin');
  assert.equal(invoke('POST', { 'sec-fetch-site': 'cross-site' }).error?.code, 'invalid_origin');
  assert.deepEqual(invoke('POST', { 'sec-fetch-site': 'same-origin' }), { nextCalled: true, error: undefined });
  assert.deepEqual(invoke('GET', { origin: 'https://other.example' }), { nextCalled: true, error: undefined });
});

test('combines trusted proxy lists and the legacy single IP, including mapped forms', () => {
  const ips = parseTrustedProxyIps({
    TRUST_PROXY_IP: '127.0.0.1',
    TRUST_PROXY_IPS: '192.0.2.10, ::1',
  });
  assert.ok(ips.includes('127.0.0.1'));
  assert.ok(ips.includes('::ffff:127.0.0.1'));
  assert.ok(ips.includes('::ffff:7f00:1'));
  assert.ok(ips.includes('192.0.2.10'));
  assert.ok(ips.includes('::ffff:192.0.2.10'));
  assert.ok(ips.includes('::ffff:c000:20a'));
  assert.ok(ips.includes('::1'));
  assert.equal(new Set(ips).size, ips.length);
});

test('accepts an explicitly configured mapped IPv6 address and adds its IPv4 equivalent', () => {
  const ips = parseTrustedProxyIps({ TRUST_PROXY_IPS: '::ffff:c000:201' });
  assert.ok(ips.includes('::ffff:c000:201'));
  assert.ok(ips.includes('192.0.2.1'));
  assert.ok(ips.includes('::ffff:192.0.2.1'));
});

test('rejects proxy hostnames, CIDRs, wildcard, and empty list entries', () => {
  for (const address of ['localhost', '127.0.0.1/32', '*', '[::1]']) {
    assert.throws(() => parseTrustedProxyIps({ TRUST_PROXY_IP: address }), /exact IPv4 or IPv6 addresses/, address);
  }
  assert.throws(() => parseTrustedProxyIps({ TRUST_PROXY_IPS: '127.0.0.1,' }), /empty entries/);
  assert.throws(() => parseTrustedProxyIps({ TRUST_PROXY_IP: '127.0.0.1,::1' }), /use TRUST_PROXY_IPS/);
});

test('leaves proxy trust disabled when no explicit proxy IP is configured', () => {
  assert.deepEqual(parseTrustedProxyIps({}), []);
  assert.deepEqual(parseNetworkConfig({ APP_ORIGIN: 'https://app.example' }).trustedProxyIps, []);
});

test('strict network config validates proxy values at startup', () => {
  assert.throws(
    () => parseNetworkConfig({ APP_ORIGIN: 'https://app.example', TRUST_PROXY_IPS: 'localhost' }),
    /exact IPv4 or IPv6 addresses/,
  );
});
