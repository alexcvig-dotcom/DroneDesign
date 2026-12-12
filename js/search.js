// 機型搜尋（純函式，可在 Node 測試）。

import { CAA_BY_ID, caaClassOf } from './data/caa.js';

/** 機型搜尋：比對名稱、簡稱、類別、民航局分類、韌體、構型與說明（不分大小寫，空白分隔的每個字都要符合）。 */
export function matchesSearch(m, q) {
  if (!q) return true;
  const fw = { betaflight: 'Betaflight', ardupilot: 'ArduPilot', crazyflie: 'Crazyflie', espdrone: 'ESP-Drone' }[m.firmware] ?? '';
  const layout = { quadx: '四軸 多旋翼', hex6x: '六軸 多旋翼', x8coax: '八軸 同軸 多旋翼', quadplane: '複合翼 VTOL 垂直起降', plane: '固定翼 飛機', heli: '直升機 單旋翼' }[m.layout] ?? '';
  const hay = [m.id, m.name, m.short, m.category, CAA_BY_ID[caaClassOf(m)]?.name, fw, layout, m.summary, m.rules?.cls].join(' ').toLowerCase().replace(/["”″]/g, ' 吋');
  return q.toLowerCase().replace(/["”″]/g, ' 吋').split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
