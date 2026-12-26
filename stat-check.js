/* Semak Stats v5.1.0: bandingkan stats PES18 (.ted) dengan hasil PES21 (.ted).
 * Pembaca bit di sini berasingan daripada script.js, ikut susunan 4ccEditor
 * (pes18.cpp / pes20.cpp), supaya kesilapan converter tidak tersembunyi.
 * Menyokong preset formula (+3 Modern Boost / -2 Classic Balance / Realistic). */
(function () {
  'use strict';

  // [nama, lebar bit] ikut turutan rekod; '_' = bukan stat
  const L18 = 'offAware:7 defAware:7 gkAware:7 dribbling:7 _:4 finishing:7 lowPass:7 loftPass:7 heading:7 form:3 _:1 curl:7 gkCatch:7 gkClear:7 gkReflx:7 injury:2 _:2 balance:7 physCont:7 kickPow:7 accel:7 _:4 age:6 regPos:4 _:6 ballCtrl:7 ballWin:7 weakAcc:2 jump:7 _:9 gkReach:7 weakUse:2 _:31 placeKick:7 _:1 stamina:7 _:2 speed:7';
  const L21 = 'offAware:7 ballCtrl:7 weakUse:2 tightPos:7 lowPass:7 loftPass:7 finishing:7 _:4 placeKick:7 curl:7 speed:7 accel:7 _:4 jump:7 physCont:7 balance:7 stamina:7 _:4 ballWin:7 aggress:7 gkAware:7 gkCatch:7 form:3 _:1 gkReach:7 age:6 regPos:4 _:15 defAware:7 gkClear:7 heading:7 _:9 weakAcc:2 dribbling:7 injury:2 _:29 gkReflx:7 kickPow:7';
  const GAME = {
    PES18: { start: 0x7e4, stride: 188, bits: 0x10, name: 0x34, nameLen: 46, max: 32, layout: L18 },
    PES21: { start: 0x8c8, stride: 312, bits: 0x0e, name: 0x36, nameLen: 61, max: 40, layout: L21 },
  };
  const SKIP = ['tightPos', 'aggress']; // tiada dalam PES18 (derived in PES21)
  const NON_ABILITY = new Set(['age', 'regPos', 'form', 'injury', 'weakAcc', 'weakUse']);

  const clampStat = (v) => Math.max(40, Math.min(99, Math.round(v)));

  function readPlayers(bytes, version) {
    const file = unmaskTedBinary(bytes);
    if (file.version !== version) throw new Error(`Fail ini ${file.version}, sepatutnya ${version}.`);
    const d = file.decrypted, g = GAME[version], players = [];
    for (let i = 0; i < g.max; i++) {
      const o = g.start + i * g.stride;
      if (o + g.stride > d.length) break;
      const raw = d.subarray(o + g.name, o + g.name + g.nameLen);
      const end = raw.indexOf(0);
      const name = new TextDecoder().decode(end < 0 ? raw : raw.subarray(0, end)).trim();
      if (!name) continue;
      let bit = (o + g.bits) * 8;
      const stats = {};
      for (const item of g.layout.split(' ')) {
        const [key, w] = item.split(':');
        let v = 0;
        for (let b = 0; b < +w; b++, bit++) if (key !== '_') v |= ((d[bit >> 3] >> (bit & 7)) & 1) << b;
        if (key !== '_') stats[key] = v;
      }
      players.push({ name, stats });
    }
    return players;
  }

  function compare(bytes18, bytes21, opts = {}) {
    const preset = opts.statPreset || 'realistic';
    const delta = preset === 'boost' ? 3 : preset === 'classic' ? -2 : 0;

    const src = readPlayers(bytes18, 'PES18');
    const out = readPlayers(bytes21, 'PES21');
    const byName = new Map();
    for (const p of out) (byName.get(p.name) || byName.set(p.name, []).get(p.name)).push(p);
    const rows = [], missing = [], perStat = {};
    let compared = 0, bad = 0;
    for (const s of src) {
      const t = byName.get(s.name)?.shift();
      if (!t) { missing.push(s.name); continue; }
      const diffs = [];
      for (const k of Object.keys(s.stats)) {
        if (SKIP.includes(k)) continue;
        compared++;
        let expected = s.stats[k];
        if (!NON_ABILITY.has(k)) {
          expected = clampStat(clampStat(expected) + delta);
        } else if (k === 'age') {
          expected = Math.max(15, Math.min(50, expected || 23));
        } else if (k === 'regPos') {
          expected = Math.min(12, expected || 0);
        }
        if (expected !== t.stats[k]) {
          bad++;
          perStat[k] = (perStat[k] || 0) + 1;
          diffs.push(`${k} ${expected}→${t.stats[k]}`);
        }
      }
      rows.push({ name: s.name, diffs });
    }
    return { rows, missing, perStat, compared, bad, preset, delta };
  }

  function init() {
    const host = document.getElementById('scMountHost') || document.getElementById('view-report');
    if (!host || document.getElementById('scPanel')) return;
    const panel = document.createElement('div');
    panel.id = 'scPanel';
    panel.className = 'card';
    panel.style.cssText = 'margin-top:16px';
    panel.innerHTML = `
      <div class="card-head compact">
        <div>
          <h3>Manual StatCheck Audit (PES18 &rarr; PES21)</h3>
          <p>Pilih fail PES18 asal dan fail PES21 hasil convert untuk audit bitfield berasingan.</p>
        </div>
      </div>
      <div class="sc-controls-grid">
        <label class="sc-field"><span>PES18 .ted</span><input type="file" id="scFile18" accept=".ted"></label>
        <label class="sc-field"><span>PES21 .ted</span><input type="file" id="scFile21" accept=".ted"></label>
        <label class="sc-field">
          <span>Stat Preset</span>
          <select id="scPreset" class="select-input">
            <option value="realistic">Realistic (Exact 0)</option>
            <option value="boost">+3 Modern Boost</option>
            <option value="classic">-2 Classic Balance</option>
          </select>
        </label>
        <button type="button" class="btn-outline sm" id="scRunBtn">Semak Stats</button>
      </div>
      <div id="scResult" style="margin-top:12px;max-height:360px;overflow:auto;font-family:var(--font-mono);font-size:11.5px"></div>`;
    host.appendChild(panel);

    document.getElementById('scRunBtn').addEventListener('click', async () => {
      const box = document.getElementById('scResult');
      const line = (text, color) => {
        const el = document.createElement('div');
        el.textContent = text;
        if (color) el.style.color = color;
        box.appendChild(el);
      };
      box.textContent = '';
      try {
        const [a, b] = ['scFile18', 'scFile21'].map((id) => document.getElementById(id).files[0]);
        if (!a || !b) return line('Pilih kedua-dua fail dulu.', '#fbbf24');
        const preset = document.getElementById('scPreset')?.value || 'realistic';
        const r = compare(new Uint8Array(await a.arrayBuffer()), new Uint8Array(await b.arrayBuffer()), { statPreset: preset });
        if (!r.rows.length) return line('Tiada nama pemain yang sama. Jalankan Auto Edit / convert dulu.', '#fbbf24');
        line(`${r.rows.length} pemain disemak (preset: ${r.preset}): ${r.compared - r.bad}/${r.compared} nilai sepadan.`, r.bad ? '#f87171' : '#4ade80');
        const worst = Object.entries(r.perStat).sort((x, y) => y[1] - x[1]);
        if (worst.length) line('Stats berbeza: ' + worst.map(([k, n]) => `${k} (${n})`).join(', '), '#f87171');
        if (r.missing.length) line('Tak jumpa di PES21: ' + r.missing.join(', '), '#fbbf24');
        for (const p of r.rows) line(`${p.diffs.length ? '[DIFF]' : '[OK]'} ${p.name}${p.diffs.length ? ': ' + p.diffs.join(', ') : ''}`);
      } catch (err) {
        line(err.message, '#f87171');
      }
    });
  }

  window.StatCheck = { version: '5.1.0', compare, readPlayers };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
