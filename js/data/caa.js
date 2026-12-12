// 依交通部民用航空局「遙控無人機管理規則」第 3 條的構造分類整理機型：
// 無人飛機、無人直升機、無人多旋翼機、其他經民航局公告者；無人機足球依教學需求另列一類。

export const CAA_CLASSES = [
  { id: 'airplane', name: '無人飛機', short: '固定翼', desc: '固定翼：前進時由機翼產生升力，續航長，需要跑道或彈射起飛。' },
  { id: 'heli', name: '無人直升機', short: '主旋翼＋尾旋翼', desc: '單一主旋翼加尾旋翼（或同軸雙旋翼），靠變距控制姿態。' },
  { id: 'multirotor', name: '無人多旋翼機', short: '多個旋翼', desc: '三個以上固定螺距旋翼，靠各馬達轉速差控制姿態，可垂直起降與懸停。' },
  { id: 'soccer', name: '無人機足球', short: '球形保護籠', desc: 'FAI F9A 比賽用的球形保護籠機體。構造上仍是多旋翼，依比賽規則另列。' },
  { id: 'other', name: '其他', short: '複合翼等', desc: '不屬於上述構造的機種，例如結合多旋翼與固定翼的垂直起降複合翼（VTOL）。' },
];

export const CAA_BY_ID = Object.fromEntries(CAA_CLASSES.map((c) => [c.id, c]));

/** 機型的民航局構造分類（可在機型資料以 caa 欄位指定）。 */
export function caaClassOf(model) {
  if (model.caa) return model.caa;
  if (model.rules) return 'soccer';
  if (model.layout === 'quadplane') return 'other';
  if (model.layout === 'heli') return 'heli';
  if (model.layout === 'plane') return 'airplane';
  return 'multirotor';
}

/** 依分類分組（保留機型原本的順序）；空的分類也回傳，畫面可顯示「尚無機型」。 */
export function groupByCaa(models) {
  return CAA_CLASSES.map((c) => ({ ...c, models: models.filter((m) => caaClassOf(m) === c.id) }));
}
