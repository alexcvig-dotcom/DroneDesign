// 零件說明卡：這個零件在做什麼、目前規格、重量、價格與安裝提示。

import { resolveSelection, partWeight, partQty } from '../build.js';
import { CHEMISTRY } from './catalog.js';
import { unitPrice } from '../cost.js';
import { escProtocol } from '../cli.js';

export const ROLE = {
  frame: '機架是所有零件的骨架。要夠剛性（振動少，飛控才量得準），也要能在撞擊時保護電子零件。',
  motor: '無刷馬達把電能變成轉動。KV 值代表每伏特空載轉速：KV 高轉得快、適合小槳；KV 低扭力大、適合大槳。',
  esc: '電子調速器（電調）把電池的直流電切換成三相交流電，每秒切換數萬次，依飛控的油門指令控制馬達轉速。',
  fc: '飛控是無人機的大腦：陀螺儀與加速度計量測姿態，PID 迴路每秒計算上千次，決定每顆馬達該出多少力。',
  rx: '接收機收到遙控器的搖桿指令，用序列埠（CRSF／SBUS）傳給飛控；數傳則把飛行資料送回地面站。',
  cam: '攝影機提供第一人稱（FPV）畫面，鏡頭上仰角決定高速前飛時畫面是否水平。',
  vtx: '圖傳發射器把攝影機畫面用 5.8 GHz 送到眼鏡；功率越大越遠，但也越熱、越耗電。',
  ant: '天線決定訊號的方向與極化。左旋與右旋極化必須和接收端一致，否則訊號會大幅衰減。',
  gps: '定位模組讓飛控知道自己在哪裡，才能定點、返航與自動航線；RTK 可以把誤差縮小到公分級。',
  pdb: '配電板把電池電流分到各個電調，電源模組同時量測電壓電流回報飛控。',
  prop: '螺旋槳把轉動變成推力。直徑大、螺距大推力大，但需要更大的扭力與電流；正反槳必須對應馬達轉向。',
  battery: '電池提供所有能量。串數（S）決定電壓，容量（mAh）決定能飛多久，放電倍率（C）決定能同時給多少電流。',
  led: 'LED 燈條讓裁判、隊友與觀眾分辨隊伍和機頭方向；由飛控的 LED 腳位控制，可依解鎖狀態或隊伍改變顏色。',
  cage: '球形保護籠包住整台無人機，讓它可以安全地互相碰撞、撞網；籠子越輕越省電，但要夠韌，撞擊時才不會碎裂。',
  payload: '酬載是這台無人機要完成任務的設備；重量會直接吃掉推力與飛行時間。',
};

/** 依目前設計回傳零件的規格說明。 */
function specOf(model, part, sel) {
  const r = resolveSelection(sel);
  if (part.id === 'motors') return `${r.motor.name}・最大 ${r.motor.maxA} A${r.motor.brushed ? '・有刷' : ''}`;
  if (part.id === 'props') return r.prop.name;
  if (part.id === 'battery') {
    const b = r.battery;
    const wh = (b.cells * CHEMISTRY[b.chem].nominal * b.mAh) / 1000;
    return `${b.name}・${wh.toFixed(1)} Wh・最大 ${((b.mAh / 1000) * b.C).toFixed(0)} A`;
  }
  if (part.id === 'esc' || part.isEsc) return `${model.esc.name}・每路額定 ${model.esc.ratingA} A・${escProtocol(model, r).name}`;
  return '';
}

/** 零件說明卡的資料（純函式，可測試）。 */
export function partInfo(model, partId, sel, installed = []) {
  const part = model.parts.find((p) => p.id === partId);
  if (!part) return null;
  const qty = partQty(model, part);
  const unit = unitPrice(model, part, sel);
  const deps = part.deps.map((d) => model.parts.find((p) => p.id === d)?.name).filter(Boolean);
  const neededBy = model.parts.filter((p) => p.deps.includes(partId)).map((p) => p.name);
  return {
    id: part.id,
    name: part.name,
    qty,
    installed: installed.includes(part.id),
    role: ROLE[part.cat] ?? '',
    spec: specOf(model, part, sel),
    weightG: partWeight(model, part, sel),
    unitPrice: unit,
    price: unit * qty,
    tip: part.tip ?? '',
    deps,
    neededBy,
    electrical: !!part.electrical,
  };
}
