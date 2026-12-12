import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_BY_ID } from '../js/data/models.js';
import { designFor, fullWeight, defaultSelection } from '../js/build.js';
import { ThrottleControl, createSim, step, arm, toggleTransition, THROTTLE_STEP, HOLD_DELAY } from '../js/sim/flight.js';

const make = (id, opts) => { const m = MODEL_BY_ID[id]; const s = defaultSelection(m); return createSim(m, designFor(m, s), fullWeight(m, s), opts); };
const run = (sim, sec, input = { pitch: 0, roll: 0, yaw: 0 }) => { for (let i = 0; i < sec * 120; i++) step(sim, input, 1 / 120); };

test('輕點 W 一次就會增加油門（不需按住）', () => {
  const t = new ThrottleControl(0);
  t.press('up', 0); t.release('up');
  t.update(0.1, 0.1);
  assert.equal(t.value, THROTTLE_STEP);
  t.press('up', 1); t.release('up');
  t.press('up', 2); t.release('up');
  assert.equal(t.value, 0.15);
  t.press('down', 3); t.release('down');
  assert.equal(t.value, 0.1);
});

test('按住 W 會連續增加油門；鍵盤自動重複不會重複計算', () => {
  const t = new ThrottleControl(0);
  t.press('up', 0);
  t.press('up', 0.03); t.press('up', 0.06); // 自動重複
  assert.equal(t.value, THROTTLE_STEP);
  let now = 0;
  while (now < HOLD_DELAY + 0.5) { now += 1 / 60; t.update(1 / 60, now); }
  assert.ok(t.value > 0.3, `held value ${t.value}`);
  t.release('up');
  const v = t.value; t.update(1, now + 1);
  assert.equal(t.value, v);
});

test('解鎖需油門歸零；直接油門可起飛，電壓隨負載下降', () => {
  const sim = make('fpv5');
  sim.throttle.set(0.5);
  assert.match(arm(sim), /歸零/);
  sim.throttle.set(0);
  assert.equal(arm(sim), '已解鎖');
  const v0 = sim.telemetry.voltage;
  sim.throttle.set(0.35);
  run(sim, 2);
  assert.ok(sim.pos[1] > 2, `alt ${sim.pos[1]}`);
  assert.ok(sim.telemetry.voltage < v0 && sim.telemetry.sag > 0.3);
  assert.ok(sim.mAh > 0);
});

test('定高模式：油門 50% 維持高度', () => {
  const sim = make('agri');
  assert.equal(sim.altHold, true);
  arm(sim);
  sim.throttle.set(0.9); run(sim, 4);
  sim.throttle.set(0.5); run(sim, 3);
  const h = sim.pos[1];
  run(sim, 3);
  assert.ok(Math.abs(sim.pos[1] - h) < 0.3, `drift ${sim.pos[1] - h}`);
});

test('高速撞地會墜毀', () => {
  const sim = make('fpv5');
  arm(sim); sim.throttle.set(0.6); run(sim, 1.5);
  sim.throttle.set(0); arm(sim); run(sim, 6);
  assert.equal(sim.crashed, true);
});

test('VTOL 轉換為固定翼後耗電下降並維持高度', () => {
  const sim = make('vtol');
  arm(sim); sim.throttle.set(1); run(sim, 8);
  assert.match(toggleTransition(sim), /轉換/);
  sim.throttle.set(0.5);
  const hoverA = sim.telemetry.current;
  run(sim, 12);
  assert.equal(sim.mode, 'fw');
  assert.ok(sim.telemetry.current < 40, `fw current ${sim.telemetry.current}`);
  assert.ok(sim.pos[1] > 10 && !sim.crashed);
  assert.ok(hoverA > 0);
});

test('F9A 球場：尺寸與球門圈依 FAI 規則，圍網會擋住球形機體', async () => {
  const { soccerArena, containInArena } = await import('../js/sim/arena.js');
  const a = soccerArena(MODEL_BY_ID.f9aa);
  assert.deepEqual([a.L, a.W, a.H], [14, 7, 5]);
  assert.equal(a.rings.length, 2);
  assert.equal(a.rings[0].inner, 0.6);
  assert.equal(a.rings[1].z, 14 / 2 - 1.5);
  const b = soccerArena(MODEL_BY_ID.f9ab);
  assert.deepEqual([b.L, b.W, b.H, b.rings[0].inner], [6, 3, 3, 0.4]);
  const sim = { pos: [5, 6, 0], vel: [3, 2, 0] };
  assert.equal(containInArena(sim, a, 0.2), true);
  assert.equal(sim.pos[0], 3.3);
  assert.ok(sim.vel[0] < 0, '撞側網後反彈');
  assert.equal(sim.pos[1], 4.8);
});
