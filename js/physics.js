// 動力系統物理模型（純函式，可在 Node 測試）。
// 螺旋槳：T = Ct·ρ·n²·D⁴、P = Cp·ρ·n³·D⁵（n 為每秒轉數）。
// 無刷馬達：V = n·60/KV + I·Rm，I = Q/Kt + I0，Kt = 60/(2π·KV)。

import { CHEMISTRY } from './data/catalog.js';

export const RHO = 1.225; // kg/m³ 海平面空氣密度
export const G = 9.80665;
/** 負載下每芯最低安全電壓（V）。 */
export const MIN_CELL_V = 3.0;
const IN = 0.0254;
const BLADE_FACTOR = { 2: 1, 3: 1.3, 4: 1.5, 5: 1.62 };

export function propCoeffs(prop) {
  const pd = prop.p / prop.d;
  const bf = BLADE_FACTOR[prop.blades] ?? 1;
  return { ct: (0.06 + 0.11 * pd) * bf, cp: (0.015 + 0.065 * pd) * bf };
}

/** 求解馬達在施加電壓 v 下的穩態轉速、推力、電流。 */
export function solveMotor(motor, prop, v) {
  if (v <= 0) return { rps: 0, thrustN: 0, currentA: 0, rpm: 0 };
  const D = prop.d * IN;
  const { ct, cp } = propCoeffs(prop);
  const cq = cp / (2 * Math.PI);
  const kt = 60 / (2 * Math.PI * motor.kv);
  // 有刷馬達另有換向與磁路損失，用等效效率因子表示
  const eff = motor.brushed ? 0.8 : 1;
  const a = (motor.rm * cq * RHO * D ** 5) / kt;
  const b = 60 / (motor.kv * eff);
  const c = motor.rm * motor.i0 - v;
  let rps = c >= 0 ? 0 : (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  const torque = cq * RHO * rps * rps * D ** 5;
  const currentA = rps > 0 ? torque / kt + motor.i0 : 0;
  const thrustN = ct * RHO * rps * rps * D ** 4;
  return { rps, rpm: rps * 60, thrustN, currentA };
}

export function cellOcv(chem, soc) {
  const c = CHEMISTRY[chem] ?? CHEMISTRY.LiPo;
  const s = Math.min(1, Math.max(0, soc));
  // 簡化的放電曲線：前段快速下降、中段平坦、尾段陡降
  const knee = 0.12;
  const flat = c.nominal - 0.05;
  if (s > 0.85) return flat + (c.full - flat) * ((s - 0.85) / 0.15);
  if (s > knee) return c.empty + 0.3 + (flat - c.empty - 0.3) * ((s - knee) / (0.85 - knee));
  return c.empty + 0.3 * (s / knee);
}

/** 電池內阻（Ω），由 C 值與容量推估：越高 C 越低內阻。 */
export function batteryResistance(batt) {
  const ah = batt.mAh / 1000;
  // 經驗式：1300mAh 120C ≈ 7 mΩ/cell、1300mAh 25C ≈ 15 mΩ/cell
  const perCell = Math.max(0.0008, 0.1 / (ah ** 0.75 * Math.sqrt(batt.C)));
  return perCell * batt.cells;
}

/**
 * 計算指定油門（0..1）下的系統狀態，含電壓下降（sag）的迭代求解。
 * design: { motor, prop, battery, motorCount, avionicsA, thrustEff }
 */
export function operatingPoint(design, throttle, soc = 1) {
  const { motor, prop, battery, motorCount } = design;
  const R = batteryResistance(battery);
  const ocv = cellOcv(battery.chem, soc) * battery.cells;
  const base = design.avionicsA ?? 0.5;
  const thrustEff = design.thrustEff ?? 1;
  let vBatt = ocv;
  let m = solveMotor(motor, prop, 0);
  let battA = base;
  for (let i = 0; i < 30; i++) {
    m = solveMotor(motor, prop, vBatt * throttle);
    battA = m.currentA * throttle * motorCount + base;
    const next = Math.max(0, ocv - battA * R);
    if (Math.abs(next - vBatt) < 1e-4) { vBatt = next; break; }
    vBatt = 0.5 * vBatt + 0.5 * next;
  }
  return {
    throttle,
    voltage: vBatt,
    ocv,
    sag: ocv - vBatt,
    motorA: m.currentA,
    batteryA: battA,
    rpm: m.rpm,
    thrustG: (m.thrustN * motorCount * thrustEff * 1000) / G,
    perMotorThrustG: (m.thrustN * thrustEff * 1000) / G,
    powerW: vBatt * battA,
  };
}

/** 找出懸停所需油門（二分法）。若推力不足回傳 null。 */
export function hoverPoint(design, massG, soc = 0.6) {
  const max = operatingPoint(design, 1, soc);
  if (max.thrustG < massG) return null;
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (operatingPoint(design, mid, soc).thrustG < massG) lo = mid; else hi = mid;
  }
  return operatingPoint(design, hi, soc);
}

