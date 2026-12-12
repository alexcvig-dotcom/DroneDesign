// 觸控虛擬搖桿（Mode 2）：左搖桿＝油門（上下，不回中）＋偏航（左右，回中）；
// 右搖桿＝俯仰＋橫滾（回中）。用 Pointer Events，滑鼠也能拖。

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * 把指標位置換成搖桿值。dx, dy 為相對中心的像素，radius 為可動半徑。
 * 回傳 x, y 介於 -1..1（y 向上為正）。
 */
export function stickValue(dx, dy, radius) {
  let x = dx / radius, y = -dy / radius;
  const m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; }
  return { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
}

/**
 * 在 wrap 內建立兩支搖桿。
 * opts.getThrottle(): 目前油門（0..1），用來在沒拖曳時顯示左搖桿位置
 * opts.setThrottle(v): 拖曳左搖桿上下時呼叫
 * 回傳 { input, sync(), destroy() }；input 為 { yaw, pitch, roll }，可直接加到鍵盤輸入上。
 */
export function mountSticks(wrap, opts) {
  const el = document.createElement('div');
  el.className = 'sticks';
  el.innerHTML = `
    <div class="stick" data-side="L" aria-label="左搖桿：油門／偏航"><div class="knob"></div><span>油門／偏航</span></div>
    <div class="stick" data-side="R" aria-label="右搖桿：俯仰／橫滾"><div class="knob"></div><span>俯仰／橫滾</span></div>`;
  wrap.appendChild(el);
  const input = { yaw: 0, pitch: 0, roll: 0 };
  const sticks = {};
  for (const pad of el.querySelectorAll('.stick')) {
    const side = pad.dataset.side;
    const knob = pad.querySelector('.knob');
    const st = { pad, knob, id: null, x: 0, y: 0 };
    sticks[side] = st;
    const move = (e) => {
      const r = pad.getBoundingClientRect();
      const radius = r.width / 2;
      const v = stickValue(e.clientX - (r.left + radius), e.clientY - (r.top + radius), radius);
      st.x = v.x; st.y = v.y;
      if (side === 'L') { input.yaw = v.x; opts.setThrottle((v.y + 1) / 2); } else { input.roll = v.x; input.pitch = v.y; }
      place(st);
    };
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      st.id = e.pointerId; pad.setPointerCapture(e.pointerId); pad.classList.add('active');
      move(e);
    });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === st.id) move(e); });
    const up = (e) => {
      if (e.pointerId !== st.id) return;
      st.id = null; pad.classList.remove('active');
      // 回中：偏航、俯仰、橫滾；油門保持
      st.x = 0;
      if (side === 'L') input.yaw = 0; else { st.y = 0; input.pitch = 0; input.roll = 0; }
      place(st);
    };
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
  }
  function place(st) {
    st.knob.style.left = `${50 + st.x * 30}%`;
    st.knob.style.top = `${50 - st.y * 30}%`;
  }
  const sync = () => {
    const L = sticks.L;
    if (L.id == null) { L.y = opts.getThrottle() * 2 - 1; place(L); }
  };
  sync(); place(sticks.R);
  return {
    input, sync, el,
    setVisible(v) { el.hidden = !v; },
    destroy() { el.remove(); },
  };
}
