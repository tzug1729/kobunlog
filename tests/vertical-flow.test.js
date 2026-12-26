import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { runInContext } from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as content from '../prototypes/vertical/content.js';
import * as reactions from '../prototypes/vertical/reactions.js';

const source = name => readFileSync(new URL('../prototypes/vertical/'+name,import.meta.url),'utf8');
const id = crypto.randomUUID();
const draft = {id,revision:1,title:'月の記',body:'秋は夕暮れ。',updated_at:new Date().toISOString(),tags:['秋']};
const post = {...draft,author_name:'紫',published_at:draft.updated_at,reaction_counts:{}};
const settle = () => new Promise(resolve => setTimeout(resolve,25));

async function page(t, path, signedIn=true) {
  const dom = new JSDOM(source('index.html'), {url:'https://example.test/'+path,runScripts:'outside-only',pretendToBeVisual:true});
  const w = dom.window;
  t.after(()=>w.close());
  const calls = [];
  const result = {overall:{choice:'classical',confidence:1},passages:[{choice:'classical',confidence:1}]};
  Object.assign(w, content, reactions, {
    ResizeObserver:class {observe(){} unobserve(){}},
    matchMedia:()=>({matches:false,addEventListener(){}}),
    fetch:async(url,init={})=>{
      const body=JSON.parse(init.body || '{}');
      calls.push({url,body});
      if (url==='/api/auth') return Response.json({configured:true,user:signedIn?{id,displayName:'紫'}:null});
      if (url==='/api/account') {
        if (body.action==='password-verify') signedIn=true;
        return Response.json({user:{id,displayName:'紫'},verified:true,changed:true});
      }
      if (url==='/api/drafts') return Response.json({drafts:[draft],draft:{...draft,...body,revision:2}});
      if (url==='/api/assessment' && body.cachedOnly) return Response.json({error:'assessment-missing'},{status:409});
      if (url==='/api/assessment') return Response.json(result);
      if (url==='/api/publish') return Response.json({...result,post});
      if (url.startsWith('/api/posts')) return Response.json({posts:[post]});
      return Response.json({counts:{},selected:[]});
    }
  });
  // jsdom does not implement the modal top layer.
  w.HTMLDialogElement.prototype.showModal = function () { this.open=true; };
  w.HTMLDialogElement.prototype.close = function () { this.open=false; };
  w.addEventListener('error',event=>assert.fail(event.message));
  w.document.fonts = {ready:Promise.resolve(),addEventListener(){}};
  w.HTMLElement.prototype.scrollIntoView = ()=>{};
  runInContext(source('app.js').replace(/^import .*$/gm,''),dom.getInternalVMContext());
  await settle();
  return {w,calls,get:key=>w.document.getElementById(key)};
}

test('古文確認後の投稿は保存を繰り返さず、記録の再利用だけを要求する',async t=>{
  const {get,calls}=await page(t,'admin/posts/'+id);
  assert.equal(get('body').value,draft.body);
  get('assessment-open').click();
  await settle();
  assert.equal(get('check-message').textContent,'掲ぐるに障りなし。');
  assert.equal(get('check-status').hidden,true);
  assert.equal(get('post-actions').nextElementSibling,get('format-strip'));
  assert.ok(get('post-actions').contains(get('save')));
  assert.equal(get('scroll-notice').hidden,false);
  calls.length=0;
  get('publish').click();
  await settle();
  assert.equal(calls[0].url,'/api/publish');
  assert.equal(calls[0].body.cachedOnly,true);
  assert.equal(get('check-message').textContent,'文を掲げたり');
});
test('公開札だけの変更では記録を維持し、題の編集後は新たに判定できる',async t=>{
  const {get,w,calls}=await page(t,'admin/posts/'+id);
  get('assessment-open').click();
  await settle();
  get('tag-open').click();
  assert.equal(get('tag-form').hidden,false);
  assert.equal(get('tag-items').firstElementChild.getAttribute('aria-label'),'秋を外す');
  get('tag-items').firstElementChild.click();
  const input=get('tag-input');
  input.value='月';
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}));
  assert.equal(get('tag-items').childElementCount,0);
  get('tag-add').click();
  assert.equal(input.value,'');
  assert.equal(get('tag-form').hidden,false);
  input.value='月';
  get('tag-add').click();
  assert.equal(get('tag-error').hidden,false);
  await settle();
  assert.equal(get('notice-text').textContent,'この札はすでに添へたり。');
  input.value='秋';
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  assert.equal(get('tag-items').childElementCount,2);
  get('tag-items').lastElementChild.click();
  assert.equal(get('tag-items').childElementCount,1);
  input.value='歌';
  calls.length=0;
  get('publish').click();
  await settle();
  assert.deepEqual(calls[0].body.tags,['月','歌']);
  assert.equal(calls[1].url,'/api/publish');
  assert.equal(calls[1].body.cachedOnly,true);
  get('title').value='秋の月';
  get('title').dispatchEvent(new w.Event('input'));
  assert.equal(get('check-message').textContent,'未確認');
  assert.equal(get('check-status').hidden,true);
  assert.equal(get('save-status').textContent,'');
  calls.length=0;
  get('publish').click();
  await settle();
  assert.equal(calls[1].body.cachedOnly,false);
});

