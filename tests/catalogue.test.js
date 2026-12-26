import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import ts from 'typescript';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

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
  const source = readFileSync(new URL('../app/catalogue.tsx',import.meta.url),'utf8');
  const compiled = ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022
  }}).outputText;
  const component = {};
  Function('exports','require','Event',compiled)(component,createRequire(import.meta.url),window.Event);
  await act(() => root.render(createElement(component.default)));
  const selected = [];
  const detail = {
    posts:[{id:'example',title:'春の記',author:'紫',date:'三月',reactions:[{image:'/reactions/aware.png',label:'あはれ',count:'一'}]}],
    tags:['日記'],active:'日記',select:tag=>selected.push(tag)
  };
  await act(() => {window.dispatchEvent(new window.CustomEvent('kobunlog:posts',{detail}));});
  assert.equal(document.querySelector('.article-link').getAttribute('href'),'#read-example');
  assert.equal(document.querySelector('h2').textContent,'春の記');
  assert.equal(document.querySelector('h2').previousElementSibling.className,'reaction-counts');
  assert.equal(document.querySelector('.read-tail'),null);
  assert.equal(document.querySelector('.article-title .reaction-counts').textContent,'一');
  document.querySelector('[aria-pressed=true]').click();
  document.querySelector('#shelf-tags button').click();
  assert.deepEqual(selected,['日記','']);
});
