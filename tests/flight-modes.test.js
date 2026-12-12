import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_BY_ID } from '../js/data/models.js';
import { designFor, fullWeight, defaultSelection } from '../js/build.js';
import { createSim, step, arm, setFlightMode, cycleFlightMode, flightModeOf, setWind, windAt, makeWind } from '../js/sim/flight.js';
import { buildScene } from '../js/sim/render.js';
import { createRace, updateRace, crossGate, gateFrame, nextGateBearing } from '../js/sim/race.js';
import { stickValue } from '../js/ui/touch-sticks.js';

const make = (id, opts) => { const m = MODEL_BY_ID[id]; const s = defaultSelection(m); return createSim(m, designFor(m, s), fullWeight(m, s), opts); };
const run = (sim, sec, input = { pitch: 0, roll: 0, yaw: 0 }) => { for (let i = 0; i < sec * 120; i++) step(sim, input, 1 / 120); };
const takeoff = (sim) => { arm(sim); sim.throttle.set(0.5); run(sim, 1.5); };

test('模式循環：定高 → 自穩 → 手動 → 定高', () => {
  const sim = make('fpv5', { flightMode: 'althold' });
  assert.equal(flightModeOf(sim), 'althold');
  cycleFlightMode(sim); assert.equal(flightModeOf(sim), 'angle');
  cycleFlightMode(sim); assert.equal(flightModeOf(sim), 'acro');
  assert.equal(sim.altHold, false);
  cycleFlightMode(sim); assert.equal(flightModeOf(sim), 'althold');
});

test('自穩模式放開搖桿會回正；手動模式會維持角度', () => {
  const angle = make('fpv5', { flightMode: 'angle' });
  takeoff(angle);
  run(angle, 0.3, { pitch: 0, roll: 1, yaw: 0 });
  run(angle, 1);
  assert.ok(Math.abs(angle.roll) < 0.02, `angle roll ${angle.roll}`);

  const acro = make('fpv5', { flightMode: 'acro' });
  takeoff(acro);
  run(acro, 0.1, { pitch: 0, roll: 1, yaw: 0 });
  const r = acro.roll;
  assert.ok(r > 0.5, `acro rolled ${r}`);
  run(acro, 0.5);
  assert.ok(Math.abs(acro.roll - r) < 1e-9, '放開後角度不變');
});

test('手動模式可以翻滾一圈（角度超過 90 度並回到原點）', () => {
  const sim = make('fpv5', { flightMode: 'acro' });
  arm(sim); sim.throttle.set(0.6); run(sim, 1.5);
  let maxTilt = 0;
  const rate = 1; // 滿舵
  for (let i = 0; i < 120 * 0.66; i++) { step(sim, { pitch: 0, roll: rate, yaw: 0 }, 1 / 120); maxTilt = Math.max(maxTilt, Math.abs(sim.roll)); }
  assert.ok(maxTilt > Math.PI / 2, `max ${maxTilt}`);
  assert.ok(!sim.crashed);
});

test('飛行中切到定高，油門自動設為 50% 不會掉高度', () => {
  const sim = make('fpv5', { flightMode: 'angle' });
  arm(sim); sim.throttle.set(0.6); run(sim, 1.2);
  setFlightMode(sim, 'althold');
  assert.equal(sim.throttle.value, 0.5);
  const h = sim.pos[1]; run(sim, 2);
  assert.ok(sim.pos[1] > h - 1, `alt ${h} -> ${sim.pos[1]}`);
});

test('倒著落地會墜毀', () => {
  const sim = make('fpv5', { flightMode: 'acro' });
  arm(sim); sim.throttle.set(0.5); run(sim, 0.4);
  run(sim, 0.4, { pitch: 1, roll: 0, yaw: 0 }); // 翻到背面
  sim.throttle.set(0); run(sim, 4);
  assert.equal(sim.crashed, true);
});

test('風：可重現，關閉時為 0，開啟後定高懸停會被吹走', () => {
  assert.deepEqual(windAt(makeWind(false), 3), [0, 0, 0]);
  assert.deepEqual(windAt(makeWind(true, 7), 3), windAt(makeWind(true, 7), 3));
  const calm = make('fpv5', { flightMode: 'althold' });
  const windy = make('fpv5', { flightMode: 'althold' });
  assert.match(setWind(windy, true), /m\/s/);
  for (const s of [calm, windy]) { arm(s); s.throttle.set(0.7); run(s, 1.5); s.throttle.set(0.5); run(s, 5); }
  const drift = (s) => Math.hypot(s.pos[0], s.pos[2]);
  assert.ok(drift(calm) < 0.5, `calm ${drift(calm)}`);
  assert.ok(drift(windy) > 5, `windy ${drift(windy)}`);
  assert.ok(windy.telemetry.wind.some((v) => v !== 0));
});

test('停在地面上不會被風吹走', () => {
  const sim = make('fpv5');
  setWind(sim, true); run(sim, 3);
  assert.deepEqual(sim.pos, [0, 0, 0]);
});

test('穿越門：從門框內穿過才算，旁邊繞過算擦框', () => {
  const g = { x: 0, y: 1, z: 10, yaw: Math.PI / 2, w: 2, h: 2 };
  const f = gateFrame(g);
  assert.ok(Math.abs(f.normal[0] - 1) < 1e-9); // 法線朝 +x
  const c = f.center;
  assert.equal(crossGate(g, [c[0] - 0.1, c[1], c[2]], [c[0] + 0.1, c[1], c[2]]).passed, true);
  const miss = crossGate(g, [c[0] - 0.1, c[1], c[2] + 1.5], [c[0] + 0.1, c[1], c[2] + 1.5]);
  assert.equal(miss.passed, false); assert.equal(miss.hitFrame, true);
  assert.equal(crossGate(g, [c[0] - 0.1, c[1], c[2] + 50], [c[0] + 0.1, c[1], c[2] + 50]).hitFrame, false);
});

test('競速：依序過門才算，繞完一圈記錄圈速與最佳', () => {
  const gates = buildScene(MODEL_BY_ID.fpv5).filter((o) => o.type === 'gate');
  assert.equal(gates.length, 6);
  const race = createRace(gates);
  const through = (i, t) => {
    const f = gateFrame(gates[i]);
    const a = f.center.map((v, k) => v - f.normal[k] * 0.2), b = f.center.map((v, k) => v + f.normal[k] * 0.2);
    return updateRace(race, a, b, t);
  };
  assert.equal(through(2, 0), null, '跳過門不算');
  assert.match(through(0, 1), /計時開始/);
  for (let i = 1; i < 6; i++) assert.match(through(i, 1 + i), /門/);
  assert.match(through(0, 20), /第 1 圈 19\.00/);
  for (let i = 1; i < 6; i++) through(i, 20 + i);
  assert.match(through(0, 35), /最佳/);
  assert.deepEqual(race.laps, [19, 15]);
  assert.equal(race.best, 15);
  const nb = nextGateBearing(race, [0, 0, 0], 0);
  assert.ok(nb.dist > 0 && Math.abs(nb.bearing) <= Math.PI);
});

test('觸控搖桿：拖出圓外時限制在 -1..1，向上為正', () => {
  assert.deepEqual(stickValue(0, -50, 50), { x: 0, y: 1 });
  const v = stickValue(100, 100, 50);
  assert.ok(Math.hypot(v.x, v.y) <= 1 + 1e-9 && v.x > 0 && v.y < 0);
});
