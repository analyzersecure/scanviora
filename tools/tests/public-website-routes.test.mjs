import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const publicRoot = path.join(workspace, 'public');
const routeAliases = new Map([
  ['/', 'scanviora-landing-v4-1.html'],
  ['/privacy', 'privacy/index.html'],
  ['/terms', 'terms/index.html'],
  ['/support', 'support/index.html'],
  ['/delete-account', 'delete-account/index.html'],
]);

function staticPath(requestUrl) {
  const pathname = new URL(requestUrl, 'http://127.0.0.1').pathname;
  if (routeAliases.has(pathname)) return routeAliases.get(pathname);
  const decoded = decodeURIComponent(pathname).replace(/^\/+/, '');
  if (!decoded || decoded.split('/').some(part => part === '..' || part === '.')) return null;
  const candidate = path.resolve(publicRoot, decoded);
  if (!candidate.startsWith(publicRoot + path.sep)) return null;
  return candidate;
}

async function fileFor(url) {
  const mapped = staticPath(url);
  if (!mapped) return null;
  const candidate = path.isAbsolute(mapped) ? mapped : path.resolve(publicRoot, mapped);
  try {
    const info = await stat(candidate);
    return info.isFile() ? candidate : null;
  } catch {
    return null;
  }
}

test('standalone public website serves direct HTML routes without a backend', async t => {
  const server = createServer(async (request, response) => {
    const file = await fileFor(request.url || '/');
    if (!file) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    const content = await readFile(file);
    const type = file.endsWith('.html')
      ? 'text/html; charset=utf-8'
      : file.endsWith('.js')
        ? 'text/javascript; charset=utf-8'
        : file.endsWith('.css')
          ? 'text/css; charset=utf-8'
          : file.endsWith('.png')
            ? 'image/png'
            : 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    response.end(content);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;

  const routes = new Map([
    ['/', 'Current service availability'],
    ['/privacy', 'Who is responsible for your data'],
    ['/terms', 'The service'],
    ['/support', 'Contact channels'],
    ['/delete-account', 'Before you delete anything'],
    ['/privacy/index.html', 'Who is responsible for your data'],
    ['/terms/index.html', 'The service'],
    ['/support/index.html', 'Contact channels'],
    ['/delete-account/index.html', 'Before you delete anything'],
    ['/scanviora-landing-v4-1.html', 'Current service availability'],
  ]);
  for (const [route, expected] of routes) {
    const response = await fetch(`${origin}${route}`);
    const html = await response.text();
    assert.equal(response.status, 200, route);
    assert.match(response.headers.get('content-type') || '', /^text\/html/);
    assert.match(html, /<html\b/i, route);
    assert.match(html, /<h1\b/i, route);
    assert.match(html, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), route);
  }

  assert.equal((await fetch(`${origin}/api/health/live`)).status, 404);
  assert.equal((await fetch(`${origin}/.env`)).status, 404);
  assert.equal((await fetch(`${origin}/server/index.ts`)).status, 404);
  assert.equal((await fetch(`${origin}/storage/private-document.pdf`)).status, 404);
  const brand = await fetch(`${origin}/branding/scanviora-64.png`);
  assert.equal(brand.status, 200);
  assert.equal(brand.headers.get('content-type'), 'image/png');
});
