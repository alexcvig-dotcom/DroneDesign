// 全機型修改文件（2026-12-13，18 種機型）的回歸測試。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, MODEL_BY_ID, motorLayout } from '../js/data/models.js';
import { MOTORS } from '../js/data/catalog.js';
import { createBuild, install, assemblyOrder, readiness, designReport, defaultSelection, remove, voltageChecks, designFor } from '../js/build.js';
import { practicalFactor } from '../js/physics.js';
import { buildQuiz } from '../js/quiz.js';
import { tasksFor } from '../js/practice.js';
import { costBreakdown } from '../js/cost.js';
import { payloadExample } from '../js/ui/calc-view.js';
import { nonMavNotice } from '../js/ui/mavlink-view.js';

const buildAll = (mm) => ({ ...assemblyOrder(mm).reduce((b, id) => install(mm, b, id).build, createBuild(mm)), checks: { smoke: true, motors: true, acc: true, cg: true } });
const rep = (id, patch = {}) => { const mm = MODEL_BY_ID[id]; return designReport(mm, { ...defaultSelection(mm), ...patch }); };

test('P0-1 所有機型都有三狀態；預設設計（只有提醒）都可飛', () => {
  for (const mm of MODELS) {
    const r = designReport(mm, defaultSelection(mm));
    const rd = readiness(mm, buildAll(mm), r);
    assert.ok(rd.gates, mm.id);
    assert.equal(rd.fly.ok, true, `${mm.id}: ${rd.fly.reason}`);
  }
});

test('P0-1 懸停油門 60–75% 是提醒（不擋飛行），超過 75% 才擋', () => {
  for (const id of ['crazyflie', 'esp32', 'delivery', 'vtol']) {
    const r = rep(id);
    const w = r.warnings.find((x) => x.key === 'hoverHigh');
    assert.ok(w && w.advisory, id);
    assert.ok(r.hover.throttle > 0.6 && r.hover.throttle <= 0.75, id);
  }
});

test('P0-1 滿油門壓降 3.0–3.3 V／芯是提醒並說明電池後段的風險', () => {
  const r = rep('fpv5');
  const w = r.warnings.find((x) => x.key === 'sagHigh');
  assert.ok(w.advisory);
  assert.match(w.text, /電量剩 30%/);
});

test('P0-2 電壓額定：物流機選 12S 會被擋（6S 電調），預設 6S 合格', () => {
  const bad = rep('delivery', { battery: 'b12s16000' });
  assert.ok(bad.warnings.some((w) => w.key === 'volt' && /12S/.test(w.text)));
  const mm = MODEL_BY_ID.delivery;
  assert.equal(readiness(mm, buildAll(mm), bad).gates.power.ok, false);
  assert.ok(rep('delivery').volts.every((v) => v.ok));
  // 每個機型的預設電池都在電調、馬達、飛控的範圍內
  for (const m2 of MODELS) assert.ok(voltageChecks(m2, designFor(m2, defaultSelection(m2))).every((v) => v.ok), m2.id);
  // 測繪機留著 3110 900KV 當「3–4S 馬達接 6S」的對照
  assert.ok(rep('mapping', { motor: 'm3110' }).warnings.some((w) => w.key === 'volt'));
});

test('P0-3 F9A-A 槳尖包絡：6 吋（402 mm）超過 40 cm 球籠內徑，5.1 吋可以', () => {
  const big = rep('f9aa', { prop: 'p6035' });
  assert.ok(big.envelope.envelopeMm > 400);
  assert.ok(big.warnings.some((w) => w.key === 'rule-envelope'));
  const mm = MODEL_BY_ID.f9aa;
  assert.equal(readiness(mm, buildAll(mm), big).fly.ok, false);
  assert.ok(rep('f9aa').envelope.ok);
});

test('P0-4 大電流機型有配電板持續／峰值額定', () => {
  for (const id of ['agri', 'cinex8', 'mapping', 'delivery', 'vtol', 'trainer']) {
    const r = rep(id);
    assert.ok(r.pdb, id);
    assert.ok(r.pdb.ok, id);
    assert.ok(r.pdb.peakA >= r.full.batteryA && r.pdb.contA >= r.hover.batteryA, id);
  }
  assert.ok(rep('agri').pdb.peakA >= 437);
});

test('P0-5 非 MAVLink 韌體標示不適用並說明實際協定', () => {
  assert.match(nonMavNotice(MODEL_BY_ID.fpv5), /CRSF.*MSP/s);
  assert.match(nonMavNotice(MODEL_BY_ID.crazyflie), /cfclient/);
  assert.match(nonMavNotice(MODEL_BY_ID.esp32), /Wi-Fi/);
  assert.equal(nonMavNotice(MODEL_BY_ID.trainer), '');
});

test('P1-6 懸停時間實務修正：小槳修正大、大槳修正小，5 吋約 10 分鐘', () => {
  const d = (id) => designFor(MODEL_BY_ID[id], defaultSelection(MODEL_BY_ID[id]));
  assert.ok(practicalFactor(d('whoop')) >= 1.9);
  assert.ok(practicalFactor(d('agri')) === 1.15);
  const fpv = rep('fpv5');
  assert.ok(fpv.flightMinReal > 9 && fpv.flightMinReal < 11.5, `${fpv.flightMinReal}`);
  assert.ok(rep('whoop').flightMinReal < 4.5);
  assert.ok(rep('trainer').flightMinReal > 13 && rep('trainer').flightMinReal < 16);
});

