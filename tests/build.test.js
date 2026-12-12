import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, MODEL_BY_ID, motorLayout } from '../js/data/models.js';
import { createBuild, install, remove, assemblyOrder, liveStats, readiness, designReport, defaultSelection, fullWeight } from '../js/build.js';

const fpv = MODEL_BY_ID.fpv5;
const sel = defaultSelection(fpv);
const buildAll = (m) => assemblyOrder(m).reduce((b, id) => install(m, b, id).build, createBuild(m));

test('共有 18 種機型，id 不重複', () => {
  assert.equal(MODELS.length, 18);
  assert.equal(new Set(MODELS.map((m) => m.id)).size, 18);
});

for (const m of MODELS) {
  test(`${m.name}：零件相依可完整組裝與拆解，預設設計無過載`, () => {
    const order = assemblyOrder(m);
    assert.equal(order.length, m.parts.length);
    for (const p of m.parts) for (const d of p.deps) assert.ok(m.parts.some((x) => x.id === d), `${p.id} 依賴不存在的 ${d}`);
    let b = buildAll(m);
    assert.equal(b.installed.length, m.parts.length);
    for (const id of [...order].reverse()) b = remove(m, b, id).build;
    assert.equal(b.installed.length, 0);
    const r = designReport(m, defaultSelection(m));
    // 預設設計不能有擋飛行的警告；提醒（advisory，例如懸停油門 60–75%）允許
    assert.deepEqual(r.warnings.filter((w) => !w.advisory).map((w) => w.key), [], r.warnings.map((w) => w.text).join('\n'));
    assert.equal(motorLayout(m).length, m.motorCount);
    for (const k of ['battery', 'motor', 'prop']) assert.ok(m.options[k].includes(m.defaults[k]));
  });
}

test('相依關係：沒有機架不能裝馬達；裝了槳不能拆馬達', () => {
  let b = createBuild(fpv);
  assert.ok(install(fpv, b, 'motors').error);
  b = buildAll(fpv);
  assert.match(remove(fpv, b, 'motors').error, /螺旋槳/);
});

test('拆解後上方統計立即更新（重量、推重比、飛行時間）', () => {
  let b = buildAll(fpv);
  const full = liveStats(fpv, b, sel);
  assert.equal(Math.round(full.weightG), Math.round(fullWeight(fpv, sel)));
  assert.ok(full.tw > 5 && full.flightMin > 0);
  b = remove(fpv, b, 'props').build;
  const noProps = liveStats(fpv, b, sel);
  assert.ok(noProps.weightG < full.weightG);
  assert.equal(noProps.tw, null);
  assert.equal(noProps.flightMin, null);
  b = remove(fpv, b, 'battery').build;
  assert.ok(liveStats(fpv, b, sel).weightG < noProps.weightG);
});

test('裝上相機等載重後，推重比以實際重量計算', () => {
  const m = MODEL_BY_ID.cine3;
  const s = defaultSelection(m);
  let b = buildAll(m);
  const withCam = liveStats(m, b, s).tw;
  b = remove(m, b, 'camera').build;
  assert.ok(liveStats(m, b, s).tw > withCam);
});

test('測試與飛行的前置條件', () => {
  let b = createBuild(fpv);
  assert.equal(readiness(fpv, b).smoke.ok, false);
  assert.equal(readiness(fpv, b).fly.ok, false);
  for (const id of assemblyOrder(fpv)) if (id !== 'props') b = install(fpv, b, id).build;
  assert.equal(readiness(fpv, b).smoke.ok, true);
  assert.match(readiness(fpv, b).motors.reason, /冒煙/);
  b = { ...b, checks: { ...b.checks, smoke: true } };
  assert.equal(readiness(fpv, b).motors.ok, true);
  assert.match(readiness(fpv, b).fly.reason, /螺旋槳|馬達方向/);
  b = install(fpv, b, 'props').build;
  assert.match(readiness(fpv, b).motors.reason, /拆下螺旋槳/);
  b = { ...b, checks: { ...b.checks, motors: true } };
  assert.match(readiness(fpv, b).fly.reason, /加速度計/);
  b = { ...b, checks: { ...b.checks, acc: true } };
  assert.equal(readiness(fpv, b).fly.ok, true);
});

test('加速度計校正：需先通過冒煙測試；拆下飛控後失效，拆電池不影響', () => {
  let b = buildAll(fpv);
  assert.match(readiness(fpv, b).acc.reason, /冒煙/);
  b = { ...b, checks: { smoke: true, motors: true, acc: true } };
  assert.equal(readiness(fpv, b).acc.ok, true);
  b = remove(fpv, b, 'props').build;
  b = remove(fpv, b, 'battery').build;
  assert.equal(b.checks.acc, true);
  for (const id of ['antenna', 'vtx', 'cam', 'rx', 'fc']) b = remove(fpv, b, id).build;
  assert.equal(b.checks.acc, false);
});

test('拆下電子零件後檢查結果失效', () => {
  let b = buildAll(fpv);
  b = { ...b, checks: { smoke: true, motors: true } };
  b = remove(fpv, b, 'props').build;
  assert.equal(b.checks.smoke, true);
  b = remove(fpv, b, 'battery').build;
  assert.deepEqual(b.checks, { smoke: false, motors: false });
});

test('VTOL 文案與數據一致：升力馬達垂直起降、後推馬達加機翼巡航', () => {
  const v = MODEL_BY_ID.vtol;
  assert.match(v.summary, /升力馬達/);
  assert.match(v.summary, /後推馬達/);
  assert.match(v.summary, /機翼/);
  assert.ok(v.parts.some((p) => p.id === 'pusher') && v.parts.some((p) => p.id === 'wings'));
  const r = designReport(v, defaultSelection(v));
  assert.ok(r.cruise.minutes > r.flightMin * 2, '巡航時間應明顯長於懸停時間');
});

test('F9A 足球機：預設設計符合 FAI 規則，超規格時出現警告', async () => {
  const { designReport, defaultSelection } = await import('../js/build.js');
  for (const id of ['f9aa', 'f9ab']) {
    const m = MODEL_BY_ID[id];
    const r = designReport(m, defaultSelection(m));
    assert.ok(r.rules.every((c) => c.ok), `${id} 預設應符合規則`);
    assert.ok(r.auw <= m.rules.maxWeightG);
  }
  const b = MODEL_BY_ID.f9ab;
  const over = designReport(b, { ...defaultSelection(b), battery: 'b4s650', prop: 'p3030' });
  assert.ok(over.rules.find((c) => c.key === 'cells').ok, '4S 在 F9A-B 上限內');
  const a = MODEL_BY_ID.f9aa;
  const fake = { ...a, rules: { ...a.rules, maxWeightG: 500 } };
  assert.ok(designReport(fake, defaultSelection(a)).warnings.some((w) => w.key === 'rule-weight'));
});
