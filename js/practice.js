// 練習任務：每個機型一組可自動打勾的步驟，加上一段要在真實世界完成的作業。
// 步驟由各分頁回報的事件（app.task(id)）完成。

const T = {
  build: { id: 'build', text: '組裝螺旋槳以外的所有零件（槳等馬達測試通過後再裝）', where: 'build' },
  smoke: { id: 'smoke', text: '用限流器通過冒煙測試', where: 'checks' },
  motors: { id: 'motors', text: '拆槳做馬達方向測試，找出並反轉接反的馬達', where: 'checks' },
  acc: { id: 'acc', text: '放在水平面上校正加速度計', where: 'checks' },
  cg: { id: 'cg', text: '移動電池把重心調到主翼前緣後 25–30% 翼弦，並確認舵面方向', where: 'checks' },
  cli: { id: 'cli', text: '在韌體 CLI 儲存設定（save／param write）', where: 'cli' },
  hover: { id: 'hover', text: '用定高模式懸停 20 秒不墜毀', where: 'sim' },
  angle: { id: 'angle', text: '切到自穩 Angle 模式飛 20 秒', where: 'sim' },
  flip: { id: 'flip', text: '切到手動 Acro 模式完成一次翻滾', where: 'sim' },
  lap: { id: 'lap', text: '開競速模式飛完一圈', where: 'sim' },
  lap20: { id: 'lap20', text: '一圈在 25 秒內完成', where: 'sim' },
  wind: { id: 'wind', text: '開風的情況下飛 30 秒，不墜毀', where: 'sim' },
  far: { id: 'far', text: '飛到離起飛點 100 公尺外再飛回來降落', where: 'sim' },
  takeoff: { id: 'takeoff', text: '在跑道上滑跑加速，超過失速速度後拉桿起飛', where: 'sim' },
  fw: { id: 'fw', text: '定高爬升後轉換成固定翼巡航', where: 'sim' },
  land: { id: 'land', text: '飛行後平穩降落並上鎖', where: 'sim' },
  quiz: { id: 'quiz', text: '測驗拿到 80 分以上', where: 'quiz' },
  goal: { id: 'goal', text: '開「比賽」以前鋒身分完全穿過對方球門圈，得 1 分', where: 'sim' },
  spray: { id: 'spray', text: '定高模式在 2–4 m 高度、以 2–6 m/s 直線飛 50 m（一行噴灑航線）', where: 'sim' },
  goal3: { id: 'goal3', text: '一局 3 分鐘內進 3 球（每次進球後先回己方半場）', where: 'sim' },
};

const BASE = [T.build, T.smoke, T.motors, T.acc, T.cli];

/** 機型的任務步驟。 */
export function tasksFor(model) {
  const fly = (() => {
    if (model.soccerStrict) return [T.angle, T.goal, T.goal3, T.land];
    if (model.vtol) return [T.hover, T.fw, T.land];
    if (model.wing) return [T.takeoff, T.far, T.wind, T.land];
    if (model.layout === 'heli') return [T.hover, T.angle, T.wind, T.land];
    if (model.id === 'race5') return [T.angle, T.lap, T.lap20, T.flip];
    if (model.id === 'fpv5') return [T.angle, T.lap, T.flip, T.land];
    if (model.id === 'lr7') return [T.angle, T.far, T.wind, T.land];
    if (model.id === 'agri') return [T.hover, T.spray, T.wind, T.land];
    // 室內機型沒有風、也不飛 100 m；沒有氣壓計就沒有定高
    if (model.indoor && !model.noBaro) return [T.hover, T.angle, T.land];
    if (model.indoor && model.category === '教學') return [T.angle, T.lap, T.land];
    if (model.category === 'FPV' || model.category === '微型' || model.category === '足球') return [T.angle, T.lap, T.land];
    return [T.hover, T.wind, T.far, T.land];
  })();
  return [...BASE, ...(model.wing ? [T.cg] : []), ...fly, T.quiz];
}

