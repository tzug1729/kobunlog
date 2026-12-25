import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackendHandler } from '../server/backend.mjs';
import { formatCount } from '../prototypes/vertical/content.js';

const origin = 'https://example.test';
const owner = '11111111-1111-4111-8111-111111111111';
const id = '22222222-2222-4222-8222-222222222222';
const postId = '33333333-3333-4333-8333-333333333333';
const cookie = 'kobunlog_session=' + Buffer.from(JSON.stringify({
  access_token: 'fake.access.token', refresh_token: 'fake-refresh',
})).toString('base64url');
function request(path, method = 'GET', body, signedIn = true) {
  return new Request(origin + path, {
    method, headers: { origin, ...(signedIn ? { cookie } : {}), 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
function backend(fetcher) {
  return createBackendHandler({
    url: 'https://unit-test.supabase.co', publishableKey: 'public', serviceKey: 'server', fetcher,
  });
}

test('削除には認証が必要で、所有者は送信された識別子でなく本人のJWTから決まる', async () => {
  let calls = 0;
  const handler = backend(async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer fake.access.token');
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner });
    calls++;
    assert.ok(url.endsWith('/kobunlog_delete_draft'));
    assert.deepEqual(JSON.parse(init.body), { p_id: id, p_scope: 'published', p_revision: 3 });
    return Response.json(null); // Another person's document is not visible to the caller.
  });
  const data = { id, scope: 'published', revision: 3, ownerId: 'forged' };
  assert.equal((await handler(request('/api/drafts', 'DELETE', data, false))).status, 401);
  assert.equal((await handler(request('/api/drafts', 'DELETE', data))).status, 404);
  assert.equal(calls, 1);
});

test('削除の応答が失われても、同じ依頼を安全に再試行できる', async () => {
  let attempted = 0;
  let mutations = 0;
  const handler = backend(async (url) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner });
    assert.ok(url.endsWith('/kobunlog_delete_draft'));
    if (++attempted === 1) { mutations++; throw new Error('response lost'); }
    return Response.json({ id, postId });
  });
  const remove = () => handler(request('/api/drafts', 'DELETE', { id, scope: 'published', revision: 3 }));
  assert.equal((await remove()).status, 502);
  assert.deepEqual(await (await remove()).json(), { id, postId });
  assert.deepEqual(await (await remove()).json(), { id, postId });
  assert.equal(mutations, 1);
});

test('確認時の題と版を返し、版や公開範囲が変わったときは再確認を求める', async () => {
  const snapshot = { scope: 'private', title: '現在の題', revision: 3, excerpt: '', createdAt: null };
  let code = 'P0412';
  let deletes = 0;
  const handler = backend(async (url, init) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner });
    if (url.endsWith('/kobunlog_delete_preview')) return Response.json(snapshot);
    assert.deepEqual(JSON.parse(init.body), { p_id: id, p_scope: 'private', p_revision: 3 });
    deletes++;
    return Response.json({ code }, { status: 400 });
  });
  assert.deepEqual(await (await handler(request('/api/drafts?id=' + id))).json(), snapshot);
  assert.equal((await handler(request('/api/drafts', 'DELETE', { id, scope: 'private' }))).status, 400);
  assert.equal(deletes, 0);
  const remove = () => handler(request('/api/drafts', 'DELETE', { id, scope: 'private', revision: 3 }));
  const changed = await remove();
  assert.equal(changed.status, 409);
  assert.equal((await changed.json()).error, 'deletion-revision-changed');
  code = 'P0409';
  assert.equal((await (await remove()).json()).error, 'deletion-scope-changed');
});

test('削除前から開いていた下書きは初回保存の版でも再保存できない', async () => {
  for (const expectedRevision of [0, 2]) {
    const handler = backend(async (url, init) => {
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner });
      assert.ok(url.endsWith('/kobunlog_save_draft'));
      assert.equal(JSON.parse(init.body).p_expected_revision, expectedRevision);
      return Response.json({ code: 'P0410' }, { status: 400 });
    });
    const saved = await handler(request('/api/drafts', 'POST', { id, title: '文', body: '本文', expectedRevision }));
    assert.equal(saved.status, 410);
    assert.equal((await saved.json()).error, 'draft-deleted');
  }
});

test('以前公開されていた文の削除、未掲載、通信失敗を区別する', async () => {
  for (const state of ['deleted', 'missing', 'offline']) {
    const handler = backend(async (url, init) => {
      if (url.includes('/kobunlog_posts?')) {
        return state === 'offline' ? new Response(null, { status: 503 }) : Response.json([]);
      }
      assert.ok(url.endsWith('/kobunlog_post_was_deleted'));
      assert.deepEqual(JSON.parse(init.body), { p_id: postId });
      return Response.json(state === 'deleted');
    });
    const response = await handler(request('/api/posts?id=' + postId, 'GET', null, false));
    assert.equal(response.status, { deleted: 410, missing: 404, offline: 503 }[state]);
  }
});

test('件数と頁番号を位取りの漢数字で示す', () => {
  assert.deepEqual([0, 1, 6, 10, 12, 100, 10001, null].map(formatCount),
    ['零', '一', '六', '十', '十二', '百', '一万一', '―']);
});
