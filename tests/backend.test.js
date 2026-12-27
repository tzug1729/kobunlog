import test from 'node:test';
import assert from 'node:assert/strict';
import { articleHash } from '../server/assessment.ts';
import { createBackendHandler } from '../server/backend.ts';

const origin = 'http://localhost:3000';
const userId = '11111111-1111-4111-8111-111111111111';
const draftId = '22222222-2222-4222-8222-222222222222';
const session = { access_token: 'test.access.token', refresh_token: 'test-refresh' };
const cookie = 'kobunlog_session=' + Buffer.from(JSON.stringify(session)).toString('base64url');
function request(path, body, useCookie = true, extra = {}) {
  return new Request(origin + path, { method: body ? 'POST' : 'GET',
    headers: { origin, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(useCookie ? { cookie } : {}), ...extra },
    ...(body ? { body: JSON.stringify(body) } : {}) });
}
function backend(fetcher) {
  return createBackendHandler({ url: 'https://unit-test.supabase.co', publishableKey: 'fake-publishable', serviceKey: 'fake-service', fetcher });
}
const validUser = Response.json({ id: userId });
const saved = { id: draftId, title: '春', body: '春はあけぼの。', revision: 1, updated_at: '2026-11-14T12:00:00Z' };

test('ログインはHttpOnlyのcookieだけにトークンを置き、本文に返さない', async () => {
  const handler = backend(async (url, init) => {
    if (url.includes('/kobunlog_profiles?')) return Response.json([]);
    assert.equal(url, 'https://unit-test.supabase.co/auth/v1/token?grant_type=password');
    assert.equal(init.headers.apikey, 'fake-publishable');
    return Response.json({ ...session, user: { id: userId } });
  });
  const result = await handler(request('/api/auth', { action: 'login', email: 'author@example.com', password: 'testPass123' }, false));
  assert.equal(result.status, 200);
  assert.match(result.headers.get('set-cookie'), /HttpOnly/);
  assert.match(result.headers.get('set-cookie'), /SameSite=Strict/);
  const body = await result.json();
  assert.deepEqual(body, { user: { id: userId } });
  assert.equal(JSON.stringify(body).includes('test.access'), false);
});

test('登録のメール確認待ちをログイン成功としない', async () => {
  const handler = backend(async (url) => url.endsWith('/kobunlog_signup_available') ? Response.json({username:true,email:true,namePolicy:'japanese-v1'}) : Response.json({ user: { id: userId } }));
  const result = await handler(request('/api/auth', { action: 'signup', email: 'author@example.com', password: 'testPass123', displayName: '花' }, false));
  assert.deepEqual(await result.json(), { confirmationRequired: true });
  assert.equal(result.headers.get('set-cookie'), null);
});

test('匿名・別Origin・不正な認証情報ではDBへ保存しない', async () => {
  const handler = backend(async () => assert.fail('Must not fetch'));
  assert.equal((await handler(request('/api/drafts', null, false))).status, 401);
  assert.equal((await handler(request('/api/drafts', {}, false, { origin: 'https://unrelated.example' }))).status, 403);
  assert.equal((await handler(request('/api/auth', { action: 'login', email: 'invalid', password: 'short' }, false))).status, 400);
});

test('cookieの主張を信用せずSupabaseでユーザーを検証する', async () => {
  let requests = 0;
  const handler = backend(async () => { requests++; return new Response('{}', { status: 401 }); });
  const response = await handler(request('/api/drafts'));
  assert.equal(response.status, 401);
  assert.equal(requests, 2);
  assert.match(response.headers.get('set-cookie'), /Max-Age=0/);
});

test('期限切れセッションを更新し、新トークンで所有者を検証する', async () => {
  let oldChecked = false;
  const handler = backend(async (url, init) => {
    if (url.endsWith('/auth/v1/user') && init.headers.Authorization === 'Bearer test.access.token') {
      oldChecked = true; return new Response('{}', { status: 401 });
    }
    if (url.includes('grant_type=refresh_token')) return Response.json({ access_token: 'new.access.token', refresh_token: 'new-refresh' });
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: userId });
    return Response.json([]);
  });
  const response = await handler(request('/api/drafts'));
  assert.equal(response.status, 200);
  assert.equal(oldChecked, true);
  assert.match(response.headers.get('set-cookie'), /kobunlog_session=/);
});

test('保存は検証したユーザーのJWTを使い、クライアント指定のowner_idを渡さない', async () => {
  const handler = backend(async (url, init) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: userId });
    assert.equal(url.endsWith('/rpc/kobunlog_save_draft'), true);
    assert.equal(init.headers.Authorization, 'Bearer test.access.token');
    assert.deepEqual(JSON.parse(init.body), { p_id: draftId, p_title: '春', p_body: '春はあけぼの。', p_expected_revision: 0 });
    return Response.json([saved]);
  });
  const response = await handler(request('/api/drafts', { id: draftId, title: '春', body: '春はあけぼの。', expectedRevision: 0, owner_id: 'forged' }));
  assert.equal(response.status, 200);
});

