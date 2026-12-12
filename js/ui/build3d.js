// 組裝畫面的 3D 模型（three.js）：可拖曳旋轉、滾輪／雙指縮放、點選零件安裝或拆下，
// 並可展開為爆炸圖。幾何以與俯視圖相同的座標單位建立（馬達半徑 105），
// 俯視圖的 (x, y) 對應 3D 的 (x, z)，機頭朝 −z，y 軸朝上。

import * as THREE from '../vendor/three/three.module.min.js';
import { motorPositions } from './drone-svg.js';
import { PROPS } from '../data/catalog.js';

const DUCTED = new Set(['whoop', 'cine3']);

/* ---------- 材質 ---------- */

const MAT = {
  carbon: { color: 0x2b3038, roughness: 0.55, metalness: 0.2 },
  white: { color: 0xe6eaef, roughness: 0.45, metalness: 0.05 },
  grey: { color: 0x8e99a6, roughness: 0.5, metalness: 0.3 },
  metal: { color: 0xa9b2bc, roughness: 0.3, metalness: 0.8 },
  bell: { color: 0x37d0b5, roughness: 0.35, metalness: 0.6 },
  pcb: { color: 0x1d5a3c, roughness: 0.6, metalness: 0.1 },
  pcbBlue: { color: 0x1f3f74, roughness: 0.6, metalness: 0.1 },
  chip: { color: 0x111418, roughness: 0.4, metalness: 0.2 },
  battery: { color: 0x3a3f46, roughness: 0.5, metalness: 0.1 },
  label: { color: 0xf2c14e, roughness: 0.5, metalness: 0.0 },
  prop: { color: 0x2f6fb0, roughness: 0.4, metalness: 0.0, transparent: true, opacity: 0.92 },
  propDark: { color: 0x15181c, roughness: 0.35, metalness: 0.2 },
  orange: { color: 0xe4572e, roughness: 0.5, metalness: 0.0 },
  lens: { color: 0x4a7fb5, roughness: 0.1, metalness: 0.6 },
  cage: { color: 0xd8e1ea, roughness: 0.5, metalness: 0.0 },
  led: { color: 0xff4d5e, roughness: 0.4, metalness: 0.0, emissive: 0xff2236, emissiveIntensity: 0.9 },
  ledRear: { color: 0xffffff, roughness: 0.4, metalness: 0.0, emissive: 0xffffff, emissiveIntensity: 0.6 },
  tank: { color: 0xf1f3f5, roughness: 0.3, metalness: 0.0, transparent: true, opacity: 0.85 },
  parcel: { color: 0xb7864d, roughness: 0.8, metalness: 0.0 },
};
const GHOST = new THREE.MeshBasicMaterial({ color: 0x7f97ad, transparent: true, opacity: 0.16, depthWrite: false });
const GHOST_EDGE = new THREE.LineBasicMaterial({ color: 0x8fb3d1, transparent: true, opacity: 0.35 });

/* ---------- 幾何小工具 ---------- */

function mesh(geo, matKey) {
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(MAT[matKey]));
  m.userData.base = m.material;
  m.userData.emis = m.material.emissive.getHex();
  return m;
}
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(r, h, mat, x = 0, y = 0, z = 0, seg = 24, rTop = r) {
  const m = mesh(new THREE.CylinderGeometry(rTop, r, h, seg), mat);
  m.position.set(x, y, z);
  return m;
}
/** 兩點間的長方體（機臂、桿件） */
function beam(a, b, w, h, mat) {
  const dx = b[0] - a[0], dz = b[2] - a[2], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy, dz);
  const m = box(w, h, len, mat, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.lookAt(b[0], b[1], b[2]);
  return m;
}
function group(...children) {
  const g = new THREE.Group();
  children.forEach((c) => c && g.add(c));
  return g;
}

/* ---------- 由機型資料建立零件 ---------- */

