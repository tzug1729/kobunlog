import { stripTypeScriptTypes } from 'node:module';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { runInContext } from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as content from '../shared/content.ts';
import * as reactions from '../shared/reactions.ts';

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
      if (url==='/api/categories') return Response.json({categories:[],drafts:[draft],category:{id,...body}});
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
  runInContext(stripTypeScriptTypes(readFileSync(new URL('../shared/application.ts',import.meta.url),'utf8')).replace(/^import [\s\S]*? from ['"][^'"]+['"];/gm,'').replace('export function mountApplication','function mountApplication')+'\nmountApplication();',dom.getInternalVMContext());
  await settle();
  return {w,calls,get:key=>w.document.getElementById(key)};
}

test('古文確認後の投稿は保存を繰り返さず、記録の再利用だけを要求する',async t=>{
  const {get,calls}=await page(t,'admin/posts/'+id);
  assert.equal(get('body').value,draft.body);
  get('assessment-open').click();
  await settle();
  assert.equal(get('notice-text').textContent,'掲ぐるに障りなし。');
  assert.equal(get('check-status').hidden,true);
  assert.ok(get('editor-options').contains(get('post-actions')));
  assert.ok(get('post-actions').contains(get('publish')));
  assert.equal(get('assessment-open').textContent,'古きを確かむ');
  assert.equal(get('assessment-open').nextElementSibling,get('preview-open'));
  for(const key of ['focus-mode','parallel-mode','public-version']) assert.equal(get(key),null);
  assert.ok(get('post-actions').contains(get('save')));
  assert.equal(get('scroll-notice').hidden,false);
  calls.length=0;
  get('publish').click();
  await settle();
  assert.equal(calls[0].url,'/api/publish');
  assert.equal(calls[0].body.cachedOnly,true);
  assert.equal(get('notice-text').textContent,'文を掲げたり');
});
test('同じ文で札の小窓を開き直すと途中の文字を保ち、未追加の札を保存しない',async t=>{
  const {get,w,calls}=await page(t,'admin/posts/'+id);
  get('tag-open').click();
  const input=get('tag-input');
  input.value='夜'.repeat(21);
  get('tag-add').click();
  assert.equal(input.getAttribute('aria-invalid'),'true');
  input.value='夜'.repeat(20);
  input.dispatchEvent(new w.Event('input'));
  assert.equal(get('tag-error').hidden,true);
  assert.equal(input.hasAttribute('aria-invalid'),false);
  get('tag-add').click();
  input.value='朝';
  get('tag-close').click();
  get('tag-open').click();
  assert.equal(input.value,'朝');
  assert.equal(get('tag-items').childElementCount,2);
  get('tag-close').click();
  calls.length=0;
  get('save').click();
  await settle();
  assert.deepEqual(calls.find(c=>c.body.tags)?.body.tags,['秋','夜'.repeat(20)]);
});

test('公開札だけの変更では記録を維持し、題の編集後は新たに判定できる',async t=>{
  const {get,w,calls}=await page(t,'admin/posts/'+id);
  get('assessment-open').click();
  await settle();
  get('tag-open').click();
  assert.equal(get('tag-window').open,true);
  assert.equal(get('tag-items').firstElementChild.getAttribute('aria-label'),'秋を外す');
  get('tag-items').firstElementChild.click();
  const input=get('tag-input');
  input.value='月';
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}));
  assert.equal(get('tag-items').childElementCount,0);
  get('tag-add').click();
  assert.equal(input.value,'');
  assert.equal(get('tag-window').open,true);
  input.value='月';
  get('tag-add').click();
  assert.equal(get('tag-error').hidden,true);
  await settle();
  assert.equal(get('notice-text').textContent,'この札はすでに添へたり。');
  input.value='秋';
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  assert.equal(get('tag-items').childElementCount,2);
  get('tag-items').lastElementChild.click();
  assert.equal(get('tag-items').childElementCount,1);
  input.value='歌';
  get('tag-add').click();
  get('tag-close').click();
  assert.equal(get('tag-window').open,false);
  assert.equal(w.document.activeElement,get('tag-open'));
  get('tag-open').click();
  assert.equal(w.document.activeElement,input);
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  assert.equal(get('tag-window').open,false);
  assert.equal(get('body').value,draft.body);
  calls.length=0;
  get('publish').click();
  await settle();
  assert.deepEqual(calls[0].body.tags,['月','歌']);
  assert.equal(calls[1].url,'/api/publish');
  assert.equal(calls[1].body.cachedOnly,true);
  get('title').value='秋の月';
  get('title').dispatchEvent(new w.Event('input'));
  assert.equal(get('check-message').textContent,'');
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

