// Canvas 2D 透視繪圖：雲層天空、透視貼圖地面、霧氣、場景物件、機體與 OSD。

import { motorLayout } from '../data/models.js';
import { getTextures, SUN, FOG } from './textures.js';
import { soccerArena } from './arena.js';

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
  if (model.rules) {
    const a = soccerArena(model);
    objs.push({ type: 'arena', x: 0, z: 0, L: a.L, W: a.W, H: a.H, ...(model.soccerStrict ? { startW: 1 } : {}) }, ...a.rings);
    // F9A-B：室內體育館，不放樹
    if (model.soccerStrict) return objs;
    for (let i = 0; i < 50; i++) {
      const x = (r() - 0.5) * 160, z = (r() - 0.5) * 160;
      if (Math.abs(x) < a.W + 6 && Math.abs(z) < a.L / 2 + 6) continue;
      objs.push({ type: 'tree', x, z, h: 4 + r() * 8, tone: r() });
    }
    return objs;
  }
  const big = model.wheelbase > 600;
  const spread = big ? 260 : 120;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    objs.push({ type: 'gate', x: Math.sin(a) * spread * 0.4, z: Math.cos(a) * spread * 0.4 + spread * 0.25, yaw: a + Math.PI / 2, w: big ? 8 : 2.6, h: big ? 6 : 1.8, y: big ? 6 : 1 + r() * 2 });
  }
  for (let i = 0; i < 70; i++) {
    const x = (r() - 0.5) * spread * 3, z = (r() - 0.5) * spread * 3;
    if (Math.hypot(x, z) < 12) continue;
    if (model.wing && Math.abs(x) < 18 && z > -30 && z < 230) continue; // 跑道淨空區
    objs.push({ type: r() > 0.25 ? 'tree' : 'pole', x, z, h: 4 + r() * 8, tone: r() });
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

// ---------- 寫實場景：天空全景、透視貼圖地面、霧氣 ----------

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const fogAt = (d) => 1 - Math.exp(-d / FOG.dist);
const patterns = new WeakMap();
function patternFor(ctx, img) {
  let p = patterns.get(img);
  if (!p) { p = ctx.createPattern(img, 'repeat'); patterns.set(img, p); }
  return p;
}

/** 在「未橫滾」座標系中繪製：先旋轉畫布，天空與地面只需處理偏航與俯仰 */
function withRoll(ctx, cam, fn) {
  const { w, h } = cam;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.atan2(cam.sr, cam.cr));
  ctx.translate(-w / 2, -h / 2);
  fn(Math.hypot(w, h) / 2 + 4);
  ctx.restore();
}

function drawSky(ctx, cam, tex, R) {
  const { w, h, f } = cam;
  const cx = w / 2, cyc = h / 2;
  const pitch = Math.atan2(cam.sp, cam.cp);
  const yaw = Math.atan2(cam.sy, cam.cy);
  const yAt = (e) => (e + pitch >= 1.5 ? cyc - R - 10 : cyc - f * Math.tan(e + pitch));
  const yh = yAt(0);

  // 底色（材質未覆蓋處）
  const g = ctx.createLinearGradient(0, cyc - R, 0, yh);
  g.addColorStop(0, '#4f86cf'); g.addColorStop(1, FOG.color);
  ctx.fillStyle = g; ctx.fillRect(cx - R, cyc - R, 2 * R, 2 * R);

  const { img, horizon } = tex.sky;
  const W = img.width, hz = horizon * img.height;
  const pxPerRad = hz / (Math.PI / 2);
  const span = Math.PI * 2 * f;
  let x0 = cx - f * yaw;
  x0 -= Math.ceil((x0 - (cx - R)) / span) * span;
  const S = 24;
  for (let k = 0; k < S; k++) {
    const e0 = (k / S) * (Math.PI / 2), e1 = ((k + 1) / S) * (Math.PI / 2);
    const ya = yAt(e1), yb = yAt(e0);
    if (yb < cyc - R || ya > cyc + R || yb - ya < 0.5) continue;
    const sy0 = hz - e1 * pxPerRad, sh = (e1 - e0) * pxPerRad;
    for (let x = x0; x < cx + R; x += span) ctx.drawImage(img, 0, sy0, W, sh, x, ya, span + 1, yb - ya + 0.5);
  }
  // 太陽
  const sunX = cx + f * angleDiff(SUN.az, yaw), sunY = yAt(SUN.el);
  if (Math.abs(sunX - cx) < R + 200) {
    const rg = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, f * 0.25);
    rg.addColorStop(0, 'rgba(255,255,245,1)'); rg.addColorStop(0.08, 'rgba(255,250,230,0.9)'); rg.addColorStop(1, 'rgba(255,240,210,0)');
    ctx.fillStyle = rg; ctx.fillRect(sunX - f * 0.25, sunY - f * 0.25, f * 0.5, f * 0.5);
  }
  // 地平線霧氣
  const band = Math.max(12, f * 0.06);
  const hg = ctx.createLinearGradient(0, yh - band, 0, yh);
  hg.addColorStop(0, rgb(FOG.rgb, 0)); hg.addColorStop(1, rgb(FOG.rgb, 0.95));
  ctx.fillStyle = hg; ctx.fillRect(cx - R, yh - band, 2 * R, band);
  ctx.fillStyle = FOG.color; ctx.fillRect(cx - R, yh, 2 * R, cyc + R - yh);
  return yh;
}

function angleDiff(a, b) { return Math.atan2(Math.sin(a - b), Math.cos(a - b)); }

const MAX_DIST = 2000;

