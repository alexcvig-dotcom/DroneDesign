// 18 種教學機型（含 F9A 無人機足球兩個級別、固定翼教練機與直升機）。零件的 w 可為數字（克）或 'motor' | 'prop' | 'battery' | 'esc'，
// 表示重量取自設計計算機目前選擇的零件；qty 為 'motors' 時數量等於馬達數。

const part = (id, name, w, deps = [], extra = {}) => ({ id, name, w, deps, ...extra });

/** 一般 FPV 穿越機（4 合 1 電調疊層）零件清單 */
function fpvParts({ frameW, frameName, fcName = '飛控 F7', rxName = 'ELRS 2.4GHz 接收機', camName = 'FPV 攝影機', vtxName = '數位圖傳 VTX', gps = false, extras = [] }) {
  return [
    part('frame', frameName, frameW, [], { cat: 'frame', tip: '先檢查碳纖維板邊緣是否倒角，避免割線。' }),
    part('motors', '馬達', 'motor', ['frame'], { qty: 'motors', cat: 'motor', tip: '馬達螺絲不可過長，否則會頂到線圈造成短路。' }),
    part('esc', '4 合 1 電調', 'esc', ['frame'], { cat: 'esc', electrical: true, tip: '用減震膠柱固定，馬達線剪到適當長度再焊。' }),
    part('fc', fcName, 8, ['esc'], { cat: 'fc', electrical: true, tip: '飛控箭頭朝機頭，與電調用排線連接。' }),
    part('rx', rxName, 1.5, ['fc'], { cat: 'rx', electrical: true, tip: '接收機 TX 接飛控 RX、RX 接 TX（交叉接）。' }),
    part('cam', camName, 6, ['frame', 'fc'], { cat: 'cam', electrical: true, tip: '鏡頭上仰角依飛行速度調整，自由式約 25–35°。' }),
    part('vtx', vtxName, 9, ['fc'], { cat: 'vtx', electrical: true, tip: '圖傳天線未接上前絕對不可通電，會燒毀功放。' }),
    part('antenna', '圖傳天線', 4, ['vtx'], { cat: 'ant', tip: '左右旋極化需與眼鏡一致。' }),
    ...(gps ? [part('gps', 'GPS 模組', 9, ['fc'], { cat: 'gps', electrical: true, tip: 'GPS 遠離圖傳天線以減少干擾。' })] : []),
    ...extras,
    part('props', '螺旋槳', 'prop', ['motors'], { qty: 'motors', cat: 'prop', tip: '依馬達轉向安裝正反槳，最後才裝。' }),
    part('battery', '電池', 'battery', ['esc', 'frame'], { cat: 'battery', electrical: true, tip: '束帶要穿過電池墊，避免飛行中甩出。' }),
  ];
}

/** 大型多旋翼（分離式電調、飛控 + GPS、配電板） */
function heavyParts({ frameW, frameName, escW, escName = '分離式電調', escTip = '每顆電調裝在機臂下方，利用槳下氣流散熱。', fcName = '飛控（ArduPilot）', gps = null, payload = [], extras = [], pdb = null }) {
  return [
    part('frame', frameName, frameW, [], { cat: 'frame', tip: '機臂鎖緊後檢查是否有晃動。' }),
    part('motors', '馬達', 'motor', ['frame'], { qty: 'motors', cat: 'motor', tip: '馬達底座螺絲上螺絲膠。' }),
    pdb ?? part('pdb', '配電板與電源模組', 45, ['frame'], { cat: 'pdb', electrical: true, tip: '電源模組量測電壓電流並回報飛控。' }),
    part('esc', escName, 'esc', ['frame', 'pdb'], { qty: 'motors', cat: 'esc', electrical: true, unitW: escW, tip: escTip }),
    part('fc', fcName, 40, ['pdb'], { cat: 'fc', electrical: true, tip: '飛控需裝在減震座上，箭頭朝前。' }),
    gps ?? part('gps', 'GPS／羅盤', 35, ['fc'], { cat: 'gps', electrical: true, tip: '羅盤要遠離電源線，避免磁干擾。' }),
    part('rx', '遙控接收機與數傳', 25, ['fc'], { cat: 'rx', electrical: true, tip: '數傳讓地面站即時看到飛行資料。' }),
    ...extras,
    ...payload,
    part('props', '螺旋槳', 'prop', ['motors'], { qty: 'motors', cat: 'prop', tip: '大槳務必平衡，振動會影響飛控。' }),
    part('battery', '電池', 'battery', ['pdb', 'frame'], { cat: 'battery', electrical: true, tip: '大電流接頭（XT90／AS150）需確實插到底。' }),
  ];
}

const FPV_OPTS = {
  battery: ['b4s1300', 'b4s1500', 'b6s1100', 'b6s1300', 'b6s1300lc', 'b6s1800'],
  motor: ['m2207', 'm2207h', 'm2306'],
  prop: ['p5040', 'p5143', 'p5150', 'p6035'],
};