/** 回傳 { parts: Map<partId, { pieces: [{ obj, dir: Vector3 }], name }> , root } */
export function buildDrone(model, sel) {
  const root = new THREE.Group();
  const parts = new Map();
  const exists = (id) => model.parts.some((p) => p.id === id);
  const add = (id, obj, dir = [0, 0, 0]) => {
    if (!exists(id)) return;
    const p = model.parts.find((x) => x.id === id);
    if (!parts.has(id)) parts.set(id, { pieces: [], name: p.name });
    obj.traverse((o) => { o.userData.partId = id; });
    obj.userData.home = obj.position.clone();
    root.add(obj);
    parts.get(id).pieces.push({ obj, dir: new THREE.Vector3(...dir).multiplyScalar(soccer ? 1 : 1.5) });
  };

  const big = model.wheelbase > 600;
  const soccer = !!model.rules;
  if (model.layout === 'plane' || model.layout === 'heli') {
    (model.layout === 'plane' ? buildPlane : buildHeli)(add, sel);
    return { root, parts };
  }
  const R = model.layout === 'quadplane' ? 95 : 105;
  const motors = motorPositions(model, R).map((m) => ({ ...m, z: m.y, lvl: m.level === 'bottom' ? -1 : m.level === 'top' ? 1 : 0 }));
  const upper = motors.filter((m) => m.lvl >= 0);
  const prop = PROPS[sel?.prop ?? model.defaults.prop];
  const propR = model.layout === 'hex6x' ? 50 : model.layout === 'x8coax' ? 58 : model.layout === 'quadplane' ? 46 : DUCTED.has(model.id) ? 42 : 56;
  const frameMat = big || model.id === 'trainer' ? 'white' : 'carbon';
  const body = big ? 44 : 30;
  const radial = (m, k, up = 0) => { const l = Math.hypot(m.x, m.z) || 1; return [(m.x / l) * k, up, (m.z / l) * k]; };

  // 機架
  if (model.layout === 'quadplane') {
    add('frame', group(
      box(22, 26, 250, 'white', 0, 6, 5),
      mesh(new THREE.SphereGeometry(13, 20, 12), 'white'),
      box(100, 4, 22, 'white', 0, 8, 128),
      box(4, 40, 26, 'white', 0, 30, 128),
    ), [0, -30, 0]);
    root.children.at(-1).children[1].position.set(0, 6, -120);
    add('wings', box(340, 5, 34, 'white', 0, 18, 6), [0, 60, 0]);
    add('booms', group(...[-1, 1].map((s) => box(8, 8, 190, 'carbon', s * 68, 12, 0))), [0, 30, 0]);
    add('pusher', group(cyl(9, 16, 'metal', 0, 0, 0).rotateX(Math.PI / 2), box(70, 1.5, 6, 'propDark', 0, 0, 10)), [0, 0, 70]);
    root.children.at(-1).position.set(0, 6, 140); root.children.at(-1).userData.home = root.children.at(-1).position.clone();
    add('airspeed', cyl(1.8, 26, 'metal', 16, 10, -134).rotateX(Math.PI / 2), [0, 0, -50]);
    add('servos', group(box(12, 6, 8, 'chip', -120, 22, 12), box(12, 6, 8, 'chip', 120, 22, 12)), [0, 50, 0]);
  } else if (model.id === 'crazyflie') {
    add('pcb', group(box(68, 2.5, 68, 'pcbBlue', 0, 0, 0), ...upper.map((m) => beam([0, 0, 0], [m.x * 0.6, 0, m.z * 0.6], 10, 2.5, 'pcbBlue')), box(14, 3, 14, 'chip', 0, 2.5, 0)), [0, 0, 0]);
    add('mounts', group(...upper.map((m) => group(box(12, 10, 12, 'white', m.x * 0.6, 0, m.z * 0.6), beam([m.x * 0.6, 0, m.z * 0.6], [m.x, 0, m.z], 6, 6, 'white')))), [0, -20, 0]);
  } else {
    const frame = group(
      ...upper.map((m) => beam([0, 0, 0], [m.x, 0, m.z], big ? 14 : 12, big ? 12 : 5, frameMat)),
      box(body * 2, 3, body * 2.6, frameMat, 0, 0, 0),
      box(body * 1.7, 2.5, body * 2.2, frameMat, 0, 26, 0),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => cyl(1.6, 26, 'metal', sx * body * 0.7, 13, sz * body * 0.9, 8)),
      ...(DUCTED.has(model.id) ? upper.map((m) => { const d = mesh(new THREE.CylinderGeometry(propR + 6, propR + 6, 16, 40, 1, true), frameMat); d.material.side = THREE.DoubleSide; d.position.set(m.x, 8, m.z); return d; }) : []),
    );
    add(exists('frame') ? 'frame' : 'board', frame, [0, -30, 0]);
  }

  // 馬達（含 X8 下層倒裝）
  for (const m of motors) {
    const r = big ? 13 : model.wheelbase < 120 ? 7 : 10;
    const flip = m.lvl < 0 ? -1 : 1;
    const g = group(cyl(r, r * 0.9, 'metal', 0, flip * r * 0.45, 0), cyl(r * 0.92, r * 0.7, 'bell', 0, flip * r * 1.2, 0), cyl(1.5, r * 0.6, 'metal', 0, flip * r * 1.8, 0, 8));
    g.position.set(m.x, m.lvl < 0 ? -4 : 2, m.z);
    add('motors', g, radial(m, 45, flip * 20));
  }

  // 螺旋槳
  const blades = prop?.blades ?? 2;
  const propMat = big ? 'propDark' : 'prop';
  for (const m of motors) {
    const r = big ? 13 : model.wheelbase < 120 ? 7 : 10;
    const flip = m.lvl < 0 ? -1 : 1;
    const g = new THREE.Group();
    for (let i = 0; i < blades; i++) {
      const b = box(propR * 0.95, 1.2, Math.max(4, propR * 0.16), propMat, propR * 0.47, 0, 0);
      b.rotation.x = 0.18 * (m.dir === 'CW' ? 1 : -1);
      const holder = new THREE.Group(); holder.add(b); holder.rotation.y = (i / blades) * Math.PI * 2 + 0.4;
      g.add(holder);
    }
    g.add(cyl(r * 0.45, 4, propMat));
    g.position.set(m.x, (m.lvl < 0 ? -4 : 2) + flip * (r * 2.2), m.z);
    add('props', g, [0, flip * 90, 0]);
  }

  // 電調
  const escPart = model.parts.find((p) => p.id === 'esc' || p.id === 'mosfet');
  if (escPart) {
    if (escPart.qty === 'motors') add(escPart.id, group(...upper.map((m) => { const e = box(16, 5, 26, 'chip', m.x * 0.55, -6, m.z * 0.55); e.lookAt(0, -6, 0); return e; })), [0, -40, 0]);
    else add(escPart.id, group(box(38, 3, 38, 'pcb', 0, 7, 0), ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(6, 2, 6, 'chip', sx * 9, 9.5, sz * 9)))), [0, 35, 0]);
  }
  if (exists('pdb')) add('pdb', group(box(48, 3, 48, 'pcb', 0, 5, 0), box(10, 4, 18, 'chip', 14, 8, 0)), [0, 22, 0]);
  const fcId = ['fc', 'aio', 'board'].find(exists);
  if (fcId) {
    const fc = group(box(30, 2.5, 30, fcId === 'board' ? 'pcbBlue' : 'pcb', 0, 0, 0), box(10, 2, 10, 'chip', 0, 2, 0), box(4, 2, 8, 'orange', 0, 2, -11));
    fc.position.set(0, big ? 14 : 14, 0);
    add(fcId, fc, [0, 75, 0]);
  }
  if (exists('rx')) add('rx', box(12, 4, 9, 'chip', -16, 20, 20), [-50, 60, 0]);
  if (exists('vtx')) add('vtx', group(box(18, 5, 16, 'chip', 14, 20, 22), box(10, 1, 10, 'metal', 14, 23, 22)), [55, 60, 0]);
  if (exists('antenna')) add('antenna', group(cyl(1.5, 26, 'chip', 14, 30, 40, 8).rotateX(-0.6), mesh(new THREE.SphereGeometry(5, 12, 8), 'chip')), [40, 80, 40]);
  if (exists('antenna')) { const a = parts.get('antenna').pieces[0].obj; a.children[1].position.set(14, 41, 48); }
  if (exists('cam')) {
    const cam = group(box(20, 18, 16, 'chip', 0, 0, 0), cyl(6, 8, 'lens', 0, 0, -11).rotateX(Math.PI / 2));
    cam.position.set(0, 14, model.wheelbase < 120 ? -26 : -46); cam.rotation.x = 0.35;
    add('cam', cam, [0, 20, -70]);
  }
  if (exists('canopy')) { const c = mesh(new THREE.SphereGeometry(26, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), 'orange'); c.scale.set(0.8, 0.7, 1.3); c.position.set(0, 4, -4); c.material.transparent = true; c.material.opacity = 0.9; add('canopy', c, [0, 110, 0]); }
  if (exists('camera')) add('camera', group(box(32, 22, 30, 'chip', 0, 0, 0), cyl(8, 10, 'lens', 0, 0, -18).rotateX(Math.PI / 2)), model.id === 'cine3' ? [0, 40, -60] : [0, -70, 0]);
  if (exists('camera')) { const c = parts.get('camera').pieces[0].obj; c.position.set(0, model.id === 'cine3' ? 30 : -40, model.id === 'cine3' ? -62 : 40); c.userData.home = c.position.clone(); }
  if (exists('gimbal')) add('gimbal', group(mesh(new THREE.SphereGeometry(18, 16, 12), 'grey'), box(8, 30, 8, 'grey', 0, 18, 0)), [0, -50, 0]);
  if (exists('gimbal')) { const gb = parts.get('gimbal').pieces[0].obj; gb.position.set(0, -24, 44); gb.userData.home = gb.position.clone(); if (exists('camera')) { const c = parts.get('camera').pieces[0].obj; c.position.set(0, -26, 44); c.userData.home = c.position.clone(); } }
  if (exists('gps')) add('gps', group(cyl(1.5, 40, 'metal', 0, 20, 0, 8), cyl(12, 6, 'white', 0, 42, 0)), [0, 110, 0]);
  if (exists('gps')) { const g = parts.get('gps').pieces[0].obj; g.position.set(0, 26, -32 * (big ? 1 : 0.6)); g.userData.home = g.position.clone(); }
  if (exists('rtk')) add('rtk', group(cyl(1.5, 50, 'metal', 0, 25, 0, 8), cyl(16, 8, 'white', 0, 52, 0)), [0, 130, 0]);
  if (exists('rtk')) { const g = parts.get('rtk').pieces[0].obj; g.position.set(0, 26, -46); g.userData.home = g.position.clone(); }
  if (exists('deck')) add('deck', box(30, 2, 30, 'pcbBlue', 0, 12, 0), [0, 60, 0]);
  const under = { winch: [36, 18, 22, 0, -24, 30, 'chip'], chute: [28, 26, 28, 0, 34, -50, 'orange'], parcel: [52, 36, 40, 0, -80, 50, 'parcel'], radar: [20, 10, 14, 0, -16, -70, 'chip'], pump: [36, 14, 18, 0, -30, 30, 'chip'], tank: [90, 70, 70, 0, -60, 0, 'tank'] };
  for (const [id, [w, h, d, x, y, z, mat]] of Object.entries(under)) if (exists(id)) add(id, box(w, h, d, mat, x, y, z), [0, id === 'chute' ? 80 : -70, 0]);

  // 電池
  if (exists('battery')) {
    const tiny = model.wheelbase < 120;
    const b = group(box(tiny ? 14 : 36, tiny ? 8 : 22, tiny ? 30 : 58, 'battery'), box(tiny ? 14.5 : 36.5, 3, tiny ? 8 : 14, 'label', 0, 0, 0));
    b.position.set(0, model.id === 'crazyflie' ? 6 : tiny ? -8 : big ? -24 : 44, 0);
    add('battery', b, [0, model.id === 'crazyflie' ? 70 : tiny || big ? -80 : soccer ? 150 : 105, 0]);
  }

  // 無人機足球：LED 燈條、後方燈、球形保護籠（上下兩半各自展開）
  if (soccer) {
    const RC = 168;
    const ring = mesh(new THREE.TorusGeometry(RC - 6, 2.2, 8, 96), 'cage');
    ring.rotation.x = Math.PI / 2;
    const leds = group(ring, ...Array.from({ length: model.rules.minLeds }, (_, i) => {
      const a = (i / model.rules.minLeds) * Math.PI * 2;
      const d = mesh(new THREE.SphereGeometry(model.rules.minLeds > 20 ? 2.6 : 3.4, 8, 6), 'led');
      d.position.set(Math.cos(a) * (RC - 3), 0, Math.sin(a) * (RC - 3));
      return d;
    }));
    add('leds', leds, [0, 40, 0]);
    add('rearled', group(...Array.from({ length: model.rules.rearLeds }, (_, i) => mesh(new THREE.SphereGeometry(2.4, 8, 6), 'ledRear').translateX((i - (model.rules.rearLeds - 1) / 2) * 6))), [0, 0, 90]);
    { const r = parts.get('rearled').pieces[0].obj; r.position.set(0, 8, RC - 12); r.userData.home = r.position.clone(); }
    const half = (sign) => {
      const g = new THREE.Group();
      const mer = 8, par = [0.3, 0.6, 0.85];
      for (let i = 0; i < mer; i++) {
        const t = mesh(new THREE.TorusGeometry(RC, 1.6, 6, 48, Math.PI / 2), 'cage');
        // TorusGeometry 的弧在 XY 平面，從 +x（赤道）走到 +y（北極）；下半球先繞 x 翻轉，再繞 y 分布
        t.rotation.order = 'YXZ';
        t.rotation.set(sign > 0 ? 0 : Math.PI, (i / mer) * Math.PI * 2, 0);
        g.add(t);
      }
      for (const k of par) {
        const y = RC * k, rr = Math.sqrt(RC * RC - y * y);
        const t = mesh(new THREE.TorusGeometry(rr, 1.6, 6, 64), 'cage');
        t.rotation.x = Math.PI / 2; t.position.y = sign * y;
        g.add(t);
      }
      const eq = mesh(new THREE.TorusGeometry(RC, 2.4, 6, 96), 'cage'); eq.rotation.x = Math.PI / 2; eq.position.y = sign * 1.5;
      g.add(eq);
      return g;
    };
    add('cage', half(1), [0, 230, 0]);
    add('cage', half(-1), [0, -230, 0]);
  }

  // 機頭箭頭（不屬於零件）
  const nose = new THREE.Mesh(new THREE.ConeGeometry(7, 18, 12), new THREE.MeshBasicMaterial({ color: 0xe4572e }));
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, -2, -(model.layout === 'quadplane' ? 178 : soccer ? 190 : 150));
  root.add(nose);

  return { root, parts };
}

