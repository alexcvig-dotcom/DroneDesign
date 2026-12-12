// 教學正確性：方向圖示、裝槳順序、電調協定、主電源規格、計算自洽、相容性。
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, MODEL_BY_ID, motorLayout } from '../js/data/models.js';
import { droneSvg } from '../js/ui/drone-svg.js';
import { createBuild, defaultSelection, designReport, assembleAllButProps, nextInstallable, readiness, fullWeight, weightOf, propFit } from '../js/build.js';
import { generateParams, escProtocol, mainPowerSpec } from '../js/cli.js';
import { operatingPoint } from '../js/physics.js';
import { PROPS, BATTERIES } from '../js/data/catalog.js';
import { costBreakdown } from '../js/cost.js';

test('P0-1 馬達方向箭頭與文字讀同一份資料：CW 掃角旗標 1、CCW 為 0', () => {
  for (const model of MODELS) {
    const svg = droneSvg(model, { showDirs: true });
    const arcs = [...svg.matchAll(/data-dir="(CW|CCW)" d="M[^"]* A[\d.]+,[\d.]+ 0 1 (\d)/g)];
    const dirs = motorLayout(model).map((m) => m.dir);
    assert.deepEqual(arcs.map((a) => a[1]), dirs, model.id);
    arcs.forEach((a) => assert.equal(a[2], a[1] === 'CW' ? '1' : '0'));
  }
  const t = motorLayout(MODEL_BY_ID.trainer);
  assert.deepEqual(t.map((m) => `${m.num}${m.dir}`), ['1CCW', '2CCW', '3CW', '4CW']);
});

test('P0-2 全部組裝不裝螺旋槳，下一步組裝在馬達測試前跳過槳', () => {
  for (const model of MODELS) {
    const b = assembleAllButProps(model, createBuild(model));
    assert.ok(!b.installed.includes('props'), model.id);
    assert.equal(b.installed.length, model.parts.length - 1);
    assert.equal(nextInstallable(model, b), null);
    assert.ok(readiness(model, b).smoke.ok);
    assert.equal(nextInstallable(model, { ...b, checks: { smoke: true, motors: true, acc: true } }), 'props');
  }
});

test('P0-3 同一機型的接線圖協定與 CLI 參數一致（ArduPilot DShot600 = MOT_PWM_TYPE 6）', () => {
  for (const model of MODELS) {
    const r = designReport(model, defaultSelection(model));
    const proto = escProtocol(model, r.design);
    const params = generateParams(model, r.design, r);
    const ap = params.find((p) => /M(OT|_)_?PWM_TYPE$/.test(p.key) || p.key.endsWith('PWM_TYPE'));
    const bf = params.find((p) => p.key === 'motor_pwm_protocol');
    if (model.layout === 'plane' || model.layout === 'heli') {
      // 固定翼與直升機的電調接 PWM 輸出通道（SERVOn_FUNCTION），沒有 MOT_PWM_TYPE
      assert.equal(proto.name, 'PWM', model.id);
      assert.ok(params.some((p) => /^SERVO\d_FUNCTION$/.test(p.key) && ['70', '31'].includes(p.value)), model.id);
    } else if (model.firmware === 'ardupilot') assert.equal(ap.value, String(proto.ap), model.id);
    if (model.firmware === 'betaflight') assert.equal(bf.value, proto.bf, model.id);
  }
  const t = designReport(MODEL_BY_ID.trainer, defaultSelection(MODEL_BY_ID.trainer));
  assert.equal(generateParams(MODEL_BY_ID.trainer, t.design, t).find((p) => p.key === 'MOT_PWM_TYPE').value, '6');
});

