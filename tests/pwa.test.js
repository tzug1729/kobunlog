import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const root = new URL('../prototypes/vertical/', import.meta.url);
test('ホーム画面の絵は宣言通りの寸法で、通常用とマスク用を備える', () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', root)));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
  for (const icon of manifest.icons) {
    const data = readFileSync(new URL(icon.src.slice(1), root));
    assert.equal(icon.sizes, data.readUInt32BE(16) + 'x' + data.readUInt32BE(20));
  }
});

test('通信断でも管理画面の外枠のみを返し、認証・下書き・確認リンクは介入しない', async () => {
  const listeners = {};
  const origin = 'https://example.test';
  const script = readFileSync(new URL('sw.js', root), 'utf8');
  runInNewContext(script, {
    self: { location: { origin }, addEventListener: (type, callback) => { listeners[type] = callback; } },
    URL, Response, fetch: async () => { throw new Error('offline'); },
    caches: { open: async () => ({ match: async path => path }) },
  });
  function intercepted(path, method = 'GET') {
    let response;
    const request = { url: new URL(path, origin).href, method, mode: 'navigate' };
    listeners.fetch({ request, respondWith: value => { response = value; } });
    return response;
  }
  for (const path of ['/api/auth', '/api/drafts', '/api/categories', '/api/account', '/?recovery=1&code=test', 'https://other.test/app.js']) {
    assert.equal(intercepted(path), undefined);
  }
  assert.equal(intercepted('/', 'POST'), undefined);
  assert.equal(await intercepted('/admin/posts/abc'), '/');
  assert.equal(await intercepted('/admin/categories'), '/');
  assert.equal(await intercepted('/style.css'), '/style.css');
});
