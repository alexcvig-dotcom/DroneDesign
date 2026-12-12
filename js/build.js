// 組裝狀態與衍生數據（純函式）。所有統計都從目前「已安裝」的零件即時計算，
// 因此拆解後重量、推重比、飛行時間會立刻更新。

import { MOTORS, PROPS, BATTERIES } from './data/catalog.js';
import { analyze, operatingPoint, hoverPoint, cruiseEstimate, practicalFactor } from './physics.js';

export function defaultSelection(model) {
  return { ...model.defaults };
}

export function createBuild(model) {
  return { modelId: model.id, installed: [], checks: { smoke: false, motors: false, acc: false }, motorFixes: {} };
}

/**
 * 依選擇取得零件規格。設計計算機的自訂參數會覆寫型錄值：
 * sel.kv（馬達 KV）、sel.c（電池放電倍率）；sel.payload（酬載克數）在 fullWeight 加上。
 */
export function resolveSelection(sel) {
  let motor = MOTORS[sel.motor], battery = BATTERIES[sel.battery];
  if (sel.kv > 0 && sel.kv !== motor.kv) motor = { ...motor, kv: sel.kv, name: `${motor.name.replace(/\s*\d+KV/, '')} ${sel.kv}KV（自訂）`, custom: true };
  if (sel.c > 0 && sel.c !== battery.C) battery = { ...battery, C: sel.c, name: `${battery.name.replace(/\s*\d+C.*$/, '')} ${sel.c}C（自訂）`, custom: true };
  return { motor, prop: PROPS[sel.prop], battery };
}

/** 自訂參數的合理範圍（教學用）。 */
export const CUSTOM_LIMITS = { payload: [0, 50000], kv: [50, 40000], c: [1, 200] };

/** 把輸入整理成合法的自訂參數；空白或 0 代表用型錄預設。 */
export function cleanCustom(key, raw) {
  const v = Number(raw);
  if (raw === '' || raw == null || !Number.isFinite(v) || v <= 0) return key === 'payload' ? 0 : null;
  const [lo, hi] = CUSTOM_LIMITS[key];
  return Math.round(Math.min(hi, Math.max(lo, v)));
}

export function partQty(model, part) {
  return part.qty === 'motors' ? model.motorCount : 1;
}

/** 單一零件（含數量）的重量，單位克。 */
export function partWeight(model, part, sel) {
  const r = resolveSelection(sel);
  const qty = partQty(model, part);
  switch (part.w) {
    case 'motor': return r.motor.w * qty;
    case 'prop': return r.prop.w * qty;
    case 'battery': return r.battery.w;
    case 'esc': return part.unitW != null ? part.unitW * qty : model.esc.w;
    default: return part.w * qty;
  }
}

export function weightOf(model, sel, partIds) {
  const ids = new Set(partIds);
  return model.parts.filter((p) => ids.has(p.id)).reduce((s, p) => s + partWeight(model, p, sel), 0);
}

export function fullWeight(model, sel) {
  return weightOf(model, sel, model.parts.map((p) => p.id)) + (sel.payload > 0 ? sel.payload : 0);
}

export function designFor(model, sel) {
  const r = resolveSelection(sel);
  return { ...r, motorCount: model.motorCount, esc: model.esc, avionicsA: model.avionicsA, minTw: model.minTw, maxTw: model.soccerStrict ? null : model.maxTw, thrustEff: model.thrustEff ?? 1 };
}

const partById = (model, id) => model.parts.find((p) => p.id === id);

export function canInstall(model, build, partId) {
  const p = partById(model, partId);
  if (!p) return { ok: false, reason: '找不到零件' };
  if (build.installed.includes(partId)) return { ok: false, reason: '已安裝' };
  const missing = p.deps.filter((d) => !build.installed.includes(d));
  if (missing.length) {
    return { ok: false, reason: `需要先安裝：${missing.map((d) => partById(model, d).name).join('、')}` };
  }
  return { ok: true };
}

