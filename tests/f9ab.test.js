// F9A-B 無人機足球修正（P0／P1／P2）的回歸測試。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, MODEL_BY_ID } from '../js/data/models.js';
import { PROPS } from '../js/data/catalog.js';
import { createBuild, install, assemblyOrder, readiness, designReport, defaultSelection, fullWeight, propEnvelope, ruleChecks, designFor, ledCurrent } from '../js/build.js';
import { generateParams, renderConfig, runCommand } from '../js/cli.js';
import { buildQuiz, soccerQuestions } from '../js/quiz.js';
import { tasksFor, homework } from '../js/practice.js';
import { costBreakdown } from '../js/cost.js';
import { soccerArena, goalCheck, createMatch, updateMatch, teamSetup } from '../js/sim/arena.js';
import { demoValues } from '../js/ui/instruments.js';
import { validateHexInput } from '../js/mavlink.js';
import { formatPartMass } from '../js/physics.js';

const m = MODEL_BY_ID.f9ab;
const sel = defaultSelection(m);
const buildAll = (mm) => ({ ...assemblyOrder(mm).reduce((b, id) => install(mm, b, id).build, createBuild(mm)), checks: { smoke: true, motors: true, acc: true } });

test('只有 F9A-B 開啟 soccerStrict', () => {
  assert.deepEqual(MODELS.filter((x) => x.soccerStrict).map((x) => x.id), ['f9ab']);
});

test('P0-1 預設槳尖包絡小於球籠內徑，相鄰槳尖不重疊', () => {
  const env = propEnvelope(m, PROPS[sel.prop]);
  assert.ok(env.envelopeMm < env.innerMm, `${env.envelopeMm} < ${env.innerMm}`);
  assert.ok(env.tipGapMm > 0);
  assert.equal(env.innerMm, 192);
  assert.ok(Math.abs(env.envelopeMm - (112 + 76.2)) < 1e-9);
});

test('P0-1 大槳（或軸距不夠）會出現包絡警告並不能飛', () => {
  const big = { ...m, wheelbase: 125 }; // 舊軸距 125 + 3 吋 = 201.2 mm > 192
  const r = designReport(big, sel);
  assert.ok(r.rules.find((c) => c.key === 'envelope').ok === false);
  assert.ok(r.warnings.some((w) => w.key === 'rule-envelope'));
  assert.equal(readiness(big, buildAll(big), r).fly.ok, false);
  const huge = { ...PROPS.p3018, d: 3.5 };
  assert.equal(propEnvelope(m, huge).ok, false);
});

test('P0-2 預設馬達在零件、計算機、CLI 一致（1404 3800KV、14 極）', () => {
  assert.equal(sel.motor, 'm1404');
  const r = designReport(m, sel);
  assert.equal(r.design.motor.kv, 3800);
  assert.match(m.parts.find((p) => p.id === 'motors').tip, /1404 3800KV/);
  const P = generateParams(m, r.design, r);
  assert.equal(P.find((p) => p.key === 'motor_poles').value, '14');
  assert.ok(r.tw > 6 && r.tw < 6.3);
});

test('不要改動：預設合規值 185 g／3S 450mAh／3 吋槳／LED 16+6', () => {
  assert.equal(Math.round(fullWeight(m, sel)), 185);
  assert.equal(sel.battery, 'b3s450');
  assert.equal(PROPS[sel.prop].d, 3);
  assert.equal(m.rules.minLeds, 16);
  assert.equal(m.rules.rearLeds, 6);
  assert.equal(m.rules.cageHeightM, 3);
});

test('P0-3 組裝完成但規則不合格（超重）不能飛', () => {
  const heavy = { ...sel, payload: 130 };
  const r = designReport(m, heavy);
  const rd = readiness(m, buildAll(m), r);
  assert.equal(rd.gates.assembled.ok, true);
  assert.equal(rd.gates.rules.ok, false);
  assert.equal(rd.fly.ok, false);
  assert.match(rd.fly.reason, /規則不合格/);
});

test('P0-3 電系過載（電調／電池）不能飛', () => {
  const s = { battery: 'b4s650', motor: 'm1204', prop: 'p3018' };
  const r = designReport(m, s);
  const rd = readiness(m, buildAll(m), r);
  assert.equal(rd.gates.rules.ok, true);
  assert.equal(rd.gates.power.ok, false);
  assert.equal(rd.fly.ok, false);
  assert.match(rd.fly.reason, /電系不安全/);
});

test('P0-3 預設配置三狀態都通過才可飛', () => {
  const r = designReport(m, sel);
  const rd = readiness(m, buildAll(m), r);
  assert.ok(rd.gates.assembled.ok && rd.gates.rules.ok && rd.gates.power.ok);
  assert.equal(rd.fly.ok, true);
});