test('P1-6 推重比上限提醒', () => {
  assert.ok(rep('fpv5', { motor: 'm2306' }).warnings.some((w) => w.key === 'twHigh' && w.advisory));
  assert.ok(!rep('fpv5').warnings.some((w) => w.key === 'twHigh'));
});

test('P1-7 舵機輸出不與馬達／油門輸出重疊；直升機有尾伺服；ESP32 有 IMU', () => {
  const motorOut = (mm) => motorLayout(mm).map((x) => (mm.layout === 'quadplane' ? x.num + 4 : x.num)).concat(mm.layout === 'quadplane' ? [3] : []);
  for (const id of ['plane', 'heli', 'vtol']) {
    const mm = MODEL_BY_ID[id];
    const ch = mm.parts.flatMap((p) => (p.channels ?? []).map(([c]) => c));
    assert.ok(ch.length, id);
    assert.equal(new Set(ch).size, ch.length, `${id} 舵機輸出重複`);
    for (const c of ch) assert.ok(!motorOut(mm).includes(c), `${id} 輸出 ${c} 與馬達重疊`);
  }
  assert.deepEqual(MODEL_BY_ID.heli.parts.find((p) => p.id === 'servos').channels.map(([c]) => c), [1, 2, 3]);
  assert.ok(MODEL_BY_ID.heli.parts.find((p) => p.id === 'tail').electrical);
  assert.ok(MODEL_BY_ID.esp32.parts.some((p) => p.id === 'imu'));
});

test('P1-8 測驗與任務：農業噴灑、VTOL 轉換、固定翼重心', () => {
  const qs = (id) => buildQuiz(MODEL_BY_ID[id], rep(id), { seed: 1, count: 60 }).map((q) => q.q).join('\n');
  assert.match(qs('agri'), /噴頭|噴灑/);
  assert.match(qs('vtol'), /轉換/);
  assert.match(qs('plane'), /重心/);
  assert.ok(tasksFor(MODEL_BY_ID.agri).some((t) => t.id === 'spray'));
  assert.ok(tasksFor(MODEL_BY_ID.plane).some((t) => t.id === 'cg'));
});

test('P1-8 固定翼要做重心檢查才能飛；拆電池後要重做', () => {
  const mm = MODEL_BY_ID.plane;
  const r = designReport(mm, defaultSelection(mm));
  const b = { ...buildAll(mm), checks: { smoke: true, motors: true, acc: true } };
  assert.match(readiness(mm, b, r).fly.reason, /重心/);
  const ok = buildAll(mm);
  assert.equal(readiness(mm, ok, r).fly.ok, true);
  const noBatt = remove(mm, ok, 'battery').build;
  assert.equal(noBatt.checks.cg, false);
});

test('P1-9 室內與沒有氣壓計的機型：任務不含風、遠飛或定高', () => {
  for (const mm of MODELS.filter((x) => x.indoor || x.noBaro)) {
    const ids = tasksFor(mm).map((t) => t.id);
    if (mm.indoor) assert.ok(!ids.includes('wind') && !ids.includes('far'), mm.id);
    if (mm.noBaro) assert.ok(!ids.includes('hover'), mm.id);
  }
});

test('P1-10 預設：物流雙 GPS、農業 RTK、農業電調重量已含在動力套件、測繪 6S 馬達', () => {
  assert.match(MODEL_BY_ID.delivery.parts.find((p) => p.id === 'gps').name, /雙 GPS/);
  assert.match(MODEL_BY_ID.agri.parts.find((p) => p.id === 'gps').name, /RTK/);
  assert.match(MODEL_BY_ID.agri.parts.find((p) => p.id === 'esc').name, /整合在動力套件/);
  assert.equal(MODEL_BY_ID.mapping.defaults.motor, 'm3508');
  assert.ok(MOTORS.m3508.cells[1] >= 6);
  const r = rep('mapping');
  assert.ok(r.full.batteryA < 150 && r.tw < 4.5, `${r.full.batteryA} ${r.tw}`);
});

test('P2 酬載範例依機型縮放；Crazyflie 重量與官方 27 g 對得上；F9A-A 球籠歸機構', () => {
  assert.ok(payloadExample(rep('whoop').auw) <= 5);
  assert.ok(payloadExample(rep('agri').auw) >= 3000);
  assert.ok(Math.abs(rep('crazyflie').auw - 28.6) < 0.05);
  const c = costBreakdown(MODEL_BY_ID.f9aa, defaultSelection(MODEL_BY_ID.f9aa));
  assert.equal(c.rows.find((x) => x.id === 'cage').group, 'frame');
  const t = costBreakdown(MODEL_BY_ID.trainer, defaultSelection(MODEL_BY_ID.trainer));
  assert.ok(t.rows.find((x) => x.id === 'fc').unit <= 3500);
});
