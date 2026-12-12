// 飛行模擬核心（不含繪圖，可在 Node 測試）。
// 座標：x 向右（東）、y 向上、z 向前（北）。yaw 為自 +z 順時針；pitch 正值為機頭向下（向前）。

import { operatingPoint, solveMotor, RHO, G } from '../physics.js';
import { MOTORS, PROPS } from '../data/catalog.js';

export const THROTTLE_STEP = 0.05;   // 輕點 W/S 一次的油門變化
export const HOLD_DELAY = 0.25;      // 按住超過此秒數後開始連續變化
export const HOLD_RATE = 0.6;        // 連續變化速率（每秒）

/**
 * 油門控制：輕點一下即改變一格；按住則連續增加。
 * （修正：原本只有按住才會改變油門，輕點沒有反應。）
 */
export class ThrottleControl {
  constructor(value = 0) { this.value = value; this.held = { up: null, down: null }; }
  press(dir, now) {
    if (this.held[dir] != null) return; // 鍵盤自動重複不重複計算
    this.held[dir] = now;
    this.nudge(dir === 'up' ? THROTTLE_STEP : -THROTTLE_STEP);
  }
  release(dir) { this.held[dir] = null; }
  nudge(delta) { this.value = Math.min(1, Math.max(0, Math.round((this.value + delta) * 1000) / 1000)); }
  set(v) { this.value = Math.min(1, Math.max(0, v)); }
  update(dt, now) {
    for (const dir of ['up', 'down']) {
      const t0 = this.held[dir];
      if (t0 != null && now - t0 >= HOLD_DELAY) this.nudge((dir === 'up' ? 1 : -1) * HOLD_RATE * dt);
    }
  }
}

