// 網址錨點 ↔ 機型／分頁。例：#fpv5、#fpv5/sim。也接受常見的別名（#quad5、#racer…）。

import { MODEL_BY_ID } from './data/models.js';

export const ALIASES = {
  quad5: 'fpv5', freestyle: 'fpv5', racer: 'race5', race: 'race5', tinywhoop: 'whoop', toothpick: 'tooth',
  cinewhoop: 'cine3', longrange: 'lr7', lr: 'lr7', f450: 'trainer', survey: 'mapping', x8: 'cinex8',
  agrihex: 'agri', quadplane: 'vtol', swarm: 'crazyflie', cf: 'crazyflie', sprig: 'esp32', espdrone: 'esp32',
  'f9a-a': 'f9aa', f9a: 'f9aa', soccer: 'f9aa', dronesoccer: 'f9aa', 'f9a-b': 'f9ab', soccer20: 'f9ab', soccer40: 'f9aa',
  airplane: 'plane', fixedwing: 'plane', trainerplane: 'plane', wing: 'plane', helicopter: 'heli', heli450: 'heli', trex: 'heli',
};

/** 解析網址錨點；無法辨識時回傳 null。 */
export function modelFromHash(hash, tabIds = []) {
  const [rawModel, rawTab] = decodeURIComponent(String(hash ?? '').replace(/^#\/?/, '')).toLowerCase().split('/');
  if (!rawModel) return null;
  const id = MODEL_BY_ID[rawModel] ? rawModel : ALIASES[rawModel];
  if (!id) return null;
  return { model: id, tab: tabIds.includes(rawTab) ? rawTab : null };
}

export function hashFor(modelId, tab) {
  return `#${modelId}${tab && tab !== 'build' ? `/${tab}` : ''}`;
}
