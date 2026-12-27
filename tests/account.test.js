import test from 'node:test';
import assert from 'node:assert/strict';
import {createBackendHandler} from '../server/backend.ts';
const origin='https://example.test';
const id='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const email='writer@example.test';
const session={access_token:'test.access.token',refresh_token:'test-refresh'};
const cookie='kobunlog_session='+Buffer.from(JSON.stringify(session)).toString('base64url')+'; kobunlog_password_verifier='+'v'.repeat(43);
const request=(body,authenticated=true)=>new Request(origin+'/api/account',{method:body?'POST':'GET',headers:{origin,...(authenticated?{cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
function setup(responder){return createBackendHandler({url:'https://unit-test.supabase.co',publishableKey:'public-test',serviceKey:'service-test',fetcher:async(url,init)=>{
 if(url.endsWith('/auth/v1/user')&&init.method==='GET')return Response.json({id,email});
 if(url.includes('/kobunlog_profiles?'))return Response.json([{display_name:'花',handle:'writer'}]);
 return responder(url,init);
}});}
const never=()=>assert.fail('Unexpected external operation');
test('設定はログイン必須で、現在の宛てと名前だけを返す',async()=>{
 const handler=setup(never);
 assert.equal((await handler(request(null,false))).status,401);
 const data=await(await handler(request())).json();
 assert.deepEqual(data,{user:{id,email,displayName:'花',handle:'writer'}});
 assert.equal('password' in data.user,false);
});
test('名を改めるときは本人のJWTを使い、同じ表示名でも拒まない',async()=>{
 const handler=setup(async(url,init)=>{
  assert.ok(url.endsWith('/kobunlog_rename'));assert.equal(init.headers.Authorization,'Bearer '+session.access_token);
  assert.deepEqual(JSON.parse(init.body),{p_username:'花'});return Response.json(null);
 });
 assert.equal((await handler(request({action:'rename',displayName:'花',owner_id:other}))).status,200);
 assert.equal((await setup(never)(request({action:'rename',displayName:'Writer'}))).status,400);
});
test('メール重複・不正文字なら更新を送らない。確認はSupabaseへ委ねる',async()=>{
 for(const available of [false,true]){
  let updates=0;
  const handler=setup(async(url,init)=>{
   if(url.endsWith('/kobunlog_signup_available'))return Response.json({email:available});
   updates++;assert.ok(url.endsWith('/auth/v1/user'));assert.deepEqual(JSON.parse(init.body),{email:'new+tag@example.test'});return Response.json({id,email});
  });
  const response=await handler(request({action:'email',email:'new+tag@example.test'}));
  assert.equal(response.status,available?200:409);assert.equal(updates,available?1:0);
 }
 assert.equal((await setup(never)(request({action:'email',email:'Ａ@example.test'}))).status,400);
});
test('確認リンクの送り先はクライアントの宛てではなく、検証した本人のメール',async()=>{
 const handler=setup(async(url,init)=>{
  const body=JSON.parse(init.body);
  if(url.includes('/auth/v1/recover?')){assert.equal(body.email,email);assert.equal(body.code_challenge_method,'s256');assert.match(body.code_challenge,/^[A-Za-z0-9_-]{43}$/);assert.ok(url.includes('redirect_to='));return Response.json({});}
  assert.ok(url.endsWith('/kobunlog_password_proof'));assert.equal(body.p_action,'clear');return Response.json(true);
 });
 assert.deepEqual(await(await handler(request({action:'password-link',email:'attacker@example.test'}))).json(),{linkSent:true});
});
test('未確認・期限切れ・使い済みのコードではパスワードを変更しない',async()=>{
 let changes=0;
 const handler=setup(async(url)=>{
  if(url.endsWith('/kobunlog_password_proof'))return Response.json(false);
  changes++;return Response.json({});
 });
 const response=await handler(request({action:'password',password:'NewPass123',verified:true}));
 assert.equal(response.status,403);assert.equal((await response.json()).error,'code-required');assert.equal(changes,0);
 assert.equal((await setup(never)(request({action:'password',password:'NewPass123!'}))).status,400);
});
test('無効リンクと別アカウントの確認結果は証明記録を作らない',async()=>{
 for(const result of [Response.json({},{status:403}),Response.json({...session,user:{id:other,email}})]){
  let verified=0;
  const handler=setup(async(url,init)=>{
   assert.ok(url.endsWith('/auth/v1/token?grant_type=pkce'));verified++;assert.deepEqual(JSON.parse(init.body),{auth_code:'test-auth-code',code_verifier:'v'.repeat(43)});return result;
  });
  assert.equal((await handler(request({action:'password-verify',code:'test-auth-code'}))).status,400);assert.equal(verified,1);
 }
});
test('正しい確認リンクはセッションと結び付け、資格情報をHttpOnly cookie以外に出さない',async()=>{
 const recovered={access_token:'recovered.access.token',refresh_token:'recovered-refresh',user:{id,email}};
 const handler=setup(async(url,init)=>{
  if(url.endsWith('/auth/v1/token?grant_type=pkce'))return Response.json(recovered);
  assert.ok(url.endsWith('/kobunlog_password_proof'));const body=JSON.parse(init.body);
  assert.equal(body.p_action,'verify');assert.equal(body.p_owner,id);assert.match(body.p_session,/^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(body).includes('123456'),false);return Response.json(true);
 });
 const response=await handler(request({action:'password-verify',code:'test-auth-code'}));
 assert.equal(response.status,200);assert.match(response.headers.get('set-cookie'),/HttpOnly/);assert.equal(response.headers.getSetCookie().length,2);assert.ok(response.headers.getSetCookie().some(value=>value.includes('kobunlog_password_verifier=')&&value.includes('Max-Age=0')));assert.deepEqual(await response.json(),{verified:true});
});
test('確認記録を一度だけ消費してから更新し、二度目の変更を拒否する',async()=>{
 let proof=true,changes=0;
 const handler=setup(async(url,init)=>{
  if(url.endsWith('/kobunlog_password_proof')){
   assert.equal(JSON.parse(init.body).p_action,'consume');const accepted=proof;proof=false;return Response.json(accepted);
  }
  assert.ok(url.endsWith('/auth/v1/user'));changes++;assert.equal(init.method,'PUT');assert.deepEqual(JSON.parse(init.body),{password:'NewPass123'});return Response.json({id,email});
 });
 assert.equal((await handler(request({action:'password',password:'NewPass123'}))).status,200);
 assert.equal((await handler(request({action:'password',password:'NewPass123'}))).status,403);assert.equal(changes,1);
});
test('名の重複は許し、メールだけの重複を登録前に拒否する',async()=>{
 for(const available of [false,true]){
  const handler=createBackendHandler({url:'https://unit-test.supabase.co',publishableKey:'public-test',serviceKey:'service-test',fetcher:async(url)=>{
   if(url.endsWith('/kobunlog_signup_available')) return Response.json({username:true,email:available,namePolicy:'japanese-v1'});
   assert.ok(available && url.endsWith('/auth/v1/signup'));return Response.json({user:{id}});
  }});
  for(let attempt=0;attempt<2;attempt++){
   const response=await handler(new Request(origin+'/api/auth',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({action:'signup',displayName:'花',email:'writer'+attempt+'@example.test',password:'SafePass123'})}));
   assert.equal(response.status,available?200:409);
   if(!available)assert.equal((await response.json()).error,'email-taken');
  }
 }
});

test('確認リンクは元のブラウザーのPKCE検証子なしでは使えない',async()=>{
 const handler=setup(never);
 const req=request({action:'password-verify',code:'test-auth-code'});
 req.headers.set('cookie','kobunlog_session='+Buffer.from(JSON.stringify(session)).toString('base64url'));
 const response=await handler(req);assert.equal(response.status,400);assert.equal((await response.json()).error,'invalid-link');
});

test('未ログインでも便りを求められ、同じブラウザで確かめた本人にだけ変更の証を発行する',async()=>{
 const handler=setup((url,init)=>{
  const data=JSON.parse(init.body);
  if(url.includes('/recover?')){
   assert.equal(data.email,email);
   assert.equal(new URL(url).searchParams.get('redirect_to'),origin+'/?recovery=1');
   assert.equal(data.code_challenge_method,'s256');
   return Response.json({});
  }
  if(url.includes('grant_type=pkce')){
   assert.equal(data.code_verifier.length,43);
   return Response.json({...session,user:{id,email}});
  }
  assert.ok(url.endsWith('/kobunlog_password_proof'));
  assert.equal(data.p_owner,id);
  assert.equal(data.p_action,'verify');
  return Response.json(true);
 });
 const link=await handler(request({action:'password-forgot',email},false));
 assert.equal(link.status,200);
 const reset=link.headers.get('set-cookie');
 assert.match(reset,/HttpOnly/);
 const verify={action:'password-verify',code:'test-auth-code'};
 assert.equal((await handler(request(verify,false))).status,400);
 const req=request(verify,false);
 req.headers.set('cookie',reset.split(';')[0]);
 const result=await handler(req);
 assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{verified:true});
 assert.equal(result.headers.getSetCookie().length,2);
 for(const action of ['password','password-link','rename','email']){
  assert.equal((await handler(request({action},false))).status,401);
 }
});
test('再設定の便りで未登録の宛てを知らせない',async()=>{
 const handler=setup(()=>Response.json({error:'unknown'},{status:422}));
 assert.deepEqual(await (await handler(request({action:'password-forgot',email},false))).json(),{linkSent:true});
});

test('確認リンクから届いたセッションで一度だけ合ひことばを変更できる',async()=>{
 let hash;
 const token='recovered.access.token';
 const handler=setup(async(url,init)=>{
   const body=JSON.parse(init.body);
   if(url.includes('grant_type=pkce')) return Response.json({user:{id,email},access_token:token,refresh_token:'new-refresh'});
   if(url.endsWith('/kobunlog_password_proof')){
     if(body.p_action==='verify'){hash=body.p_session;return Response.json(true);}
     const ok=body.p_session===hash;
     if(ok) hash=null;
     return Response.json(ok);
   }
   assert.ok(url.endsWith('/auth/v1/user'));
   assert.equal(init.headers.Authorization,'Bearer '+token);
   return Response.json({id,email});
 });
 const result=await handler(request({action:'password-verify',code:'test-auth-code'}));
 const session=result.headers.getSetCookie().find(v=>v.startsWith('kobunlog_session=')).split(';')[0];
 const submit=()=>{const req=request({action:'password',password:'Different123'});req.headers.set('cookie',session);return handler(req);};
 assert.equal((await submit()).status,200);
 assert.equal((await submit()).status,403);
});
test('変更時の同一パスワード・強度・送信制限を区別し外部の詳細は返さない',async()=>{
 for(const [status,error_code,expected] of [[422,'same_password','same-password'],[422,'weak_password','password-policy'],[429,'over_request_rate_limit','password-rate-limit']]){
   const handler=setup(async url=>url.endsWith('/kobunlog_password_proof')?Response.json(true):Response.json({error_code,msg:'private'},{status}));
   const result=await handler(request({action:'password',password:'Different123'}));
   assert.deepEqual(await result.json(),{error:expected});
 }
});