test('P0-3 全機型共用三狀態：其他機型電系過載也不能飛（全機型修改文件 P0-1）', () => {
  const fpv = MODEL_BY_ID.fpv5;
  const r = designReport(fpv, { ...defaultSelection(fpv), battery: 'b6s1300lc' });
  assert.ok(r.warnings.some((w) => !w.advisory));
  const rd = readiness(fpv, buildAll(fpv), r);
  assert.equal(rd.fly.ok, false);
  assert.equal(rd.gates.power.ok, false);
  assert.equal(rd.gates.rulesLabel, '零件相容');
  // 預設設計（只有提醒）仍可飛
  const ok = readiness(fpv, buildAll(fpv), designReport(fpv, defaultSelection(fpv)));
  assert.equal(ok.fly.ok, true);
});

test('P0-4 規則表：球籠 20 cm +2 cm、LED 是下限、後方 LED 與場地列齊全', () => {
  const rows = ruleChecks(m, designFor(m, sel), fullWeight(m, sel));
  const by = Object.fromEntries(rows.map((c) => [c.key, c]));
  assert.match(by.cage.limit, /標稱 20 cm.*\+2 cm.*22 cm/);
  assert.match(by.leds.limit, /^≥ 16/);
  assert.match(by.rearled.limit, /^≥ 6/);
  assert.match(by.arena.value, /6 × 3 m/);
  assert.match(by.ceiling.value, /3 m/);
  assert.match(by.ring.value, /外徑 70 cm.*內徑 40 cm/);
  assert.match(by.weight.limit, /^≤ 300 g/);
  // F9A-A 的規則表維持原格式，另加槳尖包絡列
  const A = MODEL_BY_ID.f9aa;
  const rowsA = ruleChecks(A, designFor(A, A.defaults), fullWeight(A, A.defaults));
  assert.equal(rowsA.length, 6);
  assert.ok(rowsA.find((c) => c.key === 'envelope').ok);
});

test('P0-5 組裝順序：上半籠在電子之後、LED 在球籠之後、電池從開口裝入、槳最後', () => {
  const order = assemblyOrder(m);
  const i = (id) => order.indexOf(id);
  assert.ok(i('cagelow') < i('cage'));
  for (const id of ['motors', 'esc', 'fc', 'rx']) assert.ok(i(id) < i('cage'), id);
  assert.ok(i('cage') < i('leds'));
  assert.ok(i('leds') < i('rearled'));
  assert.ok(i('cage') < i('battery'));
  assert.equal(order.at(-1), 'props');
  assert.ok(m.parts.find((p) => p.id === 'leds').deps.includes('cage'));
  assert.match(m.parts.find((p) => p.id === 'battery').tip, /開口/);
  assert.match(m.parts.find((p) => p.id === 'props').tip, /開口/);
});

test('P0-6 CLI：LED_STRIP、UART1＝serial 0、small_angle 25、失控停馬達', () => {
  const r = designReport(m, sel);
  const P = generateParams(m, r.design, r);
  const cfg = renderConfig(m, P);
  assert.match(cfg, /feature LED_STRIP/);
  assert.match(cfg, /^serial 0 64 /m);
  assert.doesNotMatch(cfg, /^serial 1 /m);
  assert.equal((cfg.match(/^led \d+ /gm) ?? []).length, 22);
  assert.match(cfg, /set small_angle = 25/);
  assert.match(cfg, /set failsafe_procedure = DROP/);
  assert.doesNotMatch(cfg, /hover_throttle/);
  assert.match(cfg, /\nsave$/);
});

test('P2-3 CLI 的 diff 指令不含 save', () => {
  const r = designReport(m, sel);
  const out = runCommand(m, { params: generateParams(m, r.design, r), dirty: false }, 'diff').output;
  assert.ok(!out.includes('save'));
  assert.ok(out.some((l) => /feature LED_STRIP/.test(l)));
});

test('P0-7 LED 電流：22 顆全亮約 1.3 A', () => {
  const c = ledCurrent(m);
  assert.equal(c.count, 22);
  assert.ok(Math.abs(c.fullA - 1.32) < 1e-9);
});

test('P1-1 MAVLink 示範高度在 3 m 籠高內', () => {
  for (let t = 0; t < 120; t += 0.7) {
    const v = demoValues(t, { indoor: true });
    assert.ok(v.alt > 0 && v.alt < 3, `${v.alt}`);
  }
  assert.ok(demoValues(10).alt > 10); // 其他機型示範不變
});

