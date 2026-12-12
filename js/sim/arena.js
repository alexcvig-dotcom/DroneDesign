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

/**
 * 進球判定（FAI F9A B.8.4）：整顆球要「完全穿過」對方球門圈，而且是朝對方底線的方向穿過。
 * 球心穿過球門平面時，離圈心的距離 ≤ 內徑／2 − 球半徑 才算；碰到圈體回傳 'post'。
 * dir：+1 表示必須往 +z 方向穿過。
 */
export function goalCheck(prev, pos, ring, radius, dir) {
  const z0 = prev[2] - ring.z, z1 = pos[2] - ring.z;
  if (!(z0 * dir < 0 && z1 * dir >= 0)) return null;
  const t = z0 / (z0 - z1);
  const x = prev[0] + (pos[0] - prev[0]) * t, y = prev[1] + (pos[1] - prev[1]) * t;
  const d = Math.hypot(x - ring.x, y - ring.cy);
  if (d <= ring.inner / 2 - radius) return 'goal';
  if (d <= ring.outer / 2 + radius) return 'post';
  return null;
}

/**
 * 隊伍設定：紅隊從 −z 底線起飛、攻 +z 的藍隊球門；藍隊相反。
 * 前鋒的燈色用對方隊伍的顏色（FAI B.1.5）。
 */
export function teamSetup(arena, team) {
  const red = team === 'red';
  const target = arena.rings.find((r) => r.team === (red ? 'blue' : 'red'));
  return {
    team, name: red ? '紅隊前鋒' : '藍隊前鋒', dir: red ? 1 : -1, target,
    start: [0, 0, (red ? -1 : 1) * (arena.L / 2 - 0.3)], yaw: red ? 0 : Math.PI,
    led: red ? 'rgba(52,120,246,0.95)' : 'rgba(230,57,70,0.95)', ledName: red ? '藍' : '紅',
    ownHalf: (z) => (red ? z < 0 : z > 0),
  };
}

/** 比賽狀態：一局 3 分鐘，進球後全隊要先回己方半場才能再得分。 */
export function createMatch(arena, team, setSec = 180) {
  return { ...teamSetup(arena, team), score: 0, timeLeft: setSec, setSec, needReturn: false, over: false, posts: 0 };
}

/** 每個時間步更新比賽：回傳事件文字或 null。 */
export function updateMatch(match, prev, pos, radius, dt) {
  if (match.over) return null;
  match.timeLeft -= dt;
  if (match.timeLeft <= 0) { match.timeLeft = 0; match.over = true; return `本局結束：進球 ${match.score}`; }
  if (match.needReturn && match.ownHalf(pos[2])) { match.needReturn = false; return '已回到己方半場，可以再進攻'; }
  const g = goalCheck(prev, pos, match.target, radius, match.dir);
  if (g === 'goal') {
    if (match.needReturn) return '進球不算：上一球之後還沒回到己方半場';
    match.score += 1; match.needReturn = true;
    return `進球！${match.score} 分`;
  }
  if (g === 'post') { match.posts += 1; return '擦到球門圈：整顆球要完全穿過才算'; }
  return null;
}
