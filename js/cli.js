// 依設計計算機的選擇產生韌體設定，並提供一個可互動的 CLI 模擬器。
// Betaflight / INAV 使用 `set x = y` 語法；ArduPilot 使用 `param set X V`；
// Crazyflie / ESP-Drone 使用 `param set group.name value`。

import { CHEMISTRY } from './data/catalog.js';
import { operatingPoint } from './physics.js';

const MIXER = { quadx: 'QUADX', hex6x: 'HEX6X', x8coax: 'OCTOX8', quadplane: 'QUADX', plane: 'AIRPLANE', heli: 'HELI' };

/** 找出讓每路電流不超過電調額定的最大輸出比例（%）。 */
export function safeOutputLimit(design) {
  const full = operatingPoint(design, 1, 1);
  if (full.motorA <= design.esc.ratingA) return 100;
  let lo = 0.1, hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (operatingPoint(design, mid, 1).motorA <= design.esc.ratingA) lo = mid; else hi = mid;
  }
  return Math.floor(lo * 100);
}

/**
 * 電調協定的單一資料來源：接線圖、CLI 參數都讀這裡，避免各寫各的。
 * ArduPilot MOT_PWM_TYPE：0=Normal PWM、5=DShot300、6=DShot600（依 ArduPilot 原始碼 AP_MotorsMulticopter 的參數定義）。
 */
export const AP_PWM_TYPE = { PWM: 0, DShot300: 5, DShot600: 6 };
export function escProtocol(model, design) {
  if (design.motor.brushed) return { name: '有刷 PWM', label: 'PWM 直接驅動有刷馬達', ap: null, bf: null };
  const name = model.escProtocol ?? (design.prop.d < 3 ? 'DShot300' : 'DShot600');
  return { name, label: name === 'PWM' ? '一般 PWM（1000–2000 µs）' : `${name} 數位協定`, ap: AP_PWM_TYPE[name], bf: name.toUpperCase() };
}

/** 主電源接頭的常用連續額定（A）。超過 AS150 時以多組並聯表示。 */
export const CONNECTORS = [['PH2.0／BT2.0', 8], ['XT30', 30], ['XT60', 60], ['XT90', 90], ['AS150', 150]];

function connectorFor(amps) {
  const hit = CONNECTORS.find(([, a]) => amps <= a);
  if (hit) return hit[0];
  return `AS150 ×${Math.ceil(amps / 150)} 並聯`;
}

/** 矽膠線線徑（AWG）與常用連續載流（A），以機上短線、通風良好為前提。 */
export const WIRE_TABLE = [[3, 28], [6, 26], [10, 22], [20, 18], [35, 16], [55, 14], [80, 12], [120, 10], [200, 8], [300, 6], [Infinity, 4]];
export function wireGauge(amps) {
  return WIRE_TABLE.find(([a]) => amps <= a)[1];
}

/** FPV 穿越機的滿油門只是短時爆發，連續選用電流取峰值的 45%；其他機型以滿油門電流選用。 */
export const BURST_FACTOR = 0.45;
export function isBurstProfile(model) {
  return model.firmware === 'betaflight';
}

/**
 * 主電源（電池→配電）接頭與線徑建議的單一來源：接線圖、通電檢查都讀這裡。
 * report 為 designReport 的結果（需要 full.batteryA）。
 */
export function mainPowerSpec(model, report) {
  const peakA = report.full.batteryA;
  const burst = isBurstProfile(model);
  const sizingA = burst ? peakA * BURST_FACTOR : peakA;
  const connector = connectorFor(sizingA);
  const awg = wireGauge(sizingA);
  const note = burst
    ? `滿油門 ${peakA.toFixed(0)} A 只是數秒的短時峰值；以約 ${sizingA.toFixed(0)} A 選用 ${connector}＋${awg} AWG。長時間滿油門會讓接頭過熱。`
    : `以滿油門 ${peakA.toFixed(0)} A 作為連續電流選用 ${connector}＋${awg} AWG（爬升、抗風時可能長時間大油門）。`;
  return { peakA, sizingA, burst, connector, awg, note };
}

