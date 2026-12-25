import test from 'node:test';
import assert from 'node:assert/strict';
import {createBackendHandler,matchesPost} from '../server/backend.mjs';
import {readDraftStore, validTags} from '../prototypes/vertical/content.js';

const post={id:crypto.randomUUID(),title:'秋の夜',body:'月**影**さやかなり。',author_name:'紫',tags:['月','秋']};

test('語句は表示文、作者、題、公開札から探し、選択した札は完全一致にする',()=>{
  for (const term of ['月影','紫','秋の','月']) assert.ok(matchesPost(post,term,'秋'));
  assert.ok(!matchesPost(post,'**',''));
  assert.ok(!matchesPost(post,'紫','秋の夜'));
});
test('百件目より古い公開記事まで検索し、非公開の下書きや分類には問い合わせない',async()=>{
  const handler = createBackendHandler({url:'https://unit-test.supabase.co',publishableKey:'test',serviceKey:'',
    fetcher:async url=>{
      assert.equal(new URL(url).pathname,'/rest/v1/kobunlog_posts');
      const offset=Number(new URL(url).searchParams.get('offset'));
      return Response.json(offset===0 ? Array(100).fill({...post,tags:[]}) : [post]);
    }});
  const response=await handler(new Request('https://example.test/api/posts?q=月影&tag=秋'));
  assert.equal(response.status,200);
  assert.deepEqual((await response.json()).posts.map(p=>p.id),[post.id]);
  const invalid=await handler(new Request('https://example.test/api/posts?ids=abc'));
  assert.equal(invalid.status,400);
});
test('公開札を端末に保存し、不正な札は受け付けない',()=>{
  const stored=readDraftStore(JSON.stringify({version:2,drafts:[{...post,updatedAt:new Date().toISOString()}]}));
  assert.deepEqual(stored.drafts[0].tags,post.tags);
  for (const tags of [[''],['歌','歌'],['月、歌'],['秋'.repeat(21)],[' a'],null]) assert.ok(!validTags(tags));
});
