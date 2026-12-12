// MAVLink v1 / v2 封包解析：CRC-16/MCRF4XX（X.25）、CRC_EXTRA、常見訊息的欄位解碼
// 純函式、無 DOM，方便在 node:test 測試。

export const MAGIC_V1 = 0xfe;
export const MAGIC_V2 = 0xfd;
const SIGNATURE_LEN = 13;

/* ---------- CRC ---------- */

export function crcAccumulate(byte, crc) {
  let tmp = (byte ^ (crc & 0xff)) & 0xff;
  tmp = (tmp ^ (tmp << 4)) & 0xff;
  return ((crc >> 8) ^ (tmp << 8) ^ (tmp << 3) ^ (tmp >> 4)) & 0xffff;
}

export function crc16(bytes, crc = 0xffff) {
  for (const b of bytes) crc = crcAccumulate(b, crc);
  return crc;
}

const TYPE_SIZE = { uint64_t: 8, int64_t: 8, double: 8, uint32_t: 4, int32_t: 4, float: 4, uint16_t: 2, int16_t: 2, uint8_t: 1, int8_t: 1, char: 1 };

// 依規格：基本欄位按型別大小由大到小穩定排序，延伸欄位（ext）照原順序接在後面
function wireOrder(fields) {
  const base = fields.filter((f) => !f.ext);
  const ext = fields.filter((f) => f.ext);
  return [...base.map((f, i) => [f, i]).sort((a, b) => TYPE_SIZE[b[0].type] - TYPE_SIZE[a[0].type] || a[1] - b[1]).map(([f]) => f), ...ext];
}

// CRC_EXTRA = 對「訊息名 + 各基本欄位的型別、名稱、陣列長度」做 CRC，再把高低位元組 XOR
export function computeCrcExtra(name, fields) {
  const enc = (s) => [...s].map((c) => c.charCodeAt(0));
  let crc = crc16(enc(`${name} `));
  for (const f of wireOrder(fields).filter((f) => !f.ext)) {
    crc = crc16(enc(`${f.type} ${f.name} `), crc);
    if (f.len) crc = crcAccumulate(f.len, crc);
  }
  return (crc & 0xff) ^ (crc >> 8);
}

/* ---------- 列舉 ---------- */

export const ENUMS = {
  MAV_TYPE: { 0: 'GENERIC', 1: 'FIXED_WING', 2: 'QUADROTOR', 3: 'COAXIAL', 4: 'HELICOPTER', 6: 'GCS', 10: 'GROUND_ROVER', 11: 'SURFACE_BOAT', 12: 'SUBMARINE', 13: 'HEXAROTOR', 14: 'OCTOROTOR', 15: 'TRICOPTER', 19: 'VTOL_TAILSITTER_DUOROTOR', 20: 'VTOL_TAILSITTER_QUADROTOR', 21: 'VTOL_TILTROTOR', 22: 'VTOL_FIXEDROTOR', 26: 'GIMBAL', 27: 'ADSB', 29: 'DODECAROTOR', 30: 'CAMERA', 42: 'DECAROTOR' },
  MAV_AUTOPILOT: { 0: 'GENERIC', 3: 'ARDUPILOTMEGA', 4: 'OPENPILOT', 8: 'INVALID（非飛控，例如地面站）', 12: 'PX4' },
  MAV_STATE: { 0: 'UNINIT', 1: 'BOOT', 2: 'CALIBRATING', 3: 'STANDBY（待命）', 4: 'ACTIVE（飛行中）', 5: 'CRITICAL', 6: 'EMERGENCY', 7: 'POWEROFF', 8: 'FLIGHT_TERMINATION' },
  GPS_FIX_TYPE: { 0: 'NO_GPS', 1: 'NO_FIX', 2: '2D_FIX', 3: '3D_FIX', 4: 'DGPS', 5: 'RTK_FLOAT', 6: 'RTK_FIXED', 7: 'STATIC', 8: 'PPP' },
  MAV_RESULT: { 0: 'ACCEPTED（接受）', 1: 'TEMPORARILY_REJECTED', 2: 'DENIED（拒絕）', 3: 'UNSUPPORTED', 4: 'FAILED', 5: 'IN_PROGRESS', 6: 'CANCELLED' },
  MAV_SEVERITY: { 0: 'EMERGENCY', 1: 'ALERT', 2: 'CRITICAL', 3: 'ERROR', 4: 'WARNING', 5: 'NOTICE', 6: 'INFO', 7: 'DEBUG' },
  MAV_PARAM_TYPE: { 1: 'UINT8', 2: 'INT8', 3: 'UINT16', 4: 'INT16', 5: 'UINT32', 6: 'INT32', 7: 'UINT64', 8: 'INT64', 9: 'REAL32', 10: 'REAL64' },
  MAV_BATTERY_FUNCTION: { 0: 'UNKNOWN', 1: 'ALL', 2: 'PROPULSION', 3: 'AVIONICS', 4: 'PAYLOAD' },
  MAV_BATTERY_TYPE: { 0: 'UNKNOWN', 1: 'LIPO', 2: 'LIFE', 3: 'LION', 4: 'NIMH' },
  MAV_CMD: {
    16: 'NAV_WAYPOINT', 20: 'NAV_RETURN_TO_LAUNCH', 21: 'NAV_LAND', 22: 'NAV_TAKEOFF', 84: 'NAV_VTOL_TAKEOFF', 85: 'NAV_VTOL_LAND',
    176: 'DO_SET_MODE', 178: 'DO_CHANGE_SPEED', 179: 'DO_SET_HOME', 183: 'DO_SET_SERVO', 241: 'PREFLIGHT_CALIBRATION', 246: 'PREFLIGHT_REBOOT_SHUTDOWN',
    300: 'MISSION_START', 400: 'COMPONENT_ARM_DISARM', 511: 'SET_MESSAGE_INTERVAL', 512: 'REQUEST_MESSAGE', 519: 'REQUEST_PROTOCOL_VERSION', 520: 'REQUEST_AUTOPILOT_CAPABILITIES',
  },
};