test('P1-2 進球判定：整顆球完全穿過、方向正確才算；回己方半場前不能再得分', () => {
  const a = soccerArena(m);
  const R = m.rules.cageMm / 2000;
  const red = teamSetup(a, 'red');
  assert.equal(red.target.team, 'blue');
  const ring = red.target;
  assert.equal(goalCheck([0, ring.cy, ring.z - 0.1], [0, ring.cy, ring.z + 0.1], ring, R, 1), 'goal');
  assert.equal(goalCheck([0, ring.cy, ring.z + 0.1], [0, ring.cy, ring.z - 0.1], ring, R, 1), null); // 反方向
  assert.equal(goalCheck([0.15, ring.cy, ring.z - 0.1], [0.15, ring.cy, ring.z + 0.1], ring, R, 1), 'post'); // 沒有完全穿過
  const mt = createMatch(a, 'red');
  assert.match(updateMatch(mt, [0, ring.cy, ring.z - 0.05], [0, ring.cy, ring.z + 0.05], R, 0.01), /進球/);
  assert.equal(mt.score, 1);
  assert.match(updateMatch(mt, [0, ring.cy, ring.z - 0.05], [0, ring.cy, ring.z + 0.05], R, 0.01), /不算/);
  assert.match(updateMatch(mt, [0, 1, 0.1], [0, 1, -0.1], R, 0.01), /己方半場/);
  updateMatch(mt, [0, ring.cy, ring.z - 0.05], [0, ring.cy, ring.z + 0.05], R, 0.01);
  assert.equal(mt.score, 2);
  assert.match(updateMatch(mt, [0, 1, 0], [0, 1, 0], R, 200), /本局結束/);
  assert.equal(red.led.includes('52,120,246'), true); // 紅隊前鋒亮藍
});

test('P1-3 測驗：8 題中至少 5 題是足球規格；任務有足球項目', () => {
  const r = designReport(m, sel);
  const soccerQ = new Set(soccerQuestions(m, r).map((q) => q.q));
  for (const seed of [1, 2, 3, 4, 5]) {
    const qs = buildQuiz(m, r, { seed });
    assert.equal(qs.length, 8);
    assert.ok(qs.filter((q) => soccerQ.has(q.q)).length >= 5);
    for (const q of qs) assert.ok(q.answer >= 0 && q.answer < q.options.length);
  }
  const ids = tasksFor(m).map((t) => t.id);
  assert.ok(ids.includes('goal') && ids.includes('goal3'));
  assert.ok(!ids.includes('lap') && !ids.includes('hover'));
  assert.match(homework(m), /6 × 3 m/);
});

test('P1-4 推重比過高有建議、比賽強度對照一局 3 分鐘', () => {
  const r = designReport(m, { battery: 'b4s650', motor: 'm1404', prop: 'p3018' });
  assert.ok(r.tw > 7);
  assert.ok(r.warnings.some((w) => w.key === 'twHigh' && w.advisory));
  const d = designReport(m, sel);
  assert.ok(d.match.minutes > 3 && d.match.enough);
  assert.ok(!d.warnings.some((w) => w.key === 'twHigh'));
});

test('P2-1 重量到 0.1 g；1504 馬達 4 × 11.5 = 46.0 g；球籠歸「機構」', () => {
  assert.equal(formatPartMass(m, 46), '46.0 g');
  assert.equal(formatPartMass(MODEL_BY_ID.fpv5, 46), '46 g');
  const c = costBreakdown(m, sel);
  assert.equal(c.rows.find((r) => r.id === 'cage').group, 'frame');
  assert.equal(c.rows.find((r) => r.id === 'cagelow').group, 'frame');
  assert.equal(c.rows.find((r) => r.id === 'cage').unit + c.rows.find((r) => r.id === 'cagelow').unit, 900);
});

test('P2-4 解析器輸入檢查找出不合法字元', () => {
  assert.equal(validateHexInput('FE 09 0x00, 01').ok, true);
  const v = validateHexInput('FE ZZ GG');
  assert.equal(v.ok, false);
  assert.deepEqual(v.bad, ['Z', 'G']);
});

test('追加：所有 Betaflight 機型的 ELRS 都設在 serial 0（UART1），與接線圖一致', () => {
  for (const mm of MODELS.filter((x) => x.firmware === 'betaflight')) {
    const r = designReport(mm, defaultSelection(mm));
    const cfg = renderConfig(mm, generateParams(mm, r.design, r));
    assert.match(cfg, /^serial 0 64 /m, mm.id);
    assert.doesNotMatch(cfg, /^serial 1 /m, mm.id);
  }
});

test('追加：F9A-A 規則表的 LED 標為下限（≥），重量等標為上限（≤）', () => {
  const A = MODEL_BY_ID.f9aa;
  const by = Object.fromEntries(ruleChecks(A, designFor(A, A.defaults), fullWeight(A, A.defaults)).map((c) => [c.key, c]));
  assert.match(by.leds.limit, /^≥ 40 顆/);
  assert.match(by.weight.limit, /^≤ 1200 g/);
  assert.match(by.cage.limit, /標稱 40 cm.*42 cm/);
});
