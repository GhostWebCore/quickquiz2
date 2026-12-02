'use strict';

const { isIP } = require('node:net');

function isPrivateAddress(ip) {
  const address = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (address === '::1' || address === '::' || address.endsWith('.local')) return true;
  if (address.includes(':')) return address.toLowerCase().startsWith('fc') || address.toLowerCase().startsWith('fd') || address.toLowerCase().startsWith('fe80:');
  const parts = address.split('.').map(Number);
  return parts[0] === 10 || parts[0] === 127 || parts[0] === 0 ||
    (parts[0] === 169 && parts[1] === 254) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168);
}

async function lookupIpLocation(ip) {
  const normalizedIp = typeof ip === 'string' && ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (typeof normalizedIp !== 'string' || !isIP(normalizedIp) || isPrivateAddress(normalizedIp)) return {};
  try {
    const response = await fetch(`https://ipapi.co/${encodeURIComponent(normalizedIp)}/json/`, {
      signal: AbortSignal.timeout(1800),
      headers: { accept: 'application/json' }
    });
    if (!response.ok) return {};
    const data = await response.json();
    return {
      city: typeof data.city === 'string' ? data.city.slice(0, 100) : null,
      region: typeof data.region === 'string' ? data.region.slice(0, 100) : null,
      country: typeof data.country_name === 'string' ? data.country_name.slice(0, 100) : null
    };
  } catch {
    return {};
  }
}

module.exports = { lookupIpLocation };