test('一覧には正の反応を最大五種、件数順と同数時の識別子順で示す',async t=>{
  const {get,w}=await page(t,'#list');
  const reaction_counts={aware:3,wokashi:5,medetashi:2,utsukushi:3,emotion0:1,emotion1:4};
  w.fetch=async()=>Response.json({posts:[{...post,reaction_counts}]});
  get('posts-refresh').click();
  await settle();
  const images=get('articles').querySelectorAll('.reaction-counts img');
  assert.deepEqual([...images].map(img=>img.alt),['をかし','喜び','あはれ','うつくし','めでたし']);
});

test('反応の重複送信を防ぎ、失敗後は数を読み直して同じ操作列に戻る',async t=>{
  const {get,w}=await page(t,'#read-'+id);
  const button=get('reaction-buttons').firstElementChild;
  let sent=0;
  w.fetch=async()=>{
    sent++;
    return Response.json({error:'unavailable'},{status:503});
  };
  button.click();
  button.click();
  await settle();
  assert.equal(sent,1);
  assert.equal(button.getAttribute('aria-disabled'),'true');
  assert.equal(get('reaction-refresh').hidden,false);
  w.fetch=async()=>Response.json({counts:{wokashi:1},selected:['wokashi']});
  get('reaction-refresh').click();
  await settle();
  assert.equal(button.getAttribute('aria-pressed'),'true');
  assert.equal(button.getAttribute('aria-disabled'),'false');
  assert.equal(w.document.activeElement,button);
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

test('入り口で合ひことばを忘れしとき、宛てだけで便りを求め、窓内の巻物で案内する',async t=>{
  const {get,calls}=await page(t,'#list',false);
  get('auth-open').click();
  get('auth-forgot').click();
  assert.ok(get('auth-password').closest('[hidden]'));
  get('auth-email').value='writer@example.test';
  get('auth-form').requestSubmit();
  await settle();
  assert.deepEqual(calls.at(-1).body,{action:'password-forgot',email:'writer@example.test'});
  assert.ok(get('auth-window').contains(get('scroll-notice')));
  assert.equal(get('auth-status').hidden,true);
  assert.match(get('notice-text').textContent,/便りの届くべし/);
  assert.equal(get('scroll-notice').hidden,false);
});

test('空の検索結果は一覧、再読込の失敗は巻物で知らせる',async t=>{
  const {w,get}=await page(t,'#list');
  w.fetch=async()=>Response.json({posts:[]});
  get('find-word').value='秋草';
  get('find-form').requestSubmit();
  await settle();
  assert.equal(get('empty-posts').hidden,false);
  assert.match(get('empty-posts').textContent,/解除/);
  assert.equal(get('clear-filter').disabled,false);
  w.fetch=async()=>{throw new Error('offline');};
  get('posts-refresh').click();
  await settle();
  get('notice-close').click();
  assert.equal(get('posts-status').dataset.state,'error');
  assert.match(get('notice-text').textContent,/読み直し得ず/);
  assert.equal(get('posts-refresh').disabled,false);
});

test('アカウント保存の失敗後に原稿を残し、再試行時は保存先を示す',async t=>{
  const {w,get}=await page(t,'admin/posts/'+id);
  const original=w.fetch;
  get('body').value='秋は夕暮れ。雁の声。';
  get('body').dispatchEvent(new w.Event('input'));
  w.fetch=async()=>{throw new Error('offline');};
  get('save').click();
  await settle();
  get('notice-close').click();
  assert.equal(get('save-status').dataset.state,'error');
  assert.equal(get('save-status').textContent,'');
  assert.ok(get('notice-text').textContent);
  assert.equal(get('body').value,'秋は夕暮れ。雁の声。');
  w.fetch=original;
  get('save').click();
  await settle();
  assert.equal(get('save').textContent,'下書きを留む');
  assert.match(get('notice-text').textContent,/名に結びて下書きを留めたり/);
  assert.equal(get('save-status').textContent,'');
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

test('見返すと複数の疑ひを見分けられ、二つ目の原文だけを選べる',async t=>{
  const {get,w}=await page(t,'admin/posts/'+id);
  const body=get('body');
  body.focus();
  body.value='%%春%%%%秋%%\n//冬';
  body.dispatchEvent(new w.Event('input'));
  get('preview-open').click();
  const rows=get('issues').children;
  assert.equal(rows.length,2);
  assert.match(rows[0].textContent,/秋.*続けて/);
  assert.match(rows[1].textContent,/冬.*歌/);
  rows[1].querySelector('button').click();
  assert.equal(w.document.activeElement,body);
  assert.equal(body.value.slice(body.selectionStart,body.selectionEnd),'//冬');
});

test('書式の取り消しは本文の選択方向を保ち、題では無効になる',async t=>{
  const {get}=await page(t,'admin/posts/'+id);
  const body=get('body');
  body.focus();
  body.setSelectionRange(0,2,'backward');
  get('format-toolbar').querySelector('[data-format=strong]').click();
  assert.match(body.value,/^\*\*秋は\*\*/);
  get('title').focus();
  assert.equal(get('undo').disabled,true);
  body.focus();
  get('undo').click();
  assert.equal(body.value,draft.body);
  assert.deepEqual([body.selectionStart,body.selectionEnd,body.selectionDirection],[0,2,'backward']);
});

test('一覧の再読み込みは進捗と完了を巻物だけに出す',async t=>{
 const {get,w}=await page(t,'#list');
 let finish;
 w.fetch=()=>new Promise(resolve=>{finish=resolve;});
 get('posts-refresh').click();
 await new Promise(resolve=>setTimeout(resolve,360));
 assert.equal(get('posts-status').textContent,'');
 assert.equal(get('notice-text').textContent,'読み直しつつ…');
 finish(Response.json({posts:[]}));
 await settle();
 assert.equal(get('notice-text').textContent,'読み直したり。');
 assert.equal(get('posts-status').textContent,'');
});
test('合ひことばの入力ミスを訂正し変換確定と送信を区別できる',async t=>{
 const {get,w,calls}=await page(t,'?recovery=1&code=test-auth-code',false);
 await settle();
 assert.equal(calls.filter(c=>c.url==='/api/account')[0].body.action,'password-verify');
 const field=get('account-password');
 field.value='x';
 get('account-password-action').click();
 assert.equal(field.getAttribute('aria-invalid'),'true');
 assert.equal(field.disabled,false);
 field.value='Corrected123';
 get('account-password-toggle').click();
 assert.equal(field.type,'text');
 field.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',isComposing:true}));
 assert.equal(calls.some(c=>c.body?.action==='password'),false);
 field.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter'}));
 await settle();
 assert.equal(calls.filter(c=>c.body?.action==='password').length,1);
 assert.equal(field.value,'');
 assert.equal(field.type,'password');
 assert.equal(get('account-close').hidden,false);
});

test('変更が拒否されたら秘密を消し、便りの再送へ戻す',async t=>{
 const {get,w}=await page(t,'?recovery=1&code=test-auth-code',false);
 await settle();
 w.fetch=async()=>Response.json({error:'same-password'},{status:400});
 get('account-password').value='Example123';
 get('account-password-action').click();
 await settle();
 assert.equal(get('account-password').value,'');
 assert.equal(get('account-password').disabled,true);
 assert.match(get('notice-text').textContent,/同じ/);
 assert.equal(get('account-password-action').textContent,'便りを送る');
 assert.equal(w.document.activeElement,get('account-password-action'));
});

test('分類の保存と入力エラーは巻物だけで知らせ、閉づで一覧に戻れる',async t=>{
  const {get}=await page(t,'admin/categories');
  get('cat-add').click();
  get('cat-form').requestSubmit();
  await settle();
  assert.match(get('notice-text').textContent,/一字/);
  get('cat-name').value='随筆';
  get('cat-drafts').querySelector('input').click();
  get('cat-form').requestSubmit();
  await settle();
  assert.equal(get('cat-status').textContent,'');
  assert.equal(get('notice-text').textContent,'留めたり。');
  assert.equal(get('notice-close').textContent.trim(),'閉づ');
  get('notice-close').click();
  assert.equal(get('scroll-notice').hidden,true);
  assert.ok(get('cat-list').querySelector('a'));
});

test('分類から文の管理に戻ると分類へのリンクにフォーカスが戻る',async t=>{
  const {get,w}=await page(t,'admin/posts');
  const link=get('drafts-view').querySelector('a[href="#categories"]');
  link.click();
  await settle();
  assert.equal(get('categories-view').hidden,false);
  assert.equal(w.document.activeElement,get('cat-heading'));
  get('drafts-back').click();
  await settle();
  assert.equal(w.document.activeElement,link);
});
test('名の定めから分類を往復しても元の読む画面に戻れる',async t=>{
  const {get,w}=await page(t,'#list');
  w.location.hash='#account';
  await settle();
  const link=get('account-options').querySelector('a[href="#categories"]');
  link.click();
  await settle();
  get('drafts-back').click();
  await settle();
  assert.equal(w.document.activeElement,link);
  get('account-close').click();
  await settle();
  assert.equal(get('list-view').hidden,false);
});

test('文の管理では矢印キーで縦書きの順に文を移り、削除ボタンを飛ばす',async t=>{
  const {get,w}=await page(t,'admin/posts');
  const list=get('drafts');
  const first=list.querySelector('.draft-row');
  const second=first.cloneNode(true);
  list.append(second);
  const a=first.querySelector('.draft-link'), b=second.querySelector('.draft-link');
  const press=(key,options={})=>w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,...options}));
  a.focus();
  press('ArrowLeft',{altKey:true});
  assert.equal(w.document.activeElement,a);
  press('ArrowLeft');
  assert.equal(w.document.activeElement,b);
  press('ArrowRight');
  assert.equal(w.document.activeElement,a);
});

test('別窓で控えた本文を保存応答が消さず別の原稿として残す',async t=>{
  const {w,get}=await page(t,'admin/posts/'+id);
  const key='kobunlog.vertical-prototype.drafts.v2.user.'+id;
  const original=w.fetch;
  let release;
  w.fetch=async(url,init)=>{
    if(url==='/api/drafts' && init?.method==='POST') await new Promise(resolve=>release=resolve);
    return original(url,init);
  };
  get('body').value='甲の文';
  get('body').dispatchEvent(new w.Event('input'));
  get('save').click();
  await settle();
  const store=JSON.parse(w.localStorage.getItem(key));
  Object.assign(store.drafts[0],{body:'乙の文',localBackup:true,tags:['冬']});
  w.localStorage.setItem(key,JSON.stringify(store));
  release();
  await settle();
  const {drafts}=JSON.parse(w.localStorage.getItem(key));
  assert.equal(drafts.find(d=>d.id===id).body,'甲の文');
  const copy=drafts.find(d=>d.id!==id);
  assert.equal(copy.body,'乙の文');
  assert.deepEqual(copy.tags,['冬']);
  assert.equal(copy.cloudRevision,0);
});

test('題と本文の字数超過を通信前に知らせ、入力を残す',async t=>{
  const {w,get,calls}=await page(t,'admin/posts/'+id);
  for(const [field,n,action] of [['title',161,'save'],['body',20001,'assessment-open'],['body',20001,'publish']]){
    calls.length=0;
    get(field).value='𠮷'.repeat(n);
    get(field).dispatchEvent(new w.Event('input'));
    get(action).click();
    await settle();
    assert.match(get('notice-text').textContent,/あと一字/);
    assert.equal([...get(field).value].length,n);
    assert.equal(calls.length,0);
    get(field).value=draft[field];
  }
});