export { connectorFor };

/**
 * 參數的合理範圍（教學用）。min/max 超出就拒絕；ref 為依目前設計算出的值，
 * 偏離太多（例如電池容量）時接受但警告。
 */
export function paramRule(key, value, { cells, chem }) {
  const k = key.replace(/^Q_M_/, 'MOT_').replace(/^Q_/, '');
  const v = Number(value);
  const maxPack = (cells * chem.full + 0.5).toFixed(1);
  const R = {
    bat_capacity: { min: 0, max: 50000, ref: v, unit: 'mAh' },
    BATT_CAPACITY: { min: 0, max: 100000, ref: v, unit: 'mAh' },
    motor_output_limit: { min: 1, max: 100, unit: '%' },
    vbat_max_cell_voltage: { min: 370, max: 460, unit: '（0.01 V）' },
    vbat_warning_cell_voltage: { min: 280, max: 420, unit: '（0.01 V）' },
    vbat_min_cell_voltage: { min: 250, max: 400, unit: '（0.01 V）' },
    hover_throttle: { min: 1000, max: 2000, unit: 'µs' },
    motor_poles: { min: 2, max: 40 },
    small_angle: { min: 0, max: 180, unit: '°' },
    MOT_THST_HOVER: { min: 0.125, max: 0.6875, ref: v },
    MOT_PWM_TYPE: { min: 0, max: 9 },
    MOT_BAT_VOLT_MAX: { min: 0, max: Number(maxPack), unit: 'V' },
    MOT_BAT_VOLT_MIN: { min: 0, max: Number(maxPack), unit: 'V' },
    BATT_LOW_VOLT: { min: 0, max: Number(maxPack), unit: 'V' },
    BATT_CRT_VOLT: { min: 0, max: Number(maxPack), unit: 'V' },
    FRAME_CLASS: { min: 0, max: 17 },
    AIRSPEED_CRUISE: { min: 5, max: 60, unit: 'm/s' },
    AIRSPEED_MIN: { min: 5, max: 60, unit: 'm/s' },
    TRIM_THROTTLE: { min: 0, max: 100, unit: '%' },
    INS_HNTCH_FREQ: { min: 10, max: 495, unit: 'Hz' },
    'pm.lowVoltage': { min: 2.5, max: 4.35, unit: 'V' },
    'pm.criticalLowVoltage': { min: 2.5, max: 4.35, unit: 'V' },
    'posCtlPid.thrustBase': { min: 0, max: 65535 },
  }[k];
  return R ?? (Number.isFinite(v) && String(value).trim() !== '' ? { numeric: true } : null);
}

/** 檢查使用者輸入的參數值。回傳 { error } 拒絕、{ warn } 接受但警告，或 {}。 */
export function checkParamValue(p, raw) {
  const numeric = p.min != null || p.numeric;
  if (!numeric) return {};
  const v = Number(raw);
  if (!Number.isFinite(v) || String(raw).trim() === '') return { error: `${p.key} 必須是數字（收到「${raw}」）` };
  if (p.min != null && (v < p.min || v > p.max)) return { error: `${p.key} = ${raw} 超出合理範圍 ${p.min}–${p.max}${p.unit ?? ''}，未寫入` };
  if (p.ref && (v > p.ref * 1.5 || v < p.ref / 1.5)) {
    return { warn: `警告：${p.key} = ${raw}${p.unit ?? ''} 和目前設計的 ${p.ref}${p.unit ?? ''} 差很多，請確認（例如電池容量要填實際電池的 mAh，否則剩餘電量與低電量保護會不準）` };
  }
  return {};
}

