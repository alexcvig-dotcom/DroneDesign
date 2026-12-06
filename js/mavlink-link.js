// 數傳連線：把序列埠進來的位元組切成封包、追蹤 HEARTBEAT、統計掉包與 CRC 錯誤。
// 不碰 DOM 與 Web Serial，方便在 node:test 測試；序列埠的部分在 SerialLink。
import { parseStream, encodePacket, MSG_BY_NAME, ENUMS } from './mavlink.js';

export const HEARTBEAT_TIMEOUT_MS = 3000;
const MAX_BUFFER = 4096;
const GCS_SYSID = 255;
const GCS_COMPID = 190;

export class LinkMonitor {
  constructor({ now = () => Date.now(), keep = 50 } = {}) {
    this.now = now;
    this.keep = keep;
    this.reset();
  }

  reset() {
    this.buf = new Uint8Array(0);
    this.bytesIn = 0;
    this.packets = 0;
    this.crcErrors = 0;
    this.unknown = 0;
    this.dropped = 0;
    this.lastSeq = new Map(); // `${sysid}/${compid}` → seq
    this.systems = new Map(); // 送出 HEARTBEAT 的元件
    this.counts = new Map(); // 訊息名稱 → { n, last, first }
    this.latest = new Map(); // 訊息名稱 → 最近一包
    this.recent = []; // 最近的原始封包（給解析器用）
    this.texts = []; // STATUSTEXT
    this.startedAt = this.now();
  }

  // 餵進任意長度的位元組；回傳這次切出的完整封包
  feed(chunk) {
    this.bytesIn += chunk.length;
    const merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf); merged.set(chunk, this.buf.length);
    const { packets } = parseStream(merged);
    const done = [];
    let consumed = merged.length;
    for (const p of packets) {
      if (p.truncated) { consumed = p.offset; break; }
      done.push(p);
      this.#handle(p);
    }
    let rest = merged.subarray(consumed);
    if (rest.length > MAX_BUFFER) rest = rest.subarray(rest.length - MAX_BUFFER);
    this.buf = Uint8Array.from(rest);
    return done;
  }

  #handle(p) {
    if (p.msg && !p.crc.ok) { this.crcErrors++; return; }
    this.packets++;
    const t = this.now();
    const key = `${p.header.sysid}/${p.header.compid}`;
    if (this.lastSeq.has(key)) this.dropped += (p.header.seq - this.lastSeq.get(key) - 1 + 256) % 256;
    this.lastSeq.set(key, p.header.seq);
    this.recent.push(p.bytes.slice());
    if (this.recent.length > this.keep) this.recent.shift();
    if (!p.msg) { this.unknown++; return; }
    const name = p.msg.name;
    const c = this.counts.get(name) ?? { n: 0, first: t, last: t, times: [] };
    c.n++; c.last = t; c.times.push(t);
    while (c.times.length && t - c.times[0] > 5000) c.times.shift();
    this.counts.set(name, c);
    this.latest.set(name, p);
    if (name === 'HEARTBEAT') {
      const v = p.decoded.values;
      const txt = Object.fromEntries(p.decoded.fields.map((f) => [f.name, f.text]));
      this.systems.set(key, { sysid: p.header.sysid, compid: p.header.compid, version: p.version, values: v, text: txt, last: t, armed: (v.base_mode & 128) !== 0 });
    }
    if (name === 'STATUSTEXT') {
      this.texts.push({ t, severity: p.decoded.values.severity, text: p.decoded.values.text });
      if (this.texts.length > 20) this.texts.shift();
    }
  }

  // 找出飛控（autopilot 不是 INVALID、type 不是 GCS 的心跳來源）
  vehicle() {
    const list = [...this.systems.values()].filter((s) => s.values.autopilot !== 8 && s.values.type !== 6);
    list.sort((a, b) => b.last - a.last);
    return list[0] ?? null;
  }

  status() {
    const t = this.now();
    const v = this.vehicle();
    const alive = v && t - v.last < HEARTBEAT_TIMEOUT_MS;
    const total = this.packets + this.dropped;
    return {
      state: !this.packets && !this.crcErrors ? (this.bytesIn ? 'noise' : 'waiting') : alive ? 'connected' : v ? 'lost' : 'no-heartbeat',
      vehicle: v,
      sinceHeartbeat: v ? t - v.last : null,
      bytesIn: this.bytesIn,
      packets: this.packets,
      crcErrors: this.crcErrors,
      dropped: this.dropped,
      lossPct: total ? (this.dropped / total) * 100 : 0,
      rates: [...this.counts.entries()].map(([name, c]) => ({ name, n: c.n, hz: c.times.length > 1 ? (c.times.length - 1) / ((c.times.at(-1) - c.times[0]) / 1000 || 1) : 0, age: t - c.last }))
        .sort((a, b) => b.hz - a.hz || a.name.localeCompare(b.name)),
      texts: this.texts.slice(),
    };
  }
}

/* ---------- 送出的封包 ---------- */

export function gcsHeartbeat(seq) {
  return encodePacket({ seq, sysid: GCS_SYSID, compid: GCS_COMPID, msg: 'HEARTBEAT', values: { type: 6, autopilot: 8, base_mode: 0, custom_mode: 0, system_status: 4, mavlink_version: 3 } });
}

