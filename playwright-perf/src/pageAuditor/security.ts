import dns from 'node:dns/promises';
import net from 'node:net';
const privateV4 = [/^10\./, /^127\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[0-1])\./];
const privateV6 = ['::1', '::', 'fc', 'fd', 'fe80'];
function isPrivateIp(address: string): boolean { const normalized = address.toLowerCase(); if (net.isIPv4(address)) return privateV4.some((pattern) => pattern.test(address)) || address === '0.0.0.0'; if (net.isIPv6(address)) return privateV6.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}:`)); return false; }
export async function validatePublicUrl(raw: unknown): Promise<URL> {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('URL is required');
  let url: URL; try { url = new URL(raw.trim()); } catch { throw new Error('URL must be valid'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only HTTP and HTTPS URLs are allowed');
  if (url.username || url.password) throw new Error('URLs containing credentials are not allowed');
  if (url.port && !['80', '443'].includes(url.port)) throw new Error('Only standard HTTP(S) ports are allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || isPrivateIp(host)) throw new Error('Private or local network targets are not allowed');
  let addresses: Array<{ address: string }>; try { addresses = await dns.lookup(host, { all: true, verbatim: true }); } catch { throw new Error('The hostname could not be resolved'); }
  if (!addresses.length || addresses.some((entry) => isPrivateIp(entry.address))) throw new Error('The hostname resolves to a private or local network');
  return url;
}
