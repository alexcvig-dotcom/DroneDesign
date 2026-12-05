import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, MODEL_BY_ID } from '../js/data/models.js';
import { designReport, defaultSelection } from '../js/build.js';
import { generateParams, runCommand, renderConfig, safeOutputLimit } from '../js/cli.js';

const fpv = MODEL_BY_ID.fpv5;

test('每個機型都能產生設定', () => {
  for (const m of MODELS) {
    const r = designReport(m, defaultSelection(m));
    const params = generateParams(m, r.design, r);
    assert.ok(params.length > 5, m.id);
    assert.ok(renderConfig(m, params).length > 50);
  }
});

test('Betaflight 參數與計算機同步（電池容量、混控）', () => {
  const sel = { ...defaultSelection(fpv), battery: 'b6s1800' };
  const r = designReport(fpv, sel);
  const params = generateParams(fpv, r.design, r);
  assert.equal(params.find((p) => p.key === 'bat_capacity').value, '1800');
  assert.equal(params.find((p) => p.key === 'mixer').value, 'QUADX');
});

test('電調會過載時自動限制輸出', () => {
  const r = designReport(fpv, { battery: 'b6s1800', motor: 'm2306', prop: 'p6035' });
  const lim = safeOutputLimit(r.design);
  assert.ok(lim < 100 && lim > 30, `limit ${lim}`);
  const params = generateParams(fpv, r.design, r);
  assert.equal(params.find((p) => p.key === 'motor_output_limit').value, String(lim));
});

test('CLI 指令：get / set / save', () => {
  const r = designReport(fpv, defaultSelection(fpv));
  let state = { params: generateParams(fpv, r.design, r), dirty: false };
  let res = runCommand(fpv, state, 'set bat_capacity = 1500');
  assert.equal(res.state.dirty, true);
  res = runCommand(fpv, res.state, 'get bat_capacity');
  assert.deepEqual(res.output, ['bat_capacity = 1500']);
  res = runCommand(fpv, res.state, 'save');
  assert.equal(res.state.dirty, false);
  assert.match(runCommand(fpv, res.state, 'set nope = 1').output[0], /ERROR/);
  assert.match(runCommand(fpv, res.state, 'mixer HEX6X').output.join(''), /警告/);
});

test('ArduPilot 參數指令', () => {
  const m = MODEL_BY_ID.agri;
  const r = designReport(m, defaultSelection(m));
  let state = { params: generateParams(m, r.design, r), dirty: false };
  assert.equal(state.params.find((p) => p.key === 'FRAME_CLASS').value, '2');
  const res = runCommand(m, state, 'param set BATT_CAPACITY 30000');
  assert.equal(res.state.params.find((p) => p.key === 'BATT_CAPACITY').value, '30000');
  const v = MODEL_BY_ID.vtol;
  const rv = designReport(v, defaultSelection(v));
  const pv = generateParams(v, rv.design, rv);
  assert.ok(pv.some((p) => p.key === 'Q_ENABLE') && pv.some((p) => p.key === 'Q_M_THST_HOVER'));
});
