import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBlockedHostname,
  isPrivateOrLocalIp,
  parseUrlAndSecret,
  validatePublicHttpUrl,
} from './urlSafety';
import { encodeGithubRepoPath, isValidGithubRepoSlug } from './github';

test('parseUrlAndSecret splits pipe-delimited bearer token', () => {
  assert.deepEqual(parseUrlAndSecret('https://example.com/mcp | secret123'), [
    'https://example.com/mcp',
    'secret123',
  ]);
  assert.deepEqual(parseUrlAndSecret('https://example.com/mcp'), ['https://example.com/mcp', '']);
});

test('isPrivateOrLocalIp blocks loopback, private RFC1918, metadata, and IPv6 local addresses', () => {
  const blocked = [
    '127.0.0.1',
    '127.5.5.5',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.1',
    '169.254.169.254',
    '0.0.0.0',
    '100.64.0.5',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:169.254.169.254',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrLocalIp(ip), true, `expected ${ip} to be blocked`);
  }
});

test('isPrivateOrLocalIp allows public IPv4 and IPv6 addresses', () => {
  const allowed = ['8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.1', '2606:4700:4700::1111'];
  for (const ip of allowed) {
    assert.equal(isPrivateOrLocalIp(ip), false, `expected ${ip} to be allowed`);
  }
});

test('isBlockedHostname catches localhost and internal domains', () => {
  assert.equal(isBlockedHostname('localhost'), true);
  assert.equal(isBlockedHostname('api.localhost'), true);
  assert.equal(isBlockedHostname('metadata.google.internal'), true);
  assert.equal(isBlockedHostname('printer.local'), true);
  assert.equal(isBlockedHostname('example.com'), false);
});

test('validatePublicHttpUrl blocks non-http schemes, embedded credentials, and local URLs', () => {
  assert.equal(validatePublicHttpUrl('http://127.0.0.1:3000/api/health').ok, false);
  assert.equal(validatePublicHttpUrl('http://localhost:8080/mcp').ok, false);
  assert.equal(validatePublicHttpUrl('file:///etc/passwd').ok, false);
  assert.equal(validatePublicHttpUrl('javascript:alert(1)').ok, false);
  assert.equal(validatePublicHttpUrl('https://user:pass@example.com/mcp').ok, false);
  assert.equal(validatePublicHttpUrl('https://example.com/mcp').ok, true);
});

test('GitHub repo slug and path encoding block traversal and invalid segments', () => {
  assert.equal(isValidGithubRepoSlug('owner/repo-name_1.0'), true);
  assert.equal(isValidGithubRepoSlug('owner/../other'), false);
  assert.equal(isValidGithubRepoSlug('owner/repo/extra'), false);
  assert.equal(isValidGithubRepoSlug('owner/repo?x=1'), false);

  assert.equal(encodeGithubRepoPath('src/my file.js'), 'src/my%20file.js');
  assert.equal(encodeGithubRepoPath('/index.html'), 'index.html');
  assert.equal(encodeGithubRepoPath('../secret'), null);
  assert.equal(encodeGithubRepoPath('src//app.js'), null);
});