export function canRemove(model, build, partId) {
  if (!build.installed.includes(partId)) return { ok: false, reason: '尚未安裝' };
  const blockers = model.parts.filter((p) => build.installed.includes(p.id) && p.deps.includes(partId));
  if (blockers.length) return { ok: false, reason: `需要先拆下：${blockers.map((b) => b.name).join('、')}` };
  return { ok: true };
}

export function install(model, build, partId) {
  const c = canInstall(model, build, partId);
  if (!c.ok) return { build, error: c.reason };
  return { build: { ...build, installed: [...build.installed, partId] } };
}

export function remove(model, build, partId) {
  const c = canRemove(model, build, partId);
  if (!c.ok) return { build, error: c.reason };
  const p = partById(model, partId);
  const checks = { ...build.checks };
  // 拆下電子零件或馬達後，先前的檢查結果不再有效
  if (p.electrical || p.cat === 'motor' || p.cat === 'esc' || p.cat === 'fc') {
    checks.smoke = false; checks.motors = false;
  }
  // 換飛控後要重新校正加速度計
  if (p.cat === 'fc' && 'acc' in checks) checks.acc = false;
  // 固定翼：拆下電池或舵機後，重心與舵面要重新檢查
  if (model.wing && (p.cat === 'battery' || p.id === 'servos')) checks.cg = false;
  return { build: { ...build, installed: build.installed.filter((id) => id !== partId), checks } };
}

/** 依相依關係排出的組裝順序（拓撲排序，穩定保留宣告順序）。 */
export function assemblyOrder(model) {
  const done = [];
  const left = [...model.parts];
  while (left.length) {
    const i = left.findIndex((p) => p.deps.every((d) => done.includes(d)));
    if (i < 0) throw new Error(`零件相依關係有循環：${model.id}`);
    done.push(left.splice(i, 1)[0].id);
  }
  return done;
}

/**
 * 下一個可安裝的零件。螺旋槳要等馬達方向測試通過才裝（安全規則），
 * 所以測試前會跳過螺旋槳；回傳 null 代表沒有可以裝的。
 */
export function nextInstallable(model, build) {
  const propsLater = !build.checks.motors;
  return assemblyOrder(model).find((id) => !(propsLater && isPropPart(model, id)) && canInstall(model, build, id).ok) ?? null;
}

export function isPropPart(model, id) {
  return model.parts.find((p) => p.id === id)?.cat === 'prop';
}

/** 一次組裝螺旋槳以外的所有零件（螺旋槳等通電檢查通過後再裝）。 */
export function assembleAllButProps(model, build) {
  let b = build;
  for (const id of assemblyOrder(model)) if (!isPropPart(model, id) && !b.installed.includes(id)) b = install(model, b, id).build;
  return b;
}

/** 除螺旋槳外是否都裝好了（通電檢查的前提）。 */
export function isReadyForChecks(model, build) {
  return model.parts.every((p) => p.cat === 'prop' || build.installed.includes(p.id));
}

export function nextRemovable(model, build) {
  return [...assemblyOrder(model)].reverse().find((id) => canRemove(model, build, id).ok) ?? null;
}

export function isComplete(model, build) {
  return model.parts.every((p) => build.installed.includes(p.id));
}

const has = (build, id) => build.installed.includes(id);
const escPartId = (model) => (model.parts.find((p) => p.cat === 'esc' && p.id === 'esc') ?? model.parts.find((p) => p.isEsc))?.id;