test('辞書で語句と札を合わせて検索し、解除すれば一覧に戻れる',async t=>{
  const {get,calls}=await page(t,'#list');
  assert.equal(get('find-form').closest('dialog'),null);
  assert.ok(get('list-view').contains(get('find-word')));
  get('find-word').value='月影';
  get('find-tag').value='歌';
  get('find-form').requestSubmit();
  await settle();
  assert.equal(get('find-word').value,'月影');
  assert.equal(calls.at(-1).url,'/api/posts?'+new URLSearchParams({q:'月影',tag:'歌'}));
  [...get('shelf-tags').querySelectorAll('button')].find(button=>button.textContent==='秋').click();
  await settle();
  assert.equal(get('find-word').value,'月影');
  assert.equal(get('find-tag').value,'秋');
  assert.equal(calls.at(-1).url,'/api/posts?'+new URLSearchParams({q:'月影',tag:'秋'}));
  get('clear-filter').click();
  assert.equal(get('find-word').value,'');
  assert.equal(get('find-tag').value,'');
  await settle();
  assert.equal(calls.at(-1).url,'/api/posts');
});

test('栞はこのブラウザーに残し、共有するのは公開記事のURLだけ',async t=>{
  const {get,w,calls}=await page(t,'#read-'+id);
  get('bookmark').click();
  assert.equal(get('bookmark').getAttribute('aria-pressed'),'true');
  let shared;
  w.navigator.share=async data=>{shared=data;};
  get('share').click();
  assert.equal(shared.url,'https://example.test/#read-'+id);
  get('read-tags').querySelector('button').click();
  await settle();
  assert.ok(calls.some(call=>call.url==='/api/posts?tag='+encodeURIComponent('秋')));
});

test('本文の操作列から絵だけで反応を選べて、道具は常設される',async t=>{
  const {get}=await page(t,'#read-'+id);
  assert.equal(get('format-tools').hidden,false);
  assert.equal(get('format-toggle'),null);
  assert.equal(get('drafts-back').hidden,true);
  assert.deepEqual([...get('share').parentElement.children].map(el=>el.id),['read-back','bookmark','share','reaction-buttons','reaction-refresh']);
  const buttons=get('reaction-buttons').querySelectorAll('button');
  assert.equal(buttons.length,6);
  for (const button of buttons) {
    assert.ok(button.querySelector('img'));
    assert.ok(button.getAttribute('aria-label'));
    assert.equal(button.textContent,button.querySelector('span').textContent);
  }
});

test('入り口で合ひことばを忘れしとき、宛てだけで便りを求め、巻物に知らせる',async t=>{
  const {get,calls}=await page(t,'#list',false);
  get('auth-open').click();
  get('auth-forgot').click();
  assert.ok(get('auth-password').closest('[hidden]'));
  get('auth-email').value='writer@example.test';
  get('auth-form').requestSubmit();
  await settle();
  assert.deepEqual(calls.at(-1).body,{action:'password-forgot',email:'writer@example.test'});
  assert.ok(get('auth-window').contains(get('scroll-notice')));
  assert.match(get('notice-text').textContent,/便りの届くべし/);
});

test('便りから戻ると符号を消し、合ひことばを改むる欄を開く',async t=>{
  const {get,calls,w}=await page(t,'?recovery=1&code=test-auth-code',false);
  await settle();
  assert.equal(w.location.search,'');
  assert.equal(w.location.hash,'#account');
  assert.equal(get('account-password').disabled,false);
  assert.equal(get('account-password').readOnly,false);
  get('account-password').value='Example123';
  get('account-password-action').click();
  await settle();
  assert.deepEqual(calls.filter(c=>c.url==='/api/account' && c.body.action).map(c=>c.body.action),['password-verify','password']);
  assert.equal(get('account-password').value,'');
});
