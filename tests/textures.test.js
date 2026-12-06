import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeNoise, fbm } from '../js/sim/textures.js';
import { creditHtml } from '../js/ui/credit.js';

test('地面材質雜訊可無縫平鋪（週期邊界數值相同）', () => {
  const n = makeNoise(7);
  for (const y of [0, 1.3, 5.7]) {
    assert.ok(Math.abs(fbm(n, 0, y, 4, 8) - fbm(n, 8, y, 4, 8)) < 1e-9);
    assert.ok(Math.abs(fbm(n, y, 0, 4, 8) - fbm(n, y, 8, 4, 8)) < 1e-9);
  }
});

test('雜訊值落在 0..1', () => {
  const n = makeNoise(3);
  for (let i = 0; i < 500; i++) {
    const v = fbm(n, i * 0.37, i * 0.11, 5, 16);
    assert.ok(v >= 0 && v <= 1);
  }
});

test('出處標示會跳脫 HTML', () => {
  const h = creditHtml({ author: '<b>x</b>', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', source: 'https://commons.wikimedia.org/wiki/File:a.jpg', sourceName: 'Wikimedia Commons' });
  assert.ok(!h.includes('<b>'));
  assert.match(h, /CC BY 4\.0/);
  assert.match(h, /Wikimedia Commons/);
});
