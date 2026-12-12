import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, MODEL_BY_ID } from '../js/data/models.js';
import { defaultSelection } from '../js/build.js';
import { costBreakdown, unitPrice, batteryPrice, motorPrice, formatNT } from '../js/cost.js';
import { BATTERIES, MOTORS } from '../js/data/catalog.js';
import { partInfo, ROLE } from '../js/data/part-info.js';
import { modelFromHash, hashFor } from '../js/routes.js';
import { tasksFor, progress, homework } from '../js/practice.js';

test('成本：每個機型都有正的總價，總價等於各列加總，分類小計加總等於總價', () => {
  for (const m of MODELS) {
    const c = costBreakdown(m, defaultSelection(m));
    assert.ok(c.total > 0, m.id);
    assert.equal(c.total, c.rows.reduce((a, r) => a + r.total, 0));
    assert.equal(c.total, Object.values(c.groups).reduce((a, g) => a + g.total, 0));
    for (const r of c.rows) assert.ok(Number.isFinite(r.total) && r.total >= 0, `${m.id}.${r.id}`);
  }
});

test('成本：大電池比小電池貴、重型機比穿越機貴、換電池會改變總價', () => {
  assert.ok(batteryPrice(BATTERIES.b6s1800) > batteryPrice(BATTERIES.b6s1100));
  assert.ok(motorPrice(MOTORS.m4114) > motorPrice(MOTORS.m2207));
  const fpv = MODEL_BY_ID.fpv5, agri = MODEL_BY_ID.agri;
  assert.ok(costBreakdown(agri, defaultSelection(agri)).total > costBreakdown(fpv, defaultSelection(fpv)).total * 5);
  const a = costBreakdown(fpv, { ...defaultSelection(fpv), battery: 'b6s1100' }).total;
  const b = costBreakdown(fpv, { ...defaultSelection(fpv), battery: 'b6s1800' }).total;
  assert.ok(b > a);
  assert.equal(formatNT(16480), 'NT$ 16,480');
});

test('成本：板載電調（AIO）不重複計價', () => {
  const w = MODEL_BY_ID.whoop;
  const aio = w.parts.find((p) => p.id === 'aio');
  assert.ok(unitPrice(w, aio, defaultSelection(w)) > 0);
  assert.ok(!w.parts.some((p) => p.id === 'esc'));
});

test('零件說明卡：用途、規格、重量、價格與相依關係', () => {
  const m = MODEL_BY_ID.fpv5;
  const sel = defaultSelection(m);
  const esc = partInfo(m, 'esc', sel, ['frame', 'esc']);
  assert.equal(esc.installed, true);
  assert.match(esc.role, /三相/);
  assert.match(esc.spec, /45/);
  assert.ok(esc.price > 0 && esc.weightG > 0);
  assert.deepEqual(esc.deps, [m.parts.find((p) => p.id === 'frame').name]);
  assert.ok(esc.neededBy.length > 0);
  const motors = partInfo(m, 'motors', sel);
  assert.equal(motors.qty, 4);
  assert.equal(motors.price, motors.unitPrice * 4);
  assert.match(motors.spec, /KV/);
  assert.equal(partInfo(m, 'nope', sel), null);
  for (const x of MODELS) for (const p of x.parts) assert.ok(ROLE[p.cat], `${x.id}.${p.id} 缺少用途說明`);
});

test('網址：#fpv5、#fpv5/sim、別名 #quad5，未知回傳 null', () => {
  const tabs = ['build', 'sim', 'tasks'];
  assert.deepEqual(modelFromHash('#fpv5', tabs), { model: 'fpv5', tab: null });
  assert.deepEqual(modelFromHash('#fpv5/sim', tabs), { model: 'fpv5', tab: 'sim' });
  assert.deepEqual(modelFromHash('#quad5', tabs), { model: 'fpv5', tab: null });
  assert.deepEqual(modelFromHash('#AGRIHEX/tasks', tabs), { model: 'agri', tab: 'tasks' });
  assert.deepEqual(modelFromHash('#lr7/unknown', tabs), { model: 'lr7', tab: null });
  assert.equal(modelFromHash('#nothing', tabs), null);
  assert.equal(modelFromHash('', tabs), null);
  assert.equal(hashFor('fpv5', 'build'), '#fpv5');
  assert.equal(hashFor('fpv5', 'sim'), '#fpv5/sim');
});

test('練習任務：每個機型都有任務與作業，任務 id 不重複，進度計算正確', () => {
  for (const m of MODELS) {
    const list = tasksFor(m);
    assert.ok(list.length >= 7, m.id);
    assert.equal(new Set(list.map((t) => t.id)).size, list.length, m.id);
    assert.ok(homework(m).length > 20);
  }
  assert.ok(tasksFor(MODEL_BY_ID.vtol).some((t) => t.id === 'fw'));
  assert.ok(tasksFor(MODEL_BY_ID.race5).some((t) => t.id === 'lap20'));
  const m = MODEL_BY_ID.fpv5;
  assert.deepEqual(progress(m, {}), { done: 0, total: tasksFor(m).length, complete: false });
  const all = Object.fromEntries(tasksFor(m).map((t) => [t.id, true]));
  assert.equal(progress(m, all).complete, true);
});
