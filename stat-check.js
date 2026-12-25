/* Semak Stats: bandingkan stats PES18 (.ted) dengan hasil PES21 (.ted).
 * Pembaca bit di sini berasingan daripada script.js, ikut susunan 4ccEditor
 * (pes18.cpp / pes20.cpp), supaya kesilapan converter tidak tersembunyi. */
(function () {
  'use strict';

  // [nama, lebar bit] ikut turutan rekod; '_' = bukan stat
  const L18 = 'offAware:7 defAware:7 gkAware:7 dribbling:7 _:4 finishing:7 lowPass:7 loftPass:7 heading:7 form:3 _:1 curl:7 gkCatch:7 gkClear:7 gkReflx:7 injury:2 _:2 balance:7 physCont:7 kickPow:7 accel:7 _:4 age:6 regPos:4 _:6 ballCtrl:7 ballWin:7 weakAcc:2 jump:7 _:9 gkReach:7 weakUse:2 _:31 placeKick:7 _:1 stamina:7 _:2 speed:7';
  const L21 = 'offAware:7 ballCtrl:7 weakUse:2 tightPos:7 lowPass:7 loftPass:7 finishing:7 _:4 placeKick:7 curl:7 speed:7 accel:7 _:4 jump:7 physCont:7 balance:7 stamina:7 _:4 ballWin:7 aggress:7 gkAware:7 gkCatch:7 form:3 _:1 gkReach:7 age:6 regPos:4 _:14 defAware:7 gkClear:7 heading:7 _:9 weakAcc:2 dribbling:7 injury:2 _:31 gkReflx:7 kickPow:7';
  const GAME = {
    PES18: { start: 0x7e4, stride: 188, bits: 0x10, name: 0x34, nameLen: 46, max: 32, layout: L18 },
    PES21: { start: 0x8c8, stride: 312, bits: 0x0e, name: 0x36, nameLen: 61, max: 40, layout: L21 },
  };
  const SKIP = ['tightPos', 'aggress']; // tiada dalam PES18

  function readPlayers(bytes, version) {
    const file = unmaskTedBinary(bytes);
    if (file.version !== version) throw new Error(`Fail ini ${file.version}, sepatutnya ${version}.`);
    const d = file.decrypted, g = GAME[version], players = [];
    for (let i = 0; i < g.max; i++) {
      const o = g.start + i * g.stride;
      if (o + g.stride > d.length) break;
      const raw = d.subarray(o + g.name, o + g.name + g.nameLen);
      const end = raw.indexOf(0);
      const name = new TextDecoder().decode(end < 0 ? raw : raw.subarray(0, end));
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

  function compare(bytes18, bytes21) {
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
        if (s.stats[k] !== t.stats[k]) {
          bad++;
          perStat[k] = (perStat[k] || 0) + 1;
          diffs.push(`${k} ${s.stats[k]}→${t.stats[k]}`);
        }
      }
      rows.push({ name: s.name, diffs });
    }
    return { rows, missing, perStat, compared, bad };
  }

  function init() {
    const host = document.getElementById('scMountHost') || document.getElementById('view-report');
    if (!host || document.getElementById('scPanel')) return;
    const panel = document.createElement('div');
    panel.id = 'scPanel';
    panel.style.cssText = 'margin-top:18px;padding:18px;border:1px solid rgba(168,85,247,.35);border-radius:14px';
    panel.innerHTML = `
      <h3 style="margin-bottom:8px">Semak Stats PES18 → PES21</h3>
      <p style="margin-bottom:12px;font-size:12px">Pilih fail PES18 asal dan fail PES21 hasil convert. Padanan ikut nama pemain.</p>
      <p><label>PES18 .ted <input type="file" id="scFile18" accept=".ted"></label></p>
      <p style="margin:8px 0"><label>PES21 .ted <input type="file" id="scFile21" accept=".ted"></label></p>
      <button type="button" class="btn-outline sm" id="scRunBtn">Semak Stats</button>
      <div id="scResult" style="margin-top:12px;max-height:360px;overflow:auto;font-size:12px"></div>`;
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
        const r = compare(new Uint8Array(await a.arrayBuffer()), new Uint8Array(await b.arrayBuffer()));
        if (!r.rows.length) return line('Tiada nama pemain yang sama. Jalankan Auto Edit / convert dulu.', '#fbbf24');
        line(`${r.rows.length} pemain disemak: ${r.compared - r.bad}/${r.compared} nilai sama.`, r.bad ? '#f87171' : '#4ade80');
        const worst = Object.entries(r.perStat).sort((x, y) => y[1] - x[1]);
        if (worst.length) line('Stats berbeza: ' + worst.map(([k, n]) => `${k} (${n})`).join(', '), '#f87171');
        if (r.missing.length) line('Tak jumpa di PES21: ' + r.missing.join(', '), '#fbbf24');
        for (const p of r.rows) line(`${p.diffs.length ? '✗' : '✓'} ${p.name}${p.diffs.length ? ': ' + p.diffs.join(', ') : ''}`);
      } catch (err) {
        line(err.message, '#f87171');
      }
    });
  }

  window.StatCheck = { compare };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
