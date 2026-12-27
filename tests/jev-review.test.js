import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { formatCount, mergeIssueRanges } from '../shared/content.ts';

const source = stripTypeScriptTypes(readFileSync(new URL('../shared/application.ts', import.meta.url), 'utf8'));

function editor() {
  const buttons = [];
  const message = {};
  const title = { id: 'title', value: '春の山' };
  const body = { id: 'body', value: '花の色は移りにけり', scrollLeft: -137, scrollTop: 2 };
  const style = {};
  const nodes = {
    title, body,
    'check-status': { dataset: {} },
    'check-message': {},
    'check-actions': { replaceChildren() { buttons.length = 0; }, append(button) { buttons.push(button); } },
    'body-highlights': { firstElementChild: { style } },
    'title-highlights': {},
  };
  const context = {
    report(source,text){assert.equal(source,"check");message.textContent=text;}, title, body, formatCount, mergeIssueRanges, $: id => nodes[id],
    composing: false, publicationBusy: false, assessmentBusy: false,
    document: { createElement: () => ({ addEventListener(name, fn) { this[name] = fn; } }) },
    syncHighlights() {}, closePreview() {}, setFocusMode(active) { assert.equal(active,false); },
  };
  runInNewContext(source.slice(source.indexOf('function checkStatus('), source.indexOf('function syncHighlights(')), context);
  return { context, buttons, message, style };
}

test('全体のみの指摘は移動を出さず、公開操作のときだけ掲げずと知らせる', () => {
  const { context, buttons, message } = editor();
  context.showReview([], false);
  assert.equal(message.textContent, '文全体を見直すべし。');
  assert.equal(buttons.length, 0);
  context.showReview([], true);
  assert.match(message.textContent, /^文を掲げず。/);
});

test('題と本文の有効な印を数え、変換を妨げず前後へ移る', () => {
  const { context, buttons, message, style } = editor();
  context.showReview([
    { field: 'body', start: 1, end: 4 }, { field: 'body', start: 3, end: 5 },
    { field: 'title', start: 0, end: 1 }, { field: 'body', start: 7, end: 99 },
  ], false);
  assert.match(message.textContent, /二か所/);
  const [first, previous, next] = buttons;
  first.click();
  assert.equal(context.selection.field, context.title);
  assert.ok(previous.disabled);
  context.composing = true;
  next.click();
  assert.equal(context.selection.field, context.title);
  context.composing = false;
  next.click();
  assert.equal(context.selection.field, context.body);
  assert.deepEqual([context.selection.start, context.selection.end], [1, 5]);
  assert.equal(style.transform, 'translate(137px, -2px)');
  assert.ok(next.disabled);
  previous.click();
  assert.equal(context.selection.field, context.title);
  context.checkStatus('改めし文は未確認なり。');
  assert.equal(buttons.length, 0);
});
