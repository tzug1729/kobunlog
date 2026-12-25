import test from 'node:test';
import assert from 'node:assert/strict';
import { prepare, assertSplit, trainBaseline, jevRequest, queryJev, summarize } from '../evaluation/classifier.mjs';
import { fixtures } from '../evaluation/fixtures.mjs';

const apiResult = { model: 'jev-1.14.0', answers: { classical: { type: 'choice', choice: 'classical', confidence: 0.8,
  probabilities: { classical: 0.8, other: 0.1, uncertain: 0.1 } } }, usage: { input_tokens: 100, output_tokens: 10 } };
const mockFetch = async () => ({ ok: true, json: async () => structuredClone(apiResult) });

test('除外した区間の前後を結合せず元の位置とハッシュを保持する', () => {
  const source = '甲%%説明%%乙 `%%甲%%%%乙%%`';
  const value = prepare(source);
  assert.deepEqual(value.ranges.map((range) => range.text), ['甲', '乙 ']);
  assert.equal(value.ranges[1].start, 7);
  assert.notEqual(value.sourceHash, prepare(source + '。').sourceHash);
});

test('同一作品の学習・評価への混入を拒否する', () => {
  assert.doesNotThrow(() => assertSplit(fixtures));
  assert.throws(() => assertSplit([{ split: 'train', group: 'same' }, { split: 'eval', group: 'same' }]));
});

test('対象空・構文不正を統計スコアにすり替えない', () => {
  const score = trainBaseline(fixtures);
  assert.equal(score('%%説明%%').status, 'no-target');
  assert.equal(score('%%未完').status, 'invalid-syntax');
  assert.equal(score('%%説明%%').score, null);
});

test('Jevへの入力には対象範囲のみ渡し、除外範囲を送らない', () => {
  const prepared = prepare('古文%%秘密の説明%%続き');
  const body = jevRequest(prepared.ranges, 'jev-1.14.0');
  assert.deepEqual(body.state.passages, ['古文', '続き']);
  assert.equal(JSON.stringify(body).includes('秘密の説明'), false);
});

test('空対象・構文不正・未設定ではネットワークを呼ばない', async () => {
  const fetcher = () => { throw new Error('must not call'); };
  assert.equal((await queryJev('%%説明%%', { apiKey: 'test-only', fetcher })).status, 'no-target');
  assert.equal((await queryJev('%%未完', { apiKey: 'test-only', fetcher })).status, 'invalid-syntax');
  assert.equal((await queryJev('文なり。', { fetcher })).status, 'not-configured');
});

test('公式スキーマの模擬応答を読み、実モデル・使用量を残す', async () => {
  const result = await queryJev('文なり。', { apiKey: 'test-only', fetcher: mockFetch });
  assert.equal(result.status, 'ok');
  assert.equal(result.score, 0.8);
  assert.equal(result.model, 'jev-1.14.0');
  assert.deepEqual(result.usage, { input_tokens: 100, output_tokens: 10 });
});

test('通信失敗・認証失敗・不正応答を不合格判定と区別する', async () => {
  const base = { apiKey: 'test-only' };
  assert.equal((await queryJev('文なり。', { ...base, fetcher: async () => { throw new Error('private'); } })).status, 'connection-error');
  assert.equal((await queryJev('文なり。', { ...base, fetcher: async () => ({ ok: false, status: 401 }) })).status, 'http-401');
  const result = await queryJev('文なり。', { ...base, fetcher: async () => ({ ok: true, json: async () => ({ answers: {} }) }) });
  assert.equal(result.status, 'invalid-response');
  assert.equal(result.score, null);
});

test('確率の欠落・範囲外を受け入れない', async () => {
  const broken = structuredClone(apiResult);
  broken.answers.classical.probabilities.classical = NaN;
  const result = await queryJev('文なり。', { apiKey: 'test-only', fetcher: async () => ({ ok: true, json: async () => broken }) });
  assert.equal(result.status, 'invalid-response');
});

test('JSON不正・null応答と判定保留を通信失敗から区別する', async () => {
  const options = { apiKey: 'test-only' };
  for (const json of [async () => { throw new SyntaxError('invalid JSON'); }, async () => null]) {
    const result = await queryJev('文なり。', { ...options, fetcher: async () => ({ ok: true, json }) });
    assert.equal(result.status, 'invalid-response');
    assert.equal(result.score, null);
  }
  const uncertain = structuredClone(apiResult);
  uncertain.answers.classical.choice = 'uncertain';
  uncertain.answers.classical.confidence = 0.8;
  uncertain.answers.classical.probabilities = { classical: 0.1, other: 0.1, uncertain: 0.8 };
  assert.equal((await queryJev('文なり。', { ...options, fetcher: async () => ({ ok: true, json: async () => uncertain }) })).status, 'uncertain');
});

test('古文拒否と現代語許容、判定不能を別々に集計する', () => {
  const stats = summarize([
    { label: 'classical', baseline: { status: 'ok', score: 0.1 } },
    { label: 'other', baseline: { status: 'ok', score: 0.9 } },
    { label: 'other', baseline: { status: 'http-401', score: null } },
    { label: null, baseline: { status: 'ok', score: 0.1 } },
  ], 'baseline');
  assert.equal(stats.classicalRejected, 1);
  assert.equal(stats.otherAccepted, 1);
  assert.equal(stats.unavailable, 1);
});