// 用 MAV_CMD_SET_MESSAGE_INTERVAL 要求飛控以指定頻率送出常用訊息（ArduPilot 與 PX4 都支援）
export const STREAM_REQUEST = [['HEARTBEAT', 1], ['SYS_STATUS', 2], ['ATTITUDE', 10], ['GLOBAL_POSITION_INT', 5], ['GPS_RAW_INT', 2], ['VFR_HUD', 4], ['BATTERY_STATUS', 1], ['RC_CHANNELS', 2]];

export function messageIntervalCommands(target, startSeq = 0) {
  return STREAM_REQUEST.map(([name, hz], i) => encodePacket({
    seq: (startSeq + i) & 0xff, sysid: GCS_SYSID, compid: GCS_COMPID, msg: 'COMMAND_LONG',
    values: { target_system: target.sysid, target_component: target.compid, command: 511, confirmation: 0, param1: MSG_BY_NAME[name].id, param2: 1e6 / hz },
  }));
}

/* ---------- Web Serial ---------- */

export const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];

export function serialSupport(nav = globalThis.navigator, win = globalThis) {
  if (!nav?.serial) {
    return { ok: false, reason: win?.isSecureContext === false ? '需要 HTTPS 或 localhost 才能使用 Web Serial。' : '這個瀏覽器不支援 Web Serial，請改用電腦版 Chrome、Edge 或 Opera。' };
  }
  return { ok: true };
}

// 常見 USB 轉 UART 晶片（數傳、飛控 USB）
const USB_NAMES = { 0x0403: 'FTDI', 0x10c4: 'Silicon Labs CP210x', 0x1a86: 'WCH CH340', 0x067b: 'Prolific PL2303', 0x26ac: '3DR / Pixhawk', 0x2dae: 'CubePilot', 0x1209: 'ArduPilot (pid.codes)', 0x0483: 'STM32 VCP', 0x3162: 'Holybro' };

export class SerialLink {
  constructor(monitor, { onChange = () => {}, nav = globalThis.navigator } = {}) {
    this.monitor = monitor;
    this.onChange = onChange;
    this.nav = nav;
    this.port = null;
    this.reader = null;
    this.state = 'closed'; // closed | opening | open | error
    this.error = null;
    this.sendHeartbeat = true;
    this.txSeq = 0;
    this.txPackets = 0;
    this.timer = null;
    this.info = null;
  }

  get open() { return this.state === 'open'; }

  async connect(baudRate) {
    this.error = null;
    try {
      const port = await this.nav.serial.requestPort();
      this.state = 'opening'; this.onChange();
      await port.open({ baudRate, bufferSize: 8192 });
      this.port = port;
      this.baudRate = baudRate;
      const i = port.getInfo?.() ?? {};
      this.info = i.usbVendorId != null ? `${USB_NAMES[i.usbVendorId] ?? 'USB'}（VID ${hex4(i.usbVendorId)} / PID ${hex4(i.usbProductId)}）` : '序列埠';
      this.monitor.reset();
      this.state = 'open'; this.onChange();
      this.timer = setInterval(() => { if (this.sendHeartbeat) this.write(gcsHeartbeat(this.txSeq++ & 0xff)); }, 1000);
      if (this.sendHeartbeat) this.write(gcsHeartbeat(this.txSeq++ & 0xff));
      this.#readLoop();
    } catch (e) {
      if (e?.name === 'NotFoundError') { this.state = 'closed'; this.onChange(); return; } // 使用者取消選擇
      this.state = 'error';
      this.error = e?.name === 'InvalidStateError' ? '這個序列埠已被其他程式占用（例如 Mission Planner、QGroundControl）。' : `${e?.message ?? e}`;
      this.onChange();
    }
  }

  async #readLoop() {
    while (this.port?.readable && this.state === 'open') {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value?.length) { this.monitor.feed(value); this.onChange(); }
        }
      } catch (e) {
        if (this.state === 'open') { this.error = `讀取中斷：${e?.message ?? e}`; }
      } finally {
        try { this.reader.releaseLock(); } catch { /* 已釋放 */ }
        this.reader = null;
      }
      if (this.error) break;
    }
    if (this.state === 'open') await this.disconnect(this.error);
  }

  async write(bytes) {
    if (!this.port?.writable) return false;
    const w = this.port.writable.getWriter();
    try { await w.write(bytes); this.txPackets++; return true; } catch { return false; } finally { w.releaseLock(); }
  }

  async requestStreams() {
    const v = this.monitor.vehicle();
    if (!v) return false;
    for (const pkt of messageIntervalCommands(v, this.txSeq)) { await this.write(pkt); this.txSeq++; }
    return true;
  }

  async disconnect(err = null) {
    clearInterval(this.timer); this.timer = null;
    const port = this.port;
    this.state = err ? 'error' : 'closed';
    this.error = err;
    try { await this.reader?.cancel(); } catch { /* 忽略 */ }
    try { await port?.close(); } catch { /* 忽略 */ }
    this.port = null;
    this.onChange();
  }
}

const hex4 = (n) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`;

export function armedLabel(v) { return v.armed ? '已解鎖（ARMED）' : '上鎖（DISARMED）'; }
export function stateLabel(s) { return ENUMS.MAV_STATE[s] ?? String(s); }