export const MODELS = [
  {
    id: 'fpv5', name: '5 吋自由式穿越機', short: '5" 自由式', category: 'FPV', layout: 'quadx', motorCount: 4, wheelbase: 225,
    firmware: 'betaflight', minTw: 6, maxTw: 15, avionicsA: 0.6,
    summary: '最常見的 FPV 穿越機：6S、2207 馬達、5 吋三葉槳。推重比通常超過 8:1，適合花式動作。',
    esc: { name: '4 合 1 電調 45A', ratingA: 45, w: 15, cells: [3, 6] },
    options: FPV_OPTS, defaults: { battery: 'b6s1300', motor: 'm2207', prop: 'p5143' },
    parts: fpvParts({ frameW: 120, frameName: '5 吋碳纖機架' }),
    sim: { drag: 0.35, maxAngle: 55, yawRate: 220, fpvTilt: 30 },
  },
  {
    id: 'race5', name: '5 吋競速機', short: '5" 競速', category: 'FPV', layout: 'quadx', motorCount: 4, wheelbase: 215,
    firmware: 'betaflight', minTw: 7, maxTw: 16, avionicsA: 0.5,
    summary: '為速度最佳化的輕量機架與高 KV 馬達，常用 4S 高 C 電池與類比圖傳以降低延遲。',
    esc: { name: '4 合 1 電調 50A', ratingA: 50, w: 14, cells: [3, 6] },
    options: FPV_OPTS, defaults: { battery: 'b4s1500', motor: 'm2306', prop: 'p5143' },
    parts: fpvParts({ frameW: 95, frameName: '5 吋競速機架', vtxName: '類比圖傳 VTX', camName: '類比 FPV 攝影機' }),
    sim: { drag: 0.3, maxAngle: 65, yawRate: 260, fpvTilt: 40 },
  },
  {
    id: 'whoop', name: 'Tiny Whoop 65mm', short: 'Tiny Whoop', category: '微型', layout: 'quadx', motorCount: 4, wheelbase: 65,
    firmware: 'betaflight', minTw: 2.5, maxTw: 5, avionicsA: 0.35,
    indoor: true, noBaro: true, // AIO 板沒有氣壓計；室內飛行沒有風
    summary: '涵道保護的 1S 室內微型機，飛控、電調、接收機與圖傳整合在一片 AIO 板上，撞了也不怕。',
    esc: { name: 'AIO 板載電調 5A', ratingA: 5, w: 0, cells: [1, 1] },
    options: { battery: ['b1s250', 'b1s300', 'b1s450'], motor: ['m0702', 'm0802'], prop: ['p31', 'p35'] },
    defaults: { battery: 'b1s300', motor: 'm0802', prop: 'p31' },
    parts: [
      part('frame', '65mm 涵道機架', 4.5, [], { cat: 'frame', tip: '涵道保護槳葉也保護家具。' }),
      part('motors', '馬達', 'motor', ['frame'], { qty: 'motors', cat: 'motor', tip: '微型馬達用插頭連接，注意方向。' }),
      part('aio', 'AIO 飛控（含電調／接收機）', 3.2, ['frame'], { cat: 'fc', electrical: true, isEsc: true, tip: 'AIO 板把飛控、電調、接收機整合在一起。' }),
      part('cam', '一體式攝影機＋圖傳', 3.5, ['aio'], { cat: 'cam', electrical: true, tip: '一體式攝影機同時負責圖傳。' }),
      part('canopy', '頂罩', 1.5, ['cam'], { cat: 'frame', tip: '頂罩固定攝影機角度。' }),
      part('props', '螺旋槳', 'prop', ['motors'], { qty: 'motors', cat: 'prop', tip: '微型槳用指甲按壓到底。' }),
      part('battery', '電池', 'battery', ['aio'], { cat: 'battery', electrical: true, tip: '1S 電池接頭 BT2.0 或 PH2.0。' }),
    ],
    sim: { drag: 0.9, maxAngle: 40, yawRate: 180, fpvTilt: 10 },
  },
  {
    id: 'tooth', name: '2.5 吋牙籤機', short: '牙籤機', category: '微型', layout: 'quadx', motorCount: 4, wheelbase: 110,
    firmware: 'betaflight', minTw: 4, maxTw: 10, avionicsA: 0.4,
    noBaro: true, // 牙籤機 AIO 板沒有氣壓計
    summary: '細長機臂、無涵道的超輕量機，2S 電池即可在戶外靈活飛行。',
    esc: { name: 'AIO 板載電調 12A', ratingA: 12, w: 0, cells: [1, 3] },
    options: { battery: ['b2s450', 'b3s450'], motor: ['m1103', 'm1204'], prop: ['p2520', 'p2530'] },
    defaults: { battery: 'b2s450', motor: 'm1204', prop: 'p2520' },
    parts: [
      part('frame', '牙籤機架', 14, [], { cat: 'frame' }),
      part('motors', '馬達', 'motor', ['frame'], { qty: 'motors', cat: 'motor' }),
      part('aio', 'AIO 飛控（含 12A 電調）', 5, ['frame'], { cat: 'fc', electrical: true, isEsc: true }),
      part('rx', 'ELRS 接收機', 0.6, ['aio'], { cat: 'rx', electrical: true }),
      part('cam', '奈米攝影機', 2.5, ['aio'], { cat: 'cam', electrical: true }),
      part('vtx', '圖傳 VTX', 2, ['aio'], { cat: 'vtx', electrical: true }),
      part('props', '螺旋槳', 'prop', ['motors'], { qty: 'motors', cat: 'prop' }),
      part('battery', '電池', 'battery', ['aio'], { cat: 'battery', electrical: true }),
    ],
    sim: { drag: 0.55, maxAngle: 50, yawRate: 220, fpvTilt: 20 },
  },
  {
    id: 'cine3', name: '3 吋涵道空拍機 Cinewhoop', short: 'Cinewhoop', category: 'FPV', layout: 'quadx', motorCount: 4, wheelbase: 142,
    firmware: 'betaflight', minTw: 3, maxTw: 8, avionicsA: 0.8,
    summary: '涵道包覆的 3 吋機，可背運動相機近距離拍攝人物與室內，飛行平穩為主。',
    esc: { name: '4 合 1 電調 25A', ratingA: 25, w: 8, cells: [2, 6] },
    options: { battery: ['b4s650', 'b4s850', 'b6s850'], motor: ['m1404', 'm1504'], prop: ['p3018', 'p3030'] },
    defaults: { battery: 'b4s850', motor: 'm1404', prop: 'p3018' },
    parts: fpvParts({ frameW: 95, frameName: '3 吋涵道機架', extras: [part('camera', '運動相機（裸機）', 62, ['frame'], { cat: 'payload', tip: '相機重量會顯著縮短飛行時間。' })] }),
    sim: { drag: 0.8, maxAngle: 35, yawRate: 150, fpvTilt: 15 },
  },
  {
    id: 'lr7', name: '7 吋長程機', short: '7" 長程', category: 'FPV', layout: 'quadx', motorCount: 4, wheelbase: 315,
    firmware: 'betaflight', minTw: 3, maxTw: 13, avionicsA: 0.9,
    summary: '低 KV 馬達配 7 吋槳追求效率，搭配 GPS 救援模式。7 吋槳＋6S 的滿油門推力很大（推重比常超過 10:1），但長程巡航只用約 25–35% 油門，「效率」指的是巡航時每瓦推力高。換 21700 鋰離子電池可飛 20 分鐘以上，但鋰離子只能持續放電約 40 A，必須用 motor_output_limit 限制最大油門。',
    esc: { name: '4 合 1 電調 50A', ratingA: 50, w: 16, cells: [3, 6] },
    options: { battery: ['b6s1800', 'b6s4000li', 'b6s8000li'], motor: ['m2806'], prop: ['p6035', 'p7035', 'p7040'] },
    defaults: { battery: 'b6s1800', motor: 'm2806', prop: 'p7035' },
    parts: fpvParts({ frameW: 185, frameName: '7 吋長程機架', gps: true }),
    sim: { drag: 0.3, maxAngle: 45, yawRate: 160, fpvTilt: 20 },
  },
  {
    id: 'trainer', name: '450mm 教學四軸', short: '450 教學機', category: '教學', layout: 'quadx', motorCount: 4, wheelbase: 450,
    firmware: 'ardupilot', minTw: 2, maxTw: 5, avionicsA: 0.8,
    pdbRating: { name: '機架整合配電板', contA: 80, peakA: 120 },
    summary: '經典 450mm 教學機架，3S 電池、10 吋槳，用來學習 ArduPilot 自穩、定高與 GPS 定點。',
    esc: { name: '分離式電調 30A', ratingA: 30, w: 25, cells: [2, 4] },
    options: { battery: ['b3s2200', 'b3s3300'], motor: ['m2212'], prop: ['p8045', 'p9045', 'p1045'] },
    defaults: { battery: 'b3s3300', motor: 'm2212', prop: 'p1045' },
    // 機架下板已整合配電板，不再另列配電板；只加電源模組量測電壓電流
    parts: heavyParts({ frameW: 280, frameName: '450mm 機架（含整合配電板）', escW: 25,
      pdb: part('pdb', '電源模組（電壓／電流感測）', 20, ['frame'], { cat: 'pdb', electrical: true, tip: '機架已有整合配電板；電源模組串在電池與配電板之間，量測電壓電流並供電給飛控。' }) }),
    sim: { drag: 0.6, maxAngle: 30, yawRate: 90, fpvTilt: 0 },
  },
  {
    id: 'mapping', name: '10 吋測繪機', short: '測繪機', category: '工業', layout: 'quadx', motorCount: 4, wheelbase: 650,
    firmware: 'ardupilot', minTw: 2, maxTw: 5, avionicsA: 1.2,
    pdbRating: { name: '配電板 PDB', contA: 120, peakA: 200 },
    summary: '自動航線拍攝正射影像，搭配 RTK GPS 與 2400 萬像素相機，產生公分級地圖。6S 配 580KV 馬達與 11 吋槳，懸停約一半油門。',
    esc: { name: '分離式電調 60A', ratingA: 60, w: 50, cells: [3, 6] },
    // 3110 900KV 是 3–4S 馬達，留在選單當作「電壓不相容」的對照
    options: { battery: ['b6s5200', 'b6s10000'], motor: ['m3508', 'm3110'], prop: ['p1045', 'p1050', 'p1155'] },
    defaults: { battery: 'b6s10000', motor: 'm3508', prop: 'p1155' },
    parts: heavyParts({ frameW: 620, frameName: '650mm 碳管機架', escW: 50, payload: [
      part('rtk', 'RTK GPS 模組', 60, ['fc'], { cat: 'gps', electrical: true, tip: 'RTK 需要地面基站或 NTRIP 修正。' }),
      part('camera', '測繪相機', 300, ['frame'], { cat: 'payload', tip: '鏡頭垂直朝下，快門與飛控觸發連線。' }),
    ] }),
    sim: { drag: 0.7, maxAngle: 30, yawRate: 70, fpvTilt: 0 },
  },
  {
    id: 'cinex8', name: 'X8 同軸電影載重機', short: 'X8 電影機', category: '工業', layout: 'x8coax', motorCount: 8, wheelbase: 800,
    firmware: 'ardupilot', minTw: 2, avionicsA: 1.5, thrustEff: 0.86,
    pdbRating: { name: '大電流配電板（銅排）', contA: 200, peakA: 400 },
    summary: '四支機臂上下各一顆馬達（共 8 顆），可背電影機與三軸雲台；單顆馬達失效仍能安全降落。下層槳在上層槳的下洗氣流中，效率約損失 14%。',
    esc: { name: '分離式電調 50A', ratingA: 50, w: 40, cells: [3, 6] },
    options: { battery: ['b6s10000', 'b6s16000', 'b6s22000'], motor: ['m3110', 'm4114', 'm5010'], prop: ['p1240', 'p1340', 'p1550', 'p1655'] },
    defaults: { battery: 'b6s22000', motor: 'm4114', prop: 'p1550' },
    parts: heavyParts({ frameW: 1900, frameName: 'X8 碳管機架', escW: 40, payload: [
      part('gimbal', '三軸雲台', 900, ['frame'], { cat: 'payload', tip: '雲台重心要調平。' }),
      part('camera', '電影攝影機', 2300, ['gimbal'], { cat: 'payload', tip: '相機鎖上雲台後再調整重心。' }),
    ] }),
    sim: { drag: 0.9, maxAngle: 30, yawRate: 60, fpvTilt: 0 },
  },
  {
    id: 'delivery', name: '物流配送無人機', short: '配送機', category: '工業', layout: 'quadx', motorCount: 4, wheelbase: 1100,
    firmware: 'ardupilot', minTw: 1.8, avionicsA: 1.5,
    pdbRating: { name: '大電流配電板（銅排）', contA: 200, peakA: 350 },
    summary: '配備絞盤與貨艙，於目的地上空懸停並垂降包裹，飛控需雙 GPS 與降落傘備援。重載機設計懸停油門約 55–65%（比穿越機高），換來較長的續航。',
    esc: { name: '分離式電調 60A', ratingA: 60, w: 70, cells: [3, 6] },
    options: { battery: ['b6s16000', 'b6s22000', 'b12s16000'], motor: ['m4114', 'm5010'], prop: ['p1550', 'p1655', 'p1880'] },
    defaults: { battery: 'b6s22000', motor: 'm4114', prop: 'p1655' },
    parts: heavyParts({ frameW: 2400, frameName: '1100mm 摺疊機架', escW: 70,
      gps: part('gps', '雙 GPS／羅盤（主＋備援）', 70, ['fc'], { cat: 'gps', electrical: true, price: 5000, tip: '兩組 GPS 分別接 GPS1、GPS2（ArduPilot GPS_AUTO_SWITCH），一組故障時自動切換；兩顆前後分開裝，遠離電源線。' }),
      payload: [
      part('winch', '包裹絞盤', 380, ['fc'], { cat: 'payload', electrical: true, tip: '絞盤由飛控伺服通道觸發。' }),
      part('chute', '降落傘', 420, ['fc'], { cat: 'payload', electrical: true, tip: '失控時自動彈出。' }),
      part('parcel', '包裹（2 kg）', 2000, ['winch'], { cat: 'payload', tip: '貨物重心要在機體中心正下方。' }),
    ] }),
    sim: { drag: 0.9, maxAngle: 25, yawRate: 50, fpvTilt: 0 },
  },
  {
    id: 'agri', name: '農業噴灑六軸', short: '農業六軸', category: '工業', layout: 'hex6x', motorCount: 6, wheelbase: 1950,
    firmware: 'ardupilot', minTw: 1.6, avionicsA: 3,
    pdbRating: { name: '高壓配電銅排', contA: 250, peakA: 500 },
    summary: '30 吋槳六軸機帶 10 公升藥箱，以 12S 高壓電池驅動，搭配雷達仿地與 RTK 規劃噴灑航線。電調整合在動力套件（馬達＋電調＋槳座）裡，所以馬達重量已含電調。',
    esc: { name: '動力套件內建電調 80A', ratingA: 80, w: 0, cells: [12, 14] },
    escProtocol: 'PWM', // 農業動力套件的整合電調多為 PWM 輸入
    options: { battery: ['b12s16000', 'b12s22000', 'b14s30000'], motor: ['m8120', 'm9235'], prop: ['p3011', 'p3410'] },
    defaults: { battery: 'b12s22000', motor: 'm8120', prop: 'p3011' },
    parts: heavyParts({ frameW: 9500, frameName: '六軸摺疊機架', escW: 0,
      escName: '電調（整合在動力套件內，重量已計入馬達）', escTip: '農業動力套件把電調裝在馬達座裡，只要接電源線與 PWM 訊號線；重量已算在馬達的 1450 g 內，這裡記 0 g。',
      gps: part('gps', 'RTK GPS（雙天線定向）', 120, ['fc'], { cat: 'gps', electrical: true, tip: 'RTK 需要地面基站或網路 RTK（NTRIP）修正，定位可到公分級；雙天線同時提供航向，不受馬達磁場干擾。' }),
      payload: [
      part('radar', '仿地雷達', 320, ['fc'], { cat: 'payload', electrical: true, tip: '雷達讓機體與作物保持固定高度。' }),
      part('pump', '水泵與噴頭', 900, ['fc'], { cat: 'payload', electrical: true, tip: '噴頭裝在槳下，利用下洗氣流讓藥液穿透葉面。' }),
      part('tank', '藥箱（裝滿 10 L）', 11000, ['pump'], { cat: 'payload', tip: '液體晃動會影響穩定，藥箱內有防浪板。' }),
    ] }),
    sim: { drag: 1.1, maxAngle: 20, yawRate: 45, fpvTilt: 0 },
  },
  {
    id: 'vtol', name: '垂直起降固定翼 VTOL', short: 'VTOL', category: '工業', layout: 'quadplane', motorCount: 4, wheelbase: 1000,
    firmware: 'ardupilot', minTw: 1.6, avionicsA: 1.5,
    pdbRating: { name: '配電板 PDB', contA: 120, peakA: 250 },
    summary: 'Quadplane 構型：四顆升力馬達負責垂直起降與懸停，轉換後由後推馬達提供前進推力、機翼產生升力。巡航時升力馬達停轉，所以續航遠長於同重量的多旋翼。',
    esc: { name: '分離式電調 50A', ratingA: 50, w: 45, cells: [3, 6] },
    options: { battery: ['b6s10000', 'b6s16000'], motor: ['m3515', 'm4114'], prop: ['p1340', 'p1550'] },
    defaults: { battery: 'b6s16000', motor: 'm4114', prop: 'p1550' },
    vtol: { pusher: 'm4120', pusherProp: 'p1308', wingAreaM2: 0.62, cl: 0.9, cruiseSpeed: 22, liftToDrag: 12, stallSpeed: 13 },
    parts: heavyParts({ frameW: 1800, frameName: '機身與尾翼', escW: 45, extras: [
      part('wings', '主翼（2.2 m 翼展）', 900, ['frame'], { cat: 'frame', tip: '主翼插銷與翼管要鎖緊，翼根接上伺服延長線。' }),
      part('booms', '升力馬達支臂', 260, ['wings'], { cat: 'frame', tip: '支臂與機翼平行，馬達要垂直。' }),
      part('servos', '舵面伺服機', 120, ['wings', 'fc'], { cat: 'esc', electrical: true, channels: [[1, '副翼'], [2, '升降舵'], [4, '方向舵']], tip: '上電前先確認舵面中立。' }),
      part('pusher', '後推馬達與電調', 260, ['frame', 'pdb'], { cat: 'motor', electrical: true, tip: '後推槳與尾翼保持安全距離。' }),
      part('airspeed', '空速計', 15, ['fc'], { cat: 'gps', electrical: true, tip: '空速計決定何時完成轉換，皮托管要朝前且不可堵塞。' }),
    ] }).map((p) => (p.id === 'motors' ? { ...p, name: '升力馬達', deps: ['booms'] } : p)),
    sim: { drag: 0.5, maxAngle: 25, yawRate: 50, fpvTilt: 0 },
  },
  {
    id: 'crazyflie', name: 'Crazyflie 開源微型機', short: 'Crazyflie', category: '教學', layout: 'quadx', motorCount: 4, wheelbase: 92,
    firmware: 'crazyflie', minTw: 1.6, avionicsA: 0.15,
    indoor: true, // 有 BMP388 氣壓計，可以定高；室內飛行沒有風
    summary: '官方重量 27 公克（含電池、不含擴充板）的開源研究平台：電路板本身就是機架，馬達由 MOSFET 直接驅動有刷空心杯馬達，可用 Python 程式控制與加裝擴充板（例如光流定位）。這裡加了 1.6 g 的光流擴充板，起飛重量約 28.6 g。',
    esc: { name: '板載 MOSFET（有刷）', ratingA: 2, w: 0, cells: [1, 1] },
    options: { battery: ['b1s250', 'b1s300'], motor: ['m716'], prop: ['p45', 'p31'] },
    defaults: { battery: 'b1s250', motor: 'm716', prop: 'p45' },
    parts: [
      part('pcb', '主板（即機架與飛控）', 7.5, [], { cat: 'fc', electrical: true, isEsc: true, tip: '主板四角就是馬達座的連接點。' }),
      part('mounts', '馬達座', 1.4, ['pcb'], { cat: 'frame', tip: '馬達座插入主板四角的孔。' }),
      part('motors', '有刷馬達', 'motor', ['mounts'], { qty: 'motors', cat: 'motor', tip: '馬達線插入主板的馬達插座。' }),
      part('deck', '光流定位擴充板', 1.6, ['pcb'], { cat: 'gps', electrical: true, tip: '擴充板讓機體在室內也能自動定點。' }),
      part('props', '螺旋槳', 'prop', ['motors'], { qty: 'motors', cat: 'prop', tip: 'A／B 槳依馬達轉向安裝。' }),
      part('battery', '電池', 'battery', ['pcb'], { cat: 'battery', electrical: true, tip: '電池放在主板與擴充板之間。' }),
    ],
    sim: { drag: 1, maxAngle: 25, yawRate: 120, fpvTilt: 0 },
  },
  {
    id: 'esp32', name: 'ESP32-C3 自製 Wi-Fi 微型機', short: 'ESP32 微型機', category: '教學', layout: 'quadx', motorCount: 4, wheelbase: 100,
    firmware: 'espdrone', minTw: 1.6, avionicsA: 0.2,
    indoor: true, noBaro: true, // 基本款沒有氣壓計；用 Wi-Fi 控制、室內飛
    summary: '用 ESP32-C3 開發板自製的微型機，以手機或電腦透過 Wi-Fi 控制，學習 PID 與韌體開發的入門專案。',
    esc: { name: 'MOSFET 驅動（有刷）', ratingA: 4, w: 0, cells: [1, 1] },
    options: { battery: ['b1s600', 'b1s1000'], motor: ['m8520'], prop: ['p55'] },
    defaults: { battery: 'b1s600', motor: 'm8520', prop: 'p55' },
    parts: [
      part('frame', '3D 列印機架', 9, [], { cat: 'frame', tip: '機架列印時填充 30% 以上。' }),
      part('board', 'ESP32-C3 飛控板', 6, ['frame'], { cat: 'fc', electrical: true, tip: 'ESP32-C3 開發板本身沒有 IMU，要另外接 MPU6050；板子負責姿態運算與 Wi-Fi。' }),
      part('imu', 'MPU6050 IMU 模組（陀螺儀＋加速度計）', 1.5, ['board'], { cat: 'gps', electrical: true, price: 120, tip: 'IMU 用 I²C（SDA／SCL）接 ESP32-C3，箭頭朝機頭、用雙面泡棉膠減震；沒有 IMU 就無法自穩。' }),
      part('mosfet', 'MOSFET 馬達驅動', 1.5, ['board'], { cat: 'esc', electrical: true, isEsc: true, tip: '每顆有刷馬達需要一個 MOSFET 與續流二極體。' }),
      part('motors', '有刷馬達', 'motor', ['frame'], { qty: 'motors', cat: 'motor' }),
      part('props', '螺旋槳', 'prop', ['motors'], { qty: 'motors', cat: 'prop' }),
      part('battery', '電池', 'battery', ['board'], { cat: 'battery', electrical: true }),
    ],
    sim: { drag: 1, maxAngle: 25, yawRate: 100, fpvTilt: 0 },
  },
  {
    id: 'f9aa', name: 'F9A-A 無人機足球（40 cm）', short: 'F9A-A 足球', category: '足球', layout: 'quadx', motorCount: 4, wheelbase: 250,
    firmware: 'betaflight', minTw: 3, maxTw: 10, avionicsA: 1.4,
    indoor: true, noBaro: true, // FAI 禁止自動高度修正；室內球場
    summary: 'FAI 無人機足球大級別：機體包在直徑 40 cm 的球形保護籠裡，在 14 × 7 m 的球場中衝撞，由「前鋒」穿過 60 cm 球門圈得分。規則上限：1.2 kg、6S、6 吋槳。',
    rules: { cls: 'F9A-A', cageMm: 400, cageTolMm: 20, cageWallMm: 8, maxWeightG: 1200, maxCells: 6, maxPropIn: 6, minLeds: 40, rearLeds: 6, ringInnerCm: 60, ringOuterCm: 100, arena: '14 × 7 m，高 5 m' },
    esc: { name: '4 合 1 電調 45A', ratingA: 45, w: 15, cells: [3, 6] },
    options: { battery: ['b4s1500', 'b6s1100', 'b6s1300', 'b6s1800'], motor: ['m2207', 'm2306', 'm2207h'], prop: ['p5040', 'p5143', 'p6035'] },
    defaults: { battery: 'b6s1300', motor: 'm2207', prop: 'p5143' },
    parts: [
      part('frame', '內部碳纖機架', 105, [], { cat: 'frame', tip: '內部機架用減震柱固定在球籠中心，撞擊力才不會直接傳到飛控。' }),
      part('motors', '馬達', 'motor', ['frame'], { qty: 'motors', cat: 'motor', tip: '馬達螺絲上螺絲膠，球賽的撞擊比一般飛行激烈得多。' }),
      part('esc', '4 合 1 電調', 'esc', ['frame'], { cat: 'esc', electrical: true, tip: '電調與飛控疊層，用減震膠柱固定。' }),
      part('fc', '飛控 F7', 8, ['esc'], { cat: 'fc', electrical: true, tip: '足球機翻倒是常態，可開啟 Turtle 模式翻正（規則允許）。' }),
      part('rx', 'ELRS 2.4GHz 接收機', 1.5, ['fc'], { cat: 'rx', electrical: true, tip: '規則要求 2.4 GHz 展頻遙控並設定失控保護：失控時馬達必須停轉。' }),
      part('leds', '外圈 LED 燈條（≥ 40 顆）', 28, ['fc'], { cat: 'led', electrical: true, tip: '燈條沿球籠外圈一周，顯示隊伍顏色（紅／藍）；前鋒用對方隊伍的顏色。' }),
      part('rearled', '後方 LED（≥ 6 顆）', 6, ['fc'], { cat: 'led', electrical: true, tip: '後方燈讓裁判與隊友分辨機頭方向。' }),
      part('props', '螺旋槳', 'prop', ['motors'], { qty: 'motors', cat: 'prop', tip: '規則禁止金屬槳，上限 6 吋。' }),
      part('cage', '球形保護籠（40 cm）', 360, ['frame', 'motors'], { cat: 'cage', price: 1800, costGroup: 'frame', tip: '塑膠或複合材料，不可用金屬；每個開口面積 ≤ 150 cm²，整顆球要能放進 42 cm 的圓。' }),
      part('battery', '電池', 'battery', ['esc', 'frame'], { cat: 'battery', electrical: true, tip: '電池從球籠開口放入，用魔鬼氈加束帶雙重固定。' }),
    ],
    sim: { drag: 0.9, maxAngle: 40, yawRate: 200, fpvTilt: 0, soccer: true },
  },
  {
    id: 'f9ab', name: 'F9A-B 無人機足球（20 cm）', short: 'F9A-B 足球', category: '足球', layout: 'quadx', motorCount: 4, wheelbase: 112,
    firmware: 'betaflight', minTw: 2.5, avionicsA: 0.6,
    indoor: true, noBaro: true,
    // soccerStrict：F9A-B 專用的嚴格檢查（槳尖包絡、三狀態可飛行、比賽模式模擬等），其他機型不受影響
    soccerStrict: true,
    // 3 吋槳在 112 mm 軸距上相鄰槳尖只隔約 3 mm（有涵道隔開），所以不用一般「槳徑 ≤ 相鄰馬達距離 95%」的經驗值，改用規則上限＋槳尖包絡檢查
    maxPropIn: 3,
    summary: 'FAI 無人機足球小級別：直徑 20 cm 球籠，在 6 × 3 m、籠高 3 m 的球場比賽，球門圈外徑 70 cm、內徑 40 cm，常見於校園與室內。規則上限：300 g、4S、3 吋槳，外圈 LED ≥ 16 顆＋後方 LED ≥ 6 顆。',
    rules: {
      cls: 'F9A-B', cageMm: 200, cageTolMm: 20, cageWallMm: 4, maxWeightG: 300, maxCells: 4, maxPropIn: 3, minLeds: 16, rearLeds: 6,
      ringInnerCm: 40, ringOuterCm: 70, arena: '6 × 3 m，高 3 m', arenaL: 6, arenaW: 3, cageHeightM: 3, maxOpenCm2: 150, ledMa: 60,
    },
    esc: { name: '4 合 1 電調 20A', ratingA: 20, w: 5, cells: [2, 4] },
    options: { battery: ['b2s450', 'b3s450', 'b3s650', 'b4s650'], motor: ['m1204', 'm1404', 'm1504'], prop: ['p2520', 'p3018', 'p3030'] },
    defaults: { battery: 'b3s450', motor: 'm1404', prop: 'p3018' },
    parts: [
      part('frame', '內部機架', 16, [], { cat: 'frame', tip: '小級別機架多為一體成型塑膠，重量越輕撞擊越不容易壞。' }),
      part('cagelow', '下半球籠', 34, ['frame'], { cat: 'cage', price: 450, costGroup: 'frame', tip: '內部機架用減震柱鎖在下半球籠中央；底部的平面（高度 ≤ 2 cm）讓球可以穩穩放在地上起飛。' }),
      part('motors', '馬達', 'motor', ['frame'], { qty: 'motors', cat: 'motor', tip: '1404 3800KV 是 20 cm 級常見的無刷馬達（12N14P，14 極）。' }),
      part('esc', '4 合 1 電調', 'esc', ['frame'], { cat: 'esc', electrical: true, tip: '20 A 電調足夠 3 吋槳使用。' }),
      part('fc', '飛控 F4', 4, ['esc'], { cat: 'fc', electrical: true, tip: '設定失控保護為停止馬達（規則要求）。' }),
      part('rx', 'ELRS 2.4GHz 接收機', 0.6, ['fc'], { cat: 'rx', electrical: true, tip: '接收機接飛控 UART1；天線固定在球籠內，避免被槳打到。' }),
      part('cage', '上半球籠（含電池開口）', 34, ['cagelow', 'motors', 'fc', 'rx'], { cat: 'cage', price: 450, costGroup: 'frame', tip: '電子零件接好後才合上上半籠；頂部留有電池開口。整顆球標稱 20 cm（規則 +2 cm，要能放進 22 cm 的圓），每個開口 ≤ 150 cm²。' }),
      part('leds', '外圈 LED 燈條（≥ 16 顆）', 7, ['cage', 'fc'], { cat: 'led', electrical: true, tip: '燈條貼在上下半籠接合的赤道環外側，所以球籠合上後才裝；資料線接飛控 LED_STRIP 腳位。紅隊亮紅、藍隊亮藍；前鋒亮對方隊伍的顏色。' }),
      part('rearled', '後方 LED（≥ 6 顆）', 2, ['leds'], { cat: 'led', electrical: true, tip: '後方燈接在外圈燈條尾端（單線串接 DIN→DOUT），讓裁判分辨機頭方向。' }),
      part('battery', '電池', 'battery', ['esc', 'cage'], { cat: 'battery', electrical: true, tip: '球籠合上後，從上半籠頂部的電池開口放入，用魔鬼氈加束帶固定在飛控疊層上方。一局 3 分鐘、一場三局，局間約 2–3 分鐘可換電池。' }),
      part('props', '螺旋槳', 'prop', ['motors'], { qty: 'motors', cat: 'prop', tip: '規則上限 3 吋、禁止金屬槳。拔掉電池後從上半籠的開口（每個 ≤ 150 cm²）伸手裝槳，裝不進去就先拆下上半籠。' }),
    ],
    sim: { drag: 1.1, maxAngle: 35, yawRate: 180, fpvTilt: 0, soccer: true },
  },
  {
    id: 'plane', name: '固定翼教練機（1.4 m 翼展）', short: '固定翼教練機', category: '固定翼', layout: 'plane', motorCount: 1, wheelbase: 1400,
    firmware: 'ardupilot', minTw: 0.6, avionicsA: 0.6,
    summary: '上單翼、前三點起落架的泡棉教練機：一顆拉力馬達提供推力，主翼產生升力，副翼／升降舵／方向舵控制姿態。要在跑道上滑跑加速、超過失速速度後拉桿起飛；續航遠長於同重量的多旋翼。',
    esc: { name: '電調 30A（含 BEC）', ratingA: 30, w: 28, cells: [2, 4] },
    escProtocol: 'PWM', // 固定翼電調接飛控的油門通道（一般 PWM）
    wing: { span: 1.4, wingAreaM2: 0.29, cl: 0.55, cruiseSpeed: 12, stallSpeed: 7, liftToDrag: 6 },
    options: { battery: ['b3s2200', 'b3s3300'], motor: ['m2212', 'm3110'], prop: ['p8045', 'p9045', 'p1045', 'p1050'] },
    defaults: { battery: 'b3s2200', motor: 'm2212', prop: 'p9045' },
    parts: [
      part('frame', '機身（EPO 泡棉）', 220, [], { cat: 'frame', tip: '機身內的木質骨架承受馬達與起落架的力，檢查有沒有裂痕。' }),
      part('gear', '前三點起落架', 35, ['frame'], { cat: 'frame', tip: '鼻輪連到方向舵伺服機，地面滑行時靠它轉向。' }),
      part('wings', '主翼（1.4 m 翼展）', 180, ['frame'], { cat: 'frame', tip: '主翼用翼管與螺絲固定，左右兩半的安裝角必須相同。' }),
      part('tail', '水平尾翼與垂直尾翼', 45, ['frame'], { cat: 'frame', tip: '水平尾翼要與主翼平行，否則會一直往一側滾轉。' }),
      part('motors', '拉力馬達', 'motor', ['frame'], { qty: 'motors', cat: 'motor', tip: '馬達裝在機頭防火牆，預留約 2° 右拉角抵消扭力。' }),
      part('esc', '電調 30A（含 BEC）', 'esc', ['frame'], { cat: 'esc', electrical: true, tip: '電調放在機身進風口後方，靠氣流散熱；BEC 供電給伺服機。' }),
      part('fc', '飛控（ArduPilot 固定翼）', 12, ['esc'], { cat: 'fc', electrical: true, tip: '飛控箭頭朝機頭，裝在重心附近。' }),
      part('servos', '舵機 ×4（副翼 ×2、升降舵、方向舵）', 36, ['wings', 'tail', 'fc'], { cat: 'esc', electrical: true, channels: [[1, '副翼 ×2（Y 線）'], [2, '升降舵'], [4, '方向舵＋鼻輪']], tip: '上電後先確認舵面中立、方向正確：拉桿時升降舵要往上。' }),
      part('gps', 'GPS／羅盤', 18, ['fc'], { cat: 'gps', electrical: true, tip: '固定翼的自動返航（RTL）與航線任務都需要 GPS。' }),
      part('airspeed', '空速計', 10, ['fc'], { cat: 'gps', electrical: true, tip: '固定翼要看「空速」不是地速，逆風時地速會比空速低。' }),
      part('rx', 'ELRS 接收機', 2, ['fc'], { cat: 'rx', electrical: true, tip: '天線伸出機身外，與碳纖維、電線保持距離。' }),
      part('props', '螺旋槳', 'prop', ['motors'], { qty: 'motors', cat: 'prop', tip: '固定翼槳的正面（有字的一面）朝前，槳罩要鎖緊。' }),
      part('battery', '電池', 'battery', ['esc', 'frame'], { cat: 'battery', electrical: true, tip: '前後移動電池調整重心：重心要在主翼前緣後方約 25–30% 翼弦。' }),
    ],
    sim: { drag: 0.3, maxAngle: 35, yawRate: 40, fpvTilt: 0 },
  },
  {
    id: 'heli', name: '450 級電動直升機', short: '直升機', category: '直升機', layout: 'heli', motorCount: 1, wheelbase: 710,
    firmware: 'ardupilot', minTw: 1.5, avionicsA: 1.2, thrustEff: 0.55,
    summary: '單一主旋翼加尾旋翼的傳統直升機：主馬達經齒輪減速帶動主旋翼，十字盤改變旋翼螺距來控制前後左右；尾旋翼抵消主旋翼的反扭力並控制機頭方向。尾旋翼與高轉速主旋翼的阻力會吃掉約 45% 的功率，所以計算機的推力效率設為 55%。',
    esc: { name: '電調 60A（含 BEC）', ratingA: 60, w: 40, cells: [3, 6] },
    escProtocol: 'PWM', // 直升機電調以 PWM 接收轉速指令，多數內建定速功能
    options: { battery: ['b3s2200', 'b3s3300'], motor: ['mh3500', 'mh3800'], prop: ['r325', 'r315'] },
    defaults: { battery: 'b3s2200', motor: 'mh3500', prop: 'r325' },
    parts: [
      part('frame', '主框架（碳纖側板）', 150, [], { cat: 'frame', tip: '主框架左右側板要平行，螺絲上螺絲膠。' }),
      part('motors', '主馬達', 'motor', ['frame'], { qty: 'motors', cat: 'motor', tip: '馬達齒輪與主齒輪的間隙要留一張紙的厚度。' }),
      part('esc', '電調 60A（含 BEC）', 'esc', ['frame'], { cat: 'esc', electrical: true, tip: '直升機電調通常開啟「定速（Governor）」模式，讓主旋翼轉速固定。' }),
      part('head', '主旋翼頭與十字盤', 85, ['frame'], { cat: 'frame', tip: '十字盤要水平，連桿長度左右相同。' }),
      part('boom', '尾管與尾傳動', 55, ['frame'], { cat: 'frame', tip: '尾傳動皮帶鬆緊適中：太鬆會跳齒、太緊會耗功。' }),
      part('tail', '尾旋翼與尾伺服', 35, ['boom'], { cat: 'frame', electrical: true, channels: [[4, '尾伺服（尾槳螺距）']], tip: '尾旋翼抵消主旋翼的反扭力；尾伺服改變尾槳螺距來控制機頭方向。' }),
      part('fc', '無副翼飛控（Flybarless）', 15, ['esc'], { cat: 'fc', electrical: true, tip: '飛控要裝在減震墊上，直升機的振動比多旋翼大很多。' }),
      part('servos', '十字盤伺服機 ×3', 45, ['head', 'fc'], { cat: 'esc', electrical: true, channels: [[1, '十字盤伺服 1'], [2, '十字盤伺服 2'], [3, '十字盤伺服 3']], tip: '三顆伺服機以 120° 排列推動十字盤（CCPM 混控）。' }),
      part('gps', 'GPS／羅盤', 18, ['fc'], { cat: 'gps', electrical: true, tip: 'ArduPilot 直升機用 GPS 做定點與自動返航。' }),
      part('rx', 'ELRS 接收機', 2, ['fc'], { cat: 'rx', electrical: true, tip: '失控保護設定為「降落」或「停止馬達」。' }),
      part('canopy', '機頭罩', 30, ['fc'], { cat: 'frame', tip: '機頭罩保護電子零件，也讓操作者分辨機頭方向。' }),
      part('props', '主旋翼葉片', 'prop', ['motors', 'head'], { qty: 'motors', cat: 'prop', tip: '兩片主旋翼要等重、鎖緊到「甩動時剛好能擺正」的鬆緊度。' }),
      part('battery', '電池', 'battery', ['esc', 'frame'], { cat: 'battery', electrical: true, tip: '電池放在主軸正下方附近，重心偏移會讓直升機一直往一邊飄。' }),
    ],
    sim: { drag: 0.45, maxAngle: 30, yawRate: 180, fpvTilt: 0 },
  },
];

