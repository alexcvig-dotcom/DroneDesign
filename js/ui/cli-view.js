import { generateParams, renderConfig, runCommand, firmwareInfo } from '../cli.js';

function esc(s) { return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

export function render(root, app) {
  const { model } = app;
  const info = firmwareInfo(model, app.report.design);
  // 舊版存檔的參數沒有範圍資料，重新產生一次才能做輸入檢查
  // F9A-B 舊存檔（small_angle 180、沒有失控保護設定）也重新產生
  const staleStrict = model.soccerStrict && app.state.cli && !app.state.cli.params.some((p) => p.key === 'failsafe_procedure');
  if (!app.state.cli || staleStrict || !app.state.cli.params.some((p) => 'min' in p || p.numeric)) app.setCli({ params: generateParams(model, app.report.design, app.report), dirty: false });
  let lines = [`# ${info.title}・${model.name}`, `# ${info.hint}`];
  const hist = [];
  let hIdx = 0;

  root.innerHTML = `<div class="grid-2">
    <section class="panel">
      <div class="panel-head"><h3>${info.title}</h3><span id="dirty" class="badge"></span></div>
      <div class="terminal" id="term" tabindex="0">
        <div id="out"></div>
        <div class="prompt-line"><span>${esc(info.prompt)}</span><input id="cmd" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="CLI 指令" placeholder="在這裡輸入指令，例如 help，按 Enter 執行" /></div>
      </div>
      <div class="btn-row">
        ${['help', model.firmware === 'betaflight' ? 'diff' : 'param diff', model.firmware === 'betaflight' ? 'get vbat' : 'param show BATT', info.save].map((c) => `<button class="btn small ghost" data-cmd="${c}">${c}</button>`).join('')}
      </div>
    </section>
    <section class="panel">
      <div class="panel-head"><h3>由計算機產生的設定</h3><div class="btn-row"><button class="btn small" data-act="copy">複製</button><button class="btn small ghost" data-act="regen">重新產生</button></div></div>
      <p class="scroll-hint">← 設定較寬，可左右捲動 →</p>
      <pre class="config" id="config"></pre>
      ${model.soccerStrict
    ? `<p class="hint">電池容量、電壓警告、輸出限制與馬達磁極數都依設計計算機的選擇產生；ELRS 接在 UART1（CLI 的 <code>serial 0</code>），LED 燈條 ${model.rules.minLeds}＋${model.rules.rearLeds} 顆用 <code>led</code> 指令設定隊伍顏色。CLI 的 <code>diff</code> 只列出設定，要再輸入 <code>save</code> 才會寫入飛控；上面這段給你整段貼上，所以最後附了 save。</p>`
    : '<p class="hint">電池容量、電壓警告、懸停油門與輸出限制都依設計計算機的選擇產生。電調可能過載時會自動加上 <code>motor_output_limit</code>。</p>'}
    </section>
  </div>
  <section class="panel">
    <div class="panel-head"><h3>飛控事件紀錄・${model.short}</h3><button class="btn small ghost" data-act="clearlog">清除</button></div>
    <div class="terminal fclog" id="fclog" aria-live="polite"></div>
    <p class="hint">每個機型各自一份紀錄，這裡只顯示「${model.name}」。組裝、通電、校正、解鎖、墜毀、圈速……每個動作都會留下紀錄，就像飛控的黑盒子。真實飛控可在 Betaflight 的 Blackbox 或 ArduPilot 的 .bin 日誌看到類似內容。</p>
  </section>`;
  const drawLog = () => {
    const el = root.querySelector('#fclog');
    const rows = (app.state.fcLog ?? []).filter((r) => !r.m || r.m === model.id);
    el.innerHTML = rows.length ? rows.map((r) => `<div class="${r.kind === 'bad' ? 'e' : r.kind === 'good' ? 'g' : ''}"><span class="c">[${r.t}]</span> ${esc(r.text)}</div>`).join('') : '<div class="c"># 尚無紀錄。去組裝、通電檢查或模擬飛行看看。</div>';
    el.scrollTop = el.scrollHeight;
  };
  app.onLog(drawLog);

  const out = root.querySelector('#out');
  const input = root.querySelector('#cmd');
  const draw = () => {
    out.innerHTML = lines.map((l) => `<div class="${l.startsWith('#') ? 'c' : l.includes('ERROR') || l.includes('警告') ? 'e' : ''}">${esc(l)}</div>`).join('');
    root.querySelector('#config').textContent = renderConfig(model, app.state.cli.params);
    const d = root.querySelector('#dirty');
    d.textContent = app.state.cli.dirty ? '未儲存' : '已同步';
    d.className = `badge ${app.state.cli.dirty ? 'bad' : 'good'}`;
    const term = root.querySelector('#term');
    term.scrollTop = term.scrollHeight;
  };
  const exec = (cmd) => {
    lines.push(`${info.prompt}${cmd}`);
    const res = runCommand(model, app.state.cli, cmd);
    if (res.output[0] === '\u0000clear') lines = [];
    else lines.push(...res.output);
    if (res.state.reset) app.setCli({ params: generateParams(model, app.report.design, app.report), dirty: false });
    else app.setCli(res.state);
    if (cmd) { hist.push(cmd); hIdx = hist.length; }
    const c = cmd.trim().toLowerCase();
    if (c === 'save' || c === 'param save' || c === 'param persist' || c === 'param write') {
      app.log(`CLI：${cmd.trim()}，設定已寫入飛控`, 'good');
      app.task('cli');
    }
    lines = lines.slice(-300);
    draw();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { exec(input.value); input.value = ''; }
    else if (e.key === 'ArrowUp') { hIdx = Math.max(0, hIdx - 1); input.value = hist[hIdx] ?? ''; e.preventDefault(); }
    else if (e.key === 'ArrowDown') { hIdx = Math.min(hist.length, hIdx + 1); input.value = hist[hIdx] ?? ''; e.preventDefault(); }
  });
  root.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cmd]')?.dataset.cmd;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (c) exec(c);
    if (act === 'copy') {
      navigator.clipboard?.writeText(renderConfig(model, app.state.cli.params)).then(() => app.toast('已複製設定', 'good'), () => app.toast('無法存取剪貼簿', 'bad'));
    }
    if (act === 'regen') {
      app.setCli({ params: generateParams(model, app.report.design, app.report), dirty: false });
      lines.push('# 已依目前設計重新產生參數'); draw();
    }
    if (act === 'clearlog') { app.state.fcLog = []; app.log('紀錄已清除'); }
    if (e.target.closest('#term')) input.focus();
  });
  draw();
  drawLog();
}