/** 透視正確的地面：每條水平帶的貼圖對應是仿射的，用 pattern.setTransform 畫出 */
function drawGround(ctx, cam, tex, kind, R, yh) {
  const { w, h, f, pos } = cam;
  const cx = w / 2, cyc = h / 2;
  const hc = Math.max(0.05, pos[1]);
  const hit = (ux, uy) => {
    const y2 = -uy / f;
    const dy = y2 * cam.cp - cam.sp;
    if (dy >= -1e-5) return null;
    const z1 = y2 * cam.sp + cam.cp, x1 = ux / f;
    const t = hc / -dy;
    return [pos[0] + t * (x1 * cam.cy + z1 * cam.sy), pos[2] + t * (-x1 * cam.sy + z1 * cam.cy), t];
  };
  const xL = cx - R, xR = cx + R;
  const bands = [];
  let y = Math.max(cyc - R, yh + 0.5);
  while (y < cyc + R) {
    const bh = Math.min(10, Math.max(1, Math.floor((y - yh) / 22)));
    const y1 = Math.min(cyc + R, y + bh);
    const A = hit(xL - cx, y - cyc), B = hit(xR - cx, y - cyc), C = hit(xL - cx, y1 - cyc);
    if (A && B && C && A[2] < MAX_DIST * 1.5) bands.push({ y0: y, y1, A, B, C, t: hit(0, y - cyc)[2] });
    y = y1;
  }
  const layer = (set) => {
    const maxL = set.levels.length - 1;
    for (const b of bands) {
      // 紋理縮小率：取橫向與縱深方向較大者（斜視時縱深方向壓縮得很厲害）
      const k0 = set.levels[0].width / set.meters;
      const depthPerPx = Math.hypot(b.C[0] - b.A[0], b.C[1] - b.A[1]) / Math.max(1, b.y1 - b.y0);
      const texPerPx = Math.max(b.t / f, depthPerPx * 0.6) * k0;
      const L = Math.min(maxL, Math.max(0, Math.floor(Math.log2(Math.max(1, texPerPx * 0.9)))));
      const img = set.levels[L];
      const k = img.width / set.meters;
      const ox = Math.floor(pos[0] / set.meters) * set.meters, oz = Math.floor(pos[2] / set.meters) * set.meters;
      const T = (p) => [(p[0] - ox) * k, (p[1] - oz) * k];
      const T0 = T(b.A), T1 = T(b.B), T2 = T(b.C);
      const d1x = T1[0] - T0[0], d1y = T1[1] - T0[1], d2x = T2[0] - T0[0], d2y = T2[1] - T0[1];
      const det = d1x * d2y - d2x * d1y;
      if (!det) continue;
      const Wd = xR - xL, Hd = b.y1 - b.y0;
      const a11 = (Wd * d2y) / det, a12 = (-Wd * d2x) / det, a21 = (-Hd * d1y) / det, a22 = (Hd * d1x) / det;
      const e = xL - (a11 * T0[0] + a12 * T0[1]), g = b.y0 - (a21 * T0[0] + a22 * T0[1]);
      const pat = patternFor(ctx, img);
      pat.setTransform(new DOMMatrix([a11, a21, a12, a22, e, g]));
      ctx.fillStyle = pat;
      ctx.fillRect(xL, b.y0, Wd, Hd + 0.75);
    }
  };
  layer(tex.ground[kind] ?? tex.ground.grass);
  ctx.globalCompositeOperation = 'soft-light';
  layer(tex.meso);
  layer(tex.macro);
  ctx.globalCompositeOperation = 'source-over';

  // 距離霧
  if (bands.length) {
    const top = bands[0].y0, bottom = cyc + R;
    const fg = ctx.createLinearGradient(0, top, 0, bottom);
    const step = Math.max(1, Math.floor(bands.length / 16));
    for (let i = 0; i < bands.length; i += step) {
      const b = bands[i];
      fg.addColorStop(Math.min(1, (b.y0 - top) / (bottom - top)), rgb(FOG.rgb, fogAt(b.t)));
    }
    fg.addColorStop(1, rgb(FOG.rgb, fogAt(bands.at(-1).t)));
    ctx.fillStyle = fg; ctx.fillRect(xL, top, xR - xL, bottom - top);
  }
}

/** 投影單點；在鏡頭後方回傳 null */
function pt(cam, p) {
  const c = toCam(cam, p);
  if (c[2] < NEAR) return null;
  const s = proj(cam, c);
  return { x: s[0], y: s[1], z: c[2] };
}

const SHADOW_K = 1 / Math.tan(SUN.el);
const LIGHT = [Math.sin(SUN.az) * Math.cos(SUN.el), Math.sin(SUN.el), Math.cos(SUN.az) * Math.cos(SUN.el)];

/**
 * 有光影的立體方塊（機身、電池、機臂）：c 為機身座標中心，ex/ey/ez 為三個半軸向量。
 * 面法線與太陽方向決定亮度，背對相機的面不畫，遠的面先畫。
 */
function shadedBox(ctx, cam, W, c, ex, ey, ez, rgbBase, gloss = 0.25) {
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const Wc = W(c);
  const faces = [];
  for (const [n, u, v] of [[ex, ey, ez], [ey, ez, ex], [ez, ex, ey]]) {
    for (const sg of [1, -1]) {
      const fc = add(c, n, sg);
      const pts = [add(add(fc, u), v), add(add(fc, u), v, -1), add(add(fc, u, -1), v, -1), add(add(fc, u, -1), v)].map(W);
      const wc = W(fc);
      const nw = [wc[0] - Wc[0], wc[1] - Wc[1], wc[2] - Wc[2]];
      const nl = Math.hypot(...nw) || 1;
      const toCamV = [cam.pos[0] - wc[0], cam.pos[1] - wc[1], cam.pos[2] - wc[2]];
      if (nw[0] * toCamV[0] + nw[1] * toCamV[1] + nw[2] * toCamV[2] <= 0) continue;
      const lam = Math.max(0, (nw[0] * LIGHT[0] + nw[1] * LIGHT[1] + nw[2] * LIGHT[2]) / nl);
      const d = toCam(cam, wc)[2];
      faces.push({ pts, k: 0.42 + 0.68 * lam, spec: lam > 0.8 ? (lam - 0.8) * 5 * gloss : 0, d });
    }
  }
  faces.sort((a, b) => b.d - a.d);
  for (const f of faces) {
    ctx.beginPath();
    if (!poly3(ctx, cam, f.pts)) continue;
    const col = rgbBase.map((v) => Math.min(255, Math.round(v * f.k + 255 * f.spec)));
    ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`; ctx.fill();
    ctx.strokeStyle = `rgba(0,0,0,0.25)`; ctx.lineWidth = 0.6; ctx.stroke();
  }
}
/** 有光影的直立圓柱（馬達）：側面分段依法線明暗，頂面加放射漸層反光。 */
function shadedCyl(ctx, cam, W, base, r, h, rgbBase, gloss = 0.3) {
  const N = 14;
  const ring = (y) => Array.from({ length: N }, (_, k) => { const a = (k / N) * Math.PI * 2; return [base[0] + Math.cos(a) * r, base[1] + y, base[2] + Math.sin(a) * r]; });
  const lo = ring(0), hi = ring(h);
  const Wc = W([base[0], base[1] + h / 2, base[2]]);
  const segs = [];
  for (let k = 0; k < N; k++) {
    const k2 = (k + 1) % N;
    const mid = W([(lo[k][0] + lo[k2][0]) / 2, base[1] + h / 2, (lo[k][2] + lo[k2][2]) / 2]);
    const nw = [mid[0] - Wc[0], mid[1] - Wc[1], mid[2] - Wc[2]];
    const tc = [cam.pos[0] - mid[0], cam.pos[1] - mid[1], cam.pos[2] - mid[2]];
    if (nw[0] * tc[0] + nw[1] * tc[1] + nw[2] * tc[2] <= 0) continue;
    const nl = Math.hypot(...nw) || 1;
    const lam = Math.max(0, (nw[0] * LIGHT[0] + nw[1] * LIGHT[1] + nw[2] * LIGHT[2]) / nl);
    segs.push({ pts: [lo[k], lo[k2], hi[k2], hi[k]].map(W), k: 0.38 + 0.7 * lam + (lam > 0.85 ? gloss : 0) });
  }
  for (const sg of segs) {
    ctx.beginPath();
    if (!poly3(ctx, cam, sg.pts)) continue;
    const col = rgbBase.map((v) => Math.min(255, Math.round(v * sg.k)));
    ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`; ctx.fill();
  }
  ctx.beginPath();
  if (poly3(ctx, cam, hi.map(W))) {
    const col = rgbBase.map((v) => Math.min(255, Math.round(v * 1.15)));
    ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 0.6; ctx.stroke();
  }
}
/** 由 a 到 b 的方形桿件（機臂）。 */
function shadedBeam(ctx, cam, W, a, b, w, h, rgbBase) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const L = Math.hypot(...d) || 1;
  const side = [d[2] / L, 0, -d[0] / L];
  shadedBox(ctx, cam, W, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [d[0] / 2, d[1] / 2, d[2] / 2], [0, h / 2, 0], [side[0] * w / 2, 0, side[2] * w / 2], rgbBase, 0.4);
}
const SUN_DIR = [Math.sin(SUN.az), Math.cos(SUN.az)];

