'use strict';

const dns = require('node:dns').promises;
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');

const nonPublic = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) nonPublic.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  nonPublic.addSubnet(address, prefix, 'ipv6');
}
const globalIPv6 = new net.BlockList();
globalIPv6.addSubnet('2000::', 3, 'ipv6');

function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return nonPublic.check(address, 'ipv4');
  if (family === 6) return !globalIPv6.check(address, 'ipv6') || nonPublic.check(address, 'ipv6');
  return true;
}

async function validatePublicBackupUrl(value, lookup = dns.lookup) {
  let url;
  try { url = new URL(String(value || '')); }
  catch { throw new Error('Enter a valid public backup URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Only public HTTP or HTTPS backup URLs are allowed.');
  }
  if (!/\/api\/public\/backups\/[^/]+\/[^/]+$/.test(url.pathname)) throw new Error('This is not a NexusPanel public backup URL.');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const family = net.isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error('Backup imports cannot connect to local or private network addresses.');
  }
  return { url, addresses };
}

function pinnedLookup(addresses) {
  return (_hostname, options, callback) => {
    const suitable = options.family ? addresses.filter((entry) => entry.family === options.family) : addresses;
    if (!suitable.length) return callback(new Error('No validated address for the requested IP family.'));
    if (options.all) return callback(null, suitable);
    callback(null, suitable[0].address, suitable[0].family);
  };
}

function requestPublicBackup({ url, addresses }, signal) {
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    // Keep the real hostname for HTTP Host, TLS SNI and certificate validation.
    // Only socket DNS resolution is overridden; no automatic redirects occur.
    const request = transport.request(url, {
      method: 'POST', agent: false, signal, lookup: pinnedLookup(addresses),
      headers: { Accept: 'application/octet-stream', 'X-NexusPanel-Transfer': 'backup-v1', 'X-NexusPanel-Request': '1', 'Content-Length': '0' },
    }, resolve);
    request.on('error', reject);
    request.end();
  });
}

module.exports = { isPrivateAddress, validatePublicBackupUrl, pinnedLookup, requestPublicBackup };