/** 固定翼教練機：機身沿 z 軸（機頭 −z），上單翼在 y ≈ 30。 */
function buildPlane(add, sel) {
  const setPos = (obj, x, y, z) => { obj.position.set(x, y, z); return obj; };
  const fus = group(
    box(26, 30, 210, 'white', 0, 0, -20),
    setPos(cyl(10, 90, 'white', 0, 0, 0, 16, 4).rotateX(Math.PI / 2), 0, 4, 128),
    box(22, 10, 40, 'lens', 0, 18, -70),
    box(28, 4, 20, 'orange', 0, -16, -110),
  );
  add('frame', fus, [0, 0, 0]);
  add('gear', group(
    box(3, 30, 3, 'metal', 0, -28, -110), cyl(7, 4, 'chip', 0, -44, -110, 16).rotateZ(Math.PI / 2),
    beam([-2, -14, 10], [-36, -42, 14], 4, 3, 'metal'), beam([2, -14, 10], [36, -42, 14], 4, 3, 'metal'),
    setPos(cyl(9, 5, 'chip', 0, 0, 0, 16).rotateZ(Math.PI / 2), -38, -44, 14), setPos(cyl(9, 5, 'chip', 0, 0, 0, 16).rotateZ(Math.PI / 2), 38, -44, 14),
  ), [0, -70, 0]);
  const wing = group(
    box(178, 5, 50, 'white', -89, 26, -12), box(178, 5, 50, 'white', 89, 26, -12),
    box(30, 5.5, 50, 'orange', -160, 26.3, -12), box(30, 5.5, 50, 'orange', 160, 26.3, -12),
  );
  wing.children[0].rotation.z = 0.04; wing.children[1].rotation.z = -0.04;
  add('wings', wing, [0, 80, 0]);
  add('tail', group(box(130, 3, 30, 'white', 0, 8, 160), box(130, 3.2, 8, 'orange', 0, 8.2, 172), box(3, 52, 34, 'orange', 0, 34, 162)), [0, 40, 70]);
  add('motors', setPos(group(cyl(12, 14, 'metal', 0, 0, 0), cyl(11, 10, 'bell', 0, 10, 0)).rotateX(-Math.PI / 2), 0, 4, -156), [0, 0, -60]);
  const blades = PROPS[sel?.prop ?? 'p9045']?.blades ?? 2;
  const pg = new THREE.Group();
  for (let i = 0; i < blades; i++) { const b = box(50, 9, 2, 'propDark', 25, 0, 0); const h = new THREE.Group(); h.add(b); h.rotation.z = (i / blades) * Math.PI * 2 + 0.3; pg.add(h); }
  pg.add(setPos(mesh(new THREE.ConeGeometry(9, 16, 16), 'white').rotateX(-Math.PI / 2), 0, 0, -8));
  add('props', setPos(pg, 0, 4, -176), [0, 0, -90]);
  add('esc', box(14, 8, 26, 'chip', 0, 0, -128), [0, -50, 0]);
  add('battery', group(box(20, 18, 50, 'battery'), box(20.5, 3, 14, 'label')).translateZ(-80), [0, 0, 0]);
  add('fc', group(box(20, 2.5, 22, 'pcb'), box(8, 2, 8, 'chip', 0, 2, 0), box(4, 2, 7, 'orange', 0, 2, -8)).translateY(4).translateZ(10), [0, 60, 0]);
  add('gps', group(cyl(10, 5, 'white', 0, 0, 0)).translateY(18).translateZ(54), [0, 70, 0]);
  add('rx', box(10, 4, 8, 'chip', 0, 4, 70), [-40, 40, 0]);
  add('servos', group(box(10, 8, 6, 'chip', -100, 30, -20), box(10, 8, 6, 'chip', 100, 30, -20), box(6, 8, 10, 'chip', -10, 14, 100), box(6, 8, 10, 'chip', 10, 14, 100)), [0, 45, 0]);
  add('airspeed', cyl(1.8, 30, 'metal', 150, 26, -46).rotateX(Math.PI / 2), [40, 0, -40]);
}

