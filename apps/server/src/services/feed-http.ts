import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { webUrlSchema, isApprovedFetchUrl } from '@dorpon/shared';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 4;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export function normalizeFeedUrl(value: string) {
  const url = new URL(webUrlSchema.parse(value));
  if (url.port || isIP(url.hostname.replace(/^\[|\]$/g, '')) || !url.hostname.includes('.')) {
    throw new Error('A public DNS hostname and the default HTTP(S) port are required');
  }
  url.hash = '';
  return url.href;
}

async function resolvePublicAddress(hostname: string) {
  const addresses = await lookup(hostname, { all: true });
  const address = addresses.find((entry) => entry.family === 4) ?? addresses[0];
  if (!address || addresses.some((entry) => {
    const ip = ipaddr.process(entry.address);
    return ip.range() !== 'unicast' || (ip.kind() === 'ipv6' && (ip.toByteArray()[0]! & 0xe0) !== 0x20);
  })) {
    throw new Error('The feed hostname must resolve to public IP addresses');
  }
  return address.address;
}

function getResponse(url: URL, address: string, signal: AbortSignal) {
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    // Keep the verified IP as the connection target and the hostname for TLS and HTTP.
    const outgoing = request({
      hostname: address,
      servername: url.hostname,
      path: url.pathname + url.search,
      agent: false,
      signal,
      headers: {
        host: url.host,
        accept: 'text/html, application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.1',
        'accept-encoding': 'identity',
        'user-agent': 'Dorpon/1.0 (RSS aggregator)',
      },
    }, resolve);
    outgoing.once('error', reject);
    outgoing.end();
  });
}

export async function fetchPublicPage(value: string, signal: AbortSignal) {
  let url = new URL(normalizeFeedUrl(value));
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(12000)]);

  for (let index = 0; index <= MAX_REDIRECTS; index++) {
    if (!isApprovedFetchUrl(url.href)) throw new Error('This publisher is outside the approved news sources');
    timeout.throwIfAborted();
    const address = await resolvePublicAddress(url.hostname);
    const response = await getResponse(url, address, timeout);
    const status = response.statusCode ?? 0;

    if (REDIRECTS.has(status) && response.headers.location) {
      response.destroy();
      url = new URL(normalizeFeedUrl(new URL(response.headers.location, url).href));
      continue;
    }
    if (status < 200 || status >= 300 || Number(response.headers['content-length']) > MAX_BYTES) {
      response.destroy();
      throw new Error('Feed returned an invalid status or exceeded the size limit (' + status + ')');
    }

    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > MAX_BYTES) {
        response.destroy();
        throw new Error('Feed exceeded the size limit');
      }
      chunks.push(buffer);
    }

    return { html: Buffer.concat(chunks).toString('utf8'), url };
  }

  throw new Error('Feed exceeded the redirect limit');
}

export async function fetchFeed(value: string, signal: AbortSignal) {
  const { html: xml, url } = await fetchPublicPage(value, signal);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Feed must not contain XML declarations for external entities');
  return { xml, url };
}