function groundShadow(ctx, cam, x, z, r, height, alpha) {
  const ox = x - SUN_DIR[0] * height * SHADOW_K * 0.5, oz = z - SUN_DIR[1] * height * SHADOW_K * 0.5;
  const ring = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return [ox + Math.cos(a) * r * (1 + 0.5 * Math.abs(SUN_DIR[0])), 0.03, oz + Math.sin(a) * r * (1 + 0.5 * Math.abs(SUN_DIR[1]))]; });
  ctx.beginPath();
  if (poly3(ctx, cam, ring)) { ctx.fillStyle = `rgba(20,30,10,${alpha})`; ctx.fill(); }
}

function drawTree(ctx, cam, o, d) {
  const fog = fogAt(d);
  const lw = (m, z) => Math.max(1, (cam.f * m) / z);
  groundShadow(ctx, cam, o.x, o.z, o.h * 0.3, o.h * 0.7, 0.28 * (1 - fog));
  const base = pt(cam, [o.x, 0, o.z]), top = pt(cam, [o.x, o.h * 0.45, o.z]);
  if (base && top) {
    ctx.beginPath(); ctx.strokeStyle = rgb(mix([84, 62, 40], FOG.rgb, fog)); ctx.lineWidth = lw(o.h * 0.04, base.z); ctx.lineCap = 'round';
    ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
  }
  // 樹冠：幾團有光影的球
  const r = o.h * 0.26;
  const blobs = [[0, o.h * 0.55, 0, 1], [-r * 0.45, o.h * 0.7, r * 0.2, 0.8], [r * 0.4, o.h * 0.72, -r * 0.2, 0.78], [0, o.h * 0.86, 0, 0.62]];
  const tone = o.tone ?? 0;
  const dark = mix([34 + tone * 10, 70 + tone * 8, 30], FOG.rgb, fog), lite = mix([96 + tone * 14, 140, 62], FOG.rgb, fog);
  for (const [bx, by, bz, s] of blobs) {
    const c = pt(cam, [o.x + bx, by, o.z + bz]);
    if (!c) continue;
    const rr = (cam.f * r * s) / c.z;
    if (rr < 0.6) continue;
    const gr = ctx.createRadialGradient(c.x - rr * 0.35, c.y - rr * 0.4, rr * 0.1, c.x, c.y, rr);
    gr.addColorStop(0, rgb(lite)); gr.addColorStop(1, rgb(dark));
    ctx.beginPath(); ctx.fillStyle = gr; ctx.arc(c.x, c.y, rr, 0, Math.PI * 2); ctx.fill();
  }
}

export function drawWorld(ctx, cam, scene, sim, opts = {}) {
  const lw = (m, z) => Math.max(1, Math.min(14, (cam.f * m) / z));
  if (opts.terrain === 'indoor') drawIndoor(ctx, cam, lw);
  else {
  const tex = getTextures();
  withRoll(ctx, cam, (R) => {
    const yh = drawSky(ctx, cam, tex, R);
    drawGround(ctx, cam, tex, opts.terrain ?? 'grass', R, yh);
  });
  }

  if (opts.terrain === 'indoor') { /* 室內球場：不畫起降平台，起飛區畫在底線中央 */ }
  else if (sim.model.wing) drawRunway(ctx, cam, lw);
  // 起降平台（大小隨機型縮放）
  else {
  const P = Math.min(2, Math.max(0.35, (sim.model.wheelbase / 1000) * 4));
  const sq = (r, y) => [[-r, y, -r], [r, y, -r], [r, y, r], [-r, y, r]];
  ctx.beginPath();
  if (poly3(ctx, cam, sq(P, 0.01))) { ctx.fillStyle = '#3a3e45'; ctx.fill(); }
  ctx.beginPath();
  if (poly3(ctx, cam, sq(P * 0.95, 0.012))) { ctx.fillStyle = '#2b2f36'; ctx.fill(); }
  const pc = pt(cam, [0, 0, 0]);
  ctx.beginPath(); ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = pc ? lw(0.06 * P, pc.z) : 3;
  const q = P * 0.4, r5 = P * 0.5;
  line3(ctx, cam, [-q, 0.02, -r5], [-q, 0.02, r5]); line3(ctx, cam, [q, 0.02, -r5], [q, 0.02, r5]); line3(ctx, cam, [-q, 0.02, 0], [q, 0.02, 0]);
  ctx.stroke();
  }

  // 球場圍網（先畫，當作背景結構）
  const arena = scene.find((o) => o.type === 'arena');
  if (arena) drawArena(ctx, cam, arena, lw);

  // 物件（由遠到近）
  const sorted = scene.filter((o) => o.type !== 'arena').map((o) => ({ o, d: toCam(cam, [o.x, o.cy ?? 1, o.z])[2] })).filter((e) => e.d > NEAR && e.d < 1200).sort((a, b) => b.d - a.d);
  for (const { o, d } of sorted) {
    const fog = fogAt(d);
    if (o.type === 'tree') {
      drawTree(ctx, cam, o, d);
    } else if (o.type === 'pole') {
      groundShadow(ctx, cam, o.x, o.z, 0.15, o.h, 0.2 * (1 - fog));
      ctx.beginPath(); ctx.strokeStyle = rgb(mix([232, 232, 232], FOG.rgb, fog)); ctx.lineWidth = lw(0.12, d);
      line3(ctx, cam, [o.x, 0, o.z], [o.x, o.h, o.z]); ctx.stroke();
      ctx.beginPath(); ctx.strokeStyle = rgb(mix([228, 87, 46], FOG.rgb, fog));
      line3(ctx, cam, [o.x, o.h - 1, o.z], [o.x, o.h, o.z]); ctx.stroke();
    } else if (o.type === 'ring') {
      drawRing(ctx, cam, o, d, lw, opts.nextGate === o, !!opts.nextGate);
    } else if (o.type === 'gate') {
      const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      const p = (dx, dy) => [o.x + dx * c, o.y + dy, o.z - dx * s];
      const a = p(-o.w / 2, 0), b = p(o.w / 2, 0), dd = p(-o.w / 2, o.h), e = p(o.w / 2, o.h);
      ctx.beginPath(); ctx.strokeStyle = rgb(mix([210, 210, 210], FOG.rgb, fog), 0.8); ctx.lineWidth = lw(0.05, d);
      line3(ctx, cam, [a[0], 0, a[2]], a); line3(ctx, cam, [b[0], 0, b[2]], b); ctx.stroke();
      // 競速時：下一個門亮綠色，已過的門變暗
      const isNext = opts.nextGate === o;
      const base = isNext ? [60, 255, 120] : opts.nextGate ? [200, 120, 70] : [255, 138, 61];
      ctx.beginPath(); ctx.strokeStyle = rgb(mix(base, FOG.rgb, isNext ? fog * 0.4 : fog)); ctx.lineWidth = lw(o.w * (isNext ? 0.09 : 0.06), d);
      if (isNext) { ctx.shadowColor = '#3cff78'; ctx.shadowBlur = 12; }
      line3(ctx, cam, a, b); line3(ctx, cam, b, e); line3(ctx, cam, e, dd); line3(ctx, cam, dd, a);
      ctx.stroke(); ctx.shadowBlur = 0;
    }
  }
}

