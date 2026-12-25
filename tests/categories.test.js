import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackendHandler } from '../server/backend.mjs';

const id = 'abcdef12-3456-4789-9234-123456789abc';
const origin = 'http://localhost';
const session = Buffer.from(JSON.stringify({ access_token: 'user-token', refresh_token: 'refresh' })).toString('base64url');
function request(input, cookie = 'kobunlog_session=' + session) {
  return new Request(origin + '/api/categories', {
    headers: { origin, cookie, 'content-type': 'application/json' },
    ...(input && { method: 'POST', body: JSON.stringify(input) }),
  });
}
function backend(rpc) {
  return createBackendHandler({
    url: 'https://example.supabase.co', publishableKey: 'test',
    fetcher: async (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer user-token');
      if (url.endsWith('/auth/v1/user')) return Response.json({ id });
      return rpc(new URL(url).pathname, JSON.parse(options.body));
    },
  });
}

test('類の一覧は認証を要し、本人のトークンで取得する', async () => {
  const data = { categories: [], drafts: [] };
  const handle = backend((path, body) => {
    assert.equal(path, '/rest/v1/rpc/kobunlog_categories_list');
    assert.deepEqual(body, {});
    return Response.json(data);
  });
  assert.equal((await handle(request(null, ''))).status, 401);
  assert.deepEqual(await (await handle(request())).json(), data);
});

test('類の保存では所有者の申告を捨て、版と重複を除いた文を渡す', async () => {
  const handle = backend((path, body) => {
    assert.equal(path, '/rest/v1/rpc/kobunlog_save_category');
    assert.deepEqual(body, { p_id: id, p_name: '日記', p_revision: 2, p_drafts: [id] });
    return Response.json({ id, revision: 3 });
  });
  const response = await handle(request({ owner: 'other', id, revision: 2, name: ' 日記 ', draftIds: [id, id] }));
  assert.equal((await response.json()).category.revision, 3);
});

test('類の空名、長すぎる名、不正な文、版の欠落を拒む', async () => {
  const handle = backend();
  for (const invalid of [{ name: '　' }, { name: 'あ'.repeat(65) }, { draftIds: ['bad'] }, { id }]) {
    assert.equal((await handle(request({ name: '歌', draftIds: [], ...invalid }))).status, 400);
  }
});

test('類の競合・他人の文・重複・障害では保存成功を返さない', async () => {
  for (const [code, status] of [[null, 409], ['23503', 409], ['23505', 409], ['unknown', 503]]) {
    const handle = backend(() => Response.json(code ? { code } : null, { status: code ? 400 : 200 }));
    assert.equal((await handle(request({ name: '歌', draftIds: [] }))).status, status);
  }
});
