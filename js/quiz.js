// 依機型與目前設計產生測驗題目。

import { formatMass } from './physics.js';
import { motorLayout } from './data/models.js';
import { CHEMISTRY } from './data/catalog.js';

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function shuffleQ(q0, rand) {
  // 正確答案一律放在 options[0]，去除重複的干擾選項
  const q = { ...q0, options: [...new Set(q0.options)], answer: 0 };
  const idx = q.options.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return { ...q, options: idx.map((i) => q.options[i]), answer: idx.indexOf(q.answer) };
}

const uniq = (arr) => [...new Set(arr)];

/** 產生 count 道題目。report 來自 designReport。 */
export function buildQuiz(model, report, { seed = 1, count = 8 } = {}) {
  const { design } = report;
  const b = design.battery;
  const chem = CHEMISTRY[b.chem];
  const layout = motorLayout(model);
  const m1 = layout.find((x) => x.num === 1);
  const battA = Math.round((b.mAh * b.C) / 1000);
  const nominal = +(b.cells * chem.nominal).toFixed(1);
  const twRounded = report.tw.toFixed(1);
  const qs = [];

  qs.push({ q: `${model.short} 有幾顆馬達？`, options: uniq([model.motorCount, 4, 6, 8, 3].map(String)).slice(0, 4), answer: 0,
    explain: `${model.name} 是 ${{ quadx: '四軸 X 型', hex6x: '六軸', x8coax: 'X8 同軸（4 支機臂上下各一顆）', quadplane: '四旋翼加一顆後推馬達的 Quadplane', plane: '單發動機的固定翼（機頭一顆拉力馬達，升力來自機翼）', heli: '單旋翼直升機（一顆主馬達經齒輪帶動主旋翼，尾旋翼由皮帶或軸傳動）' }[model.layout]}，${model.wing ? '馬達' : '升力馬達'}共 ${model.motorCount} 顆。` });
  qs.push({ q: `目前選用 ${b.name}，標稱電壓是多少？`, options: [`${nominal} V`, `${(b.cells * 4.2).toFixed(1)} V`, `${(b.cells * 3.0).toFixed(1)} V`, `${b.cells} V`], answer: 0,
    explain: `${chem.label} 每顆電芯標稱 ${chem.nominal} V，${b.cells}S 即 ${b.cells} × ${chem.nominal} = ${nominal} V；滿電則是 ${(b.cells * chem.full).toFixed(1)} V。` });
  qs.push({ q: `${b.mAh}mAh ${b.C}C 的電池，最大持續放電電流約為？`, options: [`${battA} A`, `${b.C} A`, `${Math.round(b.mAh / 10)} A`, `${Math.round(battA / 2)} A`], answer: 0,
    explain: `最大持續電流 = 容量（Ah）× C 值 = ${b.mAh / 1000} × ${b.C} = ${battA} A。滿油門需求超過這個值時，電池會過熱、電壓嚴重下降。` });
  qs.push({ q: `起飛重量 ${formatMass(report.auw)}、總推力 ${formatMass(report.full.thrustG)}，推重比約為？`, options: uniq([twRounded, (report.tw / 2).toFixed(1), (report.tw * 1.6).toFixed(1), (report.tw + 3).toFixed(1)]), answer: 0,
    explain: `推重比 = 總推力 ÷ 重量 = ${report.full.thrustG.toFixed(0)} ÷ ${report.auw.toFixed(0)} ≈ ${twRounded}。此機型建議至少 ${model.minTw}:1。` });
  qs.push({ q: '進行馬達轉向測試時，螺旋槳應該？', options: ['必須拆下', '裝上才看得出轉向', '只裝一半', '都可以'], answer: 0,
    explain: '馬達測試時槳必須拆下，否則馬達意外全速轉動會造成嚴重受傷。' });
  qs.push({ q: '冒煙測試（smoke test）的主要目的是？', options: ['第一次通電時用限流器找出短路', '測試馬達最大推力', '校正加速度計', '測試圖傳距離'], answer: 0,
    explain: '第一次接電池前串接保險絲或限流器（smoke stopper），若有焊接短路，限流器會先斷電，保護飛控與電調。' });
  qs.push({ q: `推油門時 OSD 上的電池電壓下降，主要原因是？`, options: ['電池內阻造成的壓降（sag）', '電池已經壞了', '飛控讀數錯誤', '馬達反轉'], answer: 0,
    explain: `電壓 = 開路電壓 − 電流 × 內阻。此設計滿油門約 ${report.full.batteryA.toFixed(0)} A，壓降約 ${report.full.sag.toFixed(1)} V，放開油門後電壓會回升。` });
  qs.push({ q: `馬達 ${design.motor.kv}KV 的意思是？`, options: ['每 1 V 空載約每分鐘轉 ' + design.motor.kv + ' 轉', '最大功率 ' + design.motor.kv + ' W', '扭力常數', '重量'], answer: 0,
    explain: `KV 值代表每伏特的空載轉速（rpm/V）。${nominal} V × ${design.motor.kv} ≈ ${Math.round(nominal * design.motor.kv).toLocaleString()} rpm（空載）。KV 越高，轉速越高但扭力越小，適合較小的槳。` });
  if (m1) qs.push({ q: `依此機型的韌體配置，馬達 1 位於何處、轉向為何？`,
    options: uniq([`${posName(m1.angle)}，${dirName(m1.dir)}`, `${posName(m1.angle)}，${dirName(m1.dir === 'CW' ? 'CCW' : 'CW')}`, `${posName((m1.angle + 180) % 360)}，${dirName(m1.dir)}`, `${posName((m1.angle + 90) % 360)}，${dirName(m1.dir === 'CW' ? 'CCW' : 'CW')}`]), answer: 0,
    explain: `${{ betaflight: 'Betaflight', ardupilot: 'ArduPilot', crazyflie: 'Crazyflie', espdrone: 'ESP-Drone' }[model.firmware]} 的馬達 1 在${posName(m1.angle)}，俯視${dirName(m1.dir)}。不同韌體的馬達編號不同，接線前一定要查對。` });
  qs.push({ q: '電調（ESC）額定電流應該如何選？', options: ['大於馬達滿油門的峰值電流並留餘裕', '等於電池容量', '越小越輕越好', '與馬達 KV 相同'], answer: 0,
    explain: `此設計每顆馬達滿油門約 ${report.full.motorA.toFixed(1)} A，電調每路額定 ${model.esc.ratingA} A${report.checks.esc.ok ? '，有足夠餘裕。' : '，已經過載！'}` });

  if (model.vtol) {
    qs.push({ q: 'VTOL 完成轉換、進入固定翼巡航後，主要靠什麼產生升力？', options: ['機翼', '四顆升力馬達', '後推馬達', '尾翼'], answer: 0,
      explain: '轉換後後推馬達提供前進推力，機翼產生升力，升力馬達停轉，因此續航遠長於多旋翼。' });
    qs.push({ q: '固定翼模式下空速低於失速速度會發生什麼？', options: ['機翼升力不足，需要升力馬達輔助（Q_ASSIST）', '飛得更省電', '自動加速', '沒有影響'], answer: 0,
      explain: `此機失速約 ${model.vtol.stallSpeed} m/s，ArduPilot 的 Q_ASSIST_SPEED 會在空速過低時啟動升力馬達避免失速。` });
    qs.push({ q: 'VTOL 從多旋翼「轉換」成固定翼，正確順序是？', options: ['先垂直爬升到安全高度，後推馬達加速，空速超過失速速度約 1.2 倍後升力馬達才停轉', '在地面先把後推馬達推滿再起飛', '升力馬達先停轉，再啟動後推馬達', '直接切固定翼模式，不需要空速'], answer: 0,
      explain: `轉換期間升力馬達與機翼一起分擔重量；空速超過約 ${(model.vtol.stallSpeed * 1.2).toFixed(0)} m/s（失速 ${model.vtol.stallSpeed} m/s × 1.2）機翼才撐得住，升力馬達才能停轉。太早停轉會失速掉高度。` });
  }
  if (model.id === 'agri') {
    const tank = model.parts.find((p) => p.id === 'tank');
    qs.push({ q: '農業噴灑機的噴頭為什麼裝在螺旋槳正下方？', options: ['利用旋翼下洗氣流把藥液壓進作物葉面、減少飄散', '比較好看', '讓藥箱比較輕', '避免噴到螺旋槳'], answer: 0,
      explain: '下洗氣流會把霧滴往下壓、穿透葉面；所以噴灑時要維持固定高度（仿地雷達）與速度，霧滴才會均勻。' });
    qs.push({ q: `藥箱（裝滿 ${tank ? formatMass(tank.w) : '10 L'}）噴完後，懸停油門會？`, options: ['明顯下降，因為重量變輕', '不變', '上升', '先升後降'], answer: 0,
      explain: `起飛重量 ${formatMass(report.auw)} 中藥液就占 ${tank ? formatMass(tank.w) : '約 10 kg'}；噴完後重量少了約三成，懸停油門與電流都會下降，所以滿載起飛時才是最吃緊的狀況。` });
    qs.push({ q: '規劃噴灑航線時，相鄰兩行的間距應該約等於？', options: ['有效噴幅', '機身軸距', '飛行高度', '越寬越省電'], answer: 0,
      explain: '間距大於噴幅會漏噴、小於噴幅會重複噴；有效噴幅要用清水試噴實測（高度與速度都會影響）。' });
  }
  if (model.wing) {
    const st = report.wing.stallSpeed;
    qs.push({ q: '固定翼的升力主要來自哪裡？', options: ['主翼', '螺旋槳', '水平尾翼', '起落架'], answer: 0,
      explain: `螺旋槳只負責往前拉，克服阻力；機翼在空速夠快時產生升力。平飛時推力只需約為重量 ÷ 升阻比（${model.wing.liftToDrag}），所以推重比 ${report.tw.toFixed(2)} 也能飛。` });
    qs.push({ q: `這台教練機的失速速度約 ${st.toFixed(1)} m/s。起飛滑跑時應該？`, options: ['速度超過失速速度（最好 1.2 倍）再拉桿', '一推油門就立刻拉桿', '把升降舵推到底', '速度越慢拉桿越安全'], answer: 0,
      explain: `空速低於失速速度時機翼升力不足，硬拉只會讓機頭抬起、機翼失速；ArduPlane 的 TKOFF_ROTATE_SPD 就是「超過多少空速才拉起機頭」。` });
    qs.push({ q: '固定翼的重心（CG）應該在哪裡？', options: ['主翼前緣後方約 25–30% 翼弦', '機尾', '螺旋槳上', '主翼後緣'], answer: 0,
      explain: '重心太後面會讓機體在俯仰上不穩定、很難控制；稍微偏前比較安全。用前後移動電池來調整。' });
    qs.push({ q: '固定翼重心太靠後（超過約 30% 翼弦）會怎樣？', options: ['俯仰不穩定，容易失速且很難救回', '飛得比較省電', '起飛滑跑比較短', '沒有影響'], answer: 0,
      explain: '重心在升力中心後面時，機頭一抬起就會越抬越高；所以起飛前要在「通電檢查」做重心檢查，靠移動電池調到 25–30% 翼弦。' });
    qs.push({ q: '副翼（aileron）控制的是？', options: ['滾轉（左右傾斜）', '俯仰', '偏航', '油門'], answer: 0,
      explain: '副翼左右反向偏轉，讓一邊機翼升力大、一邊小而滾轉；升降舵控制俯仰，方向舵控制偏航（地面時也帶動鼻輪轉向）。' });
  }
  if (model.layout === 'heli') {
    qs.push({ q: '直升機尾旋翼的主要功能是？', options: ['抵消主旋翼的反扭力並控制機頭方向', '提供前進推力', '產生升力', '冷卻馬達'], answer: 0,
      explain: '主旋翼轉動時機身會被反扭力往反方向推；尾旋翼產生側向推力抵消它，改變尾槳螺距就能控制偏航。這也是計算機把推力效率設為 55% 的原因之一。' });
    qs.push({ q: '直升機如何改變升力大小？', options: ['十字盤改變主旋翼的集體螺距', '只靠改變馬達轉速', '改變尾旋翼轉速', '改變重心'], answer: 0,
      explain: '電調多用定速（Governor）模式讓主旋翼轉速固定，升力由「集體螺距」改變；十字盤傾斜則產生「週期螺距」，讓旋翼盤往前後左右傾。' });
    qs.push({ q: `主馬達 3500KV、齒比 11.5:1，主旋翼的等效 KV 約為？`, options: ['304KV', '3500KV', '40250KV', '11.5KV'], answer: 0,
      explain: '減速後主軸轉速 = 馬達轉速 ÷ 齒比，所以等效 KV = 3500 ÷ 11.5 ≈ 304；轉速變慢但扭力放大 11.5 倍，才轉得動大旋翼。' });
  }
  if (model.rules && report.envelope && !model.soccerStrict) {
    const env = report.envelope;
    qs.push({ q: `${model.rules.cls}：軸距 ${model.wheelbase} mm 裝 ${design.prop.d} 吋槳，槳尖掃過的最大圓約多大？`, options: uniq([`${env.envelopeMm.toFixed(0)} mm`, `${model.wheelbase} mm`, `${(design.prop.d * 25.4).toFixed(0)} mm`, `${model.wheelbase * 2} mm`]), answer: 0,
      explain: `軸距 ${model.wheelbase} mm 加一支槳的直徑 ${(design.prop.d * 25.4).toFixed(1)} mm ≈ ${env.envelopeMm.toFixed(1)} mm，要小於球籠內徑 ${env.innerMm} mm。規則允許 ${model.rules.maxPropIn} 吋槳，但這個軸距裝 ${model.rules.maxPropIn} 吋會打到球籠。` });
  }
  if (model.rules) {
    const R = model.rules;
    qs.push({ q: `${R.cls} 比賽中，哪一架穿過對方球門圈才算得分？`, options: ['只有前鋒（Striker）', '任何一架', '守門員', '隊長'], answer: 0,
      explain: '每隊 3–5 架，只有一架前鋒能得分；前鋒的 LED 用對方隊伍的顏色，裁判一眼就能分辨。' });
    qs.push({ q: `${R.cls} 的機體（含球籠與電池）重量上限是？`, options: uniq([`${R.maxWeightG} g`, `${R.maxWeightG * 2} g`, `${Math.round(R.maxWeightG / 2)} g`, `${R.maxWeightG + 500} g`]), answer: 0,
      explain: `FAI 規則：${R.cls} 上限 ${R.maxWeightG} g、${R.maxCells}S、槳徑 ${R.maxPropIn} 吋；目前設計 ${formatMass(report.auw)}。` });
    qs.push({ q: '無人機足球規則要求失控保護（failsafe）啟動時要怎麼做？', options: ['馬達停轉', '自動返航', '原地懸停', '自動降落到起點'], answer: 0,
      explain: '規則禁止預先編程的動作與自動位置修正，失控保護必須讓馬達停止；球籠會保護機體落地。' });
  }
  if (model.layout === 'x8coax') qs.push({ q: 'X8 同軸配置的優點是？', options: ['單顆馬達失效仍可控制', '效率比一般八軸高', '比較便宜', '不需要飛控'], answer: 0, explain: '同軸配置有冗餘，但下層槳在上層的下洗氣流中，效率約損失 10–15%。' });
  if (model.layout === 'hex6x') qs.push({ q: '六軸比四軸多了什麼好處？', options: ['馬達失效時仍有機會安全降落且載重更大', '一定比較快', '電池可以更小', '不需要 GPS'], answer: 0, explain: '六軸提供較大的總推力與一定程度的動力冗餘，適合重載作業。' });
  if (design.motor.brushed) qs.push({ q: '有刷空心杯馬達是由什麼驅動的？', options: ['MOSFET 開關（PWM）', '三相無刷電調', '伺服機訊號', '直接接電池'], answer: 0, explain: '有刷馬達只需要 MOSFET 以 PWM 控制電壓，因此不需要三相電調。' });

  const rand = rng(seed * 9973 + model.id.length);
  if (model.soccerStrict) return strictQuiz(model, report, qs, rand, count);
  const pool = qs.map((q) => shuffleQ(q, rand));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, count);
}