/** 馬達磁極數：小於 5 g 的微型馬達多為 9N12P（12 極），其餘 12N14P（14 極）。 */
export function motorPoles(motor) { return motor.w < 5 ? 12 : 14; }

/** F9A-B 的 LED 燈條設定：隊伍顏色索引（Betaflight 預設色盤 2＝紅、10＝藍）。 */
export const TEAM_COLOR = { red: { idx: 2, name: '紅' }, blue: { idx: 10, name: '藍' } };

/** Betaflight led 指令：外圈 n 顆排成一圈，後方燈接在燈條尾端。color 為色盤索引。 */
export function ledStripLines(model, color = TEAM_COLOR.red.idx) {
  const r = model.rules;
  const lines = [];
  for (let i = 0; i < r.minLeds; i++) {
    const a = (i / r.minLeds) * Math.PI * 2;
    const x = Math.round(7.5 + 7 * Math.sin(a)), y = Math.round(7.5 - 7 * Math.cos(a));
    lines.push(`led ${i} ${x},${y}::C:${color}`);
  }
  for (let k = 0; k < r.rearLeds; k++) lines.push(`led ${r.minLeds + k} ${5 + k},15::C:${color}`);
  return lines;
}

/** 產生參數表：[{ key, value, comment }] */
export function generateParams(model, design, report) {
  const b = design.battery;
  const chem = CHEMISTRY[b.chem];
  const cells = b.cells;
  const hoverThr = report.hover ? report.hover.throttle : 0.5;
  const limit = safeOutputLimit(design);
  const fw = model.firmware;
  const P = [];
  const add = (key, value, comment = '') => P.push({ key, value: String(value), comment, ...(paramRule(key, value, { cells, chem }) ?? {}) });

  if (fw === 'betaflight') {
    const proto = escProtocol(model, design);
    add('mixer', MIXER[model.layout], `${model.motorCount} 軸混控`);
    add('serialrx_provider', 'CRSF', 'ELRS 接收機使用 CRSF 協定');
    add('motor_pwm_protocol', proto.bf, '數位電調協定（與接線圖一致）');
    add('dshot_bidir', 'ON', '雙向 DShot：RPM 濾波需要');
    add('motor_poles', motorPoles(design.motor), model.soccerStrict ? `馬達磁極數（${design.motor.name.split(' ')[0]}：${motorPoles(design.motor) === 12 ? '9N12P' : '12N14P'}）` : '馬達磁極數');
    add('yaw_motors_reversed', 'OFF', 'OFF＝槳內轉（props in）');
    add('vbat_max_cell_voltage', Math.round(chem.full * 100), `滿電 ${chem.full} V/cell`);
    add('vbat_warning_cell_voltage', Math.round((chem.empty + 0.2) * 100), '低電壓警告');
    add('vbat_min_cell_voltage', Math.round(chem.empty * 100), '最低電壓');
    add('bat_capacity', b.mAh, 'mAh，OSD 用量顯示');
    add('motor_output_limit', limit, limit < 100 ? `限制輸出以免超過電調 ${design.esc.ratingA} A` : '不限制');
    add('throttle_limit_type', 'OFF');
    if (model.soccerStrict) {
      // F9A-B：預設 25° 內才能解鎖（翻倒時不會誤解鎖），翻正用 Turtle 模式（規則允許）
      add('small_angle', 25, '傾斜超過 25° 不能解鎖（安全）；翻倒後用 Turtle 模式翻正');
      add('failsafe_procedure', 'DROP', '失控保護：馬達立即停止（FAI 規則要求）');
      add('ledstrip_profile', 'STATUS', 'LED 依下方 led 設定顯示隊伍顏色');
      // 室內球場不用 OSD（沒有圖傳），也沒有氣壓計定高（FAI 禁止自動高度修正），所以不輸出 OSD 與懸停油門
    } else {
      add('small_angle', 180, '允許任何角度解鎖（自由式翻轉後重新起飛）');
      add('osd_vbat_pos', 2433, 'OSD 顯示電池電壓');
      add('osd_current_pos', 2465, 'OSD 顯示電流');
      add('osd_mah_drawn_pos', 2497, 'OSD 顯示已用 mAh');
      add('hover_throttle', Math.round(1000 + hoverThr * 1000), '估計懸停油門（us）');
    }
  } else if (fw === 'ardupilot' && model.layout === 'plane') {
    // ArduPlane：沒有 FRAME_CLASS，舵面與油門由 SERVOn_FUNCTION 指定
    add('SERVO1_FUNCTION', 4, '4＝副翼（兩顆副翼伺服用 Y 線）');
    add('SERVO2_FUNCTION', 19, '19＝升降舵');
    add('SERVO3_FUNCTION', 70, '70＝油門（接電調）');
    add('SERVO4_FUNCTION', 21, '21＝方向舵（同時帶動鼻輪）');
    add('ARSPD_TYPE', 1, '類比空速計');
    add('AIRSPEED_CRUISE', model.wing.cruiseSpeed, '巡航空速 m/s');
    add('AIRSPEED_MIN', Math.ceil(report.wing.stallSpeed * 1.3), '最低空速（失速速度 ×1.3）');
    add('TKOFF_ROTATE_SPD', Math.ceil(report.wing.stallSpeed * 1.2), '自動起飛時超過此空速才拉起機頭');
    add('TRIM_THROTTLE', 55, '平飛所需油門 %（試飛後調整）');
    add('BATT_MONITOR', 4, '類比電壓與電流');
    add('BATT_CAPACITY', b.mAh, 'mAh');
    add('BATT_LOW_VOLT', (cells * (chem.empty + 0.2)).toFixed(1), '低電量觸發返航');
    add('BATT_CRT_VOLT', (cells * chem.empty).toFixed(1), '臨界電量觸發降落');
    add('BATT_FS_LOW_ACT', 1, '1＝返航 RTL');
    add('THR_FAILSAFE', 1, '遙控失聯保護');
  } else if (fw === 'ardupilot' && model.layout === 'heli') {
    add('FRAME_CLASS', 6, '6＝傳統直升機（Heli）');
    add('H_SW_TYPE', 3, '3＝H3_120：三顆伺服以 120° 推動十字盤（CCPM）');
    add('H_TAIL_TYPE', 0, '0＝尾伺服控制尾槳螺距');
    add('H_RSC_MODE', 4, '4＝定速（Governor）：主旋翼轉速固定，升力由螺距控制');
    add('SERVO8_FUNCTION', 31, '31＝主旋翼速度控制（接電調）');
    add('BATT_MONITOR', 4, '類比電壓與電流');
    add('BATT_CAPACITY', b.mAh, 'mAh');
    add('BATT_LOW_VOLT', (cells * (chem.empty + 0.2)).toFixed(1), '低電量觸發返航');
    add('BATT_CRT_VOLT', (cells * chem.empty).toFixed(1), '臨界電量觸發降落');
    add('BATT_FS_LOW_ACT', 2, '2＝返航 RTL');
    add('BATT_FS_CRT_ACT', 1, '1＝原地降落');
    add('FS_THR_ENABLE', 1, '遙控失聯保護');
    add('INS_HNTCH_ENABLE', 1, '諧波陷波濾波器');
    add('INS_HNTCH_FREQ', Math.max(10, Math.round((report.hover?.rpm ?? 1500) / 60)), '主旋翼轉頻（Hz）');
  } else if (fw === 'ardupilot') {
    const cls = { quadx: 1, hex6x: 2, x8coax: 4, quadplane: 1 }[model.layout];
    const pre = model.layout === 'quadplane' ? 'Q_' : '';
    if (pre) {
      add('Q_ENABLE', 1, '啟用 Quadplane 垂直起降');
      add('AIRSPEED_CRUISE', model.vtol.cruiseSpeed, '巡航空速 m/s');
      add('AIRSPEED_MIN', model.vtol.stallSpeed + 3, '最低空速（失速 +3）');
      add('Q_ASSIST_SPEED', model.vtol.stallSpeed, '低於此空速時升力馬達輔助');
      add('ARSPD_TYPE', 1, '類比空速計');
    }
    add(`${pre}FRAME_CLASS`, cls, { 1: '四軸', 2: '六軸', 4: 'X8 同軸八軸' }[cls]);
    add(`${pre}FRAME_TYPE`, 1, 'X 型');
    const mot = pre ? 'Q_M_' : 'MOT_';
    const proto = escProtocol(model, design);
    add(`${mot}PWM_TYPE`, proto.ap, `${proto.ap}＝${proto.name}（與接線圖一致）`);
    add(`${mot}BAT_VOLT_MAX`, (cells * chem.full).toFixed(1), '推力補償上限');
    add(`${mot}BAT_VOLT_MIN`, (cells * chem.empty).toFixed(1), '推力補償下限');
    add(`${mot}THST_HOVER`, hoverThr.toFixed(2), '懸停油門（由計算機估計）');
    add('BATT_MONITOR', 4, '類比電壓與電流');
    add('BATT_CAPACITY', b.mAh, 'mAh');
    add('BATT_LOW_VOLT', (cells * (chem.empty + 0.2)).toFixed(1), '低電量觸發返航');
    add('BATT_CRT_VOLT', (cells * chem.empty).toFixed(1), '臨界電量觸發降落');
    add('BATT_FS_LOW_ACT', 2, '2＝返航 RTL');
    add('BATT_FS_CRT_ACT', 1, '1＝原地降落');
    add('FS_THR_ENABLE', 1, '遙控失聯保護');
    add('INS_HNTCH_ENABLE', 1, '諧波陷波濾波器');
    add('INS_HNTCH_FREQ', Math.round((report.hover?.rpm ?? 6000) / 60), '懸停時馬達轉頻（Hz）');
  } else {
    // crazyflie / espdrone
    add('stabilizer.estimator', 2, '2＝卡爾曼濾波（使用光流擴充板時）');
    add('stabilizer.controller', 1, '1＝PID 控制器');
    add('motorPowerSet.enable', 0, '1＝手動測試馬達');
    add('pm.lowVoltage', (chem.empty + 0.2).toFixed(2), '低電壓警告');
    add('pm.criticalLowVoltage', chem.empty.toFixed(2), '強制降落電壓');
    add('posCtlPid.thrustBase', Math.round(hoverThr * 65535), '懸停推力基準（0–65535）');
    add('commander.enHighLevel', 1, '允許高階指令（takeoff／goTo）');
    if (model.firmware === 'espdrone') add('wifi.channel', 6, 'Wi-Fi AP 頻道');
  }
  return P;
}