// ArduCopter 的 custom_mode（HEARTBEAT 來自 ArduPilot 多旋翼時才套用）
const COPTER_MODES = { 0: 'STABILIZE', 1: 'ACRO', 2: 'ALT_HOLD', 3: 'AUTO', 4: 'GUIDED', 5: 'LOITER', 6: 'RTL', 7: 'CIRCLE', 9: 'LAND', 11: 'DRIFT', 13: 'SPORT', 14: 'FLIP', 15: 'AUTOTUNE', 16: 'POSHOLD', 17: 'BRAKE', 18: 'THROW', 20: 'GUIDED_NOGPS', 21: 'SMART_RTL' };
const MULTIROTOR = new Set([2, 3, 4, 13, 14, 15, 29, 42]);

const BASE_MODE_FLAGS = [[128, 'SAFETY_ARMED（已解鎖）'], [64, 'MANUAL_INPUT'], [32, 'HIL'], [16, 'STABILIZE'], [8, 'GUIDED'], [4, 'AUTO'], [2, 'TEST'], [1, 'CUSTOM_MODE']];
const SENSOR_BITS = ['3D_GYRO', '3D_ACCEL', '3D_MAG', 'ABS_PRESSURE', 'DIFF_PRESSURE', 'GPS', 'OPTICAL_FLOW', 'VISION_POSITION', 'LASER_POSITION', 'EXTERNAL_GROUND_TRUTH', 'ANGULAR_RATE_CONTROL', 'ATTITUDE_STABILIZATION', 'YAW_POSITION', 'Z_ALTITUDE_CONTROL', 'XY_POSITION_CONTROL', 'MOTOR_OUTPUTS', 'RC_RECEIVER', '3D_GYRO2', '3D_ACCEL2', '3D_MAG2', 'GEOFENCE', 'AHRS', 'TERRAIN', 'REVERSE_MOTOR', 'LOGGING', 'BATTERY', 'PROXIMITY', 'SATCOM', 'PREARM_CHECK', 'OBSTACLE_AVOIDANCE', 'PROPULSION', 'EXTENSION_USED'];

const flagList = (v, flags) => flags.filter(([bit]) => v & bit).map(([, n]) => n).join(' | ') || '（無）';
const sensorList = (v) => SENSOR_BITS.filter((_, i) => (v >>> i) & 1).join(', ') || '（無）';

/* ---------- 訊息定義（欄位依 XML 定義順序；ext 為 MAVLink 2 延伸欄位） ---------- */

const F = (type, name, opts = {}) => ({ type, name, ...opts });
const deg7 = (v) => `${(v / 1e7).toFixed(7)}°`;
const rad = (v) => `${v.toFixed(4)} rad（${(v * 180 / Math.PI).toFixed(2)}°）`;
const rads = (v) => `${v.toFixed(4)} rad/s（${(v * 180 / Math.PI).toFixed(1)}°/s）`;
const mm = (v) => `${(v / 1000).toFixed(3)} m`;
const cms = (v) => `${(v / 100).toFixed(2)} m/s`;
const unknownIfMax = (max, fmt) => (v) => (v === max ? '未知' : fmt(v));
const enumOf = (name) => (v) => `${ENUMS[name][v] ?? '未知'}（${v}）`;

