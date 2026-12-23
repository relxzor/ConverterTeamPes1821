/* Auto Player Editor: PES18 (referensi) -> PES21 (target). Memakai helper dari script.js. */
(() => {
  const M18 = TED_CONST.PES18, M21 = TED_CONST.PES21;
  const $ = (id) => document.getElementById(id);
  const norm = (s) => s.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

  function readPlayers(t, is18) {
    const m = is18 ? M18 : M21, d = t.decrypted, out = [];
    for (let i = 0; i < m.SQUAD_MAX; i++) {
      const pid = readU32(d, m.SQUAD_PIDS + i * 4);
      if (!pid || pid === 0xffffffff) break;
      const off = m.PLAYERS_START + i * m.PLAYER_STRIDE;
      const r = d.subarray(off, off + m.PLAYER_STRIDE);
      const stats = {};
      for (const [k, bo, bi, w] of is18 ? PES18_STAT_MAP : PES21_STAT_MAP) stats[k] = readBits(r, bo, bi, w);
      out.push({
        off, stats, id: readU32(r, 0) || pid,
        name: readCString(r, is18 ? 0x34 : 0x36, is18 ? 46 : 61),
        shirt: readCString(r, is18 ? 0x62 : 0x73, is18 ? 18 : 61),
        nat: readU16(r, is18 ? 0x0a : 0x08),
        height: r[is18 ? 0x0c : 0x0a], weight: r[is18 ? 0x0d : 0x0b],
        age: stats.age, pos: stats.regPos,
      });
    }
    return out;
  }

  // Sidik jari: 23 stat yang disalin Team Conversion (boleh bergeser preset +3 / -2)
  const KEYS = ABILITY_KEYS.filter((k) => k !== 'tightPos' && k !== 'aggress');
  const sameStats = (a, b) => [0, 3, -2].some((x) =>
    KEYS.every((k) => clampStat(clampStat(a.stats[k]) + x) === b.stats[k]));

  function match(src, dst) {
    const used = new Set(), pair = new Map();
    const pass = (label, test) => {
      const found = dst.filter((d) => !pair.has(d))
        .map((d) => [d, src.filter((s) => !used.has(s) && test(s, d))]);
      for (const [d, c] of found) {
        // hanya jika unik dari kedua arah
        if (c.length !== 1 || found.filter(([, o]) => o.includes(c[0])).length !== 1) continue;
        pair.set(d, { s: c[0], by: label });
        used.add(c[0]);
      }
    };
    const body = (s, d) => s.height === d.height && s.weight === d.weight && s.nat === d.nat;
    pass('Sidik jari stat + fisik', (s, d) => sameStats(s, d) && body(s, d));
    pass('Sidik jari stat', sameStats);
    pass('Player ID + nama/fisik', (s, d) => s.id === d.id && (norm(s.name) === norm(d.name) || body(s, d)));
    pass('Nama + fisik', (s, d) => norm(s.name) !== '' && norm(s.name) === norm(d.name) &&
      (s.height === d.height || s.nat === d.nat));
    return pair;
  }

  function apply(dec, s, d) {
    const r = dec.subarray(d.off, d.off + M21.PLAYER_STRIDE);
    const changes = [];
    const put = (label, before, after, ok, write) => {
      if (!ok || before === after) return;
      write();
      changes.push([label, before, after]);
    };
    const role = (n) => TED_CONST.ROLES[n] || n;
    put('Nama', d.name, s.name, s.name, () => writeCString(r, 0x36, 61, s.name));
    const shirt = (s.shirt || s.name).toUpperCase().slice(0, 18);
    put('Nama punggung', d.shirt, shirt, shirt, () => {
      writeCString(r, 0x73, 61, shirt);
      writeCString(r, 0xb0, 64, shirt);
    });
    put('Posisi', role(d.pos), role(s.pos), s.pos <= 12, () => writeBits(r, 0x20, 13, 4, s.pos));
    put('Umur', d.age, s.age, s.age >= 15 && s.age <= 50, () => writeBits(r, 0x20, 7, 6, s.age));
    put('Tinggi', d.height, s.height, s.height >= 140 && s.height <= 215, () => { r[0x0a] = s.height; });
    put('Berat', d.weight, s.weight, s.weight >= 50 && s.weight <= 115, () => { r[0x0b] = s.weight; });
    put('Kebangsaan (ID)', d.nat, s.nat, s.nat, () => writeU16(r, 0x08, s.nat));
    return changes;
  }

  function run(bytes18, bytes21) {
    const a = unmaskTedBinary(bytes18), b = unmaskTedBinary(bytes21);
    if (a.version !== 'PES18' || b.version !== 'PES21') throw new Error('Urutan file salah: referensi harus PES18, target harus PES21.');
    if (!a.hashVerified || !b.hashVerified) throw new Error('SHA-256 file tidak cocok. Editing dibatalkan.');
    const src = readPlayers(a, true), dst = readPlayers(b, false);
    if (!src.length || !dst.length) throw new Error('Daftar pemain kosong.');
    const dec = new Uint8Array(b.decrypted); // salinan kerja
    const pairs = match(src, dst);
    const records = dst.map((d) => {
      const p = pairs.get(d);
      if (!p) return { id: d.id, old: d.name, ref: '-', by: '-', changes: [], status: 'NOT MATCHED' };
      const base = { id: d.id, old: d.name, ref: p.s.name, by: `${p.by} (PES18 ID ${p.s.id})` };
      try {
        const backup = dec.slice(d.off, d.off + M21.PLAYER_STRIDE);
        try {
          const changes = apply(dec, p.s, d);
          return { ...base, changes, status: changes.length ? 'EDITED' : 'UNCHANGED' };
        } catch (e) {
          dec.set(backup, d.off);
          throw e;
        }
      } catch (e) {
        return { ...base, changes: [], status: 'FAILED', error: e.message };
      }
    });
    const out = packTedBinary(b.headerRaw, b.rot, dec).bytes;
    const check = unmaskTedBinary(out);
    if (!check.hashVerified || !bytesEqual(check.decrypted, dec) || out.length !== bytes21.length) {
      throw new Error('Validasi file output gagal.');
    }
    return { records, bytes: out };
  }

  let result = null;
  function render() {
    const q = $('playerSearchInput').value.toLowerCase();
    const count = (s) => result.records.filter((r) => r.status === s).length;
    $('apeStats').textContent = `MATCHED ${result.records.length - count('NOT MATCHED')}, ` +
      ['EDITED', 'UNCHANGED', 'FAILED', 'NOT MATCHED'].map((s) => `${s} ${count(s)}`).join(', ');
    $('apeBody').innerHTML = result.records
      .filter((r) => `${r.old} ${r.ref} ${r.id}`.toLowerCase().includes(q))
      .map((r) => `<tr><td>${r.id}</td><td>${escapeHtml(r.old)}</td><td>${escapeHtml(r.ref)}</td>
        <td>${escapeHtml(r.by)}</td><td>${r.changes.map(([k, x, y]) =>
          `${k}: ${escapeHtml(x)} &gt; ${escapeHtml(y)}`).join('<br>') || escapeHtml(r.error || '-')}</td>
        <td>${r.status}</td></tr>`).join('');
  }

  $('apeRun').addEventListener('click', async () => {
    result = null;
    $('apeDownload').disabled = true;
    $('apeBody').innerHTML = '';
    $('apeStats').textContent = '';
    try {
      const [f18, f21] = [$('ape18').files[0], $('ape21').files[0]];
      if (!f18 || !f21) throw new Error('Pilih file PES18 dan PES21 dulu.');
      const read = async (f) => new Uint8Array(await f.arrayBuffer());
      result = { ...run(await read(f18), await read(f21)), name: f21.name.replace(/(\.ted)?$/i, '_edited.ted') };
      $('apeDownload').disabled = false;
      render();
      showToast('Auto Player Editor selesai');
    } catch (e) {
      $('apeStats').textContent = `Gagal: ${e.message}`;
      showToast(e.message, 'err');
    }
  });
  $('apeDownload').addEventListener('click', () => result && downloadBlob(result.bytes, result.name));
  $('playerSearchInput').addEventListener('input', () => result && render());
})();
