import test from 'node:test';
import assert from 'node:assert/strict';
import { parseContent, excerptContent, isPoemOnly, assessmentTextRanges, poemIndent, assessmentHighlights, readDraft, applyFormat } from '../prototypes/vertical/content.js';

test('50文字は許容し、51文字は元の区間の位置とともに報告する', () => {
  assert.equal(parseContent(`%%${'あ'.repeat(50)}%%`).issues.length, 0);
  const source = `前文%%${'あ'.repeat(51)}%%後文`;
  const { issues } = parseContent(source);
  assert.equal(issues.length, 1);
  assert.equal(source.slice(issues[0].start, issues[0].end), `%%${'あ'.repeat(51)}%%`);
});

test('直接連続は報告し、空白・短い古文を挟む区間は許容する', () => {
  assert.equal(parseContent('%%甲%%%%乙%%').issues.length, 1);
  for (const separator of [' ', '\n', 'あ']) {
    assert.equal(parseContent(`%%甲%%${separator}%%乙%%`).issues.length, 0);
  }
});

test('暫定の数え方はUnicodeコードポイントでありUTF-16単位ではない', () => {
  assert.equal(parseContent(`%%${'😀'.repeat(50)}%%`).issues.length, 0);
  assert.equal(parseContent(`%%${'😀'.repeat(51)}%%`).issues.length, 1);
});

test('閉じ忘れも本文と位置を保持する', () => {
  const source = '古文😀\n%%未完';
  const { segments, issues } = parseContent(source);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].start, source.indexOf('%%'));
  assert.equal(segments.map((segment) => segment.text).join(''), source);
});

test('区間の前後を正規化せず元の位置に対応付ける', () => {
  const source = '文😀\n%%説明\n文%% 続き';
  for (const segment of parseContent(source).segments) {
    const raw = source.slice(segment.start, segment.end);
    assert.equal(raw, segment.kind === 'modern' ? `%%${segment.text}%%` : segment.text);
  }
  assert.deepEqual(parseContent(''), { segments: [], issues: [], blocks: [] });
});

test('下書きの往復で改行・記号・HTMLらしい本文を変更しない', () => {
  const draft = { title: '題', body: '文\n%%説明%%\n<script>alert(1)</script>' };
  assert.deepEqual(readDraft(JSON.stringify({ version: 1, ...draft })), draft);
  assert.deepEqual(readDraft(JSON.stringify({ version: 1, title: '', body: '' })), { title: '', body: '' });
});

test('壊れた保存データや未対応バージョンを受け入れない', () => {
  for (const raw of [null, '', '{', 'null', '{}', '{"version":2,"title":"","body":""}', '{"version":1,"title":3,"body":""}']) {
    assert.equal(readDraft(raw), null);
  }
});


test('コード内とエスケープ済みの%%は現代語区間として検証しない', () => {
  const source = '`%%' + 'あ'.repeat(51) + '%%`\n\n```\n%%甲%%%%乙%%\n```\n\n\\%%そのまま';
  const result = parseContent(source);
  assert.equal(result.issues.length, 0);
  assert.equal(result.segments.filter((s) => s.kind === 'modern').length, 0);
  assert.equal(result.blocks.filter((s) => s.kind === 'pre').length, 1);
});

test('Markdownの構造と現代語の位置を同じ解析結果に持つ', () => {
  const source = '## 題\n\n**古文**と%%説明%%\n\n> 引用\n- 項目';
  const result = parseContent(source);
  assert.deepEqual(result.blocks.filter((b) => b.kind !== 'blank').map((b) => b.kind), ['heading', 'paragraph', 'quote', 'item']);
  const modern = result.segments.find((s) => s.kind === 'modern');
  assert.equal(source.slice(modern.start, modern.end), '%%説明%%');
  assert.equal(result.issues.length, 0);
});

test('見出しや強調内でも50文字の検証と元位置が保たれる', () => {
  const source = '## **%%' + 'あ'.repeat(51) + '%%**';
  const result = parseContent(source);
  assert.equal(result.issues.length, 1);
  const issue = result.issues[0];
  assert.equal(source.slice(issue.start, issue.end), '%%' + 'あ'.repeat(51) + '%%');
});

test('未対応のHTMLやリンクはテキストノードとして保持する', () => {
  const source = '<script>alert(1)</script> [題](javascript:alert(1))';
  assert.equal(parseContent(source).segments.map((s) => s.text).join(''), source);
});

test('選択範囲を包む書式操作は前後の原文を変更しない', () => {
  const result = applyFormat('前\n言葉\n後', 2, 4, 'strong');
  assert.equal(result.source, '前\n**言葉**\n後');
  assert.equal(result.source.slice(result.start, result.end), '言葉');
  const empty = applyFormat('前後', 1, 1, 'modern');
  assert.equal(empty.source, '前%%%%後');
  assert.equal(empty.start, empty.end);
});

test('複数行の書式操作は次の未選択行へ広がらない', () => {
  const result = applyFormat('一\n二\n三', 0, 4, 'list');
  assert.equal(result.source, '- 一\n- 二\n三');
  assert.equal(applyFormat('\n二', 0, 0, 'heading').source, '## \n二');
});

test('コードの書式操作は選択内のバッククォートと区別する', () => {
  const result = applyFormat('甲`乙', 0, 3, 'code');
  assert.equal(result.source, '`` 甲`乙 ``');
  assert.equal(parseContent(result.source).segments[0].kind, 'code');
});


