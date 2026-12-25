import test from 'node:test';
import assert from 'node:assert/strict';
import { readDraftStore, migrateLegacyDraft, upsertDraft } from '../prototypes/vertical/content.js';

const first = { id: 'first', title: '春', body: '春の文\n%%説明%%', updatedAt: '2026-11-14T12:00:00.000Z' };
const second = { id: 'second', title: '', body: '', updatedAt: '2026-11-14T12:01:00.000Z' };

test('複数の下書きを保存し、片方の更新で他方を変更しない', () => {
  const store = upsertDraft(upsertDraft({ version: 2, drafts: [] }, first), second);
  const changed = upsertDraft(store, { ...first, body: '改めし文' });
  assert.equal(changed.drafts.length, 2);
  assert.deepEqual(changed.drafts.find((draft) => draft.id === 'second'), second);
  assert.equal(store.drafts.find((draft) => draft.id === 'first').body, first.body);
  assert.deepEqual(readDraftStore(JSON.stringify(changed)), changed);
});

test('旧形式の下書きは原文を変えず新しい一覧へ引き継ぐ', () => {
  const legacy = JSON.stringify({ version: 1, title: first.title, body: first.body });
  assert.deepEqual(migrateLegacyDraft(legacy, first.id, first.updatedAt), { version: 2, drafts: [first] });
  assert.equal(migrateLegacyDraft('{broken', first.id, first.updatedAt), null);
});

test('壊れた一覧・重複ID・不正な日時を空の一覧として扱わない', () => {
  for (const raw of ['{', 'null', '{"version":1,"drafts":[]}',
    JSON.stringify({ version: 2, drafts: [first, first] }),
    JSON.stringify({ version: 2, drafts: [{ ...first, updatedAt: 'invalid' }] }),
    JSON.stringify({ version: 2, drafts: [{ ...first, id: '<script>' }] })]) {
    assert.equal(readDraftStore(raw), null);
  }
});

test('白紙と記号・改行を含む下書きを別々に往復できる', () => {
  const store = { version: 2, drafts: [first, second] };
  assert.deepEqual(readDraftStore(JSON.stringify(store)), store);
  assert.throws(() => upsertDraft(store, { ...first, body: null }), TypeError);
});