const DEFS = [
  { id: 0, name: 'HEARTBEAT', desc: '心跳：每秒一次，告知機型、飛控與目前狀態', fields: [
    F('uint8_t', 'type', { fmt: enumOf('MAV_TYPE') }),
    F('uint8_t', 'autopilot', { fmt: enumOf('MAV_AUTOPILOT') }),
    F('uint8_t', 'base_mode', { fmt: (v) => `0x${v.toString(16).padStart(2, '0')}：${flagList(v, BASE_MODE_FLAGS)}` }),
    F('uint32_t', 'custom_mode', { fmt: (v, all) => (all.autopilot === 3 && MULTIROTOR.has(all.type) && COPTER_MODES[v] ? `${v}（ArduCopter ${COPTER_MODES[v]}）` : String(v)) }),
    F('uint8_t', 'system_status', { fmt: enumOf('MAV_STATE') }),
    F('uint8_t', 'mavlink_version'),
  ] },
  { id: 1, name: 'SYS_STATUS', desc: '系統狀態：感測器健康、電池電壓電流、通訊錯誤', fields: [
    F('uint32_t', 'onboard_control_sensors_present', { fmt: sensorList }),
    F('uint32_t', 'onboard_control_sensors_enabled', { fmt: sensorList }),
    F('uint32_t', 'onboard_control_sensors_health', { fmt: sensorList }),
    F('uint16_t', 'load', { fmt: (v) => `${(v / 10).toFixed(1)} %（主迴圈負載）` }),
    F('uint16_t', 'voltage_battery', { fmt: unknownIfMax(0xffff, (v) => `${(v / 1000).toFixed(3)} V`) }),
    F('int16_t', 'current_battery', { fmt: (v) => (v === -1 ? '未知' : `${(v / 100).toFixed(2)} A`) }),
    F('int8_t', 'battery_remaining', { fmt: (v) => (v === -1 ? '未知' : `${v} %`) }),
    F('uint16_t', 'drop_rate_comm', { fmt: (v) => `${(v / 100).toFixed(2)} %` }),
    F('uint16_t', 'errors_comm'),
    F('uint16_t', 'errors_count1'), F('uint16_t', 'errors_count2'), F('uint16_t', 'errors_count3'), F('uint16_t', 'errors_count4'),
    F('uint32_t', 'onboard_control_sensors_present_extended', { ext: true }),
    F('uint32_t', 'onboard_control_sensors_enabled_extended', { ext: true }),
    F('uint32_t', 'onboard_control_sensors_health_extended', { ext: true }),
  ] },
  { id: 2, name: 'SYSTEM_TIME', desc: '系統時間：UNIX 時間與開機時間', fields: [
    F('uint64_t', 'time_unix_usec', { fmt: (v) => (v === 0n ? '0（尚未取得時間）' : `${new Date(Number(v / 1000n)).toISOString()}`) }),
    F('uint32_t', 'time_boot_ms', { unit: 'ms' }),
  ] },
  { id: 22, name: 'PARAM_VALUE', desc: '參數值：回應參數讀取或寫入', fields: [
    F('char', 'param_id', { len: 16 }),
    F('float', 'param_value'),
    F('uint8_t', 'param_type', { fmt: (v) => `MAV_PARAM_TYPE_${ENUMS.MAV_PARAM_TYPE[v] ?? '?'}（${v}）` }),
    F('uint16_t', 'param_count'),
    F('uint16_t', 'param_index', { fmt: (v) => (v === 0xffff ? '65535（未指定）' : String(v)) }),
  ] },
  { id: 24, name: 'GPS_RAW_INT', desc: 'GPS 原始資料：定位類型、座標、衛星數', fields: [
    F('uint64_t', 'time_usec', { unit: 'µs' }),
    F('uint8_t', 'fix_type', { fmt: enumOf('GPS_FIX_TYPE') }),
    F('int32_t', 'lat', { fmt: deg7 }), F('int32_t', 'lon', { fmt: deg7 }),
    F('int32_t', 'alt', { fmt: (v) => `${mm(v)}（MSL）` }),
    F('uint16_t', 'eph', { fmt: unknownIfMax(0xffff, (v) => (v / 100).toFixed(2)) }),
    F('uint16_t', 'epv', { fmt: unknownIfMax(0xffff, (v) => (v / 100).toFixed(2)) }),
    F('uint16_t', 'vel', { fmt: unknownIfMax(0xffff, cms) }),
    F('uint16_t', 'cog', { fmt: unknownIfMax(0xffff, (v) => `${(v / 100).toFixed(2)}°`) }),
    F('uint8_t', 'satellites_visible', { fmt: unknownIfMax(0xff, (v) => `${v} 顆`) }),
    F('int32_t', 'alt_ellipsoid', { ext: true, fmt: mm }),
    F('uint32_t', 'h_acc', { ext: true, fmt: mm }), F('uint32_t', 'v_acc', { ext: true, fmt: mm }),
    F('uint32_t', 'vel_acc', { ext: true, unit: 'mm/s' }), F('uint32_t', 'hdg_acc', { ext: true, unit: 'degE5' }),
    F('uint16_t', 'yaw', { ext: true, fmt: (v) => (v === 0 ? '0（不支援）' : `${(v / 100).toFixed(2)}°`) }),
  ] },
  { id: 30, name: 'ATTITUDE', desc: '姿態：滾轉、俯仰、偏航角與角速度', fields: [
    F('uint32_t', 'time_boot_ms', { unit: 'ms' }),
    F('float', 'roll', { fmt: rad }), F('float', 'pitch', { fmt: rad }), F('float', 'yaw', { fmt: rad }),
    F('float', 'rollspeed', { fmt: rads }), F('float', 'pitchspeed', { fmt: rads }), F('float', 'yawspeed', { fmt: rads }),
  ] },
  { id: 33, name: 'GLOBAL_POSITION_INT', desc: '融合後的全球位置：經緯度、高度、速度、航向', fields: [
    F('uint32_t', 'time_boot_ms', { unit: 'ms' }),
    F('int32_t', 'lat', { fmt: deg7 }), F('int32_t', 'lon', { fmt: deg7 }),
    F('int32_t', 'alt', { fmt: (v) => `${mm(v)}（MSL）` }),
    F('int32_t', 'relative_alt', { fmt: (v) => `${mm(v)}（相對起飛點）` }),
    F('int16_t', 'vx', { fmt: (v) => `${cms(v)}（北）` }), F('int16_t', 'vy', { fmt: (v) => `${cms(v)}（東）` }), F('int16_t', 'vz', { fmt: (v) => `${cms(v)}（下）` }),
    F('uint16_t', 'hdg', { fmt: unknownIfMax(0xffff, (v) => `${(v / 100).toFixed(2)}°`) }),
  ] },
  { id: 36, name: 'SERVO_OUTPUT_RAW', desc: '伺服／馬達輸出 PWM', fields: [
    F('uint32_t', 'time_usec', { unit: 'µs' }),
    F('uint8_t', 'port'),
    ...Array.from({ length: 8 }, (_, i) => F('uint16_t', `servo${i + 1}_raw`, { unit: 'µs' })),
    ...Array.from({ length: 8 }, (_, i) => F('uint16_t', `servo${i + 9}_raw`, { unit: 'µs', ext: true })),
  ] },
  { id: 65, name: 'RC_CHANNELS', desc: '遙控器 18 個通道的 PWM 值', fields: [
    F('uint32_t', 'time_boot_ms', { unit: 'ms' }),
    F('uint8_t', 'chancount'),
    ...Array.from({ length: 18 }, (_, i) => F('uint16_t', `chan${i + 1}_raw`, { fmt: unknownIfMax(0xffff, (v) => `${v} µs`) })),
    F('uint8_t', 'rssi', { fmt: unknownIfMax(255, (v) => `${v}（${Math.round((v / 254) * 100)} %）`) }),
  ] },
  { id: 74, name: 'VFR_HUD', desc: '儀表資料：空速、地速、航向、油門、高度、爬升率', fields: [
    F('float', 'airspeed', { fmt: (v) => `${v.toFixed(2)} m/s` }), F('float', 'groundspeed', { fmt: (v) => `${v.toFixed(2)} m/s` }),
    F('int16_t', 'heading', { unit: '°' }), F('uint16_t', 'throttle', { unit: '%' }),
    F('float', 'alt', { fmt: (v) => `${v.toFixed(2)} m` }), F('float', 'climb', { fmt: (v) => `${v.toFixed(2)} m/s` }),
  ] },
  { id: 76, name: 'COMMAND_LONG', desc: '長指令：解鎖、起飛、降落、請求訊息等', fields: [
    F('uint8_t', 'target_system'), F('uint8_t', 'target_component'),
    F('uint16_t', 'command', { fmt: (v) => `MAV_CMD_${ENUMS.MAV_CMD[v] ?? '?'}（${v}）` }),
    F('uint8_t', 'confirmation'),
    ...[1, 2, 3, 4, 5, 6, 7].map((i) => F('float', `param${i}`, { fmt: (v, all) => cmdParam(all.command, i, v) })),
  ] },
  { id: 77, name: 'COMMAND_ACK', desc: '指令回覆：結果是否被接受', fields: [
    F('uint16_t', 'command', { fmt: (v) => `MAV_CMD_${ENUMS.MAV_CMD[v] ?? '?'}（${v}）` }),
    F('uint8_t', 'result', { fmt: enumOf('MAV_RESULT') }),
    F('uint8_t', 'progress', { ext: true }), F('int32_t', 'result_param2', { ext: true }),
    F('uint8_t', 'target_system', { ext: true }), F('uint8_t', 'target_component', { ext: true }),
  ] },
  { id: 147, name: 'BATTERY_STATUS', desc: '電池狀態：各電芯電壓、電流、已用容量', fields: [
    F('uint8_t', 'id'),
    F('uint8_t', 'battery_function', { fmt: enumOf('MAV_BATTERY_FUNCTION') }),
    F('uint8_t', 'type', { fmt: enumOf('MAV_BATTERY_TYPE') }),
    F('int16_t', 'temperature', { fmt: (v) => (v === 32767 ? '未知' : `${(v / 100).toFixed(2)} °C`) }),
    F('uint16_t', 'voltages', { len: 10, fmt: (arr) => arr.filter((v) => v !== 0xffff).map((v) => `${(v / 1000).toFixed(3)} V`).join('、') || '（無資料）' }),
    F('int16_t', 'current_battery', { fmt: (v) => (v === -1 ? '未知' : `${(v / 100).toFixed(2)} A`) }),
    F('int32_t', 'current_consumed', { fmt: (v) => (v === -1 ? '未知' : `${v} mAh`) }),
    F('int32_t', 'energy_consumed', { fmt: (v) => (v === -1 ? '未知' : `${(v / 100).toFixed(2)} kJ`) }),
    F('int8_t', 'battery_remaining', { fmt: (v) => (v === -1 ? '未知' : `${v} %`) }),
    F('int32_t', 'time_remaining', { ext: true, unit: 's' }),
    F('uint8_t', 'charge_state', { ext: true }),
    F('uint16_t', 'voltages_ext', { ext: true, len: 4 }),
    F('uint8_t', 'mode', { ext: true }),
    F('uint32_t', 'fault_bitmask', { ext: true }),
  ] },
  { id: 253, name: 'STATUSTEXT', desc: '狀態文字：飛控送出的訊息（例如 PreArm 錯誤）', fields: [
    F('uint8_t', 'severity', { fmt: enumOf('MAV_SEVERITY') }),
    F('char', 'text', { len: 50 }),
    F('uint16_t', 'id', { ext: true }), F('uint8_t', 'chunk_seq', { ext: true }),
  ] },
];