/** 測試與飛行的前置條件。 */
export function readiness(model, build, report = null) {
  const nonProp = model.parts.filter((p) => p.cat !== 'prop');
  const missingNonProp = nonProp.filter((p) => !has(build, p.id)).map((p) => p.name);
  const propsOn = has(build, 'props');
  const smoke = missingNonProp.length
    ? { ok: false, reason: `冒煙測試前需裝好所有電子零件與電池，尚缺：${missingNonProp.join('、')}` }
    : { ok: true };
  let motors;
  if (missingNonProp.length) motors = { ok: false, reason: `馬達測試前需裝好除螺旋槳以外的所有零件，尚缺：${missingNonProp.join('、')}` };
  else if (propsOn) motors = { ok: false, reason: '安全規則：馬達測試必須先拆下螺旋槳。' };
  else if (!build.checks.smoke) motors = { ok: false, reason: '請先通過冒煙測試。' };
  else motors = { ok: true };
  let acc;
  if (missingNonProp.length) acc = { ok: false, reason: `校正前需裝好飛控與電池等零件，尚缺：${missingNonProp.join('、')}` };
  else if (!build.checks.smoke) acc = { ok: false, reason: '請先通過冒煙測試再通電校正。' };
  else acc = { ok: true };
  const missingAll = model.parts.filter((p) => !has(build, p.id)).map((p) => p.name);
  let fly;
  if (missingAll.length) fly = { ok: false, reason: `所有零件都安裝完成才能飛行，尚缺：${missingAll.join('、')}` };
  else if (!build.checks.smoke) fly = { ok: false, reason: '尚未通過冒煙測試。' };
  else if (!build.checks.motors) fly = { ok: false, reason: '尚未通過馬達方向測試。' };
  else if (!build.checks.acc) fly = { ok: false, reason: '尚未校正加速度計（自穩與定高需要知道「水平」在哪裡）。' };
  else fly = { ok: true };
  if (fly.ok && model.wing && !build.checks.cg) fly = { ok: false, reason: '尚未做重心與舵面檢查（固定翼重心不對會一起飛就失控）。' };
  const res = { smoke, motors, acc, fly };
  if (report) {
    // 所有機型：組裝完成、規則／相容合格、電系安全三個狀態都通過才可以飛
    const g = flightGates(model, build, report, fly);
    res.gates = g;
    if (fly.ok && !g.rules.ok) res.fly = { ok: false, reason: g.rules.reason };
    else if (fly.ok && !g.power.ok) res.fly = { ok: false, reason: g.power.reason };
  }
  return res;
}

/**
 * 三狀態：組裝完成（含檢查）、規則／零件相容合格、電系安全。
 * 足球機型看 FAI 規則；其他機型看零件相容（槳徑與機架）。提醒（advisory）不擋飛行。
 */
export function flightGates(model, build, report, fly = readiness(model, build).fly) {
  const ruleFails = (report.rules ?? []).filter((c) => !c.ok);
  const powerFails = report.warnings.filter((w) => POWER_KEYS.includes(w.key));
  const propBad = report.checks?.prop && !report.checks.prop.ok;
  const rulesLabel = model.rules ? '規則合格' : '零件相容';
  const ruleText = model.rules
    ? `規則不合格，不能上場：${ruleFails.map((c) => `${c.label} ${c.value}（規則 ${c.limit}）`).join('；')}`
    : `零件不相容，不能起飛：${report.warnings.find((w) => w.key === 'prop')?.text.replace(/^⚠\s*(不相容：)?/, '') ?? ''}`;
  return {
    rulesLabel,
    assembled: fly.ok ? { ok: true, reason: '' } : { ok: false, reason: fly.reason },
    rules: ruleFails.length || (!model.rules && propBad) ? { ok: false, reason: ruleText, fails: ruleFails } : { ok: true, reason: '' },
    power: powerFails.length ? { ok: false, reason: `電系不安全，不能起飛：${powerFails.map((w) => w.text.replace(/^⚠\s*/, '')).join(' ')}`, fails: powerFails } : { ok: true, reason: '' },
  };
}

/**
 * 上方統計列：全部從已安裝零件計算。
 * 推力需要馬達、螺旋槳、電調與電池都已安裝；飛行時間另外需要能懸停。
 */
