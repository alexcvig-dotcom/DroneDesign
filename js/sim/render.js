// Canvas 2D 透視繪圖：天空、地面網格、場景物件、機體與 OSD。

import { motorLayout } from '../data/models.js';

const NEAR = 0.1;

export function makeCamera(pos, yaw, pitch, roll, fovDeg, w, h) {
  const f = (h / 2) / Math.tan((fovDeg * Math.PI) / 360);
  return { pos, cy: Math.cos(yaw), sy: Math.sin(yaw), cp: Math.cos(pitch), sp: Math.sin(pitch), cr: Math.cos(roll), sr: Math.sin(roll), f, w, h };
}

export function toCam(cam, p) {
  const dx = p[0] - cam.pos[0], dy = p[1] - cam.pos[1], dz = p[2] - cam.pos[2];
  const x1 = dx * cam.cy - dz * cam.sy;
  const z1 = dx * cam.sy + dz * cam.cy;
  const y2 = dy * cam.cp + z1 * cam.sp;
  const z2 = -dy * cam.sp + z1 * cam.cp;
  const x3 = x1 * cam.cr - y2 * cam.sr;
  const y3 = x1 * cam.sr + y2 * cam.cr;
  return [x3, y3, z2];
}

const proj = (cam, c) => [cam.w / 2 + (cam.f * c[0]) / c[2], cam.h / 2 - (cam.f * c[1]) / c[2]];

function line3(ctx, cam, a, b) {
  let A = toCam(cam, a), B = toCam(cam, b);
  if (A[2] < NEAR && B[2] < NEAR) return;
  if (A[2] < NEAR || B[2] < NEAR) {
    const t = (NEAR - A[2]) / (B[2] - A[2]);
    const P = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, NEAR];
    if (A[2] < NEAR) A = P; else B = P;
  }
  const p = proj(cam, A), q = proj(cam, B);
  ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]);
}

function poly3(ctx, cam, pts) {
  // Sutherland–Hodgman 近平面裁切
  const c = pts.map((p) => toCam(cam, p));
  const out = [];
  for (let i = 0; i < c.length; i++) {
    const A = c[i], B = c[(i + 1) % c.length];
    const ain = A[2] >= NEAR, bin = B[2] >= NEAR;
    if (ain) out.push(A);
    if (ain !== bin) {
      const t = (NEAR - A[2]) / (B[2] - A[2]);
      out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, NEAR]);
    }
  }
  if (out.length < 3) return false;
  out.forEach((p, i) => { const s = proj(cam, p); i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); });
  ctx.closePath();
  return true;
}

/** 場景物件（固定種子） */
export function buildScene(model) {
  const objs = [];
  let s = 12345;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const big = model.wheelbase > 600;
  const spread = big ? 260 : 120;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    objs.push({ type: 'gate', x: Math.sin(a) * spread * 0.4, z: Math.cos(a) * spread * 0.4 + spread * 0.25, yaw: a + Math.PI / 2, w: big ? 8 : 2.6, h: big ? 6 : 1.8, y: big ? 6 : 1 + r() * 2 });
  }
  for (let i = 0; i < 70; i++) {
    const x = (r() - 0.5) * spread * 3, z = (r() - 0.5) * spread * 3;
    if (Math.hypot(x, z) < 12) continue;
    objs.push({ type: r() > 0.25 ? 'tree' : 'pole', x, z, h: 4 + r() * 8 });
  }
  return objs;
}

function bodyToWorld(sim, p) {
  const { pitch: pp, roll: rr, yaw: yy } = sim;
  const cr = Math.cos(rr), sr = Math.sin(rr), cp = Math.cos(pp), sp = Math.sin(pp), cy = Math.cos(yy), sy = Math.sin(yy);
  const x2 = p[0] * cr + p[1] * sr, y2 = -p[0] * sr + p[1] * cr, z2 = p[2];
  const y1 = y2 * cp - z2 * sp, z1 = y2 * sp + z2 * cp;
  return [sim.pos[0] + x2 * cy + z1 * sy, sim.pos[1] + y1, sim.pos[2] - x2 * sy + z1 * cy];
}