function cmdParam(cmd, i, v) {
  const n = +v.toFixed(4);
  if (cmd === 400 && i === 1) return `${n}（${v === 1 ? '解鎖 ARM' : v === 0 ? '上鎖 DISARM' : '?'}）`;
  if (cmd === 400 && i === 2) return `${n}${v === 21196 ? '（強制，略過安全檢查）' : ''}`;
  if (cmd === 22 && i === 7) return `${n} m（起飛高度）`;
  if ((cmd === 511 || cmd === 512) && i === 1) return `${n}（${MSG_BY_ID[v]?.name ?? '訊息 ID'}）`;
  if (cmd === 511 && i === 2) return `${n} µs（${v > 0 ? `${(1e6 / v).toFixed(1)} Hz` : v === -1 ? '停止' : '預設'}）`;
  return String(n);
}

export const MESSAGES = DEFS.map((d) => {
  const wire = wireOrder(d.fields);
  let off = 0;
  const layout = wire.map((f) => { const size = TYPE_SIZE[f.type] * (f.len ?? 1); const o = { ...f, offset: off, size }; off += size; return o; });
  const baseLen = layout.filter((f) => !f.ext).reduce((s, f) => s + f.size, 0);
  return { ...d, crcExtra: computeCrcExtra(d.name, d.fields), layout, baseLen, maxLen: off };
});
export const MSG_BY_ID = Object.fromEntries(MESSAGES.map((m) => [m.id, m]));
export const MSG_BY_NAME = Object.fromEntries(MESSAGES.map((m) => [m.name, m]));