export function liveStats(model, build, sel) {
  // 自訂酬載在全部裝好後才掛上
  const weightG = weightOf(model, sel, build.installed) + (isComplete(model, build) && sel.payload > 0 ? sel.payload : 0);
  const auwG = fullWeight(model, sel);
  const escId = escPartId(model);
  const powered = has(build, 'motors') && has(build, 'props') && has(build, 'battery') && (!escId || has(build, escId));
  const design = designFor(model, sel);
  let thrustG = null, tw = null, flightMin = null, hover = null;
  if (powered && weightG > 0) {
    thrustG = operatingPoint(design, 1, 1).thrustG;
    tw = thrustG / weightG;
    if (model.wing) flightMin = planeCruise(model, design, weightG).minutes; // 固定翼不懸停，看巡航
    else {
      hover = hoverPoint(design, weightG, 0.6);
      // 統計列顯示實務估計（理想懸停時間 ÷ 實務係數，見 physics.practicalFactor）
      flightMin = hover ? ((design.battery.mAh / 1000) * 0.8 / ((hover.batteryA - (design.avionicsA ?? 0.5)) * practicalFactor(design) + (design.avionicsA ?? 0.5))) * 60 : null;
    }
  }
  return { weightG, auwG, thrustG, tw, flightMin, hover, powered, complete: isComplete(model, build), installedCount: build.installed.length, totalParts: model.parts.length };
}

/**
 * 槳徑與機架相容性。四軸 X 相鄰馬達距離 = 軸距 ÷ √2，槳徑需小於此距離並留約 5% 間隙；
 * 其他構型（六軸、X8、VTOL）以 model.maxPropIn 指定，未指定則不檢查。
 */
export function propFit(model, prop) {
  const spacingMm = model.layout === 'quadx' ? model.wheelbase / Math.SQRT2 : null;
  const maxIn = model.maxPropIn ?? (spacingMm ? (spacingMm * 0.95) / 25.4 : Infinity);
  return { ok: prop.d <= maxIn + 1e-9, maxIn, spacingMm: spacingMm ?? 0, value: prop.d };
}

/**
 * FAI F9A 無人機足球技術規則（CIAM F9 2026 版 B.1）：重量、電池串數、槳徑、球籠直徑、LED 數量。
 * 回傳每一項 { key, label, value, limit, ok }。
 * 規則資料有 cageWallMm（目前只有 F9A-B）時改用 strictRuleChecks：每列附「規則」欄、槳尖包絡、後方 LED 與場地列。
 */
export function ruleChecks(model, design, auw) {
  const r = model.rules;
  if (model.soccerStrict) return strictRuleChecks(model, design, auw);
  const env = r.cageWallMm != null ? propEnvelope(model, design.prop) : null;
  return [
    { key: 'weight', label: '起飛重量（含球籠與電池）', value: `${Math.round(auw)} g`, limit: `≤ ${r.maxWeightG} g`, ok: auw <= r.maxWeightG },
    { key: 'cells', label: '電池串數', value: `${design.battery.cells}S`, limit: `≤ ${r.maxCells}S（每芯 ≤ 4.25 V）`, ok: design.battery.cells <= r.maxCells },
    { key: 'prop', label: '螺旋槳直徑', value: `${design.prop.d} 吋`, limit: `≤ ${r.maxPropIn} 吋，禁止金屬槳`, ok: design.prop.d <= r.maxPropIn + 1e-9 },
    ...(env ? [{ key: 'envelope', label: '槳尖包絡 < 球籠內徑', value: `${env.envelopeMm.toFixed(1)} mm（軸距 ${model.wheelbase} + 槳 ${(design.prop.d * 25.4).toFixed(1)}）`, limit: `< ${env.innerMm} mm（外徑 ${r.cageMm} − 2 × 籠壁 ${r.cageWallMm}）`, ok: env.ok }] : []),
    { key: 'cage', label: '球籠直徑', value: `${r.cageMm / 10} cm`, limit: `標稱 ${r.cageMm / 10} cm，公差 +${r.cageTolMm / 10} cm：要能放進 ${(r.cageMm + r.cageTolMm) / 10} cm 的圓（塑膠或複合材料）`, ok: true },
    { key: 'leds', label: '外圈 LED', value: `${r.minLeds} 顆`, limit: `≥ ${r.minLeds} 顆（下限），另有後方 ≥ ${r.rearLeds} 顆`, ok: true },
  ];
}

/**
 * 槳尖包絡：四軸 X 對角馬達距離（軸距）加上一支槳的直徑，就是槳尖掃過的最大圓。
 * 必須小於球籠內徑（外徑 − 2 × 籠壁厚），槳才不會打到球籠。
 */
