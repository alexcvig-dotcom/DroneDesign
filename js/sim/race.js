// 穿越門競速：依序通過場景中的門，計算每圈時間（不含繪圖，可在 Node 測試）。

/** 門的幾何：中心、寬度方向與法線（穿越方向）。 */
export function gateFrame(g) {
  const c = Math.cos(g.yaw), s = Math.sin(g.yaw);
  return {
    center: [g.x, g.y + g.h / 2, g.z],
    across: [c, 0, -s],   // 門寬方向
    normal: [s, 0, c],    // 穿越方向
    halfW: g.w / 2, halfH: g.h / 2,
  };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/**
 * 判斷這一步（prev → pos）是否從門框內穿過。兩個方向都算。
 * 回傳 { passed, hitFrame }：穿過門面但不在開口內時 hitFrame = true（擦邊／從外面繞過）。
 */
export function crossGate(g, prev, pos) {
  const f = gateFrame(g);
  const d0 = dot(sub(prev, f.center), f.normal);
  const d1 = dot(sub(pos, f.center), f.normal);
  if (d0 === d1 || Math.sign(d0) === Math.sign(d1) || d0 === 0) return { passed: false, hitFrame: false };
  const t = d0 / (d0 - d1);
  const p = [prev[0] + (pos[0] - prev[0]) * t, prev[1] + (pos[1] - prev[1]) * t, prev[2] + (pos[2] - prev[2]) * t];
  const r = sub(p, f.center);
  const lat = Math.abs(dot(r, f.across));
  const ver = Math.abs(r[1]);
  const inside = lat <= f.halfW && ver <= f.halfH;
  // 只把「門附近」的穿越算作擦框，離很遠的穿越平面不算
  return { passed: inside, hitFrame: !inside && lat <= f.halfW * 1.6 && ver <= f.halfH * 1.6 };
}

export function createRace(gates) {
  return { gates, next: 0, lap: 0, lapStart: null, laps: [], best: null, missed: 0, last: null };
}

/**
 * 每個模擬步呼叫一次。time 為模擬時間（秒）。
 * 回傳事件文字（例如「門 3/6」「第 1 圈 21.43 s」），沒有事件時回傳 null。
 */
export function updateRace(race, prev, pos, time) {
  const n = race.gates.length;
  if (!n) return null;
  const g = race.gates[race.next];
  const r = crossGate(g, prev, pos);
  if (r.hitFrame) { race.missed++; return '沒穿過門框，再繞回來試一次'; }
  if (!r.passed) return null;
  let msg;
  if (race.next === 0) {
    if (race.lapStart == null) {
      msg = '計時開始！';
    } else {
      const t = time - race.lapStart;
      race.laps.push(t);
      race.lap = race.laps.length;
      const isBest = race.best == null || t < race.best;
      if (isBest) race.best = t;
      msg = `第 ${race.lap} 圈 ${t.toFixed(2)} 秒${isBest ? '（最佳）' : ''}`;
    }
    race.lapStart = time;
  } else {
    msg = `門 ${race.next + 1}/${n}`;
  }
  race.last = time;
  race.next = (race.next + 1) % n;
  return msg;
}

/** 目前這圈已經過的時間（尚未開始則為 0）。 */
export function lapTime(race, time) {
  return race.lapStart == null ? 0 : time - race.lapStart;
}

/** 到下一個門的水平距離與相對方位（弧度，0 = 正前方，正值在右邊）。 */
export function nextGateBearing(race, pos, yaw) {
  const g = race.gates[race.next];
  const dx = g.x - pos[0], dz = g.z - pos[2];
  const b = Math.atan2(dx, dz) - yaw;
  return { dist: Math.hypot(dx, dz), bearing: Math.atan2(Math.sin(b), Math.cos(b)), dy: g.y + g.h / 2 - pos[1] };
}
