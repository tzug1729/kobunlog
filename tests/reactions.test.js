import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackendHandler } from '../server/backend.mjs';
const origin='https://example.test';
const owner='11111111-1111-4111-8111-111111111111';
const post='22222222-2222-4222-8222-222222222222';
const cookie='kobunlog_session='+Buffer.from(JSON.stringify({access_token:'fake.access.token',refresh_token:'fake-refresh'})).toString('base64url');
function request(body, authenticated=true) {
  return new Request(origin+'/api/reactions'+(body?'':'?postId='+post), {method:body?'POST':'GET',headers:{origin,...(authenticated?{cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
function setup() {
  const rows=new Set();const writes=[];
  const handler=createBackendHandler({url:'https://unit-test.supabase.co',publishableKey:'public-key',serviceKey:'server-key',fetcher:async(url,init)=>{
    if(url.endsWith('/auth/v1/user'))return Response.json({id:owner});
    assert.equal(init.headers.Authorization,'Bearer server-key');
    const body=JSON.parse(init.body);
    if(url.endsWith('/kobunlog_set_reaction')) {
      assert.equal(body.p_owner,owner);writes.push(body);
      if(body.p_active)rows.add(body.p_reaction);else rows.delete(body.p_reaction);
    }else assert.ok(url.endsWith('/kobunlog_read_reactions'));
    return Response.json({counts:{wokashi:rows.size},selected:body.p_owner?[...rows]:[]});
  }});
  return {handler,writes};
}
test('反応は本人だけが一種類一回留め、再送信で増えず取り消せる',async()=>{
  const {handler,writes}=setup();
  const body={postId:post,reactionId:'wokashi',active:true,owner_id:'forged'};
  for(let i=0;i<2;i++)assert.equal((await (await handler(request(body))).json()).counts.wokashi,1);
  assert.equal((await (await handler(request({...body,active:false}))).json()).counts.wokashi,0);
  assert.equal(writes.length,3);assert.ok(writes.every(value=>value.p_owner===owner));
});
test('未ログインは集計だけを読める。書込みと未知の種類や不正記事IDは拒否する',async()=>{
  const {handler,writes}=setup();
  assert.deepEqual((await (await handler(request(null,false))).json()).selected,[]);
  assert.equal((await handler(request({postId:post,reactionId:'wokashi',active:true},false))).status,401);
  for(const body of [{postId:post,reactionId:'unknown',active:true},{postId:'invalid',reactionId:'wokashi',active:true},{postId:post,reactionId:'wokashi',active:'true'}])assert.equal((await handler(request(body))).status,400);
  assert.equal(writes.length,0);
});