test('P0-4 主電源接頭與線徑足以承受選用電流；450 教學機為 XT90＋12AWG', () => {
  const rating = { 'PH2.0／BT2.0': 8, XT30: 30, XT60: 60, XT90: 90, AS150: 150 };
  for (const model of MODELS) {
    const r = designReport(model, defaultSelection(model));
    const pw = mainPowerSpec(model, r);
    const m = pw.connector.match(/^AS150 ×(\d+)/);
    const cap = m ? 150 * Number(m[1]) : rating[pw.connector];
    assert.ok(pw.sizingA <= cap, `${model.id} ${pw.sizingA} A > ${pw.connector}`);
    if (!pw.burst) assert.equal(pw.sizingA, r.full.batteryA);
  }
  const pw = mainPowerSpec(MODEL_BY_ID.trainer, designReport(MODEL_BY_ID.trainer, defaultSelection(MODEL_BY_ID.trainer)));
  assert.equal(pw.connector, 'XT90');
  assert.equal(pw.awg, 12);
});

test('P0-5 懸停點推力≈起飛重量、每路電流×馬達數＋航電＝總電流、零件重量加總＝總重', () => {
  for (const model of MODELS) {
    const sel = defaultSelection(model);
    const r = designReport(model, sel);
    if (r.hoverFull) {
      const op = operatingPoint(r.design, r.hoverFull.throttle, 1);
      assert.ok(Math.abs(op.thrustG - r.auw) / r.auw < 0.01, model.id);
    }
    assert.ok(Math.abs(r.full.motorA * model.motorCount + model.avionicsA - r.full.batteryA) < 0.05, model.id);
    assert.equal(weightOf(model, sel, model.parts.map((p) => p.id)), fullWeight(model, sel));
    assert.equal(Math.round(costBreakdown(model, sel).rows.length), model.parts.length);
  }
  // 450 機架已含整合配電板，不再重複列配電板
  const pdb = MODEL_BY_ID.trainer.parts.find((p) => p.id === 'pdb');
  assert.ok(!/配電板/.test(pdb.name));
});

test('P0-6 5 吋機選 6 吋槳出現不相容警告；低 C 電池出現每芯電壓警告', () => {
  const fpv = MODEL_BY_ID.fpv5;
  assert.equal(propFit(fpv, PROPS.p6035).ok, false);
  assert.equal(propFit(fpv, PROPS.p5143).ok, true);
  const r6 = designReport(fpv, { ...defaultSelection(fpv), prop: 'p6035' });
  assert.ok(r6.warnings.some((w) => w.key === 'prop'));
  const lc = designReport(fpv, { ...defaultSelection(fpv), battery: 'b6s1300lc' });
  assert.ok(lc.warnings.some((w) => w.key === 'vcell'));
  assert.ok(lc.warnings.some((w) => w.key === 'battC'));
  for (const model of MODELS) {
    const r = designReport(model, defaultSelection(model));
    assert.ok(!r.warnings.some((w) => w.key === 'prop' || w.key === 'vcell'), `${model.id} 預設組合不該有相容性警告`);
  }
  assert.ok(BATTERIES.b6s1300lc);
});

test('P1-7 param set 範圍檢查：容量偏離警告、超出範圍拒絕、非數字拒絕', async () => {
  const { runCommand } = await import('../js/cli.js');
  const m = MODEL_BY_ID.trainer;
  const r = designReport(m, defaultSelection(m));
  const state = { params: generateParams(m, r.design, r), dirty: false };
  let res = runCommand(m, state, 'param set BATT_CAPACITY 9999');
  assert.match(res.output.join('\n'), /警告/);
  res = runCommand(m, state, 'param set MOT_THST_HOVER 5');
  assert.match(res.output.join('\n'), /超出合理範圍/);
  assert.equal(res.state.params.find((p) => p.key === 'MOT_THST_HOVER').value, state.params.find((p) => p.key === 'MOT_THST_HOVER').value);
  res = runCommand(m, state, 'param set BATT_CAPACITY abc');
  assert.match(res.output.join('\n'), /必須是數字/);
  res = runCommand(m, state, 'param set BATT_CAPACITY 3300');
  assert.doesNotMatch(res.output.join('\n'), /警告|錯誤/);
  const f = MODEL_BY_ID.fpv5;
  const rf = designReport(f, defaultSelection(f));
  res = runCommand(f, { params: generateParams(f, rf.design, rf), dirty: false }, 'set motor_output_limit = 150');
  assert.match(res.output.join('\n'), /ERROR/);
});
