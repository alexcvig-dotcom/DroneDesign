// 組裝狀態與衍生數據（純函式）。所有統計都從目前「已安裝」的零件即時計算，
// 因此拆解後重量、推重比、飛行時間會立刻更新。

import { MOTORS, PROPS, BATTERIES } from './data/catalog.js';
import { analyze, operatingPoint, hoverPoint, cruiseEstimate } from './physics.js';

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
  return { ...r, motorCount: model.motorCount, esc: model.esc, avionicsA: model.avionicsA, minTw: model.minTw, thrustEff: model.thrustEff ?? 1 };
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
export function readiness(model, build) {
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
  return { smoke, motors, acc, fly };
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
      flightMin = hover ? ((design.battery.mAh / 1000) * 0.8 / hover.batteryA) * 60 : null;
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
 */
export function ruleChecks(model, design, auw) {
  const r = model.rules;
  return [
    { key: 'weight', label: '起飛重量（含球籠與電池）', value: `${Math.round(auw)} g`, limit: `${r.maxWeightG} g`, ok: auw <= r.maxWeightG },
    { key: 'cells', label: '電池串數', value: `${design.battery.cells}S`, limit: `${r.maxCells}S（每芯 ≤ 4.25 V）`, ok: design.battery.cells <= r.maxCells },
    { key: 'prop', label: '螺旋槳直徑', value: `${design.prop.d} 吋`, limit: `${r.maxPropIn} 吋，禁止金屬槳`, ok: design.prop.d <= r.maxPropIn + 1e-9 },
    { key: 'cage', label: '球籠直徑', value: `${r.cageMm / 10} cm`, limit: `${(r.cageMm + r.cageTolMm) / 10} cm（塑膠或複合材料）`, ok: true },
    { key: 'leds', label: '外圈 LED', value: `${r.minLeds} 顆`, limit: `至少 ${r.minLeds} 顆，另有後方 ≥ ${r.rearLeds} 顆`, ok: true },
  ];
}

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
  if (model.rules) {
    report.rules = ruleChecks(model, design, auw);
    for (const c of report.rules.filter((x) => !x.ok)) report.warnings.unshift({ key: `rule-${c.key}`, text: `⚠ 違反 ${model.rules.cls} 規則：${c.label} ${c.value}，上限 ${c.limit}。` });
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