/* ---------- 十六進位輸入 ---------- */

export function parseHex(text) {
  const cleaned = String(text).replace(/0x/gi, ' ').replace(/[^0-9a-f]+/gi, ' ').trim();
  if (!cleaned) return { bytes: new Uint8Array(0), error: null };
  const tokens = cleaned.split(' ');
  // 有分隔符號時每個 token 為一個位元組；連續字串則兩兩切開
  const pieces = tokens.length > 1 && tokens.every((t) => t.length <= 2) ? tokens : tokens.join('').match(/.{1,2}/g);
  const odd = tokens.length === 1 || !tokens.every((t) => t.length <= 2) ? tokens.join('').length % 2 === 1 : false;
  return { bytes: Uint8Array.from(pieces.map((p) => parseInt(p, 16))), error: odd ? '十六進位字元數為奇數，最後半個位元組被當成 0x0?' : null };
}

/**
 * 輸入檢查（不改變 parseHex 的寬鬆解析）：找出不是十六進位、空白、逗號或 0x 前綴的字元。
 * 回傳 { ok, bad: 前幾個不合法字元, count }。
 */
export function validateHexInput(text) {
  const rest = String(text).replace(/0x/gi, '').replace(/[0-9a-f\s,;:\-]/gi, '');
  const bad = [...new Set(rest)].slice(0, 6);
  return { ok: rest.length === 0, bad, count: rest.length };
}

export const toHex = (bytes, sep = ' ') => [...bytes].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(sep);

/* ---------- 酬載編解碼 ---------- */

function readScalar(dv, type, off) {
  switch (type) {
    case 'uint8_t': case 'char': return dv.getUint8(off);
    case 'int8_t': return dv.getInt8(off);
    case 'uint16_t': return dv.getUint16(off, true);
    case 'int16_t': return dv.getInt16(off, true);
    case 'uint32_t': return dv.getUint32(off, true);
    case 'int32_t': return dv.getInt32(off, true);
    case 'uint64_t': return dv.getBigUint64(off, true);
    case 'int64_t': return dv.getBigInt64(off, true);
    case 'float': return dv.getFloat32(off, true);
    case 'double': return dv.getFloat64(off, true);
  }
}

