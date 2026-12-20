'use strict';

const assert = require('node:assert/strict');
const { requestSecurityError } = require('../backend/request_security');

function request(method, headers = {}, overrides = {}) {
  return {
    method,
    path: '/api/example',
    protocol: 'https',
    headers,
    get: (name) => name.toLowerCase() === 'host' ? 'panel.example.test' : '',
    ...overrides,
  };
}

assert.equal(requestSecurityError(request('GET')), '');
assert.equal(requestSecurityError(request('POST', { cookie: 'np_session=session' })), 'Request verification failed.');
assert.equal(requestSecurityError(request('POST', {
  cookie: 'np_session=session',
  'x-nexuspanel-request': '1',
  'sec-fetch-site': 'same-site',
  origin: 'https://evil.example.test',
})), 'Cross-site request blocked.');
assert.equal(requestSecurityError(request('POST', {
  cookie: 'np_session=session',
  'x-nexuspanel-request': '1',
  'sec-fetch-site': 'same-origin',
  origin: 'https://panel.example.test',
})), '');
assert.equal(requestSecurityError(request('POST', {
  'x-nexuspanel-request': '1',
  origin: 'https://evil.example.test',
})), 'Cross-site request blocked.');
// Bearer tokens must not bypass the browser CSRF gate on ordinary panel routes.
assert.equal(requestSecurityError(request('POST', { authorization: 'Bearer api-token' })), 'Request verification failed.');
assert.equal(requestSecurityError(request('POST', { 'x-nexuspanel-token': 'api-token' })), 'Request verification failed.');
// The dedicated host provisioning endpoint is the only token-authenticated exception.
assert.equal(requestSecurityError(request('POST', { authorization: 'Bearer api-token' }, { path: '/host/provision' })), '');
assert.equal(requestSecurityError(request('POST', { 'x-nexuspanel-token': 'api-token' }, { path: '/host/provision' })), '');
assert.equal(requestSecurityError(request('POST', {}, { path: '/tebex/webhook/42' })), '');
assert.equal(requestSecurityError(request('POST', { 'x-nexuspanel-transfer': 'backup-v1' }, { path: '/public/backups/token/world.zip' })), '');
assert.equal(requestSecurityError(request('POST', { 'x-nexuspanel-transfer': 'backup-v1' }, { path: '/example' })), 'Request verification failed.');

(async () => {
  const http = require('node:http');
  const { validatePublicBackupUrl, requestPublicBackup } = require('../backend/public_backup_transfer');
  const publicUrl = 'https://panel.example.test/api/public/backups/token/world.zip';
  await assert.rejects(validatePublicBackupUrl(publicUrl, async () => [
    { address: '8.8.8.8', family: 4 }, { address: '::ffff:127.0.0.1', family: 6 },
  ]), /private network/);
  const validated = await validatePublicBackupUrl(publicUrl, async () => [{ address: '8.8.8.8', family: 4 }]);
  assert.equal(validated.url.hostname, 'panel.example.test');
  await assert.rejects(validatePublicBackupUrl('http://[::ffff:127.0.0.1]/api/public/backups/token/world.zip'), /private network/);
  const server = http.createServer((req, res) => {
    assert.match(req.headers.host, /^panel\.example\.test:\d+$/);
    assert.equal(req.method, 'POST');
    assert.equal(req.headers['x-nexuspanel-request'], '1');
    res.writeHead(302, { Location: 'http://127.0.0.1:1/' });
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    // Exercise the transport with a controlled loopback endpoint, without
    // changing its production address validation or resolving a real domain.
    const response = await requestPublicBackup({
      url: new URL(`http://panel.example.test:${server.address().port}/api/public/backups/token/world.zip`),
      addresses: [{ address: '127.0.0.1', family: 4 }],
    }, AbortSignal.timeout(5000));
    assert.equal(response.statusCode, 302, 'redirects must not be followed');
    response.resume();
  } finally { await new Promise((resolve) => server.close(resolve)); }
  console.log('CSRF, origin and pinned backup transport tests passed.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