export function drawWorld(ctx, cam, scene, sim, opts) {
  const { w, h } = cam;
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#5b8fd6'); sky.addColorStop(1, '#cfe3f5');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);

  const cx = Math.round(cam.pos[0] / 10) * 10, cz = Math.round(cam.pos[2] / 10) * 10;
  ctx.beginPath();
  if (poly3(ctx, cam, [[cx - 3000, 0, cz - 3000], [cx + 3000, 0, cz - 3000], [cx + 3000, 0, cz + 3000], [cx - 3000, 0, cz + 3000]])) {
    ctx.fillStyle = opts.ground ?? '#5d8a4a'; ctx.fill();
  }
  // 網格
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
  const R = 300;
  for (let i = -R; i <= R; i += 10) {
    line3(ctx, cam, [cx + i, 0, cz - R], [cx + i, 0, cz + R]);
    line3(ctx, cam, [cx - R, 0, cz + i], [cx + R, 0, cz + i]);
  }
  ctx.stroke();
  // 起降平台
  ctx.beginPath();
  if (poly3(ctx, cam, [[-2, 0.01, -2], [2, 0.01, -2], [2, 0.01, 2], [-2, 0.01, 2]])) { ctx.fillStyle = '#2b2f36'; ctx.fill(); }
  ctx.beginPath(); ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 3;
  line3(ctx, cam, [-0.8, 0.02, -1], [-0.8, 0.02, 1]); line3(ctx, cam, [0.8, 0.02, -1], [0.8, 0.02, 1]); line3(ctx, cam, [-0.8, 0.02, 0], [0.8, 0.02, 0]);
  ctx.stroke();

  // 物件（由遠到近）
  const sorted = scene.map((o) => ({ o, d: toCam(cam, [o.x, 1, o.z])[2] })).filter((e) => e.d > NEAR && e.d < 900).sort((a, b) => b.d - a.d);
  for (const { o } of sorted) {
    ctx.beginPath();
    if (o.type === 'tree') {
      ctx.strokeStyle = '#5b4026'; ctx.lineWidth = 2;
      line3(ctx, cam, [o.x, 0, o.z], [o.x, o.h * 0.4, o.z]); ctx.stroke();
      ctx.beginPath();
      const r = o.h * 0.25;
      if (poly3(ctx, cam, [[o.x - r, o.h * 0.3, o.z], [o.x, o.h, o.z], [o.x + r, o.h * 0.3, o.z]])) { ctx.fillStyle = '#2f6b35'; ctx.fill(); }
      ctx.beginPath();
      if (poly3(ctx, cam, [[o.x, o.h * 0.3, o.z - r], [o.x, o.h, o.z], [o.x, o.h * 0.3, o.z + r]])) { ctx.fillStyle = '#285d2e'; ctx.fill(); }
    } else if (o.type === 'pole') {
      ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = 3;
      line3(ctx, cam, [o.x, 0, o.z], [o.x, o.h, o.z]); ctx.stroke();
      ctx.beginPath(); ctx.strokeStyle = '#e4572e';
      line3(ctx, cam, [o.x, o.h - 1, o.z], [o.x, o.h, o.z]); ctx.stroke();
    } else if (o.type === 'gate') {
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      const p = (dx, dy) => [o.x + dx * c, o.y + dy, o.z - dx * s];
      ctx.strokeStyle = '#ff8a3d'; ctx.lineWidth = 4;
      const a = p(-o.w / 2, 0), b = p(o.w / 2, 0), d = p(-o.w / 2, o.h), e = p(o.w / 2, o.h);
      line3(ctx, cam, a, b); line3(ctx, cam, b, e); line3(ctx, cam, e, d); line3(ctx, cam, d, a);
      ctx.stroke();
      ctx.beginPath(); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.5;
      line3(ctx, cam, [a[0], 0, a[2]], a); line3(ctx, cam, [b[0], 0, b[2]], b); ctx.stroke();
    }
  }
}

export function drawDrone(ctx, cam, sim) {
  const m = sim.model;
  const span = Math.max(0.12, m.wheelbase / 1000);
  const rad = span / 2;
  // 陰影
  ctx.beginPath();
  const sh = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = (i / 8) * Math.PI * 2; return [sim.pos[0] + Math.cos(a) * rad, 0.02, sim.pos[2] + Math.sin(a) * rad]; });
  if (poly3(ctx, cam, sh)) { ctx.fillStyle = `rgba(0,0,0,${Math.max(0.05, 0.35 - sim.pos[1] * 0.01)})`; ctx.fill(); }

  const W = (p) => bodyToWorld(sim, p);
  ctx.lineWidth = 3; ctx.strokeStyle = '#1d232b';
  ctx.beginPath();
  if (m.layout === 'quadplane') {
    ctx.stroke(); ctx.beginPath();
    if (poly3(ctx, cam, [W([-rad * 2.2, 0, 0.12]), W([rad * 2.2, 0, 0.12]), W([rad * 2.1, 0, -0.12]), W([-rad * 2.1, 0, -0.12])])) { ctx.fillStyle = '#e9edf2'; ctx.fill(); }
    ctx.beginPath();
    if (poly3(ctx, cam, [W([-0.07, 0.05, rad * 1.2]), W([0.07, 0.05, rad * 1.2]), W([0.05, 0.05, -rad * 1.4]), W([-0.05, 0.05, -rad * 1.4])])) { ctx.fillStyle = '#c9d1db'; ctx.fill(); }
    ctx.beginPath();
    if (poly3(ctx, cam, [W([-rad * 0.6, 0.05, -rad * 1.3]), W([rad * 0.6, 0.05, -rad * 1.3]), W([rad * 0.5, 0.05, -rad * 1.45]), W([-rad * 0.5, 0.05, -rad * 1.45])])) { ctx.fillStyle = '#c9d1db'; ctx.fill(); }
    ctx.beginPath();
  }
  const motors = motorLayout(m).filter((x) => x.level !== 'bottom').map((x) => {
    const a = (x.angle * Math.PI) / 180;
    return [Math.sin(a) * rad, 0, Math.cos(a) * rad];
  });
  for (const p of motors) line3(ctx, cam, W([0, 0, 0]), W(p));
  ctx.stroke();
  // 槳盤
  for (const p of motors) {
    ctx.beginPath();
    const ring = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => { const a = (i / 10) * Math.PI * 2; return W([p[0] + Math.cos(a) * rad * 0.45, 0.01, p[2] + Math.sin(a) * rad * 0.45]); });
    if (poly3(ctx, cam, ring)) { ctx.fillStyle = sim.armed ? 'rgba(220,230,240,0.45)' : 'rgba(40,40,40,0.5)'; ctx.fill(); }
  }
  // 機頭標記
  ctx.beginPath(); ctx.strokeStyle = '#e4572e'; ctx.lineWidth = 4;
  line3(ctx, cam, W([0, 0.01, 0]), W([0, 0.01, rad * 0.6])); ctx.stroke();
}

