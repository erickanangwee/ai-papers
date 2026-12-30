// Integration tests: a real server, real sockets and real files, because path
// handling differs between operating systems and a mock would hide that.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSiteServer } from '../scripts/serve.mjs';

let root, server;

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'ai-papers-'));
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'index.html'), '<h1>home</h1>');
  await writeFile(join(root, 'src', 'app.js'), 'export {};');
  await mkdir(join(root, 'fonts'));
  await writeFile(join(root, 'fonts', 'text.woff2'), 'font');
  await writeFile(join(root, 'PLAN.md'), 'private');
  server = createSiteServer(root);
  // Port 0 asks the OS for any free port, so tests never clash with port 3000.
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true });
});

// Uses http.request because fetch tidies "../" away before sending it.
const send = (path, method = 'GET') => new Promise((resolve, reject) => {
  request({ port: server.address().port, host: '127.0.0.1', path, method, agent: false }, (res) => {
    let body = '';
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).on('error', reject).end();
});

test('serves index.html at / and forbids caching', async () => {
  const { status, headers, body } = await send('/?v=1');
  assert.equal(status, 200);
  assert.equal(body, '<h1>home</h1>');
  assert.equal(headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(headers['cache-control'], 'no-store');
});

test('serves modules with a JavaScript type, which browsers require', async () => {
  const { status, headers } = await send('/src/app.js');
  assert.equal(status, 200);
  assert.equal(headers['content-type'], 'text/javascript; charset=utf-8');
});

test('serves fonts with a font type', async () => {
  const { status, headers } = await send('/fonts/text.woff2');
  assert.equal(status, 200);
  assert.equal(headers['content-type'], 'font/woff2');
});

test('shows an edited file on the next request', async () => {
  await writeFile(join(root, 'src', 'live.js'), 'one');
  assert.equal((await send('/src/live.js')).body, 'one');
  await writeFile(join(root, 'src', 'live.js'), 'two');
  assert.equal((await send('/src/live.js')).body, 'two');
});

for (const path of ['/missing.html', '/src/missing.js', '/src', '/src/', '/PLAN.md',
  '/src/../PLAN.md', '/src/%2e%2e/PLAN.md', '/src/..%2fPLAN.md', '/src/..%5cPLAN.md',
  '/../../secret', '/..%5c..%5csecret', '/src/app.js%00']) {
  test(`answers 404 for ${path}`, async () => {
    const { status, body } = await send(path);
    assert.equal(status, 404);
    assert.doesNotMatch(body, /private/);
  });
}

test('answers 400 for a malformed path and keeps running', async () => {
  assert.equal((await send('/%E0%A4%A')).status, 400);
  assert.equal((await send('/')).status, 200);
});

test('answers HEAD without a body and refuses writes', async () => {
  const head = await send('/', 'HEAD');
  assert.deepEqual([head.status, head.body], [200, '']);
  assert.equal((await send('/', 'POST')).status, 405);
});