/** 450 級直升機：主旋翼在 y ≈ 70，尾管沿 +z。 */
function buildHeli(add, sel) {
  const setPos = (obj, x, y, z) => { obj.position.set(x, y, z); return obj; };
  add('frame', group(box(3, 46, 100, 'carbon', -15, 0, 0), box(3, 46, 100, 'carbon', 15, 0, 0), box(30, 3, 100, 'carbon', 0, -22, 0),
    box(3, 3, 100, 'metal', -40, -46, 0), box(3, 3, 100, 'metal', 40, -46, 0), beam([-15, -22, -20], [-40, -46, -20], 3, 3, 'metal'), beam([15, -22, -20], [40, -46, -20], 3, 3, 'metal'), beam([-15, -22, 25], [-40, -46, 25], 3, 3, 'metal'), beam([15, -22, 25], [40, -46, 25], 3, 3, 'metal')), [0, -30, 0]);
  add('motors', group(cyl(10, 22, 'metal', 0, 0, 0), cyl(9.5, 8, 'bell', 0, 14, 0), cyl(26, 3, 'white', 0, 24, -26)).translateZ(26), [40, 0, 0]);
  add('esc', box(12, 8, 22, 'chip', -26, -6, 36), [-50, 0, 0]);
  add('fc', group(box(14, 2.5, 14, 'pcb'), box(6, 2, 6, 'chip', 0, 2, 0), box(3, 2, 6, 'orange', 0, 2, -6)).translateX(18).translateY(-20).translateZ(40), [50, -20, 0]);
  add('battery', group(box(30, 22, 56, 'battery'), box(30.5, 3, 14, 'label')).translateY(-6).translateZ(-36), [0, 0, -90]);
  add('head', group(cyl(2.5, 50, 'metal', 0, 50, 0, 8), cyl(12, 5, 'metal', 0, 34, 0), box(40, 6, 8, 'carbon', 0, 74, 0), box(10, 12, 10, 'metal', 0, 72, 0)), [0, 60, 0]);
  add('servos', group(...[0, 120, 240].map((a) => { const r = (a * Math.PI) / 180; return box(8, 14, 10, 'chip', Math.sin(r) * 24, 18, -Math.cos(r) * 24); })), [0, 30, -30]);
  add('boom', group(cyl(4, 170, 'carbon', 0, 0, 0, 12).rotateX(Math.PI / 2).translateY(0), box(40, 3, 14, 'carbon', 0, 0, 60), box(3, 20, 18, 'carbon', 0, -10, 60)).translateY(14).translateZ(132), [0, 0, 70]);
  const tail = group(cyl(4, 16, 'metal', 0, 0, 0).rotateZ(Math.PI / 2), box(2, 88, 6, 'white', -8, 0, 0));
  add('tail', setPos(tail, -10, 14, 214), [-40, 0, 60]);
  add('rx', box(10, 4, 8, 'chip', 0, -12, 52), [0, -40, 40]);
  add('gps', group(cyl(1.2, 24, 'metal', 0, 12, 0, 6), cyl(8, 4, 'white', 0, 24, 0)).translateY(14).translateZ(100), [0, 60, 0]);
  add('canopy', (() => { const c = mesh(new THREE.SphereGeometry(40, 24, 14), 'orange'); c.scale.set(0.75, 0.9, 1.5); c.position.set(0, 4, -34); c.material.transparent = true; c.material.opacity = 0.88; return c; })(), [0, 20, -120]);
  const R = 150;
  const rotor = group(...[0, 1].map((i) => { const b = box(R - 14, 2, 14, 'propDark', (R / 2 + 7) * (i ? -1 : 1), 0, 0); return b; }), cyl(6, 6, 'metal'));
  rotor.position.set(0, 80, 0); rotor.rotation.y = 0.5;
  add('props', rotor, [0, 80, 0]);
}