test('コードGUIは先頭末尾のバッククォートや空白を失わない', () => {
  for (const source of ['`', '`甲', '甲`', '``甲`', ' 甲 ', ' ', '甲']) {
    const changed = applyFormat(source, 0, source.length, 'code');
    const parsed = parseContent(changed.source);
    assert.equal(parsed.segments[0].kind, 'code');
    assert.equal(parsed.segments[0].text, source);
    assert.equal(changed.source.slice(changed.start, changed.end), source);
  }
});

test('コードを強調してもコード内の記号を構文として解釈しない', () => {
  const source = '**`** %%甲%%%%乙%%`**';
  const parsed = parseContent(source);
  assert.equal(parsed.issues.length, 0);
  assert.equal(parsed.segments[0].kind, 'code');
  assert.equal(parsed.segments[0].text, '** %%甲%%%%乙%%');
});


test('空行を含むコード操作はフェンスにし、%%を検証しない', () => {
  const source = '%%説明\n\n文%%';
  const result = applyFormat(source, 0, source.length, 'code');
  const parsed = parseContent(result.source);
  assert.equal(parsed.issues.length, 0);
  assert.equal(parsed.blocks[0].kind, 'pre');
  assert.equal(parsed.segments[0].text, source + '\n');
  assert.equal(result.source.slice(result.start, result.end), source);
});

test('未対応の複数段落インライン操作は原文を書き換える前に止める', () => {
  for (const command of ['strong', 'emphasis', 'modern']) {
    for (const source of ['甲\n\n乙', '甲\n乙']) {
      assert.throws(() => applyFormat(source, 0, source.length, command), RangeError);
    }
  }
});


test('三重の星は太字と斜体を重ね、判定用の元位置を保つ', () => {
  const source = '春***花😀***秋';
  const parsed = parseContent(source);
  const strong = parsed.blocks[0].children[1];
  assert.equal(strong.kind, 'strong');
  assert.equal(strong.children[0].kind, 'em');
  const text = strong.children[0].children[0];
  assert.equal(text.text, '花😀');
  assert.equal(source.slice(text.start, text.end), '花😀');
  assert.equal(parsed.segments.map(item => item.text).join(''), '春花😀秋');
  assert.equal(parseContent('`***花***`').blocks[0].children[0].kind, 'code');
  assert.equal(parseContent('***%%今の文%%***').issues.length, 0);
});

test('抜粋は記法を解釈してから字数を切り、閉じ記号と絵文字を壊さない', () => {
  const result = excerptContent('***花😀鳥風月***', 3);
  assert.equal(result.truncated, true);
  const strong = result.blocks[0].children[0];
  assert.equal(strong.kind, 'strong');
  assert.equal(strong.children[0].kind, 'em');
  assert.equal(strong.children[0].children[0].text, '花😀鳥');
  assert.equal(result.blocks[0].children.at(-1).text, '…');
  assert.equal(excerptContent('**花**', 1).truncated, false);
  assert.deepEqual(excerptContent('', 5).blocks, []);
});

test('文中の歌は前後の文から独立し、自由な列数と五列の下の句に応じて段を作る', () => {
  const source='前の文。//春はあけぼの\n山ぎは\n明かりて\n雲の\n細くたなびきたる//後の文。';
  const parsed=parseContent(source);
  assert.deepEqual(parsed.blocks.map(block=>block.kind),['paragraph','poem','paragraph']);
  assert.deepEqual(parsed.blocks[1].children.map(line=>line.indent),[0,1,2,1,2]);
  for (const count of [1,3,7]) assert.equal(poemIndent(count-1,count),count-1);
  const ranges=assessmentTextRanges(source).ranges;
  assert.equal(ranges.some(range=>range.text.includes('//')),false);
  assert.equal(parsed.issues.length,0);
  assert.equal(parseContent('//歌').issues.length,1);
  assert.equal(parseContent('`//歌//`').blocks[0].children[0].kind,'code');
  assert.equal(parseContent('//春\n\n秋//').blocks[0].children.length,3);
});

test('歌の道具は原文と選択を保ち、改行を含む歌を囲める', () => {
  const result=applyFormat('前春\n秋後',1,4,'poem');
  assert.equal(result.source,'前//春\n秋//後');
  assert.equal(result.source.slice(result.start,result.end),'春\n秋');
});

test('強調を外した判定の指摘は元の文字だけを光らせる', () => {
  const source='**春**は***あけぼの***。';
  const range=assessmentTextRanges(source).ranges[0];
  const mapped=assessmentHighlights([{field:'body',choice:'other',confidence:0.8,sourceRanges:range.sourceRanges}]);
  assert.equal(mapped.map(part=>source.slice(part.start,part.end)).join(''),'春はあけぼの。');
  assert.equal(mapped.every(part=>!source.slice(part.start,part.end).includes('*')),true);
});

test('歌の閉じ印は仕組みの文と現代語の中から拾わず、多列でも段差を伸ばしすぎない', () => {
  const parsed=parseContent('//春`//`秋%%今//の文%%冬//');
  assert.equal(parsed.issues.length,0);
  assert.equal(parsed.blocks[0].kind,'poem');
  assert.equal(poemIndent(99,100),6);
});

test('歌は全文を判定から除外し、前後の通常文をつなげず元位置を保つ',()=>{
  const source='春なり。//これは現代詩です\n自由な行です//秋なり。';
  const ranges=assessmentTextRanges(source).ranges;
  assert.deepEqual(ranges.map(range=>range.text),['春なり。','秋なり。']);
  assert.equal(isPoemOnly('//現代詩です//'),true);
  assert.equal(isPoemOnly('**//現代詩です//**'),true);
  assert.equal(isPoemOnly('\n//春\n秋//\n'),true);
  for(const body of ['//未完','////','本文//歌//','%%現代語%%','`//歌//`'])assert.equal(isPoemOnly(body),false);
});