function writeScalar(dv, type, off, v) {
  switch (type) {
    case 'uint8_t': case 'char': return dv.setUint8(off, v);
    case 'int8_t': return dv.setInt8(off, v);
    case 'uint16_t': return dv.setUint16(off, v, true);
    case 'int16_t': return dv.setInt16(off, v, true);
    case 'uint32_t': return dv.setUint32(off, v, true);
    case 'int32_t': return dv.setInt32(off, v, true);
    case 'uint64_t': return dv.setBigUint64(off, BigInt(v), true);
    case 'int64_t': return dv.setBigInt64(off, BigInt(v), true);
    case 'float': return dv.setFloat32(off, v, true);
    case 'double': return dv.setFloat64(off, v, true);
  }
}

export function decodePayload(msg, payload) {
  // MAVLink 2 會截掉尾端的 0，解碼前補回完整長度
  const buf = new Uint8Array(msg.maxLen);
  buf.set(payload.subarray(0, msg.maxLen));
  const dv = new DataView(buf.buffer);
  const values = {};
  for (const f of msg.layout) {
    if (f.type === 'char') {
      const raw = buf.subarray(f.offset, f.offset + f.size);
      const end = raw.indexOf(0);
      values[f.name] = new TextDecoder().decode(end === -1 ? raw : raw.subarray(0, end));
    } else if (f.len) {
      values[f.name] = Array.from({ length: f.len }, (_, i) => readScalar(dv, f.type, f.offset + i * TYPE_SIZE[f.type]));
    } else values[f.name] = readScalar(dv, f.type, f.offset);
  }
  // 依定義順序輸出，比較好讀
  const fields = msg.fields.map((def) => {
    const lay = msg.layout.find((l) => l.name === def.name);
    const v = values[def.name];
    let text;
    if (def.fmt) text = def.fmt(v, values);
    else if (Array.isArray(v)) text = v.join(', ') + (def.unit ? ` ${def.unit}` : '');
    else if (typeof v === 'number' && def.type === 'float') text = `${+v.toFixed(6)}${def.unit ? ` ${def.unit}` : ''}`;
    else text = def.type === 'char' ? JSON.stringify(v) : `${v}${def.unit ? ` ${def.unit}` : ''}`;
    return { name: def.name, type: def.len ? `${def.type}[${def.len}]` : def.type, offset: lay.offset, size: lay.size, ext: !!def.ext, present: lay.offset < payload.length, raw: v, text };
  });
  return { values, fields };
}

export function encodePayload(msg, values, { truncate = true } = {}) {
  const buf = new Uint8Array(msg.maxLen);
  const dv = new DataView(buf.buffer);
  for (const f of msg.layout) {
    const v = values[f.name];
    if (v == null) continue;
    if (f.type === 'char') buf.set(new TextEncoder().encode(String(v)).subarray(0, f.size), f.offset);
    else if (f.len) v.forEach((x, i) => writeScalar(dv, f.type, f.offset + i * TYPE_SIZE[f.type], x));
    else writeScalar(dv, f.type, f.offset, v);
  }
  if (!truncate) return buf;
  let n = buf.length;
  while (n > 1 && buf[n - 1] === 0) n--;
  return buf.subarray(0, n);
}

/* ---------- 封包組裝與解析 ---------- */

export function encodePacket({ version = 2, seq = 0, sysid = 1, compid = 1, msg, values, payload, incompat = 0, compat = 0 }) {
  const m = typeof msg === 'string' ? MSG_BY_NAME[msg] : msg;
  let body = payload ?? (version === 1 ? encodePayload(m, values, { truncate: false }).subarray(0, m.baseLen) : encodePayload(m, values));
  const header = version === 1
    ? [MAGIC_V1, body.length, seq, sysid, compid, m.id]
    : [MAGIC_V2, body.length, incompat, compat, seq, sysid, compid, m.id & 0xff, (m.id >> 8) & 0xff, (m.id >> 16) & 0xff];
  const crc = crcAccumulate(m.crcExtra, crc16([...header.slice(1), ...body]));
  return Uint8Array.from([...header, ...body, crc & 0xff, crc >> 8]);
}