export function formatMass(g) {
  if (g == null || Number.isNaN(g)) return '—';
  if (Math.abs(g) >= 1000) return `${(g / 1000).toFixed(g >= 10000 ? 1 : 2)} kg`;
  return `${g < 10 ? g.toFixed(1) : Math.round(g)} g`;
}

/** 零件重量：F9A-B（soccerStrict）一律顯示到 0.1 g，避免「11.5 g × 4」被四捨五入成 12 g 而對不上總重。 */
export function formatPartMass(model, g) {
  if (model?.soccerStrict && g != null && Math.abs(g) < 1000) return `${g.toFixed(1)} g`;
  return formatMass(g);
}

export function formatMinutes(min) {
  if (min == null || !Number.isFinite(min)) return '—';
  if (min >= 60) return `${Math.floor(min / 60)} 小時 ${Math.round(min % 60)} 分`;
  const m = Math.floor(min);
  const s = Math.round((min - m) * 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * 完整分析一組設計。massG 為起飛重量。
 * esc: { ratingA（每路持續）, channels }
 */
export function analyze(design, massG) {
  const warnings = [];
  const { battery, motor, esc, motorCount } = design;
  const full = operatingPoint(design, 1, 1);
  const tw = full.thrustG / massG;
  const hover = hoverPoint(design, massG, 0.6);
  const usableAh = (battery.mAh / 1000) * 0.8;
  const flightMin = hover ? (usableAh / hover.batteryA) * 60 : null;

  const battMaxA = (battery.C * battery.mAh) / 1000;
  const escLimitA = esc.ratingA * motorCount;
  const escPeakA = full.motorA; // 每路峰值
  const escTotalA = full.motorA * motorCount;

  const checks = {
    tw: { ok: tw >= (design.minTw ?? 2), value: tw, limit: design.minTw ?? 2 },
    esc: { ok: escPeakA <= esc.ratingA, value: escTotalA, perChannel: escPeakA, limit: escLimitA, perLimit: esc.ratingA },
    battC: { ok: full.batteryA <= battMaxA, value: full.batteryA, limit: battMaxA },
    motor: { ok: full.motorA <= motor.maxA, value: full.motorA, limit: motor.maxA },
    hover: { ok: !!hover && hover.throttle <= 0.75, value: hover?.throttle ?? null },
  };
  if (!checks.tw.ok) warnings.push({ key: 'tw', text: `推重比 ${tw.toFixed(2)} 低於此機型建議的 ${checks.tw.limit}:1，操控餘裕不足。` });
  if (!checks.esc.ok) warnings.push({ key: 'esc', text: `電調過載：滿油門每路 ${escPeakA.toFixed(1)} A 超過單路額定 ${esc.ratingA} A。請換更大電調、較小槳或較低 KV。` });
  if (!checks.battC.ok) warnings.push({ key: 'battC', text: `電池放電倍率不足：滿油門需 ${full.batteryA.toFixed(0)} A，但 ${battery.mAh}mAh × ${battery.C}C 只能持續提供 ${battMaxA.toFixed(0)} A，電池會過熱、電壓嚴重下降。` });
  if (!checks.motor.ok) warnings.push({ key: 'motor', text: `馬達過載：每顆滿油門 ${full.motorA.toFixed(1)} A 超過馬達最大 ${motor.maxA} A，馬達會過熱燒毀。` });
  const vCell = full.voltage / battery.cells;
  checks.vcell = { ok: vCell >= MIN_CELL_V, value: vCell, limit: MIN_CELL_V };
  if (!checks.vcell.ok) warnings.push({ key: 'vcell', text: `⚠ 滿油門電壓跌到 ${full.voltage.toFixed(2)} V（每芯 ${vCell.toFixed(2)} V），低於安全門檻 ${MIN_CELL_V.toFixed(1)} V／芯：電池會過度放電、永久損傷甚至膨脹起火，飛控也可能因低壓重開。` });
  if (!hover) warnings.push({ key: 'hover', text: '總推力小於重量，無法起飛。' });
  else if (hover.throttle > 0.75) warnings.push({ key: 'hover', text: `懸停油門 ${(hover.throttle * 100).toFixed(0)}% 過高，建議低於 50–60%。` });
  // 60–75%：可以飛（重載機、有刷微型機常見），但抗風與機動餘裕少，列為提醒、不擋飛行
  else if (hover.throttle > 0.6) warnings.push({ key: 'hoverHigh', advisory: true, text: `懸停油門 ${(hover.throttle * 100).toFixed(0)}%（電池 60% 時）偏高：仍可飛，重載機與有刷微型機常見，但抗風、爬升與姿態修正的餘裕少；電池後段會更吃力。` });
  // 滿油門瞬間每芯 3.0–3.3 V：短時衝刺可接受（還在安全門檻內），但電量用到後段再全油門就會跌破 3.0 V
  if (checks.vcell.ok && vCell < 3.3) {
    const late = operatingPoint(design, 1, 0.3);
    const lateCell = late.voltage / battery.cells;
    warnings.push({ key: 'sagHigh', advisory: true, text: `滿電時滿油門每芯掉到 ${vCell.toFixed(2)} V：仍在 ${MIN_CELL_V.toFixed(1)} V 門檻內，只適合數秒的短時衝刺。電量剩 30% 時全油門會掉到約 ${lateCell.toFixed(2)} V／芯${lateCell < MIN_CELL_V ? '，低於安全門檻，會傷電池' : ''}；飛行後段請避免長時間全油門。` });
  }
  const maxTw = design.maxTw;
  if (maxTw && tw > maxTw) warnings.push({ key: 'twHigh', advisory: true, text: `推重比 ${tw.toFixed(2)}:1 高於此機型常見上限約 ${maxTw}:1：油門很敏感、低油門難細修，電流峰值也大。可限制最大輸出（Betaflight motor_output_limit／ArduPilot MOT_SPIN_MAX）約 ${Math.round((maxTw / tw) * 100)}%，或改用較低 KV、較小槳。` });
  // 實務修正：懸停時間公式是理想值（靜態推力、無姿態修正）；小槳低雷諾數、槳盤遮擋與飛控不停修正姿態，實際耗電明顯較大
  const factor = practicalFactor(design);
  const real = hover ? { factor, amps: (hover.batteryA - (design.avionicsA ?? 0.5)) * factor + (design.avionicsA ?? 0.5) } : null;
  if (real) real.minutes = (usableAh / real.amps) * 60;

  return { massG, full, hover, tw, flightMin, flightMinReal: real?.minutes ?? null, hoverReal: real, battMaxA, escTotalA, escLimitA, checks, warnings };
}

/**
 * 懸停耗電的實務修正係數（教學用經驗值）：理想懸停時間 ÷ 係數 ≈ 實際懸停時間。
 * 依槳徑：10 吋以上約 1.15（姿態修正、電調損失），5 吋約 1.5，3 吋以下約 1.8–2（低雷諾數、涵道與槳盤遮擋）。
 * 有刷微型機的有刷效率已另外折減，只再乘 1.2。
 */
export function practicalFactor(design) {
  if (design.motor.brushed) return 1.2;
  const d = design.prop.d;
  return Math.min(2, Math.max(1.15, 1.15 + (0.9 * (8 - d)) / 7));
}

/** 固定翼巡航估算（VTOL 用）：P = W·v /(L/D)/η */
export function cruiseEstimate(design, massG, { speed = 20, liftToDrag = 11, efficiency = 0.5 } = {}) {
  const W = (massG / 1000) * G;
  const powerW = (W * speed) / liftToDrag / efficiency + (design.avionicsA ?? 0.5) * design.battery.cells * 3.7;
  const v = design.battery.cells * (CHEMISTRY[design.battery.chem]?.nominal ?? 3.7);
  const amps = powerW / v;
  const minutes = ((design.battery.mAh / 1000) * 0.8 / amps) * 60;
  return { powerW, amps, minutes, rangeKm: (speed * minutes * 60) / 1000 };
}