export const MODEL_BY_ID = Object.fromEntries(MODELS.map((m) => [m.id, m]));

/** 馬達配置：角度為自機頭順時針（度），dir 為俯視轉向，num 為韌體馬達編號。 */
export const LAYOUTS = {
  quadx: {
    betaflight: [
      { num: 1, angle: 135, dir: 'CW' }, { num: 2, angle: 45, dir: 'CCW' },
      { num: 3, angle: 225, dir: 'CCW' }, { num: 4, angle: 315, dir: 'CW' },
    ],
    ardupilot: [
      { num: 1, angle: 45, dir: 'CCW' }, { num: 2, angle: 225, dir: 'CCW' },
      { num: 3, angle: 315, dir: 'CW' }, { num: 4, angle: 135, dir: 'CW' },
    ],
    crazyflie: [
      { num: 1, angle: 45, dir: 'CCW' }, { num: 2, angle: 135, dir: 'CW' },
      { num: 3, angle: 225, dir: 'CCW' }, { num: 4, angle: 315, dir: 'CW' },
    ],
  },
  hex6x: {
    ardupilot: [
      { num: 1, angle: 90, dir: 'CW' }, { num: 2, angle: 270, dir: 'CCW' },
      { num: 3, angle: 330, dir: 'CW' }, { num: 4, angle: 150, dir: 'CCW' },
      { num: 5, angle: 30, dir: 'CCW' }, { num: 6, angle: 210, dir: 'CW' },
    ],
  },
  x8coax: {
    ardupilot: [
      { num: 1, angle: 45, dir: 'CCW', level: 'top' }, { num: 2, angle: 315, dir: 'CW', level: 'top' },
      { num: 3, angle: 225, dir: 'CCW', level: 'top' }, { num: 4, angle: 135, dir: 'CW', level: 'top' },
      { num: 5, angle: 315, dir: 'CCW', level: 'bottom' }, { num: 6, angle: 45, dir: 'CW', level: 'bottom' },
      { num: 7, angle: 135, dir: 'CCW', level: 'bottom' }, { num: 8, angle: 225, dir: 'CW', level: 'bottom' },
    ],
  },
};
LAYOUTS.quadplane = { ardupilot: LAYOUTS.quadx.ardupilot };
// 單一動力：固定翼的拉力馬達在機頭（從後方看順時針＝俯視 CCW 規則不適用，這裡只標出位置）；直升機主旋翼在中心
LAYOUTS.plane = { ardupilot: [{ num: 3, angle: 0, dir: 'CW', center: true, tractor: true }] };
LAYOUTS.heli = { ardupilot: [{ num: 8, angle: 0, dir: 'CW', center: true }] };
LAYOUTS.quadx.espdrone = LAYOUTS.quadx.crazyflie;

export function motorLayout(model) {
  const set = LAYOUTS[model.layout];
  return set[model.firmware] ?? set.ardupilot ?? set.betaflight;
}
