// 延伸資源：依機型的韌體與構型列出官方文件（原廠手冊、法規、比賽規則）。只放官方網站。

const R = {
  betaflight: { title: 'Betaflight 官方文件：入門與設定', url: 'https://betaflight.com/docs/wiki/getting-started', kind: '韌體手冊' },
  copter: { title: 'ArduPilot Copter 官方文件', url: 'https://ardupilot.org/copter/', kind: '韌體手冊' },
  plane: { title: 'ArduPilot Plane 官方文件', url: 'https://ardupilot.org/plane/', kind: '韌體手冊' },
  quadplane: { title: 'ArduPilot QuadPlane（垂直起降固定翼）', url: 'https://ardupilot.org/plane/docs/quadplane-support.html', kind: '韌體手冊' },
  heli: { title: 'ArduPilot 傳統直升機（TradHeli）', url: 'https://ardupilot.org/copter/docs/traditional-helicopters.html', kind: '韌體手冊' },
  dshot: { title: 'ArduPilot：DShot 電調設定', url: 'https://ardupilot.org/copter/docs/common-dshot-escs.html', kind: '設定說明' },
  planner: { title: 'Mission Planner 地面站', url: 'https://ardupilot.org/planner/', kind: '地面站' },
  mavlink: { title: 'MAVLink 通訊協定開發者指南', url: 'https://mavlink.io/en/', kind: '通訊協定' },
  crazyflie: { title: 'Bitcraze Crazyflie 入門文件', url: 'https://www.bitcraze.io/documentation/start/', kind: '原廠手冊' },
  espdrone: { title: 'Espressif ESP-Drone 入門', url: 'https://docs.espressif.com/projects/espressif-esp-drone/en/latest/gettingstarted.html', kind: '原廠手冊' },
  f9: { title: 'FAI CIAM F9 無人機運動規則（2026）', url: 'https://new.fai.org/sites/default/files/document/file/SC4_volume_CIAM_F9_Drone_sports_2026.pdf', kind: '比賽規則' },
  caa: { title: '交通部民用航空局（遙控無人機法規與註冊）', url: 'https://www.caa.gov.tw/', kind: '法規' },
};

/** 機型的延伸資源清單。 */
export function resourcesFor(model) {
  const list = [];
  if (model.firmware === 'betaflight') list.push(R.betaflight);
  if (model.firmware === 'crazyflie') list.push(R.crazyflie);
  if (model.firmware === 'espdrone') list.push(R.espdrone);
  if (model.firmware === 'ardupilot') {
    if (model.layout === 'plane') list.push(R.plane);
    else if (model.layout === 'quadplane') list.push(R.quadplane, R.plane);
    else if (model.layout === 'heli') list.push(R.heli, R.copter);
    else list.push(R.copter);
    if (model.escProtocol !== 'PWM' && !model.wing && model.layout !== 'heli') list.push(R.dshot);
    list.push(R.planner, R.mavlink);
  }
  if (model.rules) list.push(R.f9);
  list.push(R.caa);
  return [...new Set(list)];
}