function tryPacket(bytes, i) {
  const magic = bytes[i];
  const v2 = magic === MAGIC_V2;
  const hdrLen = v2 ? 10 : 6;
  if (i + 2 > bytes.length) return { truncated: true, need: hdrLen + 2, have: bytes.length - i };
  const len = bytes[i + 1];
  if (i + hdrLen > bytes.length) return { truncated: true, need: hdrLen + len + 2, have: bytes.length - i };
  const incompat = v2 ? bytes[i + 2] : 0;
  const signed = v2 && (incompat & 1) === 1;
  const total = hdrLen + len + 2 + (signed ? SIGNATURE_LEN : 0);
  if (i + total > bytes.length) return { truncated: true, need: total, have: bytes.length - i };
  const p = bytes.subarray(i, i + total);
  const msgid = v2 ? p[7] | (p[8] << 8) | (p[9] << 16) : p[5];
  const payload = p.subarray(hdrLen, hdrLen + len);
  const crcGot = p[hdrLen + len] | (p[hdrLen + len + 1] << 8);
  const msg = MSG_BY_ID[msgid] ?? null;
  const crcBase = crc16(p.subarray(1, hdrLen + len));
  const crcExpected = msg ? crcAccumulate(msg.crcExtra, crcBase) : null;
  const pkt = {
    offset: i, length: total, version: v2 ? 2 : 1, bytes: p,
    header: v2
      ? { magic, len, incompat_flags: incompat, compat_flags: p[3], seq: p[4], sysid: p[5], compid: p[6], msgid }
      : { magic, len, seq: p[2], sysid: p[3], compid: p[4], msgid },
    signed, payload, msg,
    crc: { got: crcGot, expected: crcExpected, ok: crcExpected === crcGot, extra: msg?.crcExtra ?? null },
    warnings: [],
  };
  if (signed) {
    const s = p.subarray(hdrLen + len + 2);
    let ts = 0; for (let k = 6; k >= 1; k--) ts = ts * 256 + s[k];
    pkt.signature = { linkId: s[0], timestamp: ts, sig: toHex(s.subarray(7), '') };
  }
  if (msg) {
    if (pkt.version === 1 && len !== msg.baseLen) pkt.warnings.push(`MAVLink 1 的 ${msg.name} 酬載應為 ${msg.baseLen} bytes，實際 ${len}`);
    if (len > msg.maxLen) pkt.warnings.push(`酬載 ${len} bytes 超過 ${msg.name} 的最大長度 ${msg.maxLen}`);
    if (pkt.version === 2 && len < msg.maxLen) pkt.notes = `MAVLink 2 截掉了尾端 ${msg.maxLen - len} 個 0x00，解碼時已補回`;
    pkt.decoded = decodePayload(msg, payload);
  }
  return pkt;
}

// 在位元組流中找出所有封包；CRC 不對的話也列出（教學用），但只在找不到其他同步點時才吃掉整段
export function parseStream(bytes) {
  const packets = [];
  const junk = [];
  let i = 0;
  let junkStart = -1;
  const flushJunk = (end) => { if (junkStart >= 0) { junk.push({ offset: junkStart, bytes: bytes.subarray(junkStart, end) }); junkStart = -1; } };
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === MAGIC_V1 || b === MAGIC_V2) {
      const pkt = tryPacket(bytes, i);
      if (pkt && !pkt.truncated && (pkt.crc.ok || pkt.msg == null || !hasValidPacketInside(bytes, i, pkt.length))) {
        flushJunk(i);
        packets.push(pkt);
        i += pkt.length;
        continue;
      }
      if (pkt?.truncated) {
        flushJunk(i);
        packets.push({ offset: i, truncated: true, version: b === MAGIC_V2 ? 2 : 1, need: pkt.need, have: pkt.have, bytes: bytes.subarray(i) });
        break;
      }
    }
    if (junkStart < 0) junkStart = i;
    i++;
  }
  flushJunk(bytes.length);
  return { packets, junk };
}

function hasValidPacketInside(bytes, start, len) {
  for (let j = start + 1; j < start + len && j < bytes.length; j++) {
    if (bytes[j] === MAGIC_V1 || bytes[j] === MAGIC_V2) {
      const p = tryPacket(bytes, j);
      if (p && !p.truncated && p.crc.ok) return true;
    }
  }
  return false;
}

/* ---------- 範例封包 ---------- */

function badCrc(pkt) { const b = Uint8Array.from(pkt); b[b.length - 1] ^= 0x5a; return b; }

