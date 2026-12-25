import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackendHandler } from '../server/backend.mjs';
import { topReactions } from '../prototypes/vertical/reactions.js';
const owner='11111111-1111-4111-8111-111111111111';
const post='22222222-2222-4222-8222-222222222222';
const second='33333333-3333-4333-8333-333333333333';
const cookie='kobunlog_session='+Buffer.from(JSON.stringify({access_token:'fake.access.token',refresh_token:'fake-refresh'})).toString('base64url');
test('反応の上位三種は正の件数順で、同数でも安定し、未知の種類を出さない',()=>{
  const catalog=['g','f','e','d','c','b','a'].map(id=>({id,label:id}));
  assert.deepEqual(topReactions({a:2,b:9,c:9,d:0,e:1,unknown:100},catalog).map(item=>item.id),['b','c','a']);
  const counts = {a:100,b:12,c:12,d:10,e:1,f:1,g:0,unknown:999};
  assert.deepEqual(topReactions(counts, catalog, 5).map(item => item.id), ['a','b','c','d','e']);
  assert.deepEqual(topReactions({},catalog),[]);
});
test('公開一覧の集計は一括取得し、集計障害でも本文を残して不明な件数をゼロと偽らない',async()=>{
  for(const failure of [false,true]) {
    let metadataCalls=0;
    const handler=createBackendHandler({url:'https://unit-test.supabase.co',publishableKey:'public',serviceKey:'service',fetcher:async(url,init)=>{
      if(url.includes('/kobunlog_posts?'))return Response.json([{id:post,body:'古文なり。'},{id:second,body:'反応なし。'}]);
      assert.ok(url.endsWith('/kobunlog_post_reaction_counts'));assert.deepEqual(JSON.parse(init.body),{p_posts:[post,second]});metadataCalls++;
      return failure?new Response(null,{status:503}):Response.json({[post]:{wokashi:7},[second]:{}});
    }});
    const response=await handler(new Request('https://example.test/api/posts'));
    assert.equal(response.status,200);const data=await response.json();
    assert.equal(data.posts[0].body,'古文なり。');assert.deepEqual(data.posts.map(row => row.reaction_counts), failure ? [null,null] : [{wokashi:7},{}]);
    assert.deepEqual(data.posts.map(row => row.reaction_total), failure ? [null,null] : [7,0]);assert.equal(metadataCalls,1);
  }
});
test('下書きの日付と公開記事の反応は認証した本人のUUIDで取得する',async()=>{
  const handler=createBackendHandler({url:'https://unit-test.supabase.co',publishableKey:'public',serviceKey:'service',fetcher:async(url,init)=>{
    if(url.endsWith('/auth/v1/user'))return Response.json({id:owner});
    if(url.includes('/kobunlog_drafts?'))return Response.json([{id:post,title:'題',body:'文',revision:1,updated_at:'2026-11-17T00:00:00Z'}]);
    if(url.endsWith('/kobunlog_deleted_draft_ids')) { assert.equal(init.headers.Authorization, 'Bearer fake.access.token'); return Response.json([second]); }
    assert.ok(url.endsWith('/kobunlog_draft_details'));assert.deepEqual(JSON.parse(init.body),{p_owner:owner,p_drafts:[post]});
    return Response.json([{id:post,created_at:null,post_id:post,reaction_total:3}]);
  }});
  const response=await handler(new Request('https://example.test/api/drafts?p_owner=forged',{headers:{cookie}}));
  const data=await response.json();assert.equal(response.status,200);assert.equal(data.drafts[0].created_at,null);assert.equal(data.drafts[0].reaction_total,3);assert.deepEqual(data.deletedDrafts,[second]);
});

test('作者の頁は表示名や認証IDを使わず公開記事のIDで問い合わせる', async () => {
  const handler = createBackendHandler({
    url: 'https://unit-test.supabase.co', publishableKey: 'public', serviceKey: 'service',
    fetcher: async (url, init) => {
      if (url.endsWith('/kobunlog_author_posts')) {
        assert.deepEqual(JSON.parse(init.body), { p_article: post });
        return Response.json([{ id: second, author_name: '花' }]);
      }
      assert.ok(url.endsWith('/kobunlog_post_reaction_counts'));
      return Response.json({});
    },
  });
  const request = query => handler(new Request('https://example.test/api/posts?' + query));
  assert.equal((await request('authorOf=invalid')).status, 400);
  assert.equal((await request('authorOf=' + post + '&id=' + post)).status, 400);
  const result = await (await request('authorOf=' + post)).json();
  assert.deepEqual(result.posts.map(article => article.id), [second]);
});
