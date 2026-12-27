import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import ts from 'typescript';
import { act, createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import * as content from '../shared/content.ts';

function loadComponent(name, dependencies) {
  const source = readFileSync(new URL('../app/'+name+'.tsx',import.meta.url),'utf8');
  const compiled = ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022
  }}).outputText;
  const component = {};
  const require = createRequire(import.meta.url);
  Function('exports','require',compiled)(component, path=>dependencies[path] ?? require(path));
  return component;
}

test('Reactの本文と見返しは見出し・歌・列挙・現代語を保ち、HTMLを文字として扱う', () => {
  const {Prose} = loadComponent('prose', {'../shared/content':content});
  const source = '# 春\n\n- **山**\n- 川\n\n//花の色は\n移りにけりな\nいたづらに//\n\n%%花見%%<script>abc</script>';
  const fragment = JSDOM.fragment(renderToStaticMarkup(createElement(Prose,{source})));
  assert.equal(fragment.querySelector('h2').textContent,'春');
  assert.equal(fragment.querySelectorAll('ul > li').length,2);
  assert.equal(fragment.querySelector('li strong').textContent,'山');
  assert.equal(fragment.querySelectorAll('.poem-lines .verse').length,3);
  assert.equal(fragment.querySelector('[aria-label="今のことば：花見"]').textContent,'花見');
  assert.equal(fragment.querySelector('script'),null);
  assert.match(fragment.textContent,/<script>abc<\/script>/);
});

test('Reactの目次は公開記事と札を描き、札の選択と解除を伝える', async t => {
  const dom = new JSDOM('<main></main>',{url:'https://example.test/'});
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(() => root.unmount());
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  let view, mounts=0, disposals=0;
  const application = loadComponent('application', {
    '../shared/application': {mountApplication(state) {
      view=state;
      mounts++;
      return ()=>disposals++;
    }}
  });
  const component = loadComponent('catalogue', {'./application':application});
  await act(async () => root.render(createElement(StrictMode,null,
    createElement(application.default,null,createElement(component.default)))));
  assert.equal(mounts,1);
  const selected = [];
  const detail = {
    posts:[{id:'example',tags:['季節'],title:'春の記',author:'紫',date:'三月',reactions:[{image:'/reactions/aware.png',label:'あはれ',count:'一'}]}],
    tags:['日記'],active:'日記',select:tag=>selected.push(tag)
  };
  await act(() => view.catalogue(detail));
  assert.equal(document.querySelector('.article-link').getAttribute('href'),'#read-example');
  assert.equal(document.querySelector('h2').textContent,'春の記');
  assert.equal(document.querySelector('h2').previousElementSibling.className,'reaction-counts');
  assert.equal(document.querySelector('.read-tail'),null);
  assert.equal(document.querySelector('.article-title .reaction-counts').textContent,'一');
  document.querySelector('[aria-pressed=true]').click();
  document.querySelector('#shelf-tags button').click();
  const tag = document.querySelector('.tag-list button');
  assert.equal(tag.closest('a'),null);
  tag.click();
  assert.deepEqual(selected,['日記','','季節']);
  await act(() => root.render(null));
  assert.equal(disposals,1);
});