export const EXAMPLES = (() => {
  const hb = { type: 2, autopilot: 3, base_mode: 0x81 | 0x10 | 0x08, custom_mode: 5, system_status: 4, mavlink_version: 3 };
  const list = [
    { id: 'hb-v1', label: 'HEARTBEAT（v1）', note: 'ArduCopter 四軸已解鎖、LOITER 模式', bytes: encodePacket({ version: 1, seq: 0, msg: 'HEARTBEAT', values: hb }) },
    { id: 'hb-v2', label: 'HEARTBEAT（v2）', note: '同一個心跳改用 MAVLink 2 傳送', bytes: encodePacket({ version: 2, seq: 1, msg: 'HEARTBEAT', values: hb }) },
    { id: 'sys', label: 'SYS_STATUS', note: '4S 電池 15.2 V、12.5 A、剩 76 %', bytes: encodePacket({ seq: 2, msg: 'SYS_STATUS', values: {
      onboard_control_sensors_present: 0x1360fc2f, onboard_control_sensors_enabled: 0x1320fc2f, onboard_control_sensors_health: 0x1360fc2f,
      load: 235, voltage_battery: 15210, current_battery: 1250, battery_remaining: 76, drop_rate_comm: 0, errors_comm: 0 } }) },
    { id: 'att', label: 'ATTITUDE', note: '右滾 5°、抬頭 -3°、航向 90°', bytes: encodePacket({ seq: 3, msg: 'ATTITUDE', values: {
      time_boot_ms: 123456, roll: 5 * Math.PI / 180, pitch: -3 * Math.PI / 180, yaw: Math.PI / 2, rollspeed: 0.02, pitchspeed: -0.01, yawspeed: 0.15 } }) },
    { id: 'gpi', label: 'GLOBAL_POSITION_INT', note: '台北實踐大學附近、離地 25 m', bytes: encodePacket({ seq: 4, msg: 'GLOBAL_POSITION_INT', values: {
      time_boot_ms: 123500, lat: 250835000, lon: 1215440000, alt: 45000, relative_alt: 25000, vx: 150, vy: -40, vz: -20, hdg: 9000 } }) },
    { id: 'gps', label: 'GPS_RAW_INT', note: '3D Fix、14 顆衛星', bytes: encodePacket({ seq: 5, msg: 'GPS_RAW_INT', values: {
      time_usec: 123500000n, fix_type: 3, lat: 250835000, lon: 1215440000, alt: 45000, eph: 75, epv: 110, vel: 155, cog: 9000, satellites_visible: 14 } }) },
    { id: 'arm', label: 'COMMAND_LONG 解鎖', note: '地面站（255/190）要求 1 號機解鎖', bytes: encodePacket({ seq: 6, sysid: 255, compid: 190, msg: 'COMMAND_LONG', values: {
      target_system: 1, target_component: 1, command: 400, confirmation: 0, param1: 1 } }) },
    { id: 'takeoff', label: 'COMMAND_LONG 起飛', note: 'NAV_TAKEOFF 到 10 m', bytes: encodePacket({ seq: 7, sysid: 255, compid: 190, msg: 'COMMAND_LONG', values: {
      target_system: 1, target_component: 1, command: 22, param7: 10 } }) },
    { id: 'ack', label: 'COMMAND_ACK', note: '飛控回覆解鎖指令已接受', bytes: encodePacket({ seq: 8, msg: 'COMMAND_ACK', values: { command: 400, result: 0 } }) },
    { id: 'vfr', label: 'VFR_HUD', note: '地速 8.2 m/s、油門 42 %', bytes: encodePacket({ seq: 9, msg: 'VFR_HUD', values: { airspeed: 7.9, groundspeed: 8.2, heading: 90, throttle: 42, alt: 25.3, climb: 0.4 } }) },
    { id: 'rc', label: 'RC_CHANNELS', note: '8 通道、油門中位', bytes: encodePacket({ seq: 10, msg: 'RC_CHANNELS', values: {
      time_boot_ms: 123600, chancount: 8, chan1_raw: 1500, chan2_raw: 1500, chan3_raw: 1500, chan4_raw: 1500, chan5_raw: 1900, chan6_raw: 1100, chan7_raw: 1100, chan8_raw: 1500, rssi: 230 } }) },
    { id: 'bat', label: 'BATTERY_STATUS', note: '4S 各電芯電壓', bytes: encodePacket({ seq: 11, msg: 'BATTERY_STATUS', values: {
      id: 0, battery_function: 1, type: 1, temperature: 3150, voltages: [3810, 3805, 3798, 3802, ...Array(6).fill(0xffff)], current_battery: 1250, current_consumed: 640, energy_consumed: 3500, battery_remaining: 76 } }) },
    { id: 'txt', label: 'STATUSTEXT', note: 'PreArm 錯誤訊息', bytes: encodePacket({ seq: 12, msg: 'STATUSTEXT', values: { severity: 2, text: 'PreArm: Compass not calibrated' } }) },
    { id: 'param', label: 'PARAM_VALUE', note: '參數 BATT_CAPACITY = 1500', bytes: encodePacket({ seq: 13, msg: 'PARAM_VALUE', values: { param_id: 'BATT_CAPACITY', param_value: 1500, param_type: 6, param_count: 1205, param_index: 312 } }) },
  ];
  const hbV2 = list[1].bytes;
  const attV2 = list[3].bytes;
  list.push(
    { id: 'stream', label: '連續資料流', note: '雜訊 + 三個封包連在一起，模擬從序列埠抓下來的資料', bytes: Uint8Array.from([0x00, 0x13, 0x37, ...hbV2, ...attV2, ...list[8].bytes]) },
    { id: 'bad', label: 'CRC 錯誤', note: '最後一個位元組被改壞，CRC 驗證失敗', bytes: badCrc(hbV2) },
  );
  return list;
})();
