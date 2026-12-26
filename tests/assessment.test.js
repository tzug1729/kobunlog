import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssessmentHandler, assessmentRequest, prepareAssessment, articleHash, ASSESSMENT_LIMITS } from '../server/assessment.mjs';

const origin = 'http://localhost:3000';
const key = 'fake-test-key';
function request(article, headers = {}) {
  return new Request(origin + '/api/assessment', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(article),
  });
}
const article = { title: '春の記', body: '春はあけぼの。\n%%秘密の補足%%\n山ぎは少し明かりて。' };
function success(init, choice = 'classical') {
  const sent = JSON.parse(init.body);
  return Response.json({ model: 'jev-1.14.0',
    answers: Object.fromEntries(Object.keys(sent.questions).map((name) => [name, {
      type: 'choice', choice, confidence: 0.8,
      probabilities: choice === 'uncertain' ? { classical: 0.1, other: 0.1, uncertain: 0.8 } : { classical: 0.8, other: 0.1, uncertain: 0.1 },
    }])), usage: { input_tokens: 100, output_tokens: 10 } });
}
const neverFetch = async () => assert.fail('Must not contact provider');

test('題名・本文の版と元位置を保ち、囲みやコードを送信対象から除く', () => {
  const prepared = prepareAssessment(article.title, article.body + '\n`コード`');
  assert.equal(prepared.passages.some((p) => p.text.includes('秘密')), false);
  assert.equal(prepared.passages.some((p) => p.text.includes('コード')), false);
  for (const p of prepared.passages) assert.equal(article[p.field].slice(p.start, p.end), p.text);
  assert.notEqual(articleHash(article.title, article.body), articleHash('別の題', article.body));
  assert.notEqual(articleHash(article.title, article.body), articleHash(article.title, article.body + '文'));
});

test('句読点なしの長文を絵文字を壊さず元の位置で分割する', () => {
  const body = '😀'.repeat(601);
  const passages = prepareAssessment('', body).passages;
  assert.deepEqual(passages.map((p) => Array.from(p.text).length), [300, 300, 1]);
  assert.equal(passages.map((p) => p.text).join(''), body);
  for (const p of passages) assert.equal(body.slice(p.start, p.end), p.text);
});

test('未設定・空文・構文不正・対象なし・超過は通信しない', async () => {
  const handler = createAssessmentHandler({ apiKey: '', fetcher: neverFetch });
  assert.equal((await handler(request(article))).status, 503);
  for (const [input, error] of [
    [{ title: '', body: '' }, 'empty-input'],
    [{ title: '', body: '%%未完' }, 'invalid-syntax'],
    [{ title: '題', body: '%%補足%%' }, 'no-target'],
    [{ title: '', body: 'あ'.repeat(ASSESSMENT_LIMITS.body + 1) }, 'input-too-long'],
    [{ title: '', body: '文。'.repeat(33) }, 'too-many-passages'],
  ]) assert.equal((await (await handler(request(input))).json()).error, error);
  assert.equal((await handler(request(article, { origin: 'https://elsewhere.example' }))).status, 403);
});

test('範囲ごとの質問を1要求にまとめ、秘密を出力せず比較結果を返す', async () => {
  let calls = 0;
  const handler = createAssessmentHandler({ apiKey: key, fetcher: async (url, init) => {
    calls++;
    assert.equal(url, 'https://api.typesafe.ai/v1/systemone');
    assert.equal(init.headers.Authorization, 'Bearer ' + key);
    assert.equal(init.redirect, 'error');
    assert.equal(init.body.includes('秘密'), false);
    assert.equal(JSON.parse(init.body).model, 'jev-1.14.0');
    return success(init);
  } });
  const response = await handler(request(article));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(calls, 1);
  assert.equal(result.revision, articleHash(article.title, article.body));
  assert.equal(result.publicationAvailable, false);
  assert.equal(result.status, 'checked');
  assert.equal(result.jev.score, 0.8);
  assert.equal(JSON.stringify(result).includes(key), false);
});

