// 模擬器材質：預設以程式產生（可平鋪的雜訊草地、作物行、雲層全景），
// 若 js/data/media.js 列出實景照片（img/sim/...），則改用照片。

import { SIM_MEDIA } from '../data/media.js';

/** 可平鋪的 2D value noise（period 為格點數） */
export function makeNoise(seed = 1) {
  const perm = new Uint8Array(512);
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const val = (x, y) => perm[(perm[x & 255] + y) & 511] / 255;
  const fade = (t) => t * t * (3 - 2 * t);
  /** x, y 為格點座標，periodX/periodY 讓雜訊在該週期重複 */
  return function noise(x, y, periodX = 256, periodY = 256) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const m = (a, n) => ((a % n) + n) % n;
    const x0 = m(xi, periodX), x1 = m(xi + 1, periodX), y0 = m(yi, periodY), y1 = m(yi + 1, periodY);
    const u = fade(xf), v = fade(yf);
    const a = val(x0, y0), b = val(x1, y0), c = val(x0, y1), d = val(x1, y1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** 分形布朗運動：多個頻率疊加，結果約 0..1，可平鋪 */
export function fbm(noise, x, y, octaves, period, periodY = period) {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x * f, y * f, period * f, periodY * f);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

const clamp = (v, a = 0, b = 255) => (v < a ? a : v > b ? b : v);
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function fillPixels(c, fn) {
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(c.width, c.height);
  const d = img.data;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      const [r, g, b] = fn(x, y);
      d[i] = clamp(r); d[i + 1] = clamp(g); d[i + 2] = clamp(b); d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** 草地細節（512px ≈ 12 m）：草色變化、草葉斑點、裸土小斑 */
function grassTexture(N = 512) {
  const n1 = makeNoise(7), n2 = makeNoise(21), n3 = makeNoise(99);
  return fillPixels(canvas(N, N), (x, y) => {
    const u = x / N, v = y / N;
    const base = fbm(n1, u * 8, v * 8, 4, 8);
    const blade = n2(u * 256, v * 256, 256, 256);
    const dirt = smooth(0.66, 0.78, fbm(n3, u * 4, v * 4, 3, 4));
    const g = 0.75 + base * 0.45 + (blade - 0.5) * 0.35;
    let r = 70 * g, gg = 112 * g, b = 44 * g;
    // 乾草黃
    const dry = smooth(0.55, 0.8, base);
    r += dry * 40; gg += dry * 18;
    r = r * (1 - dirt) + (118 + blade * 30) * dirt;
    gg = gg * (1 - dirt) + (96 + blade * 22) * dirt;
    b = b * (1 - dirt) + (66 + blade * 16) * dirt;
    return [r, gg, b];
  });
}

/** 農田（512px ≈ 16 m）：作物行與行間土壤 */
function cropTexture(N = 512) {
  const n1 = makeNoise(5), n2 = makeNoise(17);
  return fillPixels(canvas(N, N), (x, y) => {
    const u = x / N, v = y / N;
    const row = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 20);
    const leaf = fbm(n1, u * 64, v * 64, 3, 64);
    const plant = smooth(0.25, 0.6, row * 0.7 + leaf * 0.5);
    const soil = 0.85 + fbm(n2, u * 16, v * 16, 3, 16) * 0.3;
    return [
      100 * soil * (1 - plant) + (78 + leaf * 40) * plant,
      78 * soil * (1 - plant) + (118 + leaf * 50) * plant,
      56 * soil * (1 - plant) + (40 + leaf * 20) * plant,
    ];
  });
}

/** 大尺度色塊（256px ≈ 400 m），以 soft-light 疊上，打破重複感 */
function macroTexture(N = 256, seed = 42) {
  const n = makeNoise(seed);
  return fillPixels(canvas(N, N), (x, y) => {
    const t = fbm(n, (x / N) * 6, (y / N) * 6, 4, 6);
    const k = 60 + t * 150;
    return [k * 1.02, k, k * 0.92];
  });
}

/** 雲層天空全景：寬 = 360°，高 = 水平線到天頂（90°） */
function skyTexture(W = 2048, H = 512) {
  const n = makeNoise(11), n2 = makeNoise(3);
  const SUN_AZ = SUN.az, SUN_EL = SUN.el;
  return fillPixels(canvas(W, H), (x, y) => {
    const el = (1 - y / H) * (Math.PI / 2); // 0 = 水平線
    const az = (x / W) * Math.PI * 2;
    // 天空漸層（天頂深藍 → 水平線淡藍白）
    const t = Math.pow(el / (Math.PI / 2), 0.6);
    let r = 205 - 130 * t, g = 224 - 90 * t, b = 240 - 30 * t;
    // 太陽周圍光暈
    const cosd = Math.cos(el) * Math.cos(SUN_EL) * Math.cos(az - SUN_AZ) + Math.sin(el) * Math.sin(SUN_EL);
    const glow = Math.pow(Math.max(0, cosd), 24) * 0.6 + Math.pow(Math.max(0, cosd), 600) * 0.6;
    // 雲：投影到高空的雲層平面上（遠處自然變扁、變密），cos/sin 讓 360° 接縫連續
    const d = Math.min(40, 1 / Math.tan(Math.max(0.025, el)));
    const px = Math.sin(az) * d * 1.6 + 50, pz = Math.cos(az) * d * 1.6 + 50;
    const c = fbm(n, px, pz, 5, 1e6);
    const detail = n2(px * 8, pz * 8, 1e6, 1e6);
    const cover = smooth(0.52, 0.7, c + (detail - 0.5) * 0.06) * smooth(0.005, 0.06, el);
    const shade = 0.78 + 0.22 * smooth(0.5, 0.8, c);
    const cr = 245 * shade, cg = 246 * shade, cb = 250 * shade;
    r = r * (1 - cover) + cr * cover; g = g * (1 - cover) + cg * cover; b = b * (1 - cover) + cb * cover;
    r += glow * 255; g += glow * 235; b += glow * 190;
    return [r, g, b];
  });
}

/** 太陽方位（弧度）：az 以世界 +z 為 0、往 +x 為正 */
export const SUN = { az: 2.4, el: 0.62 };
export const FOG = { color: '#c7d6e3', rgb: [199, 214, 227], dist: 650 };

function downscale(src, factor) {
  const c = canvas(Math.max(4, src.width / factor), Math.max(4, src.height / factor));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** 由大到小的 mip 鏈，遠處用小圖避免閃爍 */
function mips(src) {
  const out = [src];
  while (out.at(-1).width > 16) out.push(downscale(out.at(-1), 2));
  return out;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

let cache = null;

/** 取得材質組（同步回傳程式產生版本；實景照片載入後會自動替換） */
export function getTextures() {
  if (cache) return cache;
  cache = {
    ground: { grass: { levels: mips(grassTexture()), meters: 12 }, crop: { levels: mips(cropTexture()), meters: 16 } },
    macro: { levels: mips(macroTexture()), meters: 400 },
    meso: { levels: mips(macroTexture(256, 9)), meters: 70 },
    sky: { img: skyTexture(), photo: false, horizon: 1 },
    credits: [],
  };
  // 實景照片（若有）
  for (const [key, m] of Object.entries(SIM_MEDIA)) {
    loadImage(m.file).then((img) => {
      if (!img) return;
      if (key === 'sky') cache.sky = { img, photo: true, horizon: m.horizon ?? 0.5 };
      else if (cache.ground[key]) cache.ground[key] = { levels: mips(img), meters: m.meters, photo: true };
      cache.credits.push(m);
    });
  }
  return cache;
}