/** F9A-B 足球規格題（FAI CIAM F9 2026 B 章）。 */
export function soccerQuestions(model, report) {
  const R = model.rules;
  const env = report.envelope;
  const qs = [
    { q: `${R.cls} 比賽中，哪一架穿過對方球門圈才算得分？`, options: ['只有前鋒（Striker）', '任何一架', '守門員', '隊長'], answer: 0,
      explain: '每隊 3–5 架，只有一架前鋒能得分；其他隊員穿過對方球門不算分，也不罰。' },
    { q: `${R.cls} 的機體（含球籠與電池）重量上限是？`, options: uniq([`${R.maxWeightG} g`, `${R.maxWeightG * 2} g`, `${Math.round(R.maxWeightG / 2)} g`, `${R.maxWeightG + 500} g`]), answer: 0,
      explain: `FAI 規則：${R.cls} 上限 ${R.maxWeightG} g、${R.maxCells}S、槳徑 ${R.maxPropIn} 吋；目前設計 ${formatMass(report.auw)}。` },
    { q: '無人機足球規則要求失控保護（failsafe）啟動時要怎麼做？', options: ['馬達停轉', '自動返航', '原地懸停', '自動降落到起點'], answer: 0,
      explain: '規則禁止預先編程的動作與自動位置修正，失控保護必須讓馬達停止；CLI 用 failsafe_procedure = DROP。' },
    { q: `${R.cls} 的球籠直徑規定是？`, options: ['標稱 20 cm，公差 +2 cm（要能放進 22 cm 的圓）', '剛好 20 cm，不能超過', '至少 22 cm', '40 cm'], answer: 0,
      explain: `FAI B.1.1：${R.cls} 球籠 20 cm +2 cm，所以整顆球要能放進 22 cm 的圓；每個開口面積 ≤ ${R.maxOpenCm2} cm²。` },
    { q: `${R.cls} 的 LED 規定是？`, options: [`主燈條至少 ${R.minLeds} 顆，另有後方燈至少 ${R.rearLeds} 顆`, `最多 ${R.minLeds} 顆`, `至少 ${R.minLeds + R.rearLeds} 顆，不需要後方燈`, '不需要 LED'], answer: 0,
      explain: `這是「下限」不是上限：外圈 ≥ ${R.minLeds} 顆顯示隊伍顏色，後方 ≥ ${R.rearLeds} 顆讓裁判分辨機頭方向。` },
    { q: '紅隊前鋒的球籠 LED 應該亮什麼顏色？', options: ['藍色（對方隊伍的顏色）', '紅色（自己隊伍的顏色）', '綠色', '白色'], answer: 0,
      explain: 'FAI B.1.5：一隊紅、一隊藍；前鋒用對方的顏色（紅隊前鋒亮藍），裁判一眼就知道誰能得分。' },
    { q: `${R.cls} 建議的球場大小與籠高是？`, options: [`${R.arenaL} × ${R.arenaW} m，籠高 ${R.cageHeightM} m`, '14 × 7 m，籠高 5 m', '6 × 3 m，籠高 5 m', '10 × 5 m，籠高 3 m'], answer: 0,
      explain: `14 × 7 m、高 5 m 是 F9A-A（40 cm 球）的場地；${R.cls} 用 ${R.arenaL} × ${R.arenaW} m、高 ${R.cageHeightM} m。` },
    { q: `${R.cls} 球門圈的尺寸是？`, options: [`外徑 ${R.ringOuterCm} cm、內徑 ${R.ringInnerCm} cm`, '外徑 100 cm、內徑 60 cm', `外徑 ${R.ringInnerCm} cm、內徑 20 cm`, '內徑 70 cm'], answer: 0,
      explain: `球門圈距底線 1 m、固定在天花板。內徑 ${R.ringInnerCm} cm 只比 20 cm 的球大一倍，要瞄準圈心才能完全穿過。` },
    { q: '怎樣才算進球？', options: ['整顆球完全穿過對方球門圈，且朝對方底線方向', '球籠碰到球門圈就算', '從任何方向穿過都算', '穿過自己的球門圈'], answer: 0,
      explain: 'FAI B.8.4：整顆球要完全穿過整個對方球門圈，方向朝對方底線；進球後全隊要先回己方半場才能再得分。' },
    { q: '一場 F9A 比賽怎麼進行？', options: ['三局、每局 3 分鐘，先贏兩局者勝', '一局 10 分鐘', '兩局各 5 分鐘', '先進 5 球者勝'], answer: 0,
      explain: `每局 3 分鐘、局間約 2–3 分鐘可換電池。此設計比賽強度估計可飛 ${report.match ? report.match.minutes.toFixed(1) : '—'} 分鐘。` },
    { q: '比賽時可以用氣壓計定高（Altitude Hold）嗎？', options: ['不行，規則禁止自動修正位置或高度', '可以，比較好飛', '只有前鋒可以', '只有室內可以'], answer: 0,
      explain: 'FAI B.1 禁止「經度、緯度或高度的自動定位或路徑修正」與預先編程動作；翻正用的 Turtle 模式則允許。' },
  ];
  if (env) qs.push({ q: `軸距 ${model.wheelbase} mm 裝 ${report.design.prop.d} 吋槳，槳尖掃過的最大圓約多大？`, options: uniq([`${env.envelopeMm.toFixed(0)} mm`, `${model.wheelbase} mm`, `${(report.design.prop.d * 25.4).toFixed(0)} mm`, `${(model.wheelbase * 2).toFixed(0)} mm`]), answer: 0,
    explain: `對角馬達距離（軸距 ${model.wheelbase} mm）加一支槳的直徑 ${(report.design.prop.d * 25.4).toFixed(1)} mm ≈ ${env.envelopeMm.toFixed(1)} mm，必須小於球籠內徑 ${env.innerMm} mm，槳才不會打到球籠。` });
  return qs;
}

/** F9A-B：足球規格題至少占一半以上（8 題中 5 題），其餘為通用動力題。 */
function strictQuiz(model, report, generic, rand, count) {
  const soccer = soccerQuestions(model, report);
  const general = generic.filter((q) => !/比賽中|重量上限|失控保護/.test(q.q));
  const order = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const nSoccer = Math.ceil(count * 0.625);
  const picked = [...order(soccer.map((q) => shuffleQ(q, rand))).slice(0, nSoccer), ...order(general.map((q) => shuffleQ(q, rand))).slice(0, count - nSoccer)];
  return order(picked);
}

export function posName(angle) {
  const a = ((angle % 360) + 360) % 360;
  const names = { 0: '正前方', 30: '右前方', 45: '右前方', 90: '右側', 135: '右後方', 150: '右後方', 180: '正後方', 210: '左後方', 225: '左後方', 270: '左側', 315: '左前方', 330: '左前方' };
  return names[a] ?? `${a}°`;
}

export function dirName(dir) {
  return dir === 'CW' ? '順時針（CW）' : '逆時針（CCW）';
}