export function propEnvelope(model, prop) {
  const r = model.rules;
  const envelopeMm = model.wheelbase + prop.d * 25.4;
  const innerMm = r.cageMm - 2 * r.cageWallMm;
  const tipGapMm = model.wheelbase / Math.SQRT2 - prop.d * 25.4; // 相鄰槳尖間隙
  return { envelopeMm, innerMm, marginMm: (innerMm - envelopeMm) / 2, tipGapMm, ok: envelopeMm < innerMm && tipGapMm > 0 };
}

/** LED 燈條 5 V 電流（WS2812 每顆全亮白光約 60 mA；單色隊伍色約三分之一）。 */
export function ledCurrent(model) {
  const r = model.rules;
  const n = r.minLeds + r.rearLeds;
  const ma = r.ledMa ?? 60;
  return { count: n, fullA: (n * ma) / 1000, teamA: (n * ma) / 3000 };
}

function strictRuleChecks(model, design, auw) {
  const r = model.rules;
  const env = propEnvelope(model, design.prop);
  const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);
  return [
    { key: 'weight', label: '起飛重量（含球籠與電池）', value: `${fmt(auw)} g`, limit: `≤ ${r.maxWeightG} g`, ok: auw <= r.maxWeightG },
    { key: 'cells', label: '電池串數', value: `${design.battery.cells}S`, limit: `≤ ${r.maxCells}S（每芯 ≤ 4.25 V，${r.maxCells}S ≤ ${(r.maxCells * 4.25).toFixed(0)} V）`, ok: design.battery.cells <= r.maxCells },
    { key: 'prop', label: '螺旋槳直徑', value: `${design.prop.d} 吋（${(design.prop.d * 25.4).toFixed(1)} mm）`, limit: `≤ ${r.maxPropIn} 吋，禁止金屬槳`, ok: design.prop.d <= r.maxPropIn + 1e-9 },
    { key: 'envelope', label: '槳尖包絡 < 球籠內徑', value: `${fmt(env.envelopeMm)} mm（軸距 ${model.wheelbase} + 槳 ${(design.prop.d * 25.4).toFixed(1)}）`, limit: `< ${env.innerMm} mm（外徑 ${r.cageMm} − 2 × 籠壁 ${r.cageWallMm}）；相鄰槳尖間隙 ${fmt(env.tipGapMm)} mm`, ok: env.ok },
    { key: 'cage', label: '球籠直徑', value: `${r.cageMm / 10} cm`, limit: `標稱 ${r.cageMm / 10} cm，公差 +${r.cageTolMm / 10} cm：要能放進 ${(r.cageMm + r.cageTolMm) / 10} cm 的圓（塑膠或複合材料）`, ok: r.cageMm <= r.cageMm + r.cageTolMm },
    { key: 'open', label: '球籠單一開口面積', value: `≤ ${r.maxOpenCm2} cm²（設計值）`, limit: `≤ ${r.maxOpenCm2} cm²`, ok: true },
    { key: 'leds', label: '外圈 LED（主燈條）', value: `${r.minLeds} 顆`, limit: `≥ ${r.minLeds} 顆`, ok: true },
    { key: 'rearled', label: '後方 LED', value: `${r.rearLeds} 顆`, limit: `≥ ${r.rearLeds} 顆`, ok: true },
    { key: 'arena', label: '球場（建議尺寸）', value: `${r.arenaL} × ${r.arenaW} m`, limit: `${r.arenaL} × ${r.arenaW} m`, ok: true, info: true },
    { key: 'ceiling', label: '籠高', value: `${r.cageHeightM} m`, limit: `${r.cageHeightM} m`, ok: true, info: true },
    { key: 'ring', label: '球門圈', value: `外徑 ${r.ringOuterCm} cm／內徑 ${r.ringInnerCm} cm`, limit: `外徑 ${r.ringOuterCm} cm、內徑 ${r.ringInnerCm} cm，距底線 1 m、固定在天花板`, ok: true, info: true },
  ];
}

/** 電系安全相關的警告（過載、電壓、推不動），F9A-B 用來判斷能不能飛。 */
export const POWER_KEYS = ['esc', 'battC', 'motor', 'vcell', 'hover', 'volt', 'pdb'];