/** 室內體育館（F9A-B）：牆面漸層、木地板與燈光，球場與起飛區另外畫。 */
function drawIndoor(ctx, cam, lw) {
  withRoll(ctx, cam, (R) => {
    const { w, h } = cam;
    const g = ctx.createLinearGradient(0, h / 2 - R, 0, h / 2 + R);
    g.addColorStop(0, '#1b2029'); g.addColorStop(0.5, '#3a4250'); g.addColorStop(1, '#222831');
    ctx.fillStyle = g; ctx.fillRect(w / 2 - R, h / 2 - R, 2 * R, 2 * R);
  });
  const S = 14, WALL = 7;
  ctx.beginPath();
  if (poly3(ctx, cam, [[-S, 0, -S], [S, 0, -S], [S, 0, S], [-S, 0, S]])) { ctx.fillStyle = '#8a6a48'; ctx.fill(); }
  // 地板木紋（每 0.5 m 一條）
  ctx.beginPath(); ctx.strokeStyle = 'rgba(60,40,20,0.35)'; ctx.lineWidth = 1;
  for (let x = -S; x <= S; x += 0.5) line3(ctx, cam, [x, 0.005, -S], [x, 0.005, S]);
  ctx.stroke();
  // 體育館四面牆與天花板燈
  const walls = [[[-S, 0, -S], [S, 0, -S]], [[S, 0, -S], [S, 0, S]], [[S, 0, S], [-S, 0, S]], [[-S, 0, S], [-S, 0, -S]]];
  for (const [a, b] of walls) {
    ctx.beginPath();
    if (poly3(ctx, cam, [a, b, [b[0], WALL, b[2]], [a[0], WALL, a[2]]])) { ctx.fillStyle = 'rgba(70,78,92,0.85)'; ctx.fill(); }
  }
  for (const x of [-4, 4]) for (const z of [-6, 0, 6]) {
    const c = pt(cam, [x, WALL - 0.2, z]);
    if (c) { ctx.beginPath(); ctx.fillStyle = 'rgba(255,248,225,0.95)'; ctx.shadowColor = '#fff6d0'; ctx.shadowBlur = 16; ctx.arc(c.x, c.y, Math.max(2, lw(0.35, c.z)), 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; }
  }
}

/** 足球比賽 OSD：比分、本局剩餘時間、隊伍與燈色。 */
export function drawMatchOsd(ctx, w, h, match) {
  ctx.save();
  ctx.font = '700 18px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center'; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 3;
  const t = Math.max(0, match.timeLeft);
  const s = `${match.teamName}  進球 ${match.score}   ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  ctx.strokeText(s, w / 2, 26); ctx.fillStyle = match.over ? '#ffd166' : '#fff'; ctx.fillText(s, w / 2, 26);
  if (match.needReturn) { ctx.font = '700 14px ui-monospace, Menlo, Consolas, monospace'; ctx.strokeText('先飛回己方半場（過中線）才能再得分', w / 2, 48); ctx.fillStyle = '#ffd166'; ctx.fillText('先飛回己方半場（過中線）才能再得分', w / 2, 48); }
  ctx.restore();
}

/** 固定翼跑道：寬 10 m、長 220 m，沿 +z 方向，起點在原點後方。 */
function drawRunway(ctx, cam, lw) {
  const W2 = 5, z0 = -15, z1 = 205;
  ctx.beginPath();
  if (poly3(ctx, cam, [[-W2, 0.01, z0], [W2, 0.01, z0], [W2, 0.01, z1], [-W2, 0.01, z1]])) { ctx.fillStyle = '#4a4d52'; ctx.fill(); }
  ctx.strokeStyle = '#f4f4f0';
  for (let z = z0 + 8; z < z1 - 8; z += 12) {
    const c = pt(cam, [0, 0.02, z]);
    if (!c) continue;
    ctx.beginPath(); ctx.lineWidth = lw(0.25, c.z); line3(ctx, cam, [0, 0.02, z], [0, 0.02, z + 6]); ctx.stroke();
  }
  for (const x of [-W2 + 0.3, W2 - 0.3]) {
    const c = pt(cam, [x, 0.02, 0]);
    ctx.beginPath(); ctx.lineWidth = c ? lw(0.2, c.z) : 1; line3(ctx, cam, [x, 0.02, z0], [x, 0.02, z1]); ctx.stroke();
  }
  // 跑道頭斑馬線
  for (let i = -3; i <= 3; i++) {
    if (!i) continue;
    const x = i * 1.3;
    const c = pt(cam, [x, 0.02, z0 + 3]);
    ctx.beginPath(); ctx.lineWidth = c ? lw(0.6, c.z) : 2; line3(ctx, cam, [x, 0.02, z0 + 1], [x, 0.02, z0 + 6]); ctx.stroke();
  }
}

function drawArena(ctx, cam, a, lw) {
  const hx = a.W / 2, hz = a.L / 2, H = a.H;
  // 場地邊線
  ctx.beginPath(); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;
  const c = [[-hx, 0.02, -hz], [hx, 0.02, -hz], [hx, 0.02, hz], [-hx, 0.02, hz]];
  for (let i = 0; i < 4; i++) line3(ctx, cam, c[i], c[(i + 1) % 4]);
  line3(ctx, cam, [-hx, 0.02, 0], [hx, 0.02, 0]);
  ctx.stroke();
  // 起飛區（F9A-B：底線中央、寬 ≤ 1 m）：紅隊在 −z、藍隊在 +z
  if (a.startW) for (const [sgn, col] of [[-1, 'rgba(230,57,70,0.55)'], [1, 'rgba(52,120,246,0.55)']]) {
    const z0 = sgn * hz, z1 = sgn * (hz - 0.6), x = a.startW / 2;
    ctx.beginPath();
    if (poly3(ctx, cam, [[-x, 0.015, z0], [x, 0.015, z0], [x, 0.015, z1], [-x, 0.015, z1]])) { ctx.fillStyle = col; ctx.fill(); }
  }
  // 圍網：細格線
  ctx.beginPath(); ctx.strokeStyle = 'rgba(30,35,40,0.28)'; ctx.lineWidth = 1;
  const step = a.L > 10 ? 1 : 0.5;
  for (let z = -hz; z <= hz + 1e-6; z += step) for (const x of [-hx, hx]) line3(ctx, cam, [x, 0, z], [x, H, z]);
  for (let x = -hx; x <= hx + 1e-6; x += step) for (const z of [-hz, hz]) line3(ctx, cam, [x, 0, z], [x, H, z]);
  for (let y = step; y < H; y += step) for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; line3(ctx, cam, [p[0], y, p[2]], [q[0], y, q[2]]); }
  for (let x = -hx; x <= hx + 1e-6; x += step) line3(ctx, cam, [x, H, -hz], [x, H, hz]);
  ctx.stroke();
  // 立柱與頂框
  ctx.strokeStyle = 'rgba(40,44,50,0.9)';
  for (const p of c) {
    const pp = pt(cam, [p[0], H / 2, p[2]]);
    ctx.beginPath(); ctx.lineWidth = pp ? lw(0.06, Math.max(0.5, pp.z)) : 2;
    line3(ctx, cam, [p[0], 0, p[2]], [p[0], H, p[2]]); ctx.stroke();
  }
  ctx.beginPath(); ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; line3(ctx, cam, [p[0], H, p[2]], [q[0], H, q[2]]); }
  ctx.stroke();
}

function drawRing(ctx, cam, o, d, lw, isNext, racing) {
  const fog = fogAt(d);
  const N = 36;
  const circle = (r) => Array.from({ length: N }, (_, i) => { const a = (i / N) * Math.PI * 2; return [o.x + Math.cos(a) * r, o.cy + Math.sin(a) * r, o.z]; });
  // 支架
  ctx.beginPath(); ctx.strokeStyle = rgb(mix([60, 64, 70], FOG.rgb, fog)); ctx.lineWidth = lw(0.06, d);
  line3(ctx, cam, [o.x, 0, o.z], [o.x, o.cy - o.outer / 2, o.z]); ctx.stroke();
  ctx.beginPath();
  const base = isNext ? [60, 255, 120] : racing ? [150, 150, 150] : o.team === 'red' ? [230, 57, 70] : [52, 120, 246];
  if (poly3(ctx, cam, circle(o.outer / 2)) && poly3(ctx, cam, circle(o.inner / 2).reverse())) {
    ctx.fillStyle = rgb(mix(base, FOG.rgb, fog * 0.6), 0.95);
    if (isNext) { ctx.shadowColor = '#3cff78'; ctx.shadowBlur = 14; }
    ctx.fill('evenodd'); ctx.shadowBlur = 0;
  }
}

export function drawDrone(ctx, cam, sim) {
  const m = sim.model;
  const span = Math.max(0.12, m.wheelbase / 1000);
  const rad = span / 2;
  const big = m.wheelbase >= 400;
  // 陰影（依太陽方向投射）
  const hgt = sim.pos[1];
  const sx = sim.pos[0] - SUN_DIR[0] * hgt * SHADOW_K, sz = sim.pos[2] - SUN_DIR[1] * hgt * SHADOW_K;
  ctx.beginPath();
  const sh = Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return [sx + Math.cos(a) * rad * 1.1, 0.02, sz + Math.sin(a) * rad * 1.1]; });
  if (poly3(ctx, cam, sh)) { ctx.fillStyle = `rgba(10,20,5,${Math.max(0.04, 0.4 - hgt * 0.012)})`; ctx.fill(); }

  const W = (p) => bodyToWorld(sim, p);
  const center = pt(cam, W([0, 0, 0]));
  if (!center) return;
  const px = (m_) => Math.max(1, (cam.f * m_) / center.z);
  const fillPoly = (pts, color) => { ctx.beginPath(); if (poly3(ctx, cam, pts.map(W))) { ctx.fillStyle = color; ctx.fill(); } };

  if (m.layout === 'plane') return drawPlane(ctx, cam, sim, W, fillPoly, px);
  if (m.layout === 'heli') return drawHeli(ctx, cam, sim, W, fillPoly, px);
  if (m.layout === 'quadplane') {
    fillPoly([[-rad * 2.2, 0, 0.12], [rad * 2.2, 0, 0.12], [rad * 2.1, 0, -0.12], [-rad * 2.1, 0, -0.12]], '#e9edf2');
    fillPoly([[-0.07, 0.05, rad * 1.2], [0.07, 0.05, rad * 1.2], [0.05, 0.05, -rad * 1.4], [-0.05, 0.05, -rad * 1.4]], '#c9d1db');
    fillPoly([[-rad * 0.6, 0.05, -rad * 1.3], [rad * 0.6, 0.05, -rad * 1.3], [rad * 0.5, 0.05, -rad * 1.45], [-rad * 0.5, 0.05, -rad * 1.45]], '#c9d1db');
  }
  const motors = motorLayout(m).filter((x) => x.level !== 'bottom').map((x) => {
    const a = (x.angle * Math.PI) / 180;
    return [Math.sin(a) * rad, 0, Math.cos(a) * rad];
  });
  // 機臂（碳纖維板或白色碳管），有光影的立體桿件
  for (const p of motors) shadedBeam(ctx, cam, W, [0, 0, 0], p, span * (big ? 0.05 : 0.07), span * (big ? 0.05 : 0.025), big ? [70, 74, 80] : [44, 48, 54]);
  // 機身：底板、電子疊層（或大型機的白色機殼）與上方電池
  const bw = rad * 0.32, bl = rad * 0.55;
  shadedBox(ctx, cam, W, [0, 0.005, 0], [bw, 0, 0], [0, span * 0.012, 0], [0, 0, bl], big ? [214, 219, 226] : [40, 44, 50]);
  if (big) shadedBox(ctx, cam, W, [0, span * 0.05, 0], [bw * 0.85, 0, 0], [0, span * 0.04, 0], [0, 0, bl * 0.8], [236, 239, 243], 0.5);
  else {
    shadedBox(ctx, cam, W, [0, span * 0.04, 0], [bw * 0.6, 0, 0], [0, span * 0.025, 0], [0, 0, bl * 0.55], [30, 60, 45]);
    // 電池（熱縮膜深灰＋橘色標籤帶）
    shadedBox(ctx, cam, W, [0, span * 0.1, -bl * 0.05], [bw * 0.62, 0, 0], [0, span * 0.04, 0], [0, 0, bl * 0.75], [38, 42, 48], 0.5);
    shadedBox(ctx, cam, W, [0, span * 0.1, bl * 0.25], [bw * 0.64, 0, 0], [0, span * 0.042, 0], [0, 0, bl * 0.08], [228, 87, 46]);
  }
  // 前方攝影機
  const camPt = pt(cam, W([0, 0.04, bl * 0.9]));
  if (camPt) { ctx.beginPath(); ctx.fillStyle = '#0d0f12'; ctx.arc(camPt.x, camPt.y, px(rad * 0.09), 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.fillStyle = '#4a7fb5'; ctx.arc(camPt.x, camPt.y, px(rad * 0.04), 0, Math.PI * 2); ctx.fill(); }
  // 馬達（有光影的圓柱：底座＋鐘罩）與螺旋槳
  const spin = sim.time * 60;
  const mh = Math.max(0.018, span * 0.07), mrad = rad * 0.11;
  const blades = sim.design.prop?.blades ?? 2;
  motors.forEach((p, i) => {
    shadedCyl(ctx, cam, W, [p[0], 0, p[2]], mrad, mh * 0.45, [150, 158, 168]);
    shadedCyl(ctx, cam, W, [p[0], mh * 0.45, p[2]], mrad * 0.95, mh * 0.55, big ? [52, 56, 62] : [40, 170, 150], 0.6);
    const yP = mh * 1.08;
    const pr = rad * 0.46;
    if (sim.armed) {
      const ring = Array.from({ length: 20 }, (_, k) => { const a = (k / 20) * Math.PI * 2; return W([p[0] + Math.cos(a) * pr, yP, p[2] + Math.sin(a) * pr]); });
      ctx.beginPath();
      if (poly3(ctx, cam, ring)) { ctx.fillStyle = big ? 'rgba(40,44,50,0.22)' : 'rgba(60,120,200,0.2)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1; ctx.stroke(); }
      // 動態模糊的槳葉殘影（扇形）
      const ang = (spin * (i % 2 ? 1 : -1)) % (Math.PI * 2);
      for (let k = 0; k < blades; k++) {
        const a0 = ang + (k / blades) * Math.PI * 2;
        const fan = [W([p[0], yP, p[2]]), ...Array.from({ length: 6 }, (_, q) => { const a = a0 + q * 0.12; return W([p[0] + Math.cos(a) * pr, yP, p[2] + Math.sin(a) * pr]); })];
        ctx.beginPath(); if (poly3(ctx, cam, fan)) { ctx.fillStyle = big ? 'rgba(20,22,26,0.25)' : 'rgba(40,100,180,0.22)'; ctx.fill(); }
      }
    } else {
      // 靜止的槳葉：根部窄、中段寬、槳尖收窄的葉片形狀
      for (let k = 0; k < blades; k++) {
        const a = i * 0.7 + 0.4 + (k / blades) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a), nx = -sa, nz = ca;
        const prof = [[0.12, 0.05], [0.35, 0.11], [0.7, 0.09], [1, 0.03]];
        const P = (t, w) => W([p[0] + ca * pr * t + nx * pr * w, yP, p[2] + sa * pr * t + nz * pr * w]);
        const pts = [...prof.map(([t, w]) => P(t, w)), ...prof.reverse().map(([t, w]) => P(t, -w * 0.7))];
        ctx.beginPath();
        if (poly3(ctx, cam, pts)) { ctx.fillStyle = big ? '#17191c' : 'rgba(47,111,176,0.92)'; ctx.fill(); ctx.strokeStyle = big ? '#33373d' : 'rgba(170,205,240,0.8)'; ctx.lineWidth = 0.8; ctx.stroke(); }
      }
    }
    const hub = pt(cam, W([p[0], yP, p[2]]));
    if (hub) { ctx.beginPath(); ctx.fillStyle = '#c9d0d8'; ctx.arc(hub.x, hub.y, Math.max(1, px(mrad * 0.35)), 0, Math.PI * 2); ctx.fill(); }
  });
  // 尾燈：左紅右綠（航行燈慣例）
  const blink = Math.floor(sim.time * 2) % 2 === 0;
  [[-1, '#ff3b3b'], [1, '#3bff7a']].forEach(([sgn, col]) => {
    const l = pt(cam, W([sgn * bw, 0.02, -bl]));
    if (l && (blink || sgn > 0 || !sim.armed)) { ctx.beginPath(); ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 8; ctx.arc(l.x, l.y, Math.max(1.5, px(rad * 0.04)), 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; }
  });
  // 無人機足球：球形保護籠與外圈 LED
  if (m.rules) {
    const RC = m.rules.cageMm / 2000;
    const c = pt(cam, sim.pos);
    if (c) {
      const rr = (cam.f * RC) / c.z;
      ctx.beginPath(); ctx.strokeStyle = 'rgba(225,232,240,0.7)'; ctx.lineWidth = Math.max(1, rr * 0.03);
      ctx.arc(c.x, c.y, rr, 0, Math.PI * 2); ctx.stroke();
      // 經線（隨偏航轉動）與 LED 赤道環
      for (const k of [0, 1, 2]) {
        const a0 = sim.yaw + (k * Math.PI) / 3;
        const merid = Array.from({ length: 24 }, (_, i) => { const t = (i / 24) * Math.PI * 2; return [sim.pos[0] + Math.cos(t) * RC * Math.sin(a0), sim.pos[1] + Math.sin(t) * RC, sim.pos[2] + Math.cos(t) * RC * Math.cos(a0)]; });
        ctx.beginPath(); ctx.strokeStyle = 'rgba(225,232,240,0.35)'; ctx.lineWidth = Math.max(1, rr * 0.02);
        if (poly3(ctx, cam, merid)) ctx.stroke();
      }
      const ring = Array.from({ length: 40 }, (_, i) => { const t = (i / 40) * Math.PI * 2; return W([Math.cos(t) * RC * 0.97, 0, Math.sin(t) * RC * 0.97]); });
      ctx.beginPath(); ctx.strokeStyle = sim.ledColor ?? 'rgba(255,77,94,0.9)'; ctx.lineWidth = Math.max(1.5, rr * 0.05);
      ctx.setLineDash([Math.max(1, rr * 0.05), Math.max(2, rr * 0.08)]);
      if (poly3(ctx, cam, ring)) ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function navLights(ctx, cam, sim, W, px, left, right, size) {
  const blink = Math.floor(sim.time * 2) % 2 === 0;
  [[left, '#ff3b3b'], [right, '#3bff7a']].forEach(([p, col], i) => {
    const l = pt(cam, W(p));
    if (l && (blink || i || !sim.armed)) { ctx.beginPath(); ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 8; ctx.arc(l.x, l.y, Math.max(1.5, px(size)), 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; }
  });
}

/** 固定翼教練機：上單翼、機身、尾翼與機頭螺旋槳（機身座標：x 右、y 上、z 前）。 */
function drawPlane(ctx, cam, sim, W, fillPoly, px) {
  const S = sim.model.wing.span / 2;
  const L = S * 1.45; // 機身長約為翼展的 0.72 倍
  const c = S * 0.3;  // 翼弦
  // 水平尾翼（先畫，在機身後方）
  fillPoly([[-S * 0.32, 0.02, -L * 0.42], [S * 0.32, 0.02, -L * 0.42], [S * 0.28, 0.02, -L * 0.55], [-S * 0.28, 0.02, -L * 0.55]], '#e7ebef');
  fillPoly([[-S * 0.32, 0.022, -L * 0.5], [S * 0.32, 0.022, -L * 0.5], [S * 0.28, 0.022, -L * 0.55], [-S * 0.28, 0.022, -L * 0.55]], '#e4572e');
  // 機身：前粗後細的兩段立體方塊（白色泡棉）與座艙罩
  shadedBox(ctx, cam, W, [0, 0.01, L * 0.22], [0.06, 0, 0], [0, 0.06, 0], [0, 0, L * 0.28], [236, 239, 243], 0.5);
  shadedBeam(ctx, cam, W, [0, 0.02, -L * 0.06], [0, 0.03, -L * 0.55], 0.06, 0.06, [228, 232, 237]);
  shadedBox(ctx, cam, W, [0, 0.075, L * 0.24], [0.04, 0, 0], [0, 0.02, 0], [0, 0, L * 0.1], [50, 80, 110], 0.8);
  // 主翼（上單翼，略帶上反角）
  const dih = S * 0.05;
  // 左右半翼：有厚度的立體翼面（略帶上反角）
  for (const sg of [-1, 1]) shadedBox(ctx, cam, W, [sg * S / 2, 0.1 + dih / 2, 0], [sg * S / 2, dih / 2, 0], [0, 0.012, 0], [0, 0, c * 0.47], [246, 247, 249], 0.4);
  // 翼尖色帶與副翼
  fillPoly([[S * 0.82, 0.114 + dih * 0.82, c * 0.47], [S, 0.114 + dih, c * 0.47], [S, 0.114 + dih, -c * 0.47], [S * 0.82, 0.114 + dih * 0.82, -c * 0.47]], '#e4572e');
  fillPoly([[-S * 0.82, 0.114 + dih * 0.82, c * 0.47], [-S, 0.114 + dih, c * 0.47], [-S, 0.114 + dih, -c * 0.47], [-S * 0.82, 0.114 + dih * 0.82, -c * 0.47]], '#e4572e');
  // 垂直尾翼
  fillPoly([[0, 0.03, -L * 0.36], [0, 0.03, -L * 0.55], [0, 0.26, -L * 0.56], [0, 0.24, -L * 0.48]], '#e4572e');
  // 起落架：鼻輪與主輪
  for (const p of [[0, -0.13, L * 0.38], [-0.12, -0.13, 0], [0.12, -0.13, 0]]) {
    const a = pt(cam, W([p[0] * 0.3, -0.03, p[2]])), b = pt(cam, W(p));
    if (!a || !b) continue;
    ctx.beginPath(); ctx.strokeStyle = '#2a2d33'; ctx.lineWidth = px(0.012); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.beginPath(); ctx.fillStyle = '#15171a'; ctx.arc(b.x, b.y, px(0.035), 0, Math.PI * 2); ctx.fill();
  }
  // 機頭螺旋槳
  const hub = W([0, 0, L * 0.52]);
  const pr = (sim.design.prop.d * 0.0254) / 2;
  if (sim.armed && sim.throttle.value > 0.02) {
    const ring = Array.from({ length: 18 }, (_, k) => { const a = (k / 18) * Math.PI * 2; return W([Math.cos(a) * pr, Math.sin(a) * pr, L * 0.52]); });
    ctx.beginPath(); if (poly3(ctx, cam, ring)) { ctx.fillStyle = 'rgba(210,215,222,0.25)'; ctx.fill(); }
  } else {
    ctx.beginPath(); ctx.strokeStyle = '#1b1e22'; ctx.lineWidth = px(0.02);
    line3(ctx, cam, W([-pr, 0, L * 0.52]), W([pr, 0, L * 0.52])); ctx.stroke();
  }
  const h = pt(cam, hub);
  if (h) { ctx.beginPath(); ctx.fillStyle = '#d9dde3'; ctx.arc(h.x, h.y, px(0.025), 0, Math.PI * 2); ctx.fill(); }
  navLights(ctx, cam, sim, W, px, [-S, 0.1 + dih, 0], [S, 0.1 + dih, 0], 0.025);
}

/** 直升機：機身＋機頭罩、尾管、主旋翼與尾旋翼。 */
function drawHeli(ctx, cam, sim, W, fillPoly, px) {
  const R = (sim.design.prop.d * 0.0254) / 2;
  const spin = sim.armed ? sim.time * 40 : 0.6;
  // 起落架滑橇
  for (const sx of [-0.08, 0.08]) {
    ctx.beginPath(); ctx.strokeStyle = '#2a2d33'; ctx.lineWidth = px(0.012);
    line3(ctx, cam, W([sx, -0.12, 0.17]), W([sx, -0.12, -0.13])); ctx.stroke();
  }
  // 尾管（碳管）與尾翼
  shadedBeam(ctx, cam, W, [0, 0.02, -0.08], [0, 0.03, -R * 1.15], 0.022, 0.022, [38, 42, 48]);
  fillPoly([[-0.06, 0.03, -R * 0.95], [0.06, 0.03, -R * 0.95], [0.05, 0.03, -R * 1.02], [-0.05, 0.03, -R * 1.02]], '#e4572e');
  fillPoly([[0, 0.03, -R * 1.1], [0, 0.03, -R * 1.18], [0, 0.11, -R * 1.2], [0, 0.1, -R * 1.12]], '#e4572e');
  // 主框架（碳纖側板）、電池與機頭罩（立體）
  shadedBox(ctx, cam, W, [0, -0.03, 0.02], [0.04, 0, 0], [0, 0.04, 0], [0, 0, 0.11], [44, 48, 54]);
  shadedBox(ctx, cam, W, [0, -0.07, 0.05], [0.03, 0, 0], [0, 0.02, 0], [0, 0, 0.07], [38, 42, 48], 0.5);
  shadedBox(ctx, cam, W, [0, 0.03, 0.1], [0.055, 0, 0], [0, 0.04, 0], [0, 0, 0.11], [228, 87, 46], 0.6);
  shadedBox(ctx, cam, W, [0, 0.045, 0.19], [0.04, 0, 0], [0, 0.03, 0], [0, 0, 0.035], [34, 48, 62], 0.9);
  // 主軸與主旋翼
  const top = W([0, 0.16, 0]);
  const base = pt(cam, W([0, 0.06, 0])), tp = pt(cam, top);
  if (base && tp) { ctx.beginPath(); ctx.strokeStyle = '#8a929c'; ctx.lineWidth = px(0.012); ctx.moveTo(base.x, base.y); ctx.lineTo(tp.x, tp.y); ctx.stroke(); }
  if (sim.armed) {
    const ring = Array.from({ length: 28 }, (_, k) => { const a = (k / 28) * Math.PI * 2; return W([Math.cos(a) * R, 0.16, Math.sin(a) * R]); });
    ctx.beginPath(); if (poly3(ctx, cam, ring)) { ctx.fillStyle = 'rgba(200,208,218,0.2)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1; ctx.stroke(); }
  }
  ctx.beginPath(); ctx.strokeStyle = sim.armed ? 'rgba(25,25,25,0.4)' : '#16191d'; ctx.lineWidth = px(0.03);
  line3(ctx, cam, W([Math.cos(spin) * R, 0.16, Math.sin(spin) * R]), W([-Math.cos(spin) * R, 0.16, -Math.sin(spin) * R])); ctx.stroke();
  // 尾旋翼（垂直的小圓盤，在尾管左側）
  const tr = R * 0.17, tz = -R * 1.15;
  if (sim.armed) {
    const ring = Array.from({ length: 14 }, (_, k) => { const a = (k / 14) * Math.PI * 2; return W([-0.03, 0.03 + Math.sin(a) * tr, tz + Math.cos(a) * tr]); });
    ctx.beginPath(); if (poly3(ctx, cam, ring)) { ctx.fillStyle = 'rgba(200,208,218,0.3)'; ctx.fill(); }
  } else {
    ctx.beginPath(); ctx.strokeStyle = '#16191d'; ctx.lineWidth = px(0.015);
    line3(ctx, cam, W([-0.03, 0.03 + tr, tz]), W([-0.03, 0.03 - tr, tz])); ctx.stroke();
  }
  navLights(ctx, cam, sim, W, px, [-0.07, 0, -0.05], [0.07, 0, -0.05], 0.012);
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
  const mode = sim.model.wing ? 'FBWA' : sim.mode === 'fw' ? 'FBWB' : sim.mode === 'transition' ? 'TRANS' : sim.acro ? 'ACRO' : sim.altHold ? 'ALTHOLD' : 'ANGLE';
  if (sim.wind?.on && t.wind) {
    // 風速與風向（箭頭指向風吹去的方向，相對機頭）
    const ws = Math.hypot(t.wind[0], t.wind[2]);
    const a = Math.atan2(t.wind[0], t.wind[2]) - sim.yaw;
    txt(`WIND ${ws.toFixed(1)}m/s`, 16, h - 44, 14);
    ctx.save(); ctx.translate(150, h - 49); ctx.rotate(a);
    ctx.beginPath(); ctx.strokeStyle = '#9fe8ff'; ctx.lineWidth = 2.5;
    ctx.moveTo(0, 8); ctx.lineTo(0, -8); ctx.moveTo(-5, -3); ctx.lineTo(0, -8); ctx.lineTo(5, -3); ctx.stroke();
    ctx.restore(); ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 3;
  }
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

/** 競速 OSD（右上角，接在距離下方）：圈數、本圈時間、最佳圈、下一個門的方向。 */
export function drawRaceOsd(ctx, w, h, race, info) {
  const font = (px) => `700 ${px}px ui-monospace, Menlo, Consolas, monospace`;
  const txt = (s, x, y, size, color = '#fff') => {
    ctx.font = font(size); ctx.textAlign = 'right'; ctx.strokeText(s, x, y); ctx.fillStyle = color; ctx.fillText(s, x, y);
  };
  ctx.save();
  ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 3;
  const n = race.gates.length;
  const x = w - 16;
  txt(`LAP ${race.lap + (race.lapStart == null ? 0 : 1)} GATE ${race.next + 1}/${n}`, x, 124, 14, '#3cff78');
  txt(`${info.lapTime.toFixed(2)}s`, x, 146, 16);
  if (race.best != null) txt(`BEST ${race.best.toFixed(2)}s`, x, 166, 13, '#ffd166');
  const { bearing, dist, dy } = info.next;
  const cy = race.best != null ? 192 : 172;
  txt(`${dist.toFixed(0)}m${dy > 1 ? '↑' : dy < -1 ? '↓' : ''}`, x - 26, cy + 5, 13);
  // 下一個門的方向箭頭（朝上 = 正前方）
  ctx.translate(x - 10, cy); ctx.rotate(bearing);
  ctx.beginPath(); ctx.fillStyle = '#3cff78';
  ctx.moveTo(0, -10); ctx.lineTo(7, 6); ctx.lineTo(0, 1); ctx.lineTo(-7, 6); ctx.closePath();
  ctx.stroke(); ctx.fill();
  ctx.restore();
}
