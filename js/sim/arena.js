// FAI F9A 無人機足球場：尺寸、球門圈位置與圍網碰撞（不含繪圖，可在 Node 測試）。

/** FAI F9A 球場：長邊沿 z 軸，兩端各一個球門圈（紅隊／藍隊），四周圍網。 */
export function soccerArena(model) {
  const A = model.rules.cls === 'F9A-A';
  const L = A ? 14 : 6, W = A ? 7 : 3, H = A ? 5 : 3;
  const inner = model.rules.ringInnerCm / 100, outer = model.rules.ringOuterCm / 100;
  const cy = A ? 3.25 : 2, inset = A ? 1.5 : 1;
  const ring = (z, team) => ({ type: 'ring', team, x: 0, z, yaw: 0, inner, outer, cy, w: inner, h: inner, y: cy - inner / 2 });
  return { L, W, H, rings: [ring(-(L / 2 - inset), 'red'), ring(L / 2 - inset, 'blue')] };
}

/**
 * 圍網碰撞：球形機體（半徑 = 球籠半徑）碰到側網、頂網時反彈並損失大部分速度。
 * 回傳是否撞網。
 */
export function containInArena(sim, arena, radius) {
  const lim = [arena.W / 2 - radius, arena.H - radius, arena.L / 2 - radius];
  let hit = false;
  for (const i of [0, 2]) {
    if (Math.abs(sim.pos[i]) > lim[i]) {
      sim.pos[i] = Math.sign(sim.pos[i]) * lim[i];
      if (Math.sign(sim.vel[i]) === Math.sign(sim.pos[i])) sim.vel[i] *= -0.35;
      hit = true;
    }
  }
  if (sim.pos[1] > lim[1]) {
    sim.pos[1] = lim[1];
    if (sim.vel[1] > 0) sim.vel[1] *= -0.35;
    hit = true;
  }
  return hit;
}
