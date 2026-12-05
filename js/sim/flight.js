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
    altHold: opts.altHold ?? model.firmware !== 'betaflight',
    mode: 'hover', // hover | transition | fw
    telemetry: { voltage: 0, current: 0, thrustG: 0, sag: 0 },
    k: (model.sim?.drag ?? 0.5) * 0.33,
  };
  if (vt) {
    sim.pusher = { motor: MOTORS[vt.pusher], prop: PROPS[vt.pusherProp] };
  }
  const idle = operatingPoint(design, 0, 1);
  sim.telemetry.voltage = idle.voltage;
  return sim;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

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

  // 姿態（自穩模式）
  const resp = Math.min(1, dt * 7);
  if (sim.mode === 'fw') {
    sim.roll += (input.roll * 0.6 - sim.roll) * resp;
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
      for (let i = 0; i < 3; i++) sim.pos[i] += sim.vel[i] * dt;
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
    for (let i = 0; i < 3; i++) acc[i] -= k * v[i] * speed;
    for (let i = 0; i < 3; i++) { sim.vel[i] += acc[i] * dt; sim.pos[i] += sim.vel[i] * dt; }
  }

  // 地面
  if (sim.pos[1] <= 0) {
    const impact = -sim.vel[1];
    const tilt = Math.acos(clamp(Math.cos(sim.pitch) * Math.cos(sim.roll), -1, 1));
    if (impact > (model.vtol ? 3 : 5) || (tilt > 0.9 && hSpeed > 2)) {
      sim.crashed = true; sim.armed = false;
      sim.crashReason = impact > 5 ? `撞擊地面（${impact.toFixed(1)} m/s）` : '傾斜著地翻覆';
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
  sim.telemetry = { voltage, current, thrustG, sag: op.ocv - voltage, liftDuty, cellV: voltage / design.battery.cells, speed, hSpeed };
  return sim;
}

/** 機翼氣動力：配平在巡航速度平飛，升阻比等於 liftToDrag。 */
function wingAero(sim, V, elevator) {
  const vt = sim.model.vtol;
  const q = 0.5 * RHO * vt.wingAreaM2;
  const clTrim = (sim.mass * G) / (q * vt.cruiseSpeed ** 2);
  const clMax = (sim.mass * G) / (q * vt.stallSpeed ** 2);
  // 類似 FBWB／CRUISE 模式：搖桿置中時自動維持平飛所需升力係數
  const clLevel = (sim.mass * G) / (q * Math.max(1, V) ** 2);
  let cl = clLevel * (1 - elevator * 0.6);
  const stall = cl > clMax;
  cl = clamp(cl, -0.3, clMax);
  const cd0 = clTrim / (2 * vt.liftToDrag);
  const kInd = 1 / (2 * vt.liftToDrag * clTrim);
  const cd = cd0 + kInd * cl * cl;
  return { lift: q * V * V * cl, drag: q * V * V * cd, stall, dragK: (q * cd0 * 3) / sim.mass };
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