export function firmwareInfo(model, design) {
  const mAh = design?.battery?.mAh;
  const info = {
    betaflight: { title: 'Betaflight CLI', prompt: '# ', save: 'save', hint: '輸入 help 查看指令；例：set motor_output_limit = 90' },
    ardupilot: { title: 'ArduPilot 參數（MAVProxy 風格）', prompt: 'STABILIZE> ', save: 'param save', hint: `輸入 help 查看指令；例：param set BATT_CAPACITY ${mAh ?? 3300}（這台的電池容量）` },
    crazyflie: { title: 'Crazyflie 參數（cfclient 風格）', prompt: 'cf> ', save: 'param persist', hint: '輸入 help 查看指令；例：param set pm.lowVoltage 3.2' },
    espdrone: { title: 'ESP-Drone 參數控制台', prompt: 'esp> ', save: 'param persist', hint: '輸入 help 查看指令；例：param set stabilizer.controller 1' },
  };
  return info[model.firmware];
}

/**
 * 產生完整設定文字（diff 形式）。opts.forDiff：CLI 的 diff 指令輸出（不含最後的 save）。
 */
export function renderConfig(model, params, opts = {}) {
  const fw = model.firmware;
  const lines = [];
  if (fw === 'betaflight' && model.soccerStrict) {
    const n = model.rules.minLeds + model.rules.rearLeds;
    lines.push(`# ${model.name} — 由設計計算機產生`);
    lines.push(opts.forDiff ? '# diff（只列出和預設值不同的設定；要寫入飛控請再輸入 save）' : '# 整段貼到 Betaflight CLI：最後一行 save 會儲存並重新開機');
    lines.push('feature RX_SERIAL', 'feature TELEMETRY', 'feature LED_STRIP');
    lines.push('serial 0 64 115200 57600 0 115200    # UART1（serial 0）＝ ELRS 接收機（CRSF），與接線圖一致');
    lines.push(`# LED 燈條：外圈 ${model.rules.minLeds} 顆＋後方 ${model.rules.rearLeds} 顆單線串接，共 ${n} 顆；C＝固定顏色，2＝紅隊、10＝藍隊（前鋒改用對方顏色）`);
    lines.push(...ledStripLines(model));
    for (const p of params) {
      if (p.key === 'mixer') lines.push(`mixer ${p.value}`);
      else lines.push(`set ${p.key} = ${p.value}${p.comment ? `    # ${p.comment}` : ''}`);
    }
    if (!opts.forDiff) lines.push('save');
    return lines.join('\n');
  }
  if (fw === 'betaflight') {
    lines.push(`# ${model.name} — 由設計計算機產生`, '# diff', 'feature RX_SERIAL', 'feature TELEMETRY', 'serial 0 64 115200 57600 0 115200    # UART1（serial 0）＝ ELRS 接收機（CRSF），與接線圖一致');
    for (const p of params) {
      if (p.key === 'mixer') lines.push(`mixer ${p.value}`);
      else lines.push(`set ${p.key} = ${p.value}${p.comment ? `    # ${p.comment}` : ''}`);
    }
    lines.push('save');
  } else if (fw === 'ardupilot') {
    lines.push(`# ${model.name} — ArduPilot 參數檔（.param）`);
    for (const p of params) lines.push(`${p.key.padEnd(18)} ${p.value}${p.comment ? `    # ${p.comment}` : ''}`);
  } else {
    lines.push(`# ${model.name} — Python（cflib）設定範例`, 'from cflib.crazyflie import Crazyflie', 'cf = Crazyflie()', '# ...連線後：');
    for (const p of params) lines.push(`cf.param.set_value('${p.key}', '${p.value}')${p.comment ? `  # ${p.comment}` : ''}`);
  }
  return lines.join('\n');
}

/**
 * 互動式 CLI。state: { params: [{key,value,comment}], dirty: bool, saved: bool }
 * 回傳 { output: string[], state }
 */
export function runCommand(model, state, input) {
  const fw = model.firmware;
  const cmd = input.trim();
  const out = [];
  const params = state.params.map((p) => ({ ...p }));
  let { dirty } = state;
  const find = (k) => params.find((p) => p.key.toLowerCase() === k.toLowerCase());
  if (!cmd) return { output: out, state };
  const [head, ...rest] = cmd.split(/\s+/);
  const h = head.toLowerCase();

  if (h === 'help') {
    if (fw === 'betaflight') out.push('指令：status、version、get <名稱>、set <名稱> = <值>、diff、dump、mixer [類型]、save、defaults、clear');
    else out.push('指令：status、param show <名稱|*>、param set <名稱> <值>、param diff、' + (fw === 'ardupilot' ? 'param save' : 'param persist') + '、clear');
    return { output: out, state };
  }
  if (h === 'clear') return { output: ['\u0000clear'], state };
  if (h === 'status') {
    out.push(`機型：${model.name}`, `馬達數：${model.motorCount}  混控：${MIXER[model.layout]}`, `參數：${params.length} 個${dirty ? '（有未儲存的變更）' : ''}`);
    return { output: out, state };
  }
  if (h === 'version') {
    out.push(fw === 'betaflight' ? '# Betaflight（模擬）' : `# ${firmwareInfo(model).title}（模擬）`);
    return { output: out, state };
  }

  if (fw === 'betaflight') {
    if (h === 'get') {
      const q = rest.join(' ');
      const hits = params.filter((p) => p.key.includes(q.toLowerCase()));
      if (!hits.length) out.push(`無符合 "${q}" 的參數`);
      hits.forEach((p) => out.push(`${p.key} = ${p.value}`));
    } else if (h === 'set') {
      const m = cmd.match(/^set\s+(\S+)\s*=\s*(.+)$/i);
      if (!m) out.push('語法：set <名稱> = <值>');
      else {
        const p = find(m[1]);
        if (!p) out.push(`###ERROR: 未知的參數 ${m[1]}###`);
        else {
          const chk = checkParamValue(p, m[2].trim());
          if (chk.error) out.push(`###ERROR: ${chk.error}###`);
          else { p.value = m[2].trim(); dirty = true; out.push(`${p.key} set to ${p.value}`); if (chk.warn) out.push(chk.warn); }
        }
      }
    } else if (h === 'mixer') {
      const p = find('mixer');
      if (!rest.length) out.push(`mixer ${p.value}`);
      else { p.value = rest[0].toUpperCase(); dirty = true; out.push(`mixer ${p.value}`); if (p.value !== MIXER[model.layout]) out.push(`# 警告：此機型應為 ${MIXER[model.layout]}，錯誤的混控會讓機體一起飛就翻覆！`); }
    } else if (h === 'diff' || h === 'dump') {
      out.push(...renderConfig(model, params, { forDiff: true }).split('\n'));
    } else if (h === 'save') {
      out.push('# saving', '# 重新開機中...', '# 已儲存。'); dirty = false;
    } else if (h === 'defaults') {
      out.push('# 已還原預設值（請重新產生設定或重新整理分頁）');
      return { output: out, state: { ...state, reset: true } };
    } else out.push(`###ERROR: 未知的指令 ${head}###（輸入 help）`);
  } else {
    if (h !== 'param') { out.push(`未知的指令 ${head}（輸入 help）`); return { output: out, state }; }
    const sub = (rest[0] ?? '').toLowerCase();
    if (sub === 'show') {
      const q = (rest[1] ?? '*').replace(/\*/g, '');
      const hits = params.filter((p) => p.key.toLowerCase().includes(q.toLowerCase()));
      if (!hits.length) out.push(`找不到參數 ${rest[1]}`);
      hits.forEach((p) => out.push(`${p.key.padEnd(22)} ${p.value}`));
    } else if (sub === 'set') {
      const p = find(rest[1] ?? '');
      if (!p || rest[2] == null) out.push(p ? '語法：param set <名稱> <值>' : `找不到參數 ${rest[1] ?? ''}`);
      else {
        const chk = checkParamValue(p, rest[2]);
        if (chk.error) out.push(`錯誤：${chk.error}`);
        else { p.value = rest[2]; dirty = true; out.push(`${p.key} = ${p.value}`); if (chk.warn) out.push(chk.warn); }
      }
    } else if (sub === 'diff') {
      out.push(...renderConfig(model, params).split('\n'));
    } else if (sub === 'save' || sub === 'persist') {
      out.push(`已寫入 ${params.length} 個參數到飛控。`); dirty = false;
    } else out.push('用法：param show|set|diff|' + (fw === 'ardupilot' ? 'save' : 'persist'));
  }
  return { output: out, state: { ...state, params, dirty } };
}
