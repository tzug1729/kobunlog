import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REACTIONS, directReactions, topReactions } from '../prototypes/vertical/reactions.js';

test('心の名簿は種類ごとに独自の正方形PNGと和語を持つ', () => {
  const images = new Set();
  for (const { id, image, label } of REACTIONS) {
    assert.match(id, /^[a-z][a-z0-9_]{0,31}$/);
    assert.ok(label);
    assert.equal(image, '/reactions/' + id + '.png');
    const png = readFileSync(new URL('../prototypes/vertical' + image, import.meta.url));
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.equal(png.readUInt32BE(16), png.readUInt32BE(20));
    images.add(png.toString('base64'));
  }
  assert.equal(images.size, REACTIONS.length);
});

test('直接操作は零件でも可能で、正の上位三種を優先し一覧には零件を出さない', () => {
  assert.equal(directReactions({})[0].id, 'wokashi');
  const counts = { utsukushi: 4, aware: 2, wokashi: 2, medetashi: 1 };
  assert.deepEqual(directReactions(counts).map(item => item.id), ['utsukushi', 'aware', 'wokashi']);
  assert.equal(new Set(directReactions({ aware: 1 })).size, 3);
  assert.deepEqual(topReactions({ wokashi: 0 }), []);
});
