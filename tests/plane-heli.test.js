import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_BY_ID } from '../js/data/models.js';
import { caaClassOf } from '../js/data/caa.js';
import { designFor, fullWeight, defaultSelection, designReport, liveStats, createBuild, assembleAllButProps } from '../js/build.js';
import { createSim, step, arm } from '../js/sim/flight.js';
import { generateParams } from '../js/cli.js';
import { buildQuiz } from '../js/quiz.js';
import { tasksFor } from '../js/practice.js';
import { modelFromHash } from '../js/routes.js';

const plane = MODEL_BY_ID.plane;
const heli = MODEL_BY_ID.heli;
const make = (m) => { const s = defaultSelection(m); return createSim(m, designFor(m, s), fullWeight(m, s)); };
const run = (sim, sec, input) => { for (let i = 0; i < sec * 120; i++) step(sim, typeof input === 'function' ? input(sim) : input ?? { pitch: 0, roll: 0, yaw: 0 }, 1 / 120); };

test('固定翼歸入「無人飛機」、直升機歸入「無人直升機」', () => {
  assert.equal(caaClassOf(plane), 'airplane');
  assert.equal(caaClassOf(heli), 'heli');
});

test('固定翼計算：不談懸停，給翼負載、失速速度與巡航時間；推重比 < 1.5 也沒有警告', () => {
  const r = designReport(plane, defaultSelection(plane));
  assert.equal(r.hover, null);
  assert.ok(!r.warnings.some((w) => w.key === 'hover'));
  assert.ok(r.wing.loading > 20 && r.wing.loading < 45, `翼負載 ${r.wing.loading}`);
  assert.ok(r.cruise.minutes > 15 && r.cruise.minutes < 40, `巡航 ${r.cruise.minutes}`);
  assert.equal(r.flightMin, r.cruise.minutes);
  assert.deepEqual(r.warnings, []);
});

test('直升機計算：可懸停、懸停油門合理，預設組合沒有警告', () => {
  const r = designReport(heli, defaultSelection(heli));
  assert.ok(r.hover && r.hover.throttle > 0.3 && r.hover.throttle < 0.7);
  assert.ok(r.flightMin > 6 && r.flightMin < 15, `${r.flightMin}`);
  assert.deepEqual(r.warnings, []);
});

test('固定翼模擬：未達失速速度拉桿不會離地，滑跑加速後拉桿才起飛', () => {
  const sim = make(plane);
  arm(sim); sim.throttle.set(1);
  run(sim, 0.6, { pitch: -1, roll: 0, yaw: 0 });
  assert.equal(sim.pos[1], 0, '低速拉桿仍在跑道上');
  run(sim, 4, { pitch: -1, roll: 0, yaw: 0 });
  assert.ok(sim.pos[1] > 3, `起飛後高度 ${sim.pos[1]}`);
  assert.ok(!sim.crashed);
});

test('固定翼模擬：放開搖桿保持平飛，收油門可以滑翔降落並停下', () => {
  const sim = make(plane);
  arm(sim); sim.throttle.set(1);
  run(sim, 6, (s) => ({ pitch: s.pos[1] < 15 && Math.hypot(...s.vel) > 9 ? -1 : 0, roll: 0, yaw: 0 }));
  const y = sim.pos[1];
  sim.throttle.set(0.9);
  run(sim, 3);
  assert.ok(Math.abs(sim.pos[1] - y) < 6, '平飛高度大致不變');
  sim.throttle.set(0);
  run(sim, 40, { pitch: 0.2, roll: 0, yaw: 0 });
  assert.ok(!sim.crashed, sim.crashReason);
  assert.equal(sim.pos[1], 0);
  assert.ok(Math.hypot(...sim.vel) < 0.1, '煞車停住');
});

test('直升機模擬：定高模式可以升空懸停', () => {
  const sim = make(heli);
  arm(sim); sim.throttle.set(0.75);
  run(sim, 3);
  assert.ok(sim.pos[1] > 2 && !sim.crashed);
});

test('組裝、CLI、測驗、練習與網址別名都支援固定翼與直升機', () => {
  for (const m of [plane, heli]) {
    const b = assembleAllButProps(m, createBuild(m));
    assert.equal(b.installed.length, m.parts.length - 1);
    const s = defaultSelection(m);
    const st = liveStats(m, { ...b, installed: m.parts.map((p) => p.id) }, s);
    assert.ok(st.flightMin > 0);
    const r = designReport(m, s);
    const keys = generateParams(m, r.design, r).map((p) => p.key);
    assert.ok(keys.includes('BATT_CAPACITY'));
    assert.equal(buildQuiz(m, r, { count: 30 }).length > 8, true);
    assert.ok(tasksFor(m).length > 5);
  }
  assert.ok(generateParams(plane, designReport(plane, defaultSelection(plane)).design, designReport(plane, defaultSelection(plane))).some((p) => p.key === 'SERVO3_FUNCTION' && p.value === '70'));
  assert.ok(generateParams(heli, designReport(heli, defaultSelection(heli)).design, designReport(heli, defaultSelection(heli))).some((p) => p.key === 'FRAME_CLASS' && p.value === '6'));
  assert.equal(modelFromHash('#airplane').model, 'plane');
  assert.equal(modelFromHash('#helicopter/sim').model, 'heli');
});