/** 真實世界作業（模擬做完後的延伸）。 */
export function homework(model) {
  if (model.soccerStrict) return `到 ${model.rules.arenaL} × ${model.rules.arenaW} m、籠高 ${model.rules.cageHeightM} m 的室內球場（或用繩子圍出同樣大小、球門圈內徑 ${model.rules.ringInnerCm} cm 掛在 2 m 高），先在模擬器「比賽」模式練習從起飛區出發、穿過對方球門、回己方半場的路線。實機上場前：秤重確認整顆球 ≤ ${model.rules.maxWeightG} g、量直徑能放進 ${(model.rules.cageMm + model.rules.cageTolMm) / 10} cm 的圓、關遙控器確認失控保護會讓馬達停轉、LED 亮出正確的隊伍顏色（前鋒用對方顏色），並準備 3 顆以上充飽的電池（一場三局）。`;
  if (model.rules) return `到 ${model.rules.arena} 的足球場（或用繩子圍出同樣大小的練習區），在模擬器開「競速」依序穿過兩端的球門圈練習得分路線；實機上場前確認失控保護會停止馬達、LED 隊伍顏色正確，並用秤確認整顆球不超過 ${model.rules.maxWeightG} g。`;
  if (model.id === 'race5') return '在空曠場地擺 4 個門，用 Angle 模式飛 5 圈再換 Acro 飛 1 圈，記錄每圈時間，與模擬器的最佳圈速比較，並說明差異來源（風、視訊延遲、搖桿手感）。';
  if (model.firmware === 'betaflight' && model.category !== '微型') return '實機組裝時第一次插電一定要接限流器，拆槳做馬達方向測試。飛完一顆電池後記下實際飛行時間與落地電壓，和設計計算機的估計值比較，差多少？為什麼？';
  if (model.category === '微型') return '在室內用 Angle 模式繞椅子飛 8 字形，記下一顆電池能飛幾分鐘；試著把電池換成較高容量的型號，重新計算推重比並實測差異。';
  if (model.id === 'agri') return '實機噴灑前先用清水試噴：在定高 3 m、時速約 15 km/h 下量測噴幅與每公頃噴量，調整航線間距（約等於噴幅）與流量，再確認藥箱裝滿時懸停油門與續航是否仍在安全範圍。';
  if (model.wing) return '到模型飛機場，先在地面確認重心（主翼前緣後方約 25–30% 翼弦）與舵面方向，再逆風起飛、繞場飛「起落航線」（一邊、二邊、三邊、四邊、五邊）後降落。比較計算機的巡航時間與實際飛行時間。';
  if (model.layout === 'heli') return '實機直升機第一次起飛前，先用螺距規確認主旋翼在中立油門時約 0°、最高約 +12°；觀察尾旋翼如何抵消反扭力：把尾舵增益調低時機頭會怎麼轉？';
  if (model.vtol) return '用地面站規劃一條 2 公里的航線：垂直起飛、轉換、巡航、轉回多旋翼降落。計算機給的巡航航程夠不夠？預留多少電量作為返航餘裕？';
  if (model.firmware === 'ardupilot') return '用地面站（Mission Planner 或 QGroundControl）連上飛控，看 MAVLink 心跳與電池訊息；在模擬器開風飛行，觀察定高只控制高度，水平仍會漂移，再思考 Loiter（GPS 定點）模式解決了什麼。';
  return '用手機或電腦連上機體的 Wi-Fi／無線電，讀出電池電壓與姿態資料；比較 1S 電池滿電與沒電時的推力差異，說明為什麼微型機電池快沒電時會明顯變「軟」。';
}

/** 完成度。 */
export function progress(model, done = {}) {
  const list = tasksFor(model);
  const n = list.filter((t) => done[t.id]).length;
  return { done: n, total: list.length, complete: n === list.length };
}