/* ---------- 視圖 ---------- */

/** 地面柔和陰影（放射漸層貼圖） */
function contactShadow(radius) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  rg.addColorStop(0, 'rgba(0,0,0,0.45)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function mountBuild3D(container, { onPick } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'build3d';
  canvas.setAttribute('aria-label', '3D 機體模型：拖曳旋轉、滾輪縮放、點選零件安裝或拆下');
  const labels = document.createElement('div');
  labels.className = 'build3d-labels';
  container.append(canvas, labels);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 5, 6000);
  scene.add(new THREE.HemisphereLight(0xdfe9f3, 0x2a2f36, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(220, 400, 180); scene.add(sun);
  const rim = new THREE.DirectionalLight(0x9fd7ff, 0.8); rim.position.set(-300, 120, -260); scene.add(rim);

  const orbit = { yaw: 0.75, pitch: 0.55, dist: 620, target: new THREE.Vector3(0, 10, 0) };
  let current = null, shadow = null;
  let explode = 0, explodeTarget = 0;
  let dirty = true, raf = 0, alive = true;
  let state = { installed: new Set(), focus: null };

  const place = () => {
    const cp = Math.cos(orbit.pitch);
    const d = orbit.dist * (1 + 0.3 * explode); // 展開時自動拉遠，整組零件都在畫面內
    camera.position.set(orbit.target.x + d * cp * Math.sin(orbit.yaw), orbit.target.y + d * Math.sin(orbit.pitch), orbit.target.z + d * cp * Math.cos(orbit.yaw));
    camera.lookAt(orbit.target);
  };

  const resize = () => {
    const w = container.clientWidth, h = Math.max(280, Math.min(520, w * 0.85));
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    dirty = true;
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  const applyMaterials = () => {
    if (!current) return;
    for (const [id, p] of current.parts) {
      const on = state.installed.has(id), hl = state.focus === id;
      for (const { obj } of p.pieces) {
        obj.traverse((o) => {
          if (!o.isMesh) return;
          const base = o.userData.base;
          o.material = on ? base : GHOST;
          if (base.emissive) base.emissive.setHex(hl ? 0x1b6f62 : o.userData.emis ?? 0);
          // 未安裝零件加上外框線，比較看得出形狀
          if (!on && !o.userData.edge) { o.userData.edge = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 30), GHOST_EDGE); o.add(o.userData.edge); }
          if (o.userData.edge) o.userData.edge.visible = !on || hl;
          if (o.userData.edge) o.userData.edge.material = hl ? HL_EDGE : GHOST_EDGE;
        });
      }
    }
    dirty = true;
  };

  const applyExplode = () => {
    if (!current) return;
    const e = explode * explode * (3 - 2 * explode); // smoothstep
    for (const [, p] of current.parts) for (const { obj, dir } of p.pieces) obj.position.copy(obj.userData.home).addScaledVector(dir, e);
    if (shadow) shadow.material.opacity = 1 - e * 0.6;
  };

  const v = new THREE.Vector3();
  const drawLabels = () => {
    if (!current || explode < 0.35) { labels.innerHTML = ''; labels.hidden = true; return; }
    labels.hidden = false;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const out = [];
    const items = [];
    for (const [id, p] of current.parts) {
      // 球籠等多塊零件：標在第一塊（上半球）上
      const box3 = new THREE.Box3().expandByObject(p.pieces[0].obj);
      box3.getCenter(v);
      v.project(camera);
      if (v.z > 1) continue;
      items.push({ id, name: p.name, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h });
    }
    // 簡單避讓：由上往下排，與上一個重疊就往下推
    items.sort((a, b) => a.y - b.y);
    const placed = [];
    for (const it of items) {
      const half = it.name.length * 6.5 + 10;
      for (const q of placed) if (Math.abs(q.x - it.x) < half + q.half && Math.abs(q.y - it.y) < 22) it.y = q.y + 22;
      it.half = half;
      placed.push(it);
    }
    const op = Math.min(1, (explode - 0.35) * 3).toFixed(2);
    labels.innerHTML = placed.map((it) => `<span class="${state.installed.has(it.id) ? 'on' : ''} ${state.focus === it.id ? 'hl' : ''}" style="left:${it.x.toFixed(0)}px;top:${it.y.toFixed(0)}px;opacity:${op}">${it.name}</span>`).join('');
  };

  const frame = () => {
    if (!alive) return;
    if (Math.abs(explode - explodeTarget) > 0.001) {
      explode += (explodeTarget - explode) * 0.14;
      if (Math.abs(explode - explodeTarget) < 0.002) explode = explodeTarget;
      applyExplode(); dirty = true;
    }
    if (dirty) { place(); renderer.render(scene, camera); drawLabels(); dirty = false; }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  /* 互動：拖曳旋轉、滾輪與雙指縮放、點擊選零件 */
  const pointers = new Map();
  let downAt = null, pinch0 = 0, dist0 = 0;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    downAt = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); dist0 = orbit.dist; }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) { hover(e); return; }
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) downAt.moved = true;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch0) orbit.dist = clampDist(dist0 * (pinch0 / d));
    } else {
      orbit.yaw -= (e.clientX - prev[0]) * 0.008;
      orbit.pitch = Math.max(-1.2, Math.min(1.45, orbit.pitch + (e.clientY - prev[1]) * 0.008));
    }
    dirty = true;
  });
  const up = (e) => {
    const wasClick = downAt && !downAt.moved && pointers.size === 1;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch0 = 0;
    if (wasClick && e.type === 'pointerup') { const id = pick(e); if (id) onPick?.(id); }
    downAt = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); orbit.dist = clampDist(orbit.dist * Math.exp(e.deltaY * 0.001)); dirty = true; }, { passive: false });
  const clampDist = (d) => Math.max(220, Math.min(1800, d));

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pick = (e) => {
    if (!current) return null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObject(current.root, true).filter((h) => h.object.isMesh && h.object.userData.partId);
    // 球籠是外殼：若射線也打到內部零件，優先選內部（除非只打到籠子）
    const inner = hits.find((h) => h.object.userData.partId !== 'cage');
    return (inner ?? hits[0])?.object.userData.partId ?? null;
  };
  let lastHover = null;
  const hover = (e) => {
    const id = pick(e);
    canvas.style.cursor = id ? 'pointer' : 'grab';
    if (id !== lastHover) { lastHover = id; canvas.title = id ? current.parts.get(id).name : ''; }
  };

  return {
    /** 換機型或螺旋槳時重建；其他狀態只改材質 */
    setModel(model, sel) {
      const key = `${model.id}|${PROPS[sel?.prop ?? model.defaults.prop]?.blades}`;
      if (current?.key === key) return;
      if (current) { scene.remove(current.root); disposeTree(current.root); }
      if (shadow) scene.remove(shadow);
      current = { ...buildDrone(model, sel), key };
      scene.add(current.root);
      // 機體置中（直升機尾管、固定翼機身前後不對稱）
      const c0 = new THREE.Box3().setFromObject(current.root).getCenter(new THREE.Vector3());
      current.root.position.set(-c0.x, 0, -c0.z);
      const size = new THREE.Box3().setFromObject(current.root).getSize(new THREE.Vector3());
      const radius = Math.max(size.x, size.z) / 2;
      shadow = contactShadow(radius * 1.25);
      shadow.position.y = new THREE.Box3().setFromObject(current.root).min.y - 4;
      scene.add(shadow);
      orbit.dist = clampDist(radius * 3.4);
      applyExplode(); applyMaterials();
    },
    setState(installed, focus) { state = { installed: new Set(installed), focus }; applyMaterials(); },
    setExplode(k) { explodeTarget = Math.max(0, Math.min(1, k)); },
    get explode() { return explodeTarget; },
    resetView() { orbit.yaw = 0.75; orbit.pitch = 0.55; dirty = true; },
    destroy() {
      alive = false; cancelAnimationFrame(raf); ro.disconnect();
      if (current) disposeTree(current.root);
      renderer.dispose();
      canvas.remove(); labels.remove();
    },
  };
}

const HL_EDGE = new THREE.LineBasicMaterial({ color: 0x37d0b5 });

function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose?.();
    if (o.material && o.material !== GHOST && o.material !== GHOST_EDGE && o.material !== HL_EDGE) o.material.dispose?.();
    if (o.userData?.base) o.userData.base.dispose?.();
  });
}

/** 瀏覽器是否支援 WebGL（不支援時退回俯視圖） */
export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch { return false; }
}
