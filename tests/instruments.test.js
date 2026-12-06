import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instrumentValues, demoValues } from '../js/ui/instruments.js';

test('ATTITUDE 弧度轉成度數，航向轉成 0–360', () => {
  const v = instrumentValues({ ATTITUDE: { roll: Math.PI / 6, pitch: -Math.PI / 36, yaw: -Math.PI / 2 } });
  assert.ok(Math.abs(v.roll - 30) < 1e-9);
  assert.ok(Math.abs(v.pitch + 5) < 1e-9);
  assert.ok(Math.abs(v.heading - 270) < 1e-9);
  assert.equal(v.alt, null);
});

test('高度優先用 GLOBAL_POSITION_INT 相對高度，vz 向下為正所以爬升率要反號', () => {
  const v = instrumentValues({ GLOBAL_POSITION_INT: { relative_alt: 25300, vx: 300, vy: 400, vz: -150, hdg: 9000 }, VFR_HUD: { alt: 80, climb: 1.4, heading: 91, groundspeed: 5.1 } });
  assert.equal(v.alt, 25.3);
  assert.equal(v.altSource, '相對起飛點');
  assert.equal(v.heading, 90);
  assert.equal(v.climb, 1.4); // VFR_HUD 的 climb 比較直接
  const g = instrumentValues({ GLOBAL_POSITION_INT: { relative_alt: 0, vx: 300, vy: 400, vz: -150, hdg: 0xffff } });
  assert.equal(g.climb, 1.5);
  assert.equal(g.speed, 5);
  assert.equal(g.heading, null);
});

test('只有 VFR_HUD 時用它的高度', () => {
  const v = instrumentValues({ VFR_HUD: { alt: 45.5, climb: -0.5, heading: 180, groundspeed: 3 } });
  assert.equal(v.alt, 45.5);
  assert.equal(v.heading, 180);
});

test('示範動畫數值在合理範圍', () => {
  for (let t = 0; t < 200; t += 1.7) {
    const d = demoValues(t);
    assert.ok(Math.abs(d.roll) <= 30 && Math.abs(d.pitch) <= 10 && d.alt > 0 && d.heading >= 0 && d.heading < 360);
  }
});

test('模擬器狀態轉成儀表數值：機頭朝下為負俯仰、航向 0–360、爬升率取垂直速度', async () => {
  const { simInstrumentValues } = await import('../js/ui/instruments.js');
  const v = simInstrumentValues({ roll: Math.PI / 6, pitch: Math.PI / 18, yaw: -Math.PI / 2, pos: [3, 12.5, 4], vel: [3, -1.5, 4] });
  assert.ok(Math.abs(v.roll - 30) < 1e-9);
  assert.ok(Math.abs(v.pitch + 10) < 1e-9);
  assert.ok(Math.abs(v.heading - 270) < 1e-9);
  assert.equal(v.alt, 12.5);
  assert.equal(v.climb, -1.5);
  assert.equal(v.speed, 5);
});
