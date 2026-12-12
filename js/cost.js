// 成本估算（新台幣，教學用參考價）。價格依零件規格粗估，不代表特定品牌或通路。

import { resolveSelection, partQty } from './build.js';
import { CHEMISTRY } from './data/catalog.js';

const round = (v) => Math.round(v / 10) * 10;

/** 單顆馬達：有刷空心杯很便宜；無刷依重量（≈ 尺寸與功率）估算。 */
export function motorPrice(m) {
  if (m.brushed) return 60;
  return round(150 + m.w * 12);
}

/** 單支螺旋槳：塑膠槳依面積，碳纖槳約貴 4 倍，大型折疊槳另計。 */
export function propPrice(p) {
  const carbon = /碳纖/.test(p.name);
  if (p.d >= 25) return round(p.d * p.d * 2.2);
  return Math.max(5, round((carbon ? 6 : 1.4) * p.d * p.d + 5));
}

/** 電池：依能量（Wh）計價，高放電倍率較貴，鋰離子每 Wh 較便宜。 */
export function batteryPrice(b) {
  const wh = (b.cells * CHEMISTRY[b.chem].nominal * b.mAh) / 1000;
  const perWh = b.chem === 'Li-ion' ? 15 : 25;
  const cBoost = b.C >= 75 ? 1.3 : 1;
  return round(100 + wh * perWh * cBoost);
}

/** 電調：4 合 1 為一片；分離式依顆數；板載（AIO／MOSFET／動力套件內建）不另計。 */
function escPrice(model, part) {
  const { ratingA, w } = model.esc;
  if (part.isEsc || w === 0 || part.id === 'mosfet') return 0;
  if (part.qty === 'motors') return round(100 + ratingA * 15);
  return round(600 + ratingA * 30);
}

const PAYLOAD = { camera: 12000, gimbal: 25000, winch: 6000, chute: 8000, parcel: 0, radar: 15000, pump: 8000, tank: 3000 };
const BY_MODEL = { mapping: { camera: 30000 }, cinex8: { camera: 150000 } };

/** 單件（每個數量單位）的價格。 */
export function unitPrice(model, part, sel) {
  const r = resolveSelection(sel);
  const override = BY_MODEL[model.id]?.[part.id] ?? (part.cat === 'payload' ? PAYLOAD[part.id] : undefined);
  if (override != null) return override;
  if (part.price != null) return part.price; // 零件自帶價格（例如 F9A-B 的上下半球籠）
  if (part.id === 'motors') return motorPrice(r.motor);
  if (part.id === 'props') return propPrice(r.prop);
  if (part.id === 'battery') return batteryPrice(r.battery);
  if (part.id === 'esc') return escPrice(model, part);
  const w = typeof part.w === 'number' ? part.w : 0;
  switch (part.cat) {
    case 'frame': return round(Math.min(400, 40 + w * 10) + w * 9);
    case 'fc':
      // ArduPilot：工業機用 Pixhawk 等級（約 8000），教學機用入門 H743／Pixhawk 相容板，固定翼與直升機用小型 F405／H743 飛控
      if (model.firmware === 'ardupilot') return model.category === '工業' ? 8000 : w <= 15 ? 2500 : 3500;
      if (model.firmware === 'crazyflie') return 7000;
      if (model.firmware === 'espdrone') return 350;
      return part.isEsc ? 1800 : 1500;
    case 'rx': return w > 10 ? 3500 : 450;
    case 'cam': return /一體式/.test(part.name) ? 1200 : 900;
    case 'vtx': return /數位/.test(part.name) ? 6500 : 900;
    case 'ant': return 300;
    case 'led': return w > 10 ? 450 : 150;
    case 'cage': return w > 200 ? 2200 : 900;
    case 'gps':
      if (/RTK/.test(part.name)) return 9000;
      if (part.id === 'airspeed') return 1200;
      if (part.id === 'deck') return 2500;
      return w >= 30 ? 2500 : 1200;
    case 'pdb': return part.w <= 25 ? 600 : 1200; // 單獨電源模組較便宜
    case 'esc': return part.id === 'servos' ? 1600 : escPrice(model, part);
    case 'motor': return part.id === 'pusher' ? 2800 : 500;
    default: return 0;
  }
}

export const COST_GROUPS = { power: '動力（馬達、槳、電調、電池、配電／電源模組）', avionics: '電子（飛控、接收、影像、定位）', frame: '機構', payload: '酬載與任務設備' };

function groupOf(part) {
  if (part.costGroup) return part.costGroup; // 零件自帶分類（例如 F9A-B 球籠歸「機構」）
  if (['motor', 'prop', 'esc', 'battery', 'pdb'].includes(part.cat)) return 'power';
  if (part.cat === 'frame') return 'frame';
  if (part.cat === 'payload') return 'payload';
  return 'avionics';
}

/** 全機成本：每個零件一列，加上分類小計與總價。 */
export function costBreakdown(model, sel) {
  const rows = model.parts.map((p) => {
    const qty = partQty(model, p);
    const unit = unitPrice(model, p, sel);
    return { id: p.id, name: p.name, qty, unit, total: unit * qty, group: groupOf(p) };
  });
  const groups = {};
  for (const r of rows) {
    groups[r.group] ??= { label: COST_GROUPS[r.group], count: 0, total: 0 };
    groups[r.group].count += 1;
    groups[r.group].total += r.total;
  }
  return { rows, groups, total: rows.reduce((a, r) => a + r.total, 0) };
}

export const formatNT = (v) => `NT$ ${Math.round(v).toLocaleString('en-US')}`;
