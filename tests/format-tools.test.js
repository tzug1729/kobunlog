import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFormat } from '../prototypes/vertical/content.js';

for (const [command, value] of [
  ['strong', '春🌸'], ['emphasis', '秋'], ['modern', 'スマホ'], ['poem', '春\n秋'],
  ['code', 'a`b'], ['code', '甲\n乙'], ['heading', '春'], ['list', '春\n秋'], ['quote', '月']
]) {
  test(command + ' を同じ選択に再適用すると原文と選択が戻る ' + value.replace('\n', '・'), () => {
    const source = '前\n' + value + '\n後';
    const end = 2 + value.length;
    const result = applyFormat(source, 2, end, command);
    assert.deepEqual(applyFormat(result.source, result.start, result.end, command), { source, start: 2, end });
  });
}

test('三重の強調は指定した書式だけを解除する', () => {
  assert.equal(applyFormat('***月***', 3, 4, 'strong').source, '*月*');
  assert.equal(applyFormat('***月***', 3, 4, 'emphasis').source, '**月**');
});

test('仕組みの文に含まれる星や部分選択を解除と誤認しない', () => {
  assert.equal(applyFormat('`**月**`', 3, 4, 'strong').source, '`****月****`');
  assert.equal(applyFormat('**月夜**', 2, 3, 'strong').source, '****月**夜**');
});

test('今の語の直接連続は前後とも拒み、空白を保つ', () => {
  assert.throws(() => applyFormat('%%甲%%乙', 5, 6, 'modern'), RangeError);
  assert.throws(() => applyFormat('甲%%乙%%', 0, 1, 'modern'), RangeError);
  assert.equal(applyFormat('%%甲%% 乙', 6, 7, 'modern').source, '%%甲%% %%乙%%');
  assert.throws(() => applyFormat('🌸'.repeat(51), 0, 102, 'modern'), RangeError);
});

test('歌の未選択時には例文を入れない', () => {
  assert.deepEqual(applyFormat('', 0, 0, 'poem'), { source: '////', start: 2, end: 2 });
});
