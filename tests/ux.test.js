import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordRequirements, mergeIssueRanges, isAssessmentWarning, isPublicationApproved, displayNameInput, emailInput, createSaveFeedback } from '../prototypes/vertical/content.js';

test('登録条件は長さ・英字・数字をそれぞれ判定する', () => {
  assert.deepEqual(passwordRequirements('abcdefgh'), { length: true, letter: true, number: false, characters: true });
  assert.deepEqual(passwordRequirements('12345678'), { length: true, letter: false, number: true, characters: true });
  assert.deepEqual(passwordRequirements('abc12345'), { length: true, letter: true, number: true, characters: true });
  assert.equal(passwordRequirements('a1').length, false);
});
test('ハイライトは元位置を保ち、不正範囲を捨て、重なる範囲をまとめる', () => {
  const source = '春😀夏秋冬';
  const ranges = mergeIssueRanges(source, [{ start: 3, end: 5 }, { start: 1, end: 4 }, { start: -1, end: 3 }, { start: 0, end: 99 }, { start: 0.5, end: 1 }]);
  assert.deepEqual(ranges, [{ start: 1, end: 5 }]);
  assert.equal(source.slice(ranges[0].start, ranges[0].end), '😀夏秋');
});

test('古文を選んでも確信の弱い結果は注意として示す。投稿も拒否する', () => {
  assert.equal(isAssessmentWarning({ choice: 'classical', confidence: 0.44 }), true);
  assert.equal(isAssessmentWarning({ choice: 'classical', confidence: 0.9 }), false);
  assert.equal(isAssessmentWarning({ choice: 'uncertain', confidence: 0.7 }), true);
});


test('名前は日本語の表示名として受け付け、英数字・改行・長すぎる名を拒否する', () => {
  for (const name of ['花','たけし','サクラ','山田　太郎','𠮷野','花'.repeat(30)]) assert.deepEqual(displayNameInput(name), {displayName:name});
  for (const name of ['', 'Writer', 'はな1', 'Ｈａｎａ', '花'.repeat(31),' はな','花\n','花@','　花','花　']) assert.equal(displayNameInput(name),null);
});
test('メールはASCIIのdot-atomとドメインを検証し、全角や改行を拒否する',()=>{
  assert.equal(emailInput('Writer+news@example.co.jp'),'writer+news@example.co.jp');
  for(const email of ['ａ@example.com','a＠example.com','a@example。com','a..b@example.com','.a@example.com','a@-example.com','a@exam_ple.com','a@example.com\n','a@example.com ']) assert.equal(emailInput(email),null);
  for(const password of ['Abc12345!','Ａbc12345','Abc12345 ']) assert.equal(passwordRequirements(password).characters,false);
});
test('保存中から三秒の完了表示へ移り、書き直しは古いタイマーを止める', () => {
  const states=[]; let scheduled; let cancelled=false;
  const feedback=createSaveFeedback(s=>states.push(s), {schedule:(fn,delay)=>{assert.equal(delay,3000);scheduled=fn;return 1;},cancel:()=>{cancelled=true;}});
  feedback('保存', 'saving'); assert.equal(states.at(-1).label, '留めつつ…');
  feedback('完了', 'saved'); assert.equal(states.at(-1).label, '留めたり');
  scheduled(); assert.equal(states.at(-1).label, '下書きを留む');
  feedback('完了', 'saved'); feedback('変更'); assert.equal(cancelled,true); assert.equal(states.at(-1).label,'下書きを留む');
  feedback('接続に失敗', 'error'); assert.equal(states.at(-1).label,'留め得ず');
});

test('公開は全体と全箇所が揃って合格した場合だけ許可する', () => {
  const ok={choice:'classical',confidence:0.8};
  assert.equal(isPublicationApproved({overall:ok,passages:[ok]}),true);
  for(const item of [{choice:'other',confidence:0.9},{choice:'uncertain',confidence:0.7},{choice:'classical',confidence:0.4},{choice:'classical'},null]) {
    assert.equal(isPublicationApproved({overall:ok,passages:[ok,item]}),false);
    assert.equal(isPublicationApproved({overall:item,passages:[ok]}),false);
  }
  assert.equal(isPublicationApproved({overall:ok,passages:[]}),false);
});