export function createSim(model, design, massG, opts = {}) {
  const m = massG / 1000;
  const vt = model.vtol;
  const sim = {
    model, design, mass: m,
    pos: [0, 0, 0], vel: [0, 0, 0],
    yaw: 0, pitch: 0, roll: 0,
    throttle: new ThrottleControl(0),
    armed: false, crashed: false, crashReason: '',
    soc: 1, mAh: 0, time: 0, maxSpeed: 0,
    altHold: model.wing ? false : opts.altHold ?? model.firmware !== 'betaflight',
    acro: false, // 手動（Acro／Rate）模式：搖桿控制角速度，放開不會自動回正
    wind: makeWind(opts.wind ?? false, opts.windSeed ?? 1),
    mode: 'hover', // hover | transition | fw
    telemetry: { voltage: 0, current: 0, thrustG: 0, sag: 0 },
    k: (model.sim?.drag ?? 0.5) * 0.33,
  };
  if (model.wing) sim.mode = 'fw'; // 固定翼：一開始就在跑道上，以飛行路徑模型計算
  else if (opts.flightMode) setFlightMode(sim, opts.flightMode);
  if (vt) {
    sim.pusher = { motor: MOTORS[vt.pusher], prop: PROPS[vt.pusherProp] };
  }
  const idle = operatingPoint(design, 0, 1);
  sim.telemetry.voltage = idle.voltage;
  return sim;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------- 飛行模式 ----------

export const FLIGHT_MODES = [
  { id: 'althold', label: '定高', osd: 'ALTHOLD', hint: '定高（簡單）：放開搖桿自動回正，油門 50% 維持高度。' },
  { id: 'angle', label: '自穩 Angle', osd: 'ANGLE', hint: '自穩 Angle：放開搖桿自動回正，但油門是直接控制，要自己維持高度。' },
  { id: 'acro', label: '手動 Acro', osd: 'ACRO', hint: '手動 Acro：搖桿控制「轉動速度」，放開搖桿會維持當下角度，不會回正；可以翻滾。' },
];

export function flightModeOf(sim) {
  return sim.acro ? 'acro' : sim.altHold ? 'althold' : 'angle';
}

/** 切換飛行模式。飛行中切換時調整油門，避免高度突然掉落或暴衝。 */
export function setFlightMode(sim, id) {
  if (!FLIGHT_MODES.some((m) => m.id === id)) return '未知的飛行模式';
  if (sim.mode !== 'hover') return sim.model.wing ? '固定翼使用 FBWA 模式：放開搖桿自動改平' : '固定翼／轉換中只能用 FBWB 模式';
  const was = flightModeOf(sim);
  if (was === id) return FLIGHT_MODES.find((m) => m.id === id).hint;
  if (sim.armed) {
    if (id === 'althold') sim.throttle.set(0.5);
    else if (was === 'althold') sim.throttle.set(sim.telemetry.liftDuty ?? 0);
  }
  sim.altHold = id === 'althold';
  sim.acro = id === 'acro';
  if (!sim.acro) { sim.pitch = wrap(sim.pitch); sim.roll = wrap(sim.roll); }
  return FLIGHT_MODES.find((m) => m.id === id).hint;
}

export function cycleFlightMode(sim) {
  const i = FLIGHT_MODES.findIndex((m) => m.id === flightModeOf(sim));
  return setFlightMode(sim, FLIGHT_MODES[(i + 1) % FLIGHT_MODES.length].id);
}

/** Acro 最大角速度（度／秒），依機型偏航速率推估：穿越機快、重型機慢。 */
export function acroRate(model) {
  const cfg = model.sim ?? {};
  return cfg.acroRate ?? Math.max(150, (cfg.yawRate ?? 120) * 2.5);
}

// ---------- 風 ----------

/** 平均風速 + 陣風（數個不同週期的正弦疊加，可重現）。 */
export function makeWind(on, seed = 1) {
  const r = (k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  return {
    on, dir: r(1) * Math.PI * 2, speed: 3 + r(2) * 2.5, gust: 2,
    phases: [r(3), r(4), r(5), r(6)].map((v) => v * Math.PI * 2),
  };
}

/** 回傳時間 t 時的風速向量 [x, y, z]（m/s）。 */
export function windAt(wind, t) {
  if (!wind?.on) return [0, 0, 0];
  const [a, b, c, d] = wind.phases;
  const g = wind.gust * (0.6 * Math.sin(t * 0.7 + a) + 0.3 * Math.sin(t * 1.9 + b) + 0.1 * Math.sin(t * 4.3 + c));
  const dir = wind.dir + 0.25 * Math.sin(t * 0.23 + d);
  const sp = Math.max(0, wind.speed + g);
  return [Math.sin(dir) * sp, 0, Math.cos(dir) * sp];
}

export function setWind(sim, on) {
  sim.wind.on = on;
  return on ? `風：${sim.wind.speed.toFixed(1)} m/s，陣風 ±${sim.wind.gust} m/s` : '風：關';
}

/** 找出提供指定推力（克）所需的油門。 */
function throttleForThrust(design, thrustG, soc) {
  let lo = 0, hi = 1;
  if (operatingPoint(design, 1, soc).thrustG <= thrustG) return 1;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (operatingPoint(design, mid, soc).thrustG < thrustG) lo = mid; else hi = mid;
  }
  return hi;
}

export function bodyUp(sim) {
  const { pitch, roll, yaw } = sim;
  let lx = Math.sin(roll) * Math.cos(pitch), ly = Math.cos(roll) * Math.cos(pitch), lz = Math.sin(pitch);
  const n = Math.hypot(lx, ly, lz); lx /= n; ly /= n; lz /= n;
  return [lx * Math.cos(yaw) + lz * Math.sin(yaw), ly, -lx * Math.sin(yaw) + lz * Math.cos(yaw)];
}

export function forwardVec(yaw) { return [Math.sin(yaw), 0, Math.cos(yaw)]; }

/**
 * input: { pitch, roll, yaw }（-1..1）。throttle 由 sim.throttle 控制。
 */
export function step(sim, input, dt) {
  if (sim.crashed) return sim;
  const { design, model } = sim;
  const cfg = model.sim ?? {};
  const maxAngle = ((cfg.maxAngle ?? 40) * Math.PI) / 180;
  sim.time += dt;
  if (model.wing) return planeStep(sim, input, dt);

  // 姿態
  const resp = Math.min(1, dt * 7);
  if (sim.mode === 'fw') {
    sim.roll += (input.roll * 0.6 - sim.roll) * resp;
  } else if (sim.acro) {
    // 手動模式：搖桿＝角速度，放開維持角度（地面上未解鎖時不會轉動）
    const rate = (acroRate(model) * Math.PI) / 180;
    if (sim.armed || sim.pos[1] > 0) {
      sim.pitch = wrap(sim.pitch + input.pitch * rate * dt);
      sim.roll = wrap(sim.roll + input.roll * rate * dt);
    }
    sim.yaw += input.yaw * ((cfg.yawRate ?? 120) * Math.PI / 180) * dt;
  } else {
    sim.pitch += (input.pitch * maxAngle - sim.pitch) * resp;
    sim.roll += (input.roll * maxAngle - sim.roll) * resp;
    sim.yaw += input.yaw * ((cfg.yawRate ?? 120) * Math.PI / 180) * dt;
  }

  const thr = sim.throttle.value;
  const on = sim.armed && sim.soc > 0;
  let liftDuty = 0;
  let thrustG = 0;
  let current = design.avionicsA ?? 0.3;
  let voltage;
  const acc = [0, -G, 0];
  const v = sim.vel;
  const speed = Math.hypot(...v);
  // 風只在離地後作用（停在地面上時不會被吹走）
  const w = sim.pos[1] > 0.05 ? windAt(sim.wind, sim.time) : [0, 0, 0];
  const rel = [v[0] - w[0], v[1] - w[1], v[2] - w[2]];
  const airSpeed = Math.hypot(...rel);
  const hSpeed = Math.hypot(v[0], v[2]);

  // 升力馬達（多旋翼或 VTOL 懸停／轉換）
  const liftActive = on && sim.mode !== 'fw';
  if (liftActive) {
    if (sim.altHold) {
      const targetVy = (thr - 0.5) * 2 * 3; // 油門 50% = 定高，±3 m/s
      const tilt = Math.cos(sim.pitch) * Math.cos(sim.roll);
      const wingG = sim.mode === 'transition' ? wingAero(sim, hSpeed, 0).lift / G * 1000 : 0;
      const needG = Math.max(0, (sim.mass * (G + 2.5 * (targetVy - v[1])) * 1000) / G - wingG) / Math.max(0.3, tilt);
      liftDuty = thr < 0.02 ? 0 : throttleForThrust(design, needG, sim.soc);
    } else liftDuty = thr;
  }
  const op = operatingPoint(design, liftDuty, sim.soc);
  voltage = op.voltage;
  if (liftActive) {
    thrustG = op.thrustG;
    current = op.batteryA;
    const up = bodyUp(sim);
    const a = (thrustG / 1000) * G / sim.mass;
    for (let i = 0; i < 3; i++) acc[i] += up[i] * a;
  }

  // VTOL 後推馬達與機翼
  let fwDone = false;
  if (model.vtol && sim.mode !== 'hover') {
    const pushDuty = !on ? 0 : sim.mode === 'fw' ? thr : 0.7;
    const pm = solveMotor(sim.pusher.motor, sim.pusher.prop, voltage * pushDuty);
    const pitchSpeed = pm.rps * sim.pusher.prop.p * 0.0254;
    const pushN = pm.thrustN * clamp(1 - speed / Math.max(1, pitchSpeed), 0, 1);
    current += pm.currentA * pushDuty;
    const f = forwardVec(sim.yaw);
    if (sim.mode === 'fw') {
      // 質點飛行路徑模型：V（空速）、γ（爬升角）、ψ（航向）
      const V = Math.max(1, speed);
      let gamma = Math.atan2(v[1], Math.max(0.1, hSpeed));
      const a = wingAero(sim, V, input.pitch);
      sim.stall = a.stall;
      const dV = (pushN - a.drag) / sim.mass - G * Math.sin(gamma);
      const dGamma = (a.lift * Math.cos(sim.roll) - sim.mass * G * Math.cos(gamma)) / (sim.mass * V);
      sim.yaw += (a.lift * Math.sin(sim.roll)) / (sim.mass * V * Math.max(0.2, Math.cos(gamma))) * dt;
      const V2 = Math.max(0, V + dV * dt);
      gamma = clamp(gamma + dGamma * dt, -1.2, 1.2);
      const f2 = forwardVec(sim.yaw);
      sim.vel = [f2[0] * V2 * Math.cos(gamma), V2 * Math.sin(gamma), f2[2] * V2 * Math.cos(gamma)];
      sim.pitch = -gamma;
      for (let i = 0; i < 3; i++) sim.pos[i] += (sim.vel[i] + w[i]) * dt; // 固定翼隨氣團漂移
      fwDone = true;
    } else {
      acc[0] += (f[0] * pushN) / sim.mass; acc[2] += (f[2] * pushN) / sim.mass;
      acc[1] += wingAero(sim, hSpeed, 0).lift / sim.mass;
      if (hSpeed > model.vtol.stallSpeed * 1.2) { sim.mode = 'fw'; sim.pitch = 0; sim.roll = 0; sim.throttle.set(0.55); }
    }
  }

  if (!fwDone) {
    // 空氣阻力
    const k = model.vtol && sim.mode === 'transition' ? wingAero(sim, 1, 0).dragK : sim.k;
    for (let i = 0; i < 3; i++) acc[i] -= k * rel[i] * airSpeed;
    for (let i = 0; i < 3; i++) { sim.vel[i] += acc[i] * dt; sim.pos[i] += sim.vel[i] * dt; }
  }

  // 地面
  if (sim.pos[1] <= 0) {
    const impact = -sim.vel[1];
    const tilt = Math.acos(clamp(Math.cos(sim.pitch) * Math.cos(sim.roll), -1, 1));
    if (impact > (model.vtol ? 3 : 5) || (tilt > 0.9 && hSpeed > 2) || tilt > 1.75) {
      sim.crashed = true; sim.armed = false;
      sim.crashReason = impact > 5 ? `撞擊地面（${impact.toFixed(1)} m/s）` : tilt > 1.75 ? '倒著落地' : '傾斜著地翻覆';
    }
    sim.pos[1] = 0;
    if (sim.vel[1] < 0) sim.vel[1] = 0;
    sim.vel[0] *= 0.9; sim.vel[2] *= 0.9;
  }

  // 電池
  sim.mAh += (current * dt * 1000) / 3600;
  sim.soc = Math.max(0, 1 - sim.mAh / design.battery.mAh);
  if (sim.soc <= 0) { sim.armed = false; }
  sim.maxSpeed = Math.max(sim.maxSpeed, speed);
  sim.telemetry = { voltage, current, thrustG, sag: op.ocv - voltage, liftDuty, cellV: voltage / design.battery.cells, speed, hSpeed, wind: w };
  return sim;
}

/**
 * 固定翼教練機（ArduPlane FBWA 類似）：飛行路徑模型 + 跑道滑跑。
 * 推力取自動力系統的靜推力，空速接近螺距速度時降到零；地面有滾動摩擦，
 * 油門收到底時鼻輪煞車。速度超過失速速度後拉桿（pitch < 0）才會離地。
 */
function planeStep(sim, input, dt) {
  const { design, model } = sim;
  const on = sim.armed && sim.soc > 0;
  const thr = on ? sim.throttle.value : 0;
  const op = operatingPoint(design, thr, sim.soc);
  const v = sim.vel;
  const hSpeed = Math.hypot(v[0], v[2]);
  const V = Math.hypot(...v);
  const onGround = sim.pos[1] <= 0.01;
  if (onGround) sim.pos[1] = 0;
  const w = sim.pos[1] > 0.05 ? windAt(sim.wind, sim.time) : [0, 0, 0];
  const pitchSpeed = (op.rpm / 60) * design.prop.p * 0.0254;
  const pushN = thr > 0 ? (op.thrustG / 1000) * G * clamp(1 - V / Math.max(1, pitchSpeed), 0, 1) : 0;
  const Va = Math.max(0.5, V);
  let gamma = V > 0.2 ? Math.atan2(v[1], Math.max(0.1, hSpeed)) : 0;
  // FBWA：升降舵搖桿指定爬升角（最多 ±20°），飛控自動調整升力係數；轉彎時補償坡度
  const gTarget = -input.pitch * (20 * Math.PI / 180);
  const clMul = (Math.cos(gamma) + clamp((gTarget - gamma) * 2.5, -0.8, 0.8)) / Math.max(0.5, Math.cos(sim.roll));
  const a = wingAero(sim, Va, 0, clMul);
  const W = sim.mass * G;
  let dV = (pushN - a.drag) / sim.mass - G * Math.sin(gamma);
  if (onGround) {
    const normal = Math.max(0, W - a.lift);
    const mu = thr < 0.05 ? 0.25 : 0.04; // 收油門＝煞車
    dV -= (mu * normal) / sim.mass;
    sim.roll += (0 - sim.roll) * Math.min(1, dt * 8);
    // 鼻輪轉向：方向舵（偏航）搖桿；左右副翼也幫忙轉向，方便初學者
    const steer = clamp(input.yaw + input.roll * 0.5, -1, 1);
    sim.yaw += steer * (60 * Math.PI / 180) * Math.min(1, 0.2 + V / 3) * dt;
    sim.stall = false;
  } else {
    sim.roll += (input.roll * ((model.sim?.maxAngle ?? 35) * Math.PI / 180) - sim.roll) * Math.min(1, dt * 3);
    sim.yaw += (a.lift * Math.sin(sim.roll)) / (sim.mass * Va * Math.max(0.2, Math.cos(gamma))) * dt + input.yaw * 0.35 * dt;
    sim.stall = a.stall;
  }
  let dGamma = (a.lift * Math.cos(sim.roll) - W * Math.cos(gamma)) / (sim.mass * Va);
  if (onGround && dGamma < 0) dGamma = 0;
  let V2 = Math.max(0, V + dV * dt);
  if (onGround && V2 < 0.05 && pushN === 0) V2 = 0;
  gamma = clamp(gamma + dGamma * dt, onGround ? 0 : -1.2, 1.2);
  const f = forwardVec(sim.yaw);
  sim.vel = [f[0] * V2 * Math.cos(gamma), V2 * Math.sin(gamma), f[2] * V2 * Math.cos(gamma)];
  // 機身俯仰：飛行路徑角加上攻角（升力係數越大、機頭越高）
  const aoa = onGround ? (a.lift > W * 0.6 && input.pitch < 0 ? 0.12 : 0) : clamp((a.cl - 0.25) * 0.15, -0.05, 0.25);
  sim.pitch = -(gamma + aoa);
  for (let i = 0; i < 3; i++) sim.pos[i] += (sim.vel[i] + w[i]) * dt;

  if (sim.pos[1] <= 0) {
    const impact = -sim.vel[1];
    if (impact > 2.5 || Math.abs(sim.roll) > 0.6) {
      sim.crashed = true; sim.armed = false;
      sim.crashReason = impact > 2.5 ? `落地太重（下降率 ${impact.toFixed(1)} m/s）` : '翼尖觸地翻覆';
    }
    sim.pos[1] = 0;
    if (sim.vel[1] < 0) sim.vel[1] = 0;
  }

  // 空速越快螺旋槳負載越輕，電流隨推力一起下降（粗略近似）
  const base = design.avionicsA ?? 0.3;
  const current = on ? base + (op.batteryA - base) * (0.35 + 0.65 * clamp(1 - V / Math.max(1, pitchSpeed), 0, 1)) : base;
  sim.mAh += (current * dt * 1000) / 3600;
  sim.soc = Math.max(0, 1 - sim.mAh / design.battery.mAh);
  if (sim.soc <= 0) sim.armed = false;
  sim.maxSpeed = Math.max(sim.maxSpeed, V2);
  sim.telemetry = { voltage: op.voltage, current, thrustG: (pushN / G) * 1000, sag: op.ocv - op.voltage, liftDuty: thr, cellV: op.voltage / design.battery.cells, speed: V2, hSpeed: V2 * Math.cos(gamma), wind: w, airspeed: V2, stall: sim.stall };
  return sim;
}

/** 機翼氣動力：配平在巡航速度平飛，升阻比等於 liftToDrag。 */
function wingAero(sim, V, elevator, clMul = 1 - elevator * 0.6) {
  const vt = sim.model.vtol ?? sim.model.wing;
  const q = 0.5 * RHO * vt.wingAreaM2;
  const clTrim = (sim.mass * G) / (q * vt.cruiseSpeed ** 2);
  const clMax = (sim.mass * G) / (q * vt.stallSpeed ** 2);
  // 類似 FBWB／CRUISE 模式：搖桿置中時自動維持平飛所需升力係數
  const clLevel = (sim.mass * G) / (q * Math.max(1, V) ** 2);
  let cl = clLevel * clMul;
  const stall = cl > clMax;
  cl = clamp(cl, -0.3, clMax);
  const cd0 = clTrim / (2 * vt.liftToDrag);
  const kInd = 1 / (2 * vt.liftToDrag * clTrim);
  const cd = cd0 + kInd * cl * cl;
  return { lift: q * V * V * cl, drag: q * V * V * cd, stall, cl, dragK: (q * cd0 * 3) / sim.mass };
}

export function toggleTransition(sim) {
  const vt = sim.model.vtol;
  if (!vt || !sim.armed) return '需要先解鎖';
  if (sim.mode === 'hover') {
    if (sim.pos[1] < 10) return '高度需超過 10 公尺才能轉換';
    sim.mode = 'transition'; sim.altHold = true; sim.pitch = 0; sim.roll = 0;
    return '開始轉換：後推馬達加速中…';
  }
  sim.mode = 'hover'; sim.altHold = true; sim.throttle.set(0.5);
  return '轉回多旋翼模式';
}

export function arm(sim) {
  if (sim.crashed) return '已墜毀，請按 R 重置';
  if (sim.soc <= 0) return '電池耗盡';
  if (!sim.armed && sim.throttle.value > (sim.altHold ? 0.02 : 0.05)) return '解鎖前油門必須歸零';
  sim.armed = !sim.armed;
  if (sim.armed && sim.altHold) sim.throttle.set(0);
  return sim.armed ? '已解鎖' : '已上鎖';
}