test('版の競合を409として返し、入力を成功した保存へすり替えない', async () => {
  const handler = backend(async (url) => url.endsWith('/auth/v1/user')
    ? Response.json({ id: userId }) : Response.json({ code: '40001' }, { status: 409 }));
  const response = await handler(request('/api/drafts', { id: draftId, title: '春', body: '文', expectedRevision: 1 }));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: 'revision-conflict' });
});

test('判定は所有者の保存版のみ。古い版・他人のID・偽の本文は利用しない', async () => {
  let rows = [saved];
  let called = 0;
  const handler = backend(async (url) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: userId });
    if (url.endsWith('/kobunlog_cache_assessment')) return Response.json(null);
    assert.equal(url.includes('owner_id=eq.' + userId), true);
    return Response.json(url.includes('/kobunlog_assessments?') ? [] : rows);
  });
  const assess = async (req) => { called++; assert.deepEqual(await req.json(), { title: saved.title, body: saved.body }); return Response.json({ revision: articleHash(saved.title,saved.body), overall: {choice:'classical'} }); };
  let response = await handler(request('/api/assessment', { draftId, revision: 2 }), assess);
  assert.equal(response.status, 409);
  rows = [];
  response = await handler(request('/api/assessment', { draftId, revision: 1 }), assess);
  assert.equal(response.status, 404);
  assert.equal(called, 0);
  rows = [saved];
  response = await handler(request('/api/assessment', { draftId, revision: 1, body: 'forged' }), assess);
  assert.equal(response.status, 200);
  assert.equal(called, 1);
});

test('通信障害は資格情報やprovider応答を露出しない', async () => {
  const handler = backend(async () => { throw new Error('private-token'); });
  const response = await handler(request('/api/auth'));
  assert.equal(response.status, 502);
  assert.equal((await response.text()).includes('private-token'), false);
});


test('認証サービスが落ちていてもログアウトで手元のcookieを消す', async () => {
  const handler = backend(async () => { throw new Error('private-token'); });
  const response = await handler(request('/api/auth', { action: 'logout' }));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /Max-Age=0/);
  assert.deepEqual(await response.json(), { user: null });
});


test('新規登録は英字と数字を要求するが、既存パスワードのログインは拒まない', async () => {
  const handler = backend(async () => Response.json({ ...session, user: { id: userId } }));
  for (const password of ['abcdefgh', '12345678', 'abc123']) {
    const response = await handler(request('/api/auth', { action: 'signup', email: 'author@example.com', password }, false));
    assert.equal(response.status, 400);
  }
  assert.equal((await handler(request('/api/auth', { action: 'login', email: 'author@example.com', password: 'abcdefgh' }, false))).status, 200);
});


test('未適用DBと不正な名は登録前に止める', async () => {
  for (const [available, expected] of [[Response.json({username:false,email:true,namePolicy:'japanese-v1'}), 'invalid-profile'], [new Response('{}', {status:404}), 'profiles-unavailable']]) {
    let called = 0;
    const handler = backend(async (url) => { called++; assert.ok(url.endsWith('/kobunlog_signup_available')); return available; });
    const response = await handler(request('/api/auth', {action:'signup',email:'author@example.com',password:'valid123',displayName:'花'}, false));
    assert.equal((await response.json()).error, expected);
    assert.equal(called, 1);
  }
  const handler = backend(async () => assert.fail('No network for invalid profile'));
  assert.equal((await (await handler(request('/api/auth', {action:'signup',email:'author@example.com',password:'valid123',displayName:''}, false))).json()).error, 'invalid-profile');
});
test('登録メタデータと表示名を渡しても、本人のUUIDは差し替えない', async () => {
  const handler = backend(async (url, init) => {
    if (url.endsWith('/kobunlog_signup_available')) return Response.json({username:true,email:true,namePolicy:'japanese-v1'});
    if (url.endsWith('/auth/v1/signup')) {
      assert.deepEqual(JSON.parse(init.body).data, {display_name:'花'});
      return Response.json({...session,user:{id:userId}});
    }
    return Response.json([{display_name:'花',handle:'hana'}]);
  });
  const response = await handler(request('/api/auth', {action:'signup',email:'author@example.com',password:'valid123',displayName:'花',id:draftId}, false));
  assert.deepEqual((await response.json()).user, {id:userId,displayName:'花',handle:'hana'});
});

test('認証設定はユーザー名を扱えることを返す', async () => {
  const response = await backend(async () => assert.fail('Anonymous configuration does not call provider'))(request('/api/auth', null, false));
  assert.equal((await response.json()).supportsProfiles, true);
});

test('下書きは二百件の次の頁へ進み、不正な位置は拒む', async()=>{
  const handler=backend(async url=>{
    if(url.endsWith('/auth/v1/user')) return Response.json({id:userId});
    if(url.includes('/kobunlog_drafts?')){
      const offset=new URL(url).searchParams.get('offset');
      return Response.json(Array.from({length:offset==='0'?200:1},()=>saved));
    }
    return Response.json([]);
  });
  const first=await handler(request('/api/drafts'));
  assert.equal((await first.json()).nextOffset,200);
  const last=await handler(request('/api/drafts?offset=200'));
  const page=await last.json();
  assert.equal(page.drafts.length,1);
  assert.equal(page.nextOffset,undefined);
  assert.equal((await handler(request('/api/drafts?offset=-1'))).status,400);
});
