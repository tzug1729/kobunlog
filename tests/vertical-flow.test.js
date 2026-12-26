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

async function page(t, path) {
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
      if (url==='/api/auth') return Response.json({user:{id,displayName:'紫'}});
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
  assert.equal(get('check-message').textContent,'投稿可');
  assert.equal(get('check-status').hidden,true);
  assert.equal(get('post-actions').nextElementSibling,get('format-strip'));
  assert.ok(get('post-actions').contains(get('save')));
  assert.equal(get('scroll-notice').hidden,false);
  calls.length=0;
  get('publish').click();
  await settle();
  assert.equal(calls[0].url,'/api/publish');
  assert.equal(calls[0].body.cachedOnly,true);
  assert.equal(get('check-message').textContent,'公開済');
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
