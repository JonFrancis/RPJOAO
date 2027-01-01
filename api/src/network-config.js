import { isIP } from 'node:net';

function configuredValues(env, listName, legacyName) {
  const values = [];
  const legacyValue = env[legacyName];
  if (legacyValue !== undefined && legacyValue !== null) {
    if (typeof legacyValue !== 'string') {
      throw new Error(legacyName + ' must be a string.');
    }
    const trimmed = legacyValue.trim();
    if (trimmed) {
      if (trimmed.includes(',')) {
        throw new Error(legacyName + ' accepts one value; use ' + listName + ' for comma-separated values.');
      }
      values.push(trimmed);
    }
  }

  const listValue = env[listName];
  if (listValue !== undefined && listValue !== null) {
    if (typeof listValue !== 'string') {
      throw new Error(listName + ' must be a comma-separated string.');
    }
    const trimmed = listValue.trim();
    if (trimmed) {
      const entries = trimmed.split(',').map((entry) => entry.trim());
      if (entries.some((entry) => !entry)) {
        throw new Error(listName + ' must not contain empty entries.');
      }
      values.push(...entries);
    }
  }
  return values;
}

function parseOrigin(value, name) {
  if (value.includes('*')) {
    throw new Error(name + ' must contain exact HTTP(S) origins; wildcards are not allowed.');
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(name + ' must contain valid HTTP(S) origins.');
  }
  if (!['http:', 'https:'].includes(url.protocol)
      || url.origin === 'null'
      || url.username
      || url.password
      || url.pathname !== '/'
      || url.search
      || url.hash) {
    throw new Error(name + ' must contain exact HTTP(S) origins without credentials, paths, queries, or fragments.');
  }
  return url.origin;
}

export function parseAllowedOrigins(env = process.env) {
  const values = configuredValues(env, 'APP_ORIGINS', 'APP_ORIGIN');
  if (!values.length) {
    throw new Error('APP_ORIGINS or APP_ORIGIN must specify at least one HTTP(S) origin.');
  }
  return new Set(values.map((value) => parseOrigin(value, 'APP_ORIGINS')));
}

function ipv6Words(address) {
  let value = address.toLowerCase();
  if (value.includes('.')) {
    const separator = value.lastIndexOf(':');
    const ipv4 = value.slice(separator + 1);
    if (isIP(ipv4) !== 4) return null;
    const octets = ipv4.split('.').map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    value = value.slice(0, separator + 1) + high + ':' + low;
  }

  const halves = value.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  let words;
  if (halves.length === 2) {
    const zeroCount = 8 - left.length - right.length;
    if (zeroCount < 1) return null;
    words = [...left, ...Array(zeroCount).fill('0'), ...right];
  } else {
    words = left;
  }
  if (words.length !== 8 || words.some((word) => !/^[0-9a-f]{1,4}$/.test(word))) return null;
  return words.map((word) => Number.parseInt(word, 16));
}

function mappedIpv4(address) {
  if (isIP(address) !== 6) return null;
  const words = ipv6Words(address);
  if (!words || words.slice(0, 5).some((word) => word !== 0) || words[5] !== 0xffff) return null;
  return [
    words[6] >> 8,
    words[6] & 0xff,
    words[7] >> 8,
    words[7] & 0xff,
  ].join('.');
}

function mappedAddressForms(ipv4) {
  const octets = ipv4.split('.').map(Number);
  const high = ((octets[0] << 8) | octets[1]).toString(16);
  const low = ((octets[2] << 8) | octets[3]).toString(16);
  return ['::ffff:' + ipv4, '::ffff:' + high + ':' + low];
}

function explicitIpForms(address) {
  const normalized = address.toLowerCase();
  const family = isIP(normalized);
  if (family === 4) return [normalized, ...mappedAddressForms(normalized)];

  const ipv4 = mappedIpv4(normalized);
  return ipv4
    ? [normalized, ipv4, ...mappedAddressForms(ipv4)]
    : [normalized];
}

export function parseTrustedProxyIps(env = process.env) {
  const values = configuredValues(env, 'TRUST_PROXY_IPS', 'TRUST_PROXY_IP');
  const trusted = new Set();
  for (const value of values) {
    if (isIP(value) === 0) {
      throw new Error('TRUST_PROXY_IPS and TRUST_PROXY_IP must contain only exact IPv4 or IPv6 addresses.');
    }
    for (const address of explicitIpForms(value)) trusted.add(address);
  }
  return [...trusted];
}

export function parseNetworkConfig(env = process.env) {
  return {
    allowedOrigins: parseAllowedOrigins(env),
    trustedProxyIps: parseTrustedProxyIps(env),
  };
}
