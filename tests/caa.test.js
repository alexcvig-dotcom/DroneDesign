import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODELS, MODEL_BY_ID } from '../js/data/models.js';
import { CAA_CLASSES, caaClassOf, groupByCaa } from '../js/data/caa.js';

test('民航局分類：五類依序為無人飛機、無人直升機、無人多旋翼機、無人機足球、其他', () => {
  assert.deepEqual(CAA_CLASSES.map((c) => c.name), ['無人飛機', '無人直升機', '無人多旋翼機', '無人機足球', '其他']);
});

test('每台機型都歸入一類：多旋翼、足球、VTOL 為其他', () => {
  const groups = groupByCaa(MODELS);
  assert.equal(groups.reduce((n, g) => n + g.models.length, 0), MODELS.length);
  assert.equal(caaClassOf(MODEL_BY_ID.fpv5), 'multirotor');
  assert.equal(caaClassOf(MODEL_BY_ID.agri), 'multirotor');
  assert.equal(caaClassOf(MODEL_BY_ID.cinex8), 'multirotor');
  assert.equal(caaClassOf(MODEL_BY_ID.f9aa), 'soccer');
  assert.equal(caaClassOf(MODEL_BY_ID.f9ab), 'soccer');
  assert.equal(caaClassOf(MODEL_BY_ID.vtol), 'other');
});
