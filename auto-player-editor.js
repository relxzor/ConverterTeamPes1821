/*!
 * PES Player Studio v5.1.0 — Auto Player Editor Module (PES 18 -> PES 21)
 * Copyright (c) 2026 Relxzor & Figo Patch. All Rights Reserved.
 *
 * - PES 18 (.ted) = READ-ONLY reference, PES 21 (.ted) = target that gets edited.
 * - Player IDs, Team ID, tactics, kits and ability stats of the PES 21 file are NOT touched.
 * - Every PES 21 player gets a reference player (name is NOT required to match).
 * - Sets the per-player "edited" flags so PES 21 uses the data stored in the file.
 * - Bit layout verified against 4ccEditor (pes18.cpp / pes20.cpp ted readers).
 */

(() => {
  const M18 = TED_CONST.PES18;
  const M21 = TED_CONST.PES21;
  const $ = (id) => document.getElementById(id);

  /* ====================== 1. ENUMS & BIT LAYOUT ====================== */

  const PES18_PLAYSTYLES = [
    'None', 'Goal Poacher', 'Dummy Runner', 'Fox in the Box', 'Prolific Winger', 'Classic No. 10',
    'Hole Player', 'Box-to-Box', 'Anchor Man', 'The Destroyer', 'Extra Frontman', 'Offensive Full-back',
    'Defensive Full-back', 'Target Man', 'Creative Playmaker', 'Build Up', 'Offensive Goalkeeper',
    'Defensive Goalkeeper',
  ];
  const PES21_PLAYSTYLES = [
    'None', 'Goal Poacher', 'Dummy Runner', 'Fox in the Box', 'Target Man', 'Creative Playmaker',
    'Prolific Winger', 'Roaming Flank', 'Cross Specialist', 'Classic No. 10', 'Hole Player', 'Box-to-Box',
    'The Destroyer', 'Orchestrator', 'Anchor Man', 'Offensive Full-back', 'Full-back Finisher',
    'Defensive Full-back', 'Build Up', 'Extra Frontman', 'Offensive Goalkeeper', 'Defensive Goalkeeper',
  ];
  const PES18_TO_PES21_PLAYSTYLE = [0, 1, 2, 3, 6, 9, 10, 11, 14, 12, 19, 15, 17, 4, 5, 18, 20, 21];

  const COM_PLAYSTYLE_NAMES = [
    'Trickster', 'Mazing Run', 'Speeding Bullet', 'Incisive Run', 'Long Ball Expert', 'Early Cross', 'Long Ranger',
  ];

  /* Player skills. Index = urutan skill 4ccEditor (0-27 wujud di PES18, 28-40 baru di PES21). */
  const SKILL_NAMES = ['Scissors Feint', 'Flip Flap', 'Marseille Turn', 'Sombrero', 'Cut Behind & Turn', 'Scotch Move',
    'Heading', 'Long Range Drive', 'Knuckle Shot', 'Acrobatic Finishing', 'Heel Trick', 'First-time Shot', 'One-touch Pass',
    'Weighted Pass', 'Pinpoint Crossing', 'Outside Curler', 'Rabona', 'Low Lofted Pass', 'Low Punt Trajectory', 'Long Throw',
    'GK Long Throw', 'Malicia', 'Man Marking', 'Track Back', 'Acrobatic Clear', 'Captaincy', 'Super-sub', 'Fighting Spirit',
    'Double Touch', 'Crossover Turn', 'Step On Skill Control', 'Chip Shot Control', 'Dipping Shot', 'Rising Shot',
    'No Look Pass', 'GK High Punt', 'Penalty Specialist', 'GK Penalty Saver', 'Interception', 'Long Range Shooting',
    'Through Passing'];
  // Turutan bit skill di dalam rekod (pes18.cpp / pes20.cpp)
  const SKILL_ORDER_18 = Array.from({ length: 28 }, (_, i) => i);
  const SKILL_ORDER_21 = [0, 28, 1, 2, 3, 29, 4, 5, 30, 6, 7, 31, 39, 8, 32, 33, 9, 10, 11, 12, 40, 13, 14, 15, 16, 34,
    17, 18, 35, 19, 20, 36, 37, 21, 22, 23, 38, 24, 25, 26, 27];
  const readSkills = (rec, F) => F.skillOrder
    .filter((_, n) => readBits(rec, F.skillByte, F.skillBit + n, 1)).sort((a, b) => a - b);
  const formatSkills = (list) => list.map((i) => SKILL_NAMES[i]).join(', ') || 'None';
  /* [byte, bit, width] inside one player record. PP = playable rating 0..2 in ROLES order (GK..CF). */
  const F18 = {
    age: [0x20, 0, 6], pos: [0x20, 6, 4], playstyle: [0x21, 3, 5], foot: [0x2e, 6, 1], com: [0x2f, 0, 7],
    PP: [[0x2a, 0], [0x29, 2], [0x29, 4], [0x29, 6], [0x28, 2], [0x28, 4], [0x28, 6], [0x29, 0], [0x28, 0],
      [0x27, 5], [0x2c, 7], [0x27, 3], [0x27, 1]],
    skillByte: 0x2f, skillBit: 7, skillOrder: SKILL_ORDER_18,
    nat: 0x0a, height: 0x0c, weight: 0x0d, celeb: 0x0e, name: [0x34, 46], shirt: [0x62, 18], body: 0x80,
  };
  const F21 = {
    age: [0x20, 7, 6], pos: [0x21, 5, 4], playstyle: [0x22, 2, 5], foot: [0x2f, 5, 1], com: [0x2f, 7, 7],
    PP: [[0x29, 5], [0x29, 7], [0x2a, 1], [0x2a, 3], [0x2a, 5], [0x2a, 7], [0x2b, 1], [0x2b, 3], [0x2b, 5],
      [0x2e, 4], [0x2c, 0], [0x2c, 2], [0x2c, 4]],
    skillByte: 0x30, skillBit: 6, skillOrder: SKILL_ORDER_21,
    nat: 0x08, height: 0x0a, weight: 0x0b, celeb: 0x0c, name: [0x36, 61], shirt: [0x73, 61], body: 0xfc,
  };
  const PRINT_NAME_21 = [0xb0, 64];
  /* "Edited" flags: without these PES 21 keeps showing its own database data (e.g. old names). */
  const FLAGS = {
    player: [0x1f, 7], basic: [0x23, 7], regPos: [0x2b, 7], playPos: [0x2e, 6], style: [0x2f, 1],
    com: [0x2f, 2], phys: [0xf4, 2], skill: [0x2f, 1],
  };
  const APPEARANCE_FLAGS = { face: [0xf4, 0], hair: [0xf4, 1], strip: [0xf4, 3] };

  const roleName = (p) => TED_CONST.ROLES[p] || `POS(${p})`;
  const playstyle21Name = (id) => PES21_PLAYSTYLES[id] ?? `Unknown(${id})`;
  const formatCom = (mask) => COM_PLAYSTYLE_NAMES.filter((_, i) => (mask >> i) & 1).join(', ') || 'None';
  const formatPhysical = (p) => `${p.height} cm / ${p.weight} kg / Age ${p.age}`;
  const formatPlayable = (pp) =>
    pp.map((v, i) => (v ? `${TED_CONST.ROLES[i]} ${v >= 2 ? 'A' : 'B'}` : '')).filter(Boolean).join(', ') || '-';

  /* ====================== 2. PARSE ====================== */

  function readPlayer(rec, F) {
    const bits = (f) => readBits(rec, f[0], f[1], f[2]);
    return {
      id: readU32(rec, 0),
      name: readCString(rec, F.name[0], F.name[1]),
      shirt: readCString(rec, F.shirt[0], F.shirt[1]),
      nat: readU16(rec, F.nat),
      height: rec[F.height],
      weight: rec[F.weight],
      celeb1: rec[F.celeb],
      celeb2: rec[F.celeb + 1],
      age: bits(F.age),
      pos: bits(F.pos),
      playstyle: bits(F.playstyle),
      foot: bits(F.foot),
      com: bits(F.com),
      skills: readSkills(rec, F),
      playable: F.PP.map(([b, i]) => readBits(rec, b, i, 2)),
      body: rec.slice(F.body, F.body + 60),
    };
  }

  function extractPlayers(unmasked, is18) {
    const m = is18 ? M18 : M21;
    const F = is18 ? F18 : F21;
    const dec = unmasked.decrypted;
    const starters = new Set(Array.from(dec.subarray(m.LINEUP_ORDER, m.LINEUP_ORDER + 11)));
    const players = [];
    for (let slot = 0; slot < m.SQUAD_MAX; slot++) {
      const squadPid = readU32(dec, m.SQUAD_PIDS + slot * 4);
      if (!squadPid || squadPid === 0xffffffff) break;
      const off = m.PLAYERS_START + slot * m.PLAYER_STRIDE;
      if (off + m.PLAYER_STRIDE > dec.length) break;
      const p = readPlayer(dec.subarray(off, off + m.PLAYER_STRIDE), F);
      players.push({ ...p, id: p.id || squadPid, slot, off, starter: starters.has(slot) });
    }
    return players;
  }

  /* ====================== 3. MATCHING ENGINE ====================== */

  function normName(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  function levenshtein(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }

  /* 0..1 — handles spelling differences, "L. Messi" vs "Lionel Messi", "Messi" vs "Lionel Messi". */
  function nameSimilarity(a, b) {
    const x = normName(a);
    const y = normName(b);
    if (!x || !y) return 0;
    const full = 1 - levenshtein(x, y) / Math.max(x.length, y.length);
    const tx = x.split(' ');
    const ty = y.split(' ');
    const [short, long] = tx.length <= ty.length ? [tx, ty] : [ty, tx];
    const last = short[short.length - 1];
    let token = 0;
    if (last.length >= 4 && last === long[long.length - 1]) {
      const initialsOk = short.slice(0, -1).every((t) => long.some((u) => u.startsWith(t)));
      if (initialsOk) token = 0.9;
    }
    return Math.max(full, token);
  }

  const POS_GROUPS = [[1], [2, 3], [4, 5], [6, 7, 9, 10], [5, 8], [8, 11, 12], [9, 10, 11], [1, 4]];

  function positionCost(s, d) {
    if (s.pos === d.pos) return 0;
    if (s.pos === 0 || d.pos === 0) return 1000; // goalkeeper <-> outfield only as last resort
    if (POS_GROUPS.some((g) => g.includes(s.pos) && g.includes(d.pos))) return 10;
    if (s.playable[d.pos]) return 20;
    return 60;
  }

  /* Hungarian algorithm: minimum total cost, rows <= cols. Returns the column for every row. */
  function hungarian(cost) {
    const n = cost.length;
    const m = cost[0].length;
    const u = new Array(n + 1).fill(0);
    const v = new Array(m + 1).fill(0);
    const p = new Array(m + 1).fill(0);
    const way = new Array(m + 1).fill(0);
    for (let i = 1; i <= n; i++) {
      p[0] = i;
      let j0 = 0;
      const minv = new Array(m + 1).fill(Infinity);
      const used = new Array(m + 1).fill(false);
      do {
        used[j0] = true;
        const i0 = p[j0];
        let delta = Infinity;
        let j1 = 0;
        for (let j = 1; j <= m; j++) {
          if (used[j]) continue;
          const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (let j = 0; j <= m; j++) {
          if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
        }
        j0 = j1;
      } while (p[j0] !== 0);
      do {
        const j1 = way[j0];
        p[j0] = p[j1];
        j0 = j1;
      } while (j0);
    }
    const result = new Array(n).fill(-1);
    for (let j = 1; j <= m; j++) if (p[j]) result[p[j] - 1] = j - 1;
    return result;
  }

  /**
   * Order: Exact Name -> Fuzzy Name -> Position / Compatible Position / Roster Fallback.
   * Each PES 18 player is used at most once.
   */
  function matchPlayers(src18, dst21) {
    const pairs = new Map();
    const used = new Set();
    const link = (d, s, method, detail = '') => {
      pairs.set(d, { src: s, method, detail });
      used.add(s);
    };

    for (const d of dst21) {
      const key = normName(d.name);
      const s = key && src18.find((x) => !used.has(x) && normName(x.name) === key);
      if (s) link(d, s, 'Exact Name Match');
    }

    const fuzzy = [];
    for (const d of dst21) {
      if (pairs.has(d)) continue;
      for (const s of src18) {
        if (used.has(s)) continue;
        const score = nameSimilarity(s.name, d.name);
        if (score >= 0.82) fuzzy.push({ d, s, score });
      }
    }
    fuzzy.sort((a, b) => b.score - a.score);
    for (const { d, s, score } of fuzzy) {
      if (!pairs.has(d) && !used.has(s)) link(d, s, 'Fuzzy Name Match', `${Math.round(score * 100)}%`);
    }

    const restD = dst21.filter((d) => !pairs.has(d));
    const restS = src18.filter((s) => !used.has(s));
    if (restD.length && restS.length) {
      const cost = (d, s) =>
        positionCost(s, d) +
        (d.starter !== s.starter ? 3 : 0) + // keep starters in starting XI
        (s.starter ? 0 : 1) +
        Math.abs(d.slot - s.slot) * 0.01; // roster order as tie-breaker
      const swap = restD.length > restS.length;
      const rows = swap ? restS : restD;
      const cols = swap ? restD : restS;
      const matrix = rows.map((r) => cols.map((c) => (swap ? cost(c, r) : cost(r, c))));
      hungarian(matrix).forEach((c, r) => {
        const d = swap ? cols[c] : rows[r];
        const s = swap ? rows[r] : cols[c];
        const pc = positionCost(s, d);
        link(d, s, pc === 0 ? 'Position Match' : pc <= 20 ? 'Compatible Position' : 'Roster Assignment Fallback');
      });
    }
    return pairs;
  }

  /* ====================== 4. APPLY EDITS ====================== */

  function attributesOf(p, playstyle21) {
    return {
      name: p.name,
      shirtName: p.shirt,
      position: roleName(p.pos),
      playablePositions: formatPlayable(p.playable),
      height: p.height,
      weight: p.weight,
      age: p.age,
      nationalityId: p.nat,
      strongFoot: p.foot ? 'Left' : 'Right',
      playstyle: playstyle21Name(playstyle21),
      comPlaystyles: formatCom(p.com),
      skills: formatSkills(p.skills),
    };
  }

  /* Values that will be written, falling back to the current PES 21 value when the reference is invalid. */
  function buildTarget(s, d) {
    const within = (v, lo, hi, fallback) => (v >= lo && v <= hi ? v : fallback);
    const pos = s.pos <= 12 ? s.pos : d.pos;
    const playable = s.playable.map((v) => Math.min(v, 2));
    playable[pos] = 2;
    return {
      name: s.name || d.name,
      shirt: (s.shirt || s.name || d.shirt).slice(0, 20),
      pos,
      playable,
      height: within(s.height, 100, 230, d.height),
      weight: within(s.weight, 30, 150, d.weight),
      age: within(s.age, 15, 50, d.age),
      nat: s.nat > 0 ? s.nat : d.nat,
      celeb1: s.celeb1,
      celeb2: s.celeb2,
      foot: s.foot,
      playstyle: PES18_TO_PES21_PLAYSTYLE[s.playstyle] ?? 0,
      com: s.com & 0x7f,
      skills: s.skills,
    };
  }

  function writePlayer(rec, t, s, syncAppearance) {
    const set = (f, v) => writeBits(rec, f[0], f[1], f[2], v);
    writeCString(rec, F21.name[0], F21.name[1], t.name, true);
    writeCString(rec, F21.shirt[0], F21.shirt[1], t.shirt, true);
    writeCString(rec, PRINT_NAME_21[0], PRINT_NAME_21[1], t.shirt, true);
    writeU16(rec, F21.nat, t.nat);
    rec[F21.height] = t.height;
    rec[F21.weight] = t.weight;
    rec[F21.celeb] = t.celeb1;
    rec[F21.celeb + 1] = t.celeb2;
    set(F21.age, t.age);
    set(F21.pos, t.pos);
    set(F21.playstyle, t.playstyle);
    set(F21.foot, t.foot);
    set(F21.com, t.com);
    // Skill ikut PES18 sepenuhnya (skill baru PES21 dikosongkan)
    F21.skillOrder.forEach((skill, n) => writeBits(rec, F21.skillByte, F21.skillBit + n, 1, t.skills.includes(skill) ? 1 : 0));
    F21.PP.forEach(([b, i], n) => writeBits(rec, b, i, 2, t.playable[n]));

    // Body build: 7 bytes of physique sliders; full 60 bytes adds face/hair/accessories.
    const len = syncAppearance ? 60 : 7;
    if (s.body.length === 60 && s.body.subarray(0, len).some((x) => x !== 0)) {
      rec.set(s.body.subarray(0, len), F21.body);
      if (syncAppearance) Object.values(APPEARANCE_FLAGS).forEach(([b, i]) => writeBits(rec, b, i, 1, 1));
    }
    Object.values(FLAGS).forEach(([b, i]) => writeBits(rec, b, i, 1, 1));
  }

  function verifyPlayer(rec, t) {
    const got = readPlayer(rec, F21);
    const wrong = ['name', 'shirt', 'pos', 'height', 'weight', 'age', 'nat', 'foot', 'playstyle', 'com']
      .filter((k) => got[k] !== t[k]);
    if (got.playable.join() !== t.playable.join()) wrong.push('playable');
    if (got.skills.join() !== t.skills.join()) wrong.push('skills');
    if (Object.values(FLAGS).some(([b, i]) => !readBits(rec, b, i, 1))) wrong.push('edit flags');
    return wrong;
  }

  /* ====================== 5. PIPELINE ====================== */

  function makeRecord(d, match, t, origBefore = null) {
    const baseBefore = origBefore || d;
    const final = t ? { ...d, ...t } : d;
    const before = attributesOf(baseBefore, baseBefore.playstyle);
    const after = attributesOf(final, final.playstyle);
    return {
      pes21PlayerId: d.id,
      pes18PlayerId: match ? match.src.id : null,
      pes21OriginalName: baseBefore.name,
      pes18ReferenceName: match ? match.src.name : '-',
      updatedName: final.name,
      matched: !!match,
      matchMethod: match ? match.method : '-',
      matchingIdentifier: match
        ? `${match.method}${match.detail ? ` (${match.detail})` : ''}`
        : 'Tidak ada pemain referensi tersisa',
      originalPosition: before.position,
      updatedPosition: after.position,
      originalPhysical: formatPhysical(baseBefore),
      updatedPhysical: formatPhysical(final),
      originalPlaystyle: before.playstyle,
      updatedPlaystyle: after.playstyle,
      originalComPlaystyle: before.comPlaystyles,
      updatedComPlaystyle: after.comPlaystyles,
      originalAttributes: before,
      updatedAttributes: after,
      warnings: [],
      status: 'NOT EDITED',
      error: null,
    };
  }

  function runAutoPlayerEditor(bytes18, bytes21, opts = {}) {
    const t0 = performance.now();
    const syncAppearance = opts.syncAppearance !== false;
    const src = unmaskTedBinary(bytes18);
    const dst = unmaskTedBinary(bytes21);
    if (src.version !== 'PES18') throw new Error(`File referensi harus PES 2018, terdeteksi: ${src.version}.`);
    if (dst.version !== 'PES21') throw new Error(`File target harus PES 2021, terdeteksi: ${dst.version}.`);
    if (!src.hashVerified) throw new Error('Validasi SHA-256 file referensi PES 18 gagal. File mungkin rusak.');
    if (!dst.hashVerified) throw new Error('Validasi SHA-256 file target PES 21 gagal. File mungkin rusak.');

    const srcPlayers = extractPlayers(src, true);
    const dstPlayers = extractPlayers(dst, false);
    if (!srcPlayers.length) throw new Error('Daftar pemain pada file referensi PES 18 kosong.');
    if (!dstPlayers.length) throw new Error('Daftar pemain pada file target PES 21 kosong.');

    // Original PES 21 donor reference so Before -> After audit reflects genuine Donor -> Converted diffs
    const donorBeforeById = new Map();
    const donorBeforeBySlot = new Map();
    if (opts.originalDonorBytes) {
      try {
        const donorUnmasked = unmaskTedBinary(opts.originalDonorBytes);
        if (donorUnmasked.version === 'PES21') {
          for (const dp of extractPlayers(donorUnmasked, false)) {
            donorBeforeById.set(dp.id, dp);
            donorBeforeBySlot.set(dp.slot, dp);
          }
        }
      } catch (_) {}
    }

    const workDec = new Uint8Array(dst.decrypted); // input files are never mutated
    const pairs = matchPlayers(srcPlayers, dstPlayers);
    const targets = new Map();

    const records = dstPlayers.map((d) => {
      const origBefore = donorBeforeById.get(d.id) || donorBeforeBySlot.get(d.slot) || d;
      const match = pairs.get(d);
      if (!match) {
        const r = makeRecord(d, null, null, origBefore);
        r.warnings.push('Roster PES 18 lebih sedikit dari PES 21; pemain ini dibiarkan.');
        return r;
      }
      const rec = workDec.subarray(d.off, d.off + M21.PLAYER_STRIDE);
      const backup = rec.slice();
      try {
        const t = buildTarget(match.src, d);
        writePlayer(rec, t, match.src, syncAppearance);
        const wrong = verifyPlayer(rec, t);
        if (wrong.length) throw new Error(`Gagal ditulis: ${wrong.join(', ')}`);
        targets.set(d, t);
        const r = makeRecord(d, match, t, origBefore);
        r.status = 'EDITED';
        if ((origBefore.pos === 0) !== (t.pos === 0)) r.warnings.push('Posisi berubah antara GK dan pemain lapangan; cek formasi.');
        if (r.warnings.length) r.status = 'WARNING';
        return r;
      } catch (err) {
        rec.set(backup);
        const r = makeRecord(d, match, null, origBefore);
        r.status = 'ERROR';
        r.error = err.message;
        return r;
      }
    });

    const packed = packTedBinary(new Uint8Array(dst.headerRaw), dst.rot, workDec);
    const outBytes = packed.bytes;

    // Read back the exported file and check it again
    if (outBytes.length !== bytes21.length) throw new Error('Ukuran output tidak sama dengan file PES 21 asli.');
    const check = unmaskTedBinary(outBytes);
    if (!check.hashVerified || !bytesEqual(check.decrypted, workDec)) {
      throw new Error('Validasi SHA-256 / read-back file output gagal.');
    }
    for (const [d, t] of targets) {
      const rec = check.decrypted.subarray(d.off, d.off + M21.PLAYER_STRIDE);
      if (verifyPlayer(rec, t).length || readU32(rec, 0) !== readU32(dst.decrypted, d.off)) {
        throw new Error(`Verifikasi read-back gagal pada pemain ${t.name}.`);
      }
    }

    const count = (s) => records.filter((r) => r.status === s).length;
    const methods = {};
    records.filter((r) => r.matched).forEach((r) => { methods[r.matchMethod] = (methods[r.matchMethod] || 0) + 1; });
    const summary = {
      total: records.length,
      matched: records.filter((r) => r.matched).length,
      edited: count('EDITED') + count('WARNING'), // actually written to the file
      warnings: count('WARNING'),
      notEdited: count('NOT EDITED'),
      errors: count('ERROR'),
      unusedReferences: srcPlayers.filter((s) => ![...pairs.values()].some((p) => p.src === s)).map((s) => s.name),
      methods,
    };

    return {
      version: '5.1.0',
      srcTeamName: readCString(src.decrypted, M18.TEAM_NAME, 70) || 'PES18 Source',
      dstTeamName: readCString(dst.decrypted, M21.TEAM_NAME, 70) || 'PES21 Target',
      dstTeamId: readU32(workDec, M21.TEAM_ID_0),
      sha256Hex: bytesToHex(packed.sha256),
      elapsedMs: performance.now() - t0,
      summary,
      records,
      bytes: outBytes,
    };
  }

  /* ====================== 6. PLAYER EDITOR PAGE ====================== */

  let activeResult = null;

  function statusBadgeStyle(status) {
    const color = { EDITED: '#4ade80', 'NOT EDITED': '#93c5fd', WARNING: '#fbbf24', ERROR: '#f87171' }[status];
    return `color:${color};font-weight:700`;
  }

  function renderComparisonCell(rec) {
    if (rec.status === 'ERROR') return `<span style="color:#f87171">Error: ${escapeHtml(rec.error)}</span>`;
    const a = rec.originalAttributes;
    const b = rec.updatedAttributes;
    const line = (label, before, after) => {
      const changed = String(before) !== String(after);
      const value = changed ? `<strong style="color:#4ade80">${escapeHtml(after)}</strong>` : escapeHtml(after);
      return `<div style="color:${changed ? '#f5f3ff' : '#8b86a8'}"><span class="mono">${label}:</span> ${escapeHtml(before)} &gt; ${value}</div>`;
    };
    return [
      line('Name', a.name, b.name),
      line('Shirt Name', a.shirtName, b.shirtName),
      line('Position', a.position, b.position),
      line('Playable', a.playablePositions, b.playablePositions),
      line('Physical', rec.originalPhysical, rec.updatedPhysical),
      line('Strong Foot', a.strongFoot, b.strongFoot),
      line('Nationality ID', a.nationalityId, b.nationalityId),
      line('Playstyle', a.playstyle, b.playstyle),
      line('COM Playstyle', a.comPlaystyles, b.comPlaystyles),
      line('Player Skills', a.skills, b.skills),
      ...rec.warnings.map((w) => `<div style="color:#fbbf24">${escapeHtml(w)}</div>`),
    ].join('');
  }

  function renderApeTable() {
    const body = $('apeBody');
    const statsEl = $('apeStats');
    if (!activeResult || !body || !statsEl) return;

    const s = activeResult.summary;
    const methods = Object.entries(s.methods).map(([k, v]) => `${k}: ${v}`).join(', ');
    statsEl.textContent =
      `${activeResult.dstTeamName} <- ${activeResult.srcTeamName} | Total: ${s.total} | EDITED: ${s.edited} | ` +
      `NOT EDITED: ${s.notEdited} | WARNING: ${s.warnings} | ERROR: ${s.errors} | ${methods}` +
      (s.unusedReferences.length ? ` | PES18 tidak dipakai: ${s.unusedReferences.join(', ')}` : '') +
      ` | SHA-256: ${activeResult.sha256Hex.slice(0, 12)}...`;

    const query = ($('playerSearchInput')?.value || '').trim().toLowerCase();
    const filterStatus = $('apeStatusFilter')?.value || 'ALL';

    const filtered = activeResult.records.filter((r) => {
      if (filterStatus !== 'ALL' && r.status !== filterStatus) return false;
      if (!query) return true;
      const hay = `${r.pes21PlayerId} ${r.pes18PlayerId || ''} ${r.pes21OriginalName} ${r.pes18ReferenceName} ${r.updatedName} ${r.updatedPosition} ${r.updatedPlaystyle} ${r.updatedComPlaystyle} ${r.matchMethod} ${r.status}`.toLowerCase();
      return hay.includes(query);
    });

    if (!filtered.length) {
      body.innerHTML = '<tr><td colspan="6" class="empty-cell">Tidak ada record pemain yang sesuai filter.</td></tr>';
      return;
    }

    body.innerHTML = filtered
      .map(
        (r) => `
        <tr>
          <td class="mono">${r.pes21PlayerId}</td>
          <td><strong>${escapeHtml(r.pes21OriginalName)}</strong></td>
          <td><strong>${escapeHtml(r.pes18ReferenceName)}</strong><div style="font-size:11px;color:#8b86a8">Final: ${escapeHtml(r.updatedName)}</div></td>
          <td class="mono" style="font-size:11px;color:#c4b5fd">${escapeHtml(r.matchingIdentifier)}</td>
          <td style="font-size:11.5px;line-height:1.5">${renderComparisonCell(r)}</td>
          <td class="mono" style="${statusBadgeStyle(r.status)}">${r.status}</td>
        </tr>
      `
      )
      .join('');
  }

  function wireEvents() {
    const runBtn = $('apeRun');
    const dlBtn = $('apeDownload');
    const reportBtn = $('apeExportReport');
    const filterEl = $('apeStatusFilter');

    // Bind standalone v4 run button only if present; ALWAYS wire v5 download, JSON report, filter & search!
    runBtn?.addEventListener('click', async () => {
      activeResult = null;
      if (dlBtn) dlBtn.disabled = true;
      if (reportBtn) reportBtn.disabled = true;
      if ($('apeBody')) $('apeBody').innerHTML = '';
      if ($('apeStats')) $('apeStats').textContent = 'Memproses Auto Player Editor...';

      try {
        const f18 = $('ape18')?.files?.[0];
        const f21 = $('ape21')?.files?.[0];
        if (!f18 || !f21) {
          throw new Error('Pilih file referensi PES 18 (.ted) dan file target PES 21 (.ted) terlebih dahulu.');
        }

        const [bytes18, bytes21] = await Promise.all([
          f18.arrayBuffer().then((b) => new Uint8Array(b)),
          f21.arrayBuffer().then((b) => new Uint8Array(b)),
        ]);

        const syncAppearance = $('apeSyncAppearance') ? $('apeSyncAppearance').checked : true;
        const res = runAutoPlayerEditor(bytes18, bytes21, { syncAppearance });
        const outName = f21.name.replace(/\.ted$/i, '') + '_auto_edited.ted';

        activeResult = { ...res, outputFilename: outName };
        if (dlBtn) dlBtn.disabled = false;
        if (reportBtn) reportBtn.disabled = false;

        renderApeTable();

        const s = res.summary;
        addLog(
          `AUTO PLAYER EDITOR v4.1: "${f21.name}" <= "${f18.name}" | EDITED:${s.edited}/${s.total}, NOT EDITED:${s.notEdited}, WARNING:${s.warnings}, ERROR:${s.errors}`,
          s.errors > 0 ? 'warn' : 'ok'
        );
        showToast(`Auto Player Editor selesai: ${s.edited}/${s.total} pemain diedit.`, 'ok');
        if (typeof showCopyrightOverlay3s === 'function') showCopyrightOverlay3s();
      } catch (err) {
        activeResult = null;
        if (dlBtn) dlBtn.disabled = true;
        if (reportBtn) reportBtn.disabled = true;
        if ($('apeStats')) $('apeStats').textContent = `Error: ${err.message}`;
        if ($('apeBody')) {
          $('apeBody').innerHTML = `<tr><td colspan="6" class="empty-cell" style="color:#f87171">${escapeHtml(err.message)}</td></tr>`;
        }
        addLog(`Auto Player Editor gagal: ${err.message}`, 'err');
        showToast(err.message, 'err');
      }
    });

    dlBtn?.addEventListener('click', () => {
      if (!activeResult) return;
      const sessTed = window.ConversionSession?.outputs?.ted;
      const bytes = sessTed?.bytes || activeResult.bytes;
      const fname = sessTed?.filename || activeResult.outputFilename;
      downloadBlob(bytes, fname);
      addLog(`Downloaded PES21 .TED: "${fname}" (${bytes.length} B)`, 'ok');
    });

    reportBtn?.addEventListener('click', () => {
      if (!activeResult) return;
      const report = {
        tool: 'PES Player Studio v5.1.0 — Auto Player Editor',
        copyright: '© 2026 Relxzor & Figo Patch',
        sourceTeamPES18: activeResult.srcTeamName,
        targetTeamPES21: activeResult.dstTeamName,
        targetTeamId: activeResult.dstTeamId,
        outputFilename: activeResult.outputFilename,
        outputSha256: activeResult.sha256Hex,
        summary: activeResult.summary,
        records: activeResult.records,
      };
      downloadBlob(
        JSON.stringify(report, null, 2),
        activeResult.outputFilename.replace(/\.ted$/i, '_audit_report.json'),
        'application/json'
      );
    });

    // A new file invalidates the previous output
    ['ape18', 'ape21', 'apeSyncAppearance'].forEach((id) =>
      $(id)?.addEventListener('change', () => {
        if (!activeResult) return;
        activeResult = null;
        if (dlBtn) dlBtn.disabled = true;
        if (reportBtn) reportBtn.disabled = true;
        if ($('apeStats')) $('apeStats').textContent = 'File/opsi berubah. Jalankan Auto Edit lagi.';
        if ($('apeBody')) $('apeBody').innerHTML = '';
      })
    );

    filterEl?.addEventListener('change', () => activeResult && renderApeTable());
    $('playerSearchInput')?.addEventListener('input', () => activeResult && renderApeTable());
  }

  function clearSession() {
    activeResult = null;
    if ($('apeDownload')) $('apeDownload').disabled = true;
    if ($('apeExportReport')) $('apeExportReport').disabled = true;
    if ($('apeStats')) $('apeStats').textContent = 'Otomatis menampilkan hasil Auto Edit dari Dashboard Conversion Session (tidak perlu upload ulang).';
    if ($('apeBody')) $('apeBody').innerHTML = '<tr><td colspan="6" class="empty-cell">Jalankan START COMPLETE CONVERSION di Dashboard untuk melihat seluruh data pemain yang telah diedit.</td></tr>';
  }

  function loadFromSession(sessionRes) {
    activeResult = sessionRes || null;
    if (activeResult) {
      if ($('apeDownload')) $('apeDownload').disabled = false;
      if ($('apeExportReport')) $('apeExportReport').disabled = false;
      renderApeTable();
    } else {
      clearSession();
    }
  }

  // Expose clean API for debugging or external calls
  window.AutoPlayerEditor = {
    version: '5.1.0',
    run: runAutoPlayerEditor,
    getLastResult: () => activeResult,
    loadFromSession,
    clearSession,
    PES18_PLAYSTYLES,
    PES21_PLAYSTYLES,
    PES18_TO_PES21_PLAYSTYLE,
    COM_PLAYSTYLE_NAMES,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireEvents);
  } else {
    wireEvents();
  }
})();