/**
 * 電壓額定：電池串數必須落在電調、馬達與飛控（含電源模組）的適用範圍內。
 * 只查電流會漏掉「12S 電池接 6S 電調」這種一通電就燒毀的錯誤。
 */
export function voltageChecks(model, design) {
  const n = design.battery.cells;
  const items = [
    { key: 'esc', label: `電調（${model.esc.name}）`, cells: model.esc.cells },
    { key: 'motor', label: `馬達（${design.motor.name}）`, cells: design.motor.cells },
    { key: 'fc', label: model.firmware === 'ardupilot' ? '飛控／電源模組' : '飛控供電', cells: model.fcCells ?? model.esc.cells },
  ].filter((x) => x.cells);
  return items.map((x) => ({ ...x, ok: n >= x.cells[0] && n <= x.cells[1], range: x.cells[0] === x.cells[1] ? `${x.cells[0]}S` : `${x.cells[0]}–${x.cells[1]}S` }));
}

/** 讓電池電流不超過持續放電能力的最大輸出比例（%）。 */
export function battOutputLimit(design, battMaxA) {
  let lo = 0.05, hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (operatingPoint(design, mid, 1).batteryA <= battMaxA) lo = mid; else hi = mid;
  }
  return Math.floor(lo * 100);
}

/** 比賽強度估計：激烈對抗的平均電流約為懸停的 2.5 倍。 */
export const MATCH_FACTOR = 2.5;
export const SET_MIN = 3;

/** 固定翼巡航（小型泡棉機的螺旋槳＋馬達效率約 40%）。 */
export function planeCruise(model, design, massG) {
  return cruiseEstimate(design, massG, { speed: model.wing.cruiseSpeed, liftToDrag: model.wing.liftToDrag, efficiency: 0.4 });
}

/** 固定翼的機翼數據：翼負載（g/dm²）與依重量換算的失速速度。 */
export function wingStats(model, massG) {
  const w = model.wing;
  const loading = massG / (w.wingAreaM2 * 100);
  // 失速速度與 √(重量) 成正比；model.wing.stallSpeed 是預設配置的值
  const ref = fullWeight(model, model.defaults);
  return { loading, stallSpeed: w.stallSpeed * Math.sqrt(massG / ref), aspect: (w.span * w.span) / w.wingAreaM2 };
}

