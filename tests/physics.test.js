import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOTORS, PROPS, BATTERIES } from '../js/data/catalog.js';
import { operatingPoint, hoverPoint, analyze, formatMass, formatMinutes, batteryResistance } from '../js/physics.js';

const fpv = { motor: MOTORS.m2207, prop: PROPS.p5143, battery: BATTERIES.b6s1300, motorCount: 4, esc: { ratingA: 45 }, avionicsA: 0.6, minTw: 6 };

test('5 吋 6S 推力與電流在合理範圍', () => {
  const op = operatingPoint(fpv, 1, 1);
  assert.ok(op.perMotorThrustG > 1200 && op.perMotorThrustG < 2200, `單顆推力 ${op.perMotorThrustG}`);
  assert.ok(op.motorA > 20 && op.motorA < 45, `單顆電流 ${op.motorA}`);
});

test('推油門時電壓下降（sag），電流越大壓降越大', () => {
  const idle = operatingPoint(fpv, 0, 1);
  const half = operatingPoint(fpv, 0.5, 1);
  const full = operatingPoint(fpv, 1, 1);
  assert.ok(idle.voltage > half.voltage && half.voltage > full.voltage);
  assert.ok(full.sag > 1, `滿油門壓降 ${full.sag}`);
});

test('低 C 值電池內阻較高', () => {
  assert.ok(batteryResistance(BATTERIES.b6s1300lc) > batteryResistance(BATTERIES.b6s1300));
});

test('懸停點推力等於重量', () => {
  const h = hoverPoint(fpv, 550, 0.6);
  assert.ok(Math.abs(h.thrustG - 550) < 2);
});

test('電調電流檢查：以單路額定判斷，每路超過 45 A 時發出警告', () => {
  // 以 2306 2450KV 6S 配 6 吋槳讓 4 合 1 45A 電調過載
  const design = { ...fpv, motor: MOTORS.m2306, prop: PROPS.p6035, battery: BATTERIES.b6s1800 };
  const r = analyze(design, 560);
  assert.equal(r.checks.esc.limit, 180);
  assert.ok(r.escTotalA > 180, `總電流 ${r.escTotalA}`);
  assert.equal(r.checks.esc.ok, false);
  assert.ok(r.checks.esc.perChannel > 45);
  assert.ok(r.warnings.some((w) => w.key === 'esc' && w.text.includes('單路額定 45 A')));
});

test('電池 C 值檢查：滿油門電流超過 容量×C 時發出警告', () => {
  const design = { ...fpv, battery: BATTERIES.b6s1300lc };
  const r = analyze(design, 520);
  assert.equal(r.battMaxA, 1.3 * 25);
  assert.equal(r.checks.battC.ok, false);
  assert.ok(r.warnings.some((w) => w.key === 'battC'));
});

test('合理設計沒有警告', () => {
  const r = analyze(fpv, 528);
  assert.deepEqual(r.warnings.filter((w) => !w.advisory), []);
});

test('重量 ≥ 1000 g 時以 kg 顯示', () => {
  assert.equal(formatMass(528), '528 g');
  assert.equal(formatMass(2.7), '2.7 g');
  assert.equal(formatMass(1000), '1.00 kg');
  assert.equal(formatMass(9060), '9.06 kg');
  assert.equal(formatMass(37400), '37.4 kg');
});

test('飛行時間格式', () => {
  assert.equal(formatMinutes(5.5), '5:30');
  assert.equal(formatMinutes(65), '1 小時 5 分');
  assert.equal(formatMinutes(null), '—');
});