test('保留・認証失敗・割当不足・不正応答を合格や公開にしない', async () => {
  const scenarios = [
    [async (_url, init) => success(init, 'uncertain'), null],
    [async () => new Response(key, { status: 401 }), 'provider-auth'],
    [async () => new Response(key, { status: 429 }), 'quota'],
    [async () => Response.json({}), 'invalid-response'],
    [async () => { throw new Error(key); }, 'connection-error'],
  ];
  for (const [fetcher, error] of scenarios) {
    const response = await createAssessmentHandler({ apiKey: key, fetcher })(request(article));
    const result = await response.json();
    if (error) assert.equal(result.error, error);
    else { assert.equal(result.status, 'review'); assert.equal(result.publicationAvailable, false); }
    assert.equal(JSON.stringify(result).includes(key), false);
  }
});

test('構文の指摘は題と本文を区別し、直接連続だけを検出する', async () => {
  const handler = createAssessmentHandler({ apiKey: key, fetcher: neverFetch });
  const result = await (await handler(request({ title: '%%甲%%%%乙%%', body: '文なり。' }))).json();
  assert.equal(result.issues[0].field, 'title');
  assert.equal(prepareAssessment('題', '%%甲%% %%乙%%古文なり。').issues.length, 0);
});

test('永続枠を予約できなければ通信せず、予約エラー後は待機を解除する', async () => {
  let time = 0;
  let calls = 0;
  const handler = createAssessmentHandler({ apiKey: key, now: () => time, fetcher: async (_url, init) => { calls++; return success(init); } });
  for (const error of ['daily-limit','monthly-limit','usage-unavailable']) {
    const response = await handler(request(article), { beforeProvider: async () => ({ allowed: false, error }) });
    assert.equal((await response.json()).error,error);
    time += 4000;
  }
  assert.equal(calls,0);
  assert.equal((await handler(request(article),{beforeProvider:async()=>({allowed:true})})).status,200);
  assert.equal(calls,1);
});
test('漢字の題は文法判定から除き、本文全体の判断を別に受け取る', async () => {
  const prepared = prepareAssessment('竹取物語','春はあけぼの。');
  assert.ok(prepared.passages.every(p => p.field === 'body'));
  const handler = createAssessmentHandler({apiKey:key,fetcher:async (_url,init)=>{
    const data = await success(init).json();
    data.answers.overall = {type:'choice',choice:'other',confidence:0.8,probabilities:{classical:0.1,other:0.8,uncertain:0.1}};
    return Response.json(data);
  }});
  assert.equal((await (await handler(request({title:'竹取物語',body:'春はあけぼの。'}))).json()).overall.choice,'other');
});

test('強調の有無でJevに送る文と質問を変えず、原文への対応は保つ', () => {
  const plain='石炭をば早や積み果てつ。中等室は静かなり。';
  const marked='**石炭**をば***早や積み果てつ***。*中等室*は静かなり。';
  const first=prepareAssessment('題',plain);
  const second=prepareAssessment('題',marked);
  assert.deepEqual(assessmentRequest(first.passages),assessmentRequest(second.passages));
  for (const passage of second.passages) assert.equal(passage.sourceRanges.map(range=>marked.slice(range.start,range.end)).join(''),passage.text);
  assert.notEqual(first.revision,second.revision); // Storage versions remain exact source versions.
});

test('歌だけならJevの結果を偽造せず明示的な免除を返し、鍵も回数予約も不要',async()=>{
  const handler=createAssessmentHandler({apiKey:'',fetcher:neverFetch});
  const response=await handler(request({title:'歌',body:'//これは詩です\n自由な行です//'}),{beforeProvider:async()=>assert.fail('予約不要')});
  const result=await response.json();
  assert.equal(response.status,200);assert.equal(result.exemption,'poem-only-v1');
  assert.equal(result.overall,null);assert.equal(result.providerCalled,false);assert.deepEqual(result.passages,[]);
  assert.deepEqual(prepareAssessment('題','春なり。//秘密の歌です//秋なり。').passages.map(p=>p.text),['春なり。','秋なり。']);
});
