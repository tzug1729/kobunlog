import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackendHandler } from '../server/backend.ts';
import { createAssessmentHandler, articleHash } from '../server/assessment.ts';
import { formatJapaneseDate } from '../shared/content.ts';
const origin = 'https://example.test';
const owner = '11111111-1111-4111-8111-111111111111';
const draft = {id:'22222222-2222-4222-8222-222222222222',title:'竹取物語',body:'春はあけぼの。',revision:2};
const cookie = 'kobunlog_session=' + Buffer.from(JSON.stringify({access_token:'fake.access.token',refresh_token:'fake-refresh'})).toString('base64url');
function req(path,body,authenticated=true) {
  return new Request(origin+path,{method:body?'POST':'GET',headers:{origin,...(authenticated?{cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
function setup({covers=false,choice='classical',cached=false,allowed=true,conflict=false,missingService=false,cacheFailure=false,passageChoice='classical',confidence=0.8,emptyPassages=false,administrator=false,bodyOverride=null,exempt=false}={}) {
  const storedDraft = {...draft,body:bodyOverride ?? draft.body};
  let calls=0, published=0, reserved=0;
  const result={revision:articleHash(storedDraft.title,storedDraft.body),overall:{choice,confidence:0.8},passages:emptyPassages?[]:[{field:'body',start:0,end:storedDraft.body.length,text:storedDraft.body,choice:passageChoice,confidence}]};
  if(exempt)Object.assign(result,{exemption:'poem-only-v1',providerCalled:false,overall:null,passages:[]});
  const handler=createBackendHandler({covers,url:'https://unit-test.supabase.co',publishableKey:'public-test',serviceKey:missingService?'':'server-test',adminUserIds:administrator?owner:'',fetcher:async(url,init)=>{
    if(url.endsWith('/auth/v1/user')) return Response.json({id:owner});
    if(url.includes('/kobunlog_drafts?')) { assert.ok(url.includes('owner_id=eq.'+owner)); return Response.json([storedDraft]); }
    if(url.includes('/kobunlog_assessments?')) return Response.json(cached?[{result}]:[]);
    if(url.endsWith('/kobunlog_reserve_usage')) {
      reserved++; assert.equal(init.headers.Authorization,'Bearer server-test');
      assert.deepEqual(JSON.parse(init.body),{p_owner:owner,p_kind:'jev'});
      return Response.json({allowed,...(!allowed?{error:'monthly-limit'}:{})});
    }
    if(url.endsWith('/kobunlog_cache_assessment')) {
      assert.equal(init.headers.apikey,'server-test');
      assert.equal(JSON.parse(init.body).p_body,storedDraft.body);
      return cacheFailure ? new Response(null,{status:503}):Response.json(null);
    }
    if(url.includes('/storage/v1/object/cover-image/')) {
      assert.equal(init.headers['Content-Type'],'image/jpeg');
      assert.equal(init.body[0],255);
      return Response.json({});
    }
    if(url.endsWith('/kobunlog_publish_cover')) {
      const body=JSON.parse(init.body);
      assert.equal(body.p_owner,owner);
      assert.match(body.p_key,/^[a-f0-9-]{36}\.jpg$/);
      published++;
      return Response.json({id:storedDraft.id,coverImageKey:body.p_key});
    }
    if(url.endsWith('/kobunlog_publish')) {
      published++; assert.equal(init.headers.apikey,'server-test');
      assert.deepEqual(JSON.parse(init.body),{p_owner:owner,p_draft:storedDraft.id,p_revision:2,p_hash:result.revision});
      return conflict?Response.json({code:'40001'},{status:409}):Response.json({id:storedDraft.id});
    }
    throw new Error('Unexpected provider path');
  }});
  const assess=async(request,{beforeProvider})=>{
    assert.deepEqual(await request.json(),{title:storedDraft.title,body:storedDraft.body});
    if(exempt){calls++;return Response.json(result);}
    const reservation=await beforeProvider();
    if(!reservation.allowed) return Response.json({error:reservation.error},{status:429});
    calls++;return Response.json(result);
  };
  return {run:(path='/api/publish',body={draftId:storedDraft.id,revision:2})=>handler(req(path,body),assess),stats:()=>({calls,published,reserved})};
}
test('確認済みの投稿と記録照会は記録消失時にJevへ再送しない', async () => {
  for (const path of ['/api/assessment','/api/publish']) {
    const context=setup();
    const response=await context.run(path,{draftId:draft.id,revision:2,cachedOnly:true});
    assert.equal(response.status,409);
    assert.equal((await response.json()).error,'assessment-missing');
    assert.deepEqual(context.stats(),{calls:0,reserved:0,published:0});
  }
});

test('公開は本人の保存内容を判定・記録してから実行し、クライアントの合格主張は無視する',async()=>{
  const context=setup();
  const response=await context.run('/api/publish',{draftId:draft.id,revision:2,owner_id:'forged',overall:{choice:'classical'},body:'forged'});
  assert.equal(response.status,200);assert.deepEqual(context.stats(),{calls:1,published:1,reserved:1});
});
test('現代文と判定保留は公開せず、修正を求める',async()=>{
  for(const choice of ['other','uncertain']) {
    const context=setup({choice}); const response=await context.run();
    assert.equal(response.status,422);assert.equal((await response.json()).error,'revision-required');assert.equal(context.stats().published,0);
  }
});
test('同じ内容の判定済み記録は外部通信と回数消費なしで再利用する',async()=>{
  const context=setup({cached:true});assert.equal((await context.run()).status,200);
  assert.deepEqual(context.stats(),{calls:0,published:1,reserved:0});
});
test('上限・追加設定不足・記録障害・公開時の競合では公開しない',async()=>{
  for(const options of [{allowed:false},{missingService:true},{cacheFailure:true}]) {
    const context=setup(options);assert.notEqual((await context.run()).status,200);assert.equal(context.stats().published,0);
  }
  const context=setup({conflict:true});assert.equal((await context.run()).status,409);
});
test('外部API障害は予約済みでも公開・合格にならない',async()=>{
  let reserved=0;
  const assess=createAssessmentHandler({apiKey:'test-key',fetcher:async()=>new Response(null,{status:503})});
  const response=await assess(new Request(origin+'/api/assessment',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(draft)}),{beforeProvider:async()=>{reserved++;return {allowed:true};}});
  assert.equal(response.status,502);assert.equal(reserved,1);assert.equal((await response.json()).overall,undefined);
});
test('公開一覧は匿名で読めるが、下書き・所有者UUID・内部判定を取得しない',async()=>{
  const handler=createBackendHandler({url:'https://unit-test.supabase.co',publishableKey:'test-public',fetcher:async(url,init)=>{
    assert.ok(url.includes('/kobunlog_posts?select=id,title,body,author_name,author_handle,published_at,updated_at'));
    assert.equal(url.includes('owner_id'),false);assert.equal(init.headers.Authorization,undefined);return Response.json([]);
  }});
  assert.equal((await handler(req('/api/posts',null,false))).status,200);
});
test('日付は日本時間の新暦に和名を当て、西暦年と朔日を表示する',()=>{
  assert.equal(formatJapaneseDate('2026-11-30T15:00:00Z'),'二○二六年師走朔日');
  assert.equal(formatJapaneseDate('2026-12-31T12:00:00Z'),'二○二六年師走三十一日');
  assert.equal(formatJapaneseDate('2027-01-01T00:00:00Z'),'二○二七年睦月朔日');
  assert.equal(formatJapaneseDate('invalid'),'');
});

test('廃止した経路は認証や外部通信を行わず見つからないと返す', async () => {
  const handler = createBackendHandler({url:'https://unit-test.supabase.co', publishableKey:'test-public', fetcher:async()=>assert.fail('外部通信不要')});
  for (const method of ['GET','POST']) {
    const response = await handler(new Request(origin+'/api/translation', {method}));
    assert.equal(response.status,404);
  }
});

test('全体が古文でも部分の現代文・保留・低確信・欠落は公開せず、保存済み結果も同じ規則で拒否する', async () => {
  for (const cached of [false,true]) {
    for (const options of [{passageChoice:'other'},{passageChoice:'uncertain'},{confidence:0.49},{emptyPassages:true}]) {
      const context=setup({...options,cached});
      const response=await context.run();
      assert.equal(response.status,422);
      assert.equal((await response.json()).error,'revision-required');
      assert.equal(context.stats().published,0);
    }
  }
});

test('設定済み管理者だけが日次・月次枠を使わず判定でき、通常の公開条件は維持する',async()=>{
  const admin=setup({administrator:true,allowed:false});
  assert.equal((await admin.run()).status,200);assert.deepEqual(admin.stats(),{calls:1,published:1,reserved:0});
  const rejected=setup({administrator:true,passageChoice:'other'});
  assert.equal((await rejected.run()).status,422);assert.equal(rejected.stats().published,0);
  const ordinary=setup({allowed:false});
  assert.equal((await ordinary.run('/api/publish',{draftId:draft.id,revision:2,administrator:true,jevUnlimited:true})).status,429);
  assert.equal(ordinary.stats().reserved,1);
});

test('所有者の歌だけを明示免除で公開でき、通常文に偽の歌免除を適用できない',async()=>{
  const poem=setup({bodyOverride:'//これは歌です//',exempt:true});
  assert.equal((await poem.run()).status,200);assert.deepEqual(poem.stats(),{calls:1,published:1,reserved:0});
  const reused=setup({bodyOverride:'//これは歌です//',exempt:true,cached:true});
  assert.equal((await reused.run()).status,200);assert.deepEqual(reused.stats(),{calls:0,published:1,reserved:0});
  const forged=setup({exempt:true});
  assert.equal((await forged.run()).status,502);assert.equal(forged.stats().published,0);
  const cached=setup({exempt:true,cached:true});assert.equal((await cached.run()).status,502);
});


test('手動確認からそのまま投稿すると一度の判定と予約だけで済み、変更後は再判定する', async () => {
  let stored = {...draft};
  const records = new Map();
  let calls = 0, reservations = 0, publications = 0;
  const handler = createBackendHandler({url:'https://unit-test.supabase.co',publishableKey:'public-test',serviceKey:'server-test',fetcher:async (url, init) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({id:owner});
    if (url.includes('/kobunlog_drafts?')) return Response.json([stored]);
    if (url.includes('/kobunlog_assessments?')) {
      const hash = new URL(url).searchParams.get('content_hash').slice(3);
      return Response.json(records.has(hash) ? [{result:records.get(hash)}] : []);
    }
    if (url.endsWith('/kobunlog_reserve_usage')) { reservations++; return Response.json({allowed:true}); }
    if (url.endsWith('/kobunlog_cache_assessment')) { const input=JSON.parse(init.body); records.set(input.p_hash,input.p_result); return Response.json(null); }
    if (url.endsWith('/kobunlog_publish')) { publications++; return Response.json({id:draft.id}); }
    assert.fail('Unexpected path');
  }});
  const assess = async (request, {beforeProvider}) => {
    const input = await request.json();
    await beforeProvider(); calls++;
    const choice = input.body.includes('変更') ? 'other' : 'classical';
    return Response.json({revision:articleHash(input.title,input.body),overall:{choice,confidence:0.9},passages:[{field:'body',text:input.body,start:0,end:input.body.length,choice,confidence:0.9}]});
  };
  const run = path => handler(req(path,{draftId:draft.id,revision:stored.revision}),assess);
  assert.equal((await run('/api/assessment')).status,200);
  stored.revision++;
  const published=await run('/api/publish');
  assert.equal(published.status,200);
  assert.equal((await published.json()).cached,true);
  assert.deepEqual([calls,reservations,publications],[1,1,1]);
  stored={...stored,body:stored.body+'変更',revision:stored.revision+1};
  assert.equal((await run('/api/publish')).status,422);
  const denied=await run('/api/publish');
  assert.equal(denied.status,422);
  assert.equal((await denied.json()).cached,true);
  assert.deepEqual([calls,reservations,publications],[2,2,1]);
});

test('挿絵は画像を再符号化し、保存した鍵だけを公開処理へ渡す',async()=>{
  const {default:sharp}=await import('sharp');
  const cover=(await sharp({create:{width:2,height:2,channels:3,background:'white'}}).png().toBuffer()).toString('base64');
  const context=setup({covers:true,cached:true});
  for (const [value,status] of [['not-an-image',400],[cover,200]]) {
    const res=await context.run('/api/publish',{draftId:draft.id,revision:2,cover:value});
    assert.equal(res.status,status);
  }
  assert.equal(context.stats().published,1);
});