export function drawOsd(ctx, w, h, sim, fpv, cam) {
  const t = sim.telemetry;
  const font = (px, bold = true) => `${bold ? '700 ' : ''}${px}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.save();
  ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 3;
  const txt = (s, x, y, size = 16, align = 'left', color = '#fff') => {
    ctx.font = font(size); ctx.textAlign = align; ctx.strokeText(s, x, y); ctx.fillStyle = color; ctx.fillText(s, x, y);
  };
  const cells = sim.design.battery.cells;
  const cellV = t.voltage / cells;
  const vColor = cellV < 3.4 ? '#ff5c5c' : cellV < 3.6 ? '#ffd166' : '#fff';
  txt(`${t.voltage.toFixed(2)}V`, 16, 30, 24, 'left', vColor);
  txt(`${cellV.toFixed(2)}V/cell`, 16, 52, 14, 'left', vColor);
  txt(`${t.current.toFixed(1)}A`, 16, 76, 18);
  txt(`${Math.round(sim.mAh)}mAh`, 16, 98, 18);
  if (t.sag > 0.05) txt(`SAG -${t.sag.toFixed(2)}V`, 16, 120, 14, 'left', '#ffd166');
  const mm = Math.floor(sim.time / 60), ss = Math.floor(sim.time % 60);
  txt(`${mm}:${String(ss).padStart(2, '0')}`, w - 16, 30, 22, 'right');
  txt(`ALT ${sim.pos[1].toFixed(1)}m`, w - 16, 54, 16, 'right');
  txt(`${(t.speed * 3.6 || 0).toFixed(0)}km/h`, w - 16, 76, 16, 'right');
  txt(`DIST ${Math.hypot(sim.pos[0], sim.pos[2]).toFixed(0)}m`, w - 16, 98, 14, 'right');
  const mode = sim.mode === 'fw' ? 'FBWB' : sim.mode === 'transition' ? 'TRANS' : sim.altHold ? 'ALTHOLD' : 'ANGLE';
  txt(`${mode}  THR ${(sim.throttle.value * 100).toFixed(0)}%`, w / 2, h - 18, 16, 'center');
  if (!sim.armed && !sim.crashed) txt(sim.soc <= 0 ? '電池耗盡' : 'DISARMED（空白鍵解鎖）', w / 2, h / 2 + 60, 20, 'center', '#ffd166');
  if (sim.soc < 0.2 && sim.soc > 0) txt('LOW BATTERY', w / 2, 40, 20, 'center', '#ff5c5c');
  if (sim.stall && sim.mode === 'fw') txt('STALL', w / 2, 66, 20, 'center', '#ff5c5c');
  if (sim.crashed) txt(`墜毀：${sim.crashReason}（按 R 重置）`, w / 2, h / 2, 22, 'center', '#ff5c5c');
  if (fpv) {
    // 準星與人工地平線
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w / 2 - 10, h / 2); ctx.lineTo(w / 2 + 10, h / 2); ctx.moveTo(w / 2, h / 2 - 10); ctx.lineTo(w / 2, h / 2 + 10); ctx.stroke();
    ctx.translate(w / 2, h / 2); ctx.rotate(-sim.roll);
    const off = cam ? -Math.tan(Math.asin(cam.sp)) * cam.f : 0;
    ctx.beginPath(); ctx.moveTo(-90, off); ctx.lineTo(-30, off); ctx.moveTo(30, off); ctx.lineTo(90, off); ctx.stroke();
  }
  ctx.restore();
}