/** 設計計算機：以完整起飛重量分析。 */
export function designReport(model, sel) {
  const design = designFor(model, sel);
  const auw = fullWeight(model, sel);
  const report = analyze(design, auw);
  // 推力表以滿電計算，另給一個滿電懸停點，讓表格與懸停油門可以互相對照
  report.hoverFull = hoverPoint(design, auw, 1);
  const fit = propFit(model, design.prop);
  report.checks.prop = fit;
  if (!fit.ok) report.warnings.unshift({ key: 'prop', text: `⚠ 不相容：${design.prop.name} 直徑 ${(design.prop.d * 25.4).toFixed(0)} mm 超過此機架可用上限約 ${(fit.maxIn * 25.4).toFixed(0)} mm（${fit.maxIn.toFixed(1)} 吋）。軸距 ${model.wheelbase} mm 的相鄰馬達只相距 ${fit.spacingMm.toFixed(0)} mm，槳會互相打到或打到機架。` });
  const volts = voltageChecks(model, design);
  report.volts = volts;
  const vBad = volts.filter((v) => !v.ok);
  if (vBad.length) report.warnings.unshift({ key: 'volt', text: `⚠ 電壓不相容：${design.battery.cells}S 電池（滿電 ${(design.battery.cells * 4.2).toFixed(1)} V）超出 ${vBad.map((v) => `${v.label} 適用 ${v.range}`).join('、')}。一通電就可能燒毀，請換相符的電池或零件。` });
  if (!report.checks.battC.ok) {
    const lim = battOutputLimit(design, report.battMaxA);
    report.warnings = report.warnings.map((w) => (w.key === 'battC' ? { ...w, text: `${w.text}${design.battery.chem === 'Li-ion' ? '鋰離子電池適合長時間小電流巡航，' : ''}若要用這顆電池，需把最大輸出限制在約 ${lim}%（Betaflight motor_output_limit／ArduPilot MOT_SPIN_MAX），並重新確認推重比。` } : w));
  }
  if (model.pdbRating) {
    // 配電板：持續額定對懸停（長時間）電流，峰值額定對滿油門（數秒）電流
    const p = model.pdbRating;
    const contA = report.hover?.batteryA ?? report.full.batteryA;
    report.pdb = { ...p, contUse: contA, peakUse: report.full.batteryA, ok: contA <= p.contA && report.full.batteryA <= p.peakA };
    if (!report.pdb.ok) report.warnings.push({ key: 'pdb', text: `⚠ 配電超載：${p.name}持續 ${p.contA} A／峰值 ${p.peakA} A，但懸停 ${contA.toFixed(0)} A、滿油門 ${report.full.batteryA.toFixed(0)} A。請換更高額定的配電板或降低動力。` });
  }
  if (model.rules) {
    report.rules = ruleChecks(model, design, auw);
    for (const c of report.rules.filter((x) => !x.ok)) report.warnings.unshift({ key: `rule-${c.key}`, text: `⚠ 違反 ${model.rules.cls} 規則：${c.label} ${c.value}，規則 ${c.limit}。` });
  }
  if (model.rules?.cageWallMm != null) report.envelope = propEnvelope(model, design.prop);
  if (model.soccerStrict) {
    // 包絡超過內徑時，上面的規則檢查（envelope 列）已經加了 rule-envelope 警告
    // 推重比太高在 6 × 3 m 室內場地反而難控制（建議用 motor_output_limit 壓低）
    if (report.tw > 7) report.warnings.push({ key: 'twHigh', advisory: true, text: `推重比 ${report.tw.toFixed(2)}:1 偏高：6 × 3 m 球場裡油門很敏感，容易撞網。建議 CLI 設 motor_output_limit 約 ${Math.round((7 / report.tw) * 100)}%，或改用較低 KV／較小電池。` });
    if (report.hover) {
      const matchA = report.hover.batteryA * MATCH_FACTOR;
      const matchMin = ((design.battery.mAh / 1000) * 0.8 / matchA) * 60;
      report.match = { amps: matchA, minutes: matchMin, sets: matchMin / SET_MIN, enough: matchMin >= SET_MIN };
      if (!report.match.enough) report.warnings.push({ key: 'match', advisory: true, text: `比賽強度下約只能飛 ${matchMin.toFixed(1)} 分鐘，撐不完一局 ${SET_MIN} 分鐘，請換較大容量的電池。` });
    }
  }
  if (model.vtol) report.cruise = cruiseEstimate(design, auw, { speed: model.vtol.cruiseSpeed, liftToDrag: model.vtol.liftToDrag });
  if (model.wing) {
    // 固定翼靠機翼升力，不需要推力大於重量；不談懸停，改看巡航與滑跑起飛
    report.warnings = report.warnings.filter((x) => x.key !== 'hover');
    report.hover = null; report.hoverFull = null;
    report.cruise = planeCruise(model, design, auw);
    report.flightMin = report.cruise.minutes;
    report.wing = wingStats(model, auw);
    if (report.tw < model.minTw) report.warnings = report.warnings.map((x) => (x.key === 'tw' ? { ...x, text: `靜推力只有重量的 ${(report.tw * 100).toFixed(0)}%（建議至少 ${model.minTw * 100}%），滑跑會很長、爬升無力。` } : x));
  }
  return { design, auw, ...report };
}

/** 馬達實際轉向（教學情境：部分馬達線焊反）。 */
export function wiredReversed(model) {
  const n = model.motorCount;
  // 依機型 id 產生固定的「焊反」馬達，讓每台的測驗都一致
  const seed = [...model.id].reduce((s, ch) => s + ch.charCodeAt(0), 0);
  const a = seed % n;
  const b = (seed * 7 + 3) % n;
  return a === b ? [a] : [a, b];
}
