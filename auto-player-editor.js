/*!
 * PES Converter Pro v4.0.0 — Auto Player Editor Module (PES 18 -> PES 21)
 * Copyright (c) 2026 Relxzor & Figo Patch. All Rights Reserved.
 *
 * Independent Player Reference Editor:
 * - Reads PES 18 (.ted) as READ-ONLY Reference and PES 21 (.ted) as Target.
 * - Matches players strictly 1:1 (never relies on squad slot order).
 * - Updates Name, Shirt Name, Position (+ Playable Proficiency), Physical Attributes,
 *   Playstyle (PES18 -> PES21 Enum Mapping), COM Playstyle (7-bit flags), & Compatible Info.
 * - Preserves PES 21 binary structure, Team ID, Player IDs, Tactics, Stats, & SHA-256 signature.
 */

(() => {
  const M18 = TED_CONST.PES18;
  const M21 = TED_CONST.PES21;
  const $ = (id) => document.getElementById(id);

  /* =========================================================================
     1. VERIFIED ENUM TABLES & BITFIELD TRANSLATORS (PES 18 <-> PES 21)
     ========================================================================= */

  const PES18_PLAYSTYLES = {
    0: 'None',
    1: 'Goal Poacher',
    2: 'Dummy Runner',
    3: 'Fox in the Box',
    4: 'Prolific Winger',
    5: 'Classic No. 10',
    6: 'Hole Player',
    7: 'Box-to-Box',
    8: 'Anchor Man',
    9: 'The Destroyer',
    10: 'Extra Frontman',
    11: 'Target Man',
    12: 'Offensive Full-back',
    13: 'Defensive Full-back',
    14: 'Creative Playmaker',
    15: 'Build Up',
    16: 'Offensive Goalkeeper',
    17: 'Defensive Goalkeeper',
  };

  const PES21_PLAYSTYLES = {
    0: 'None',
    1: 'Goal Poacher',
    2: 'Dummy Runner',
    3: 'Fox in the Box',
    4: 'Target Man',
    5: 'Creative Playmaker',
    6: 'Prolific Winger',
    7: 'Roaming Flank',
    8: 'Cross Specialist',
    9: 'Classic No. 10',
    10: 'Hole Player',
    11: 'Box-to-Box',
    12: 'The Destroyer',
    13: 'Orchestrator',
    14: 'Anchor Man',
    15: 'Offensive Full-back',
    16: 'Full-back Finisher',
    17: 'Defensive Full-back',
    18: 'Build Up',
    19: 'Extra Frontman',
    20: 'Offensive Goalkeeper',
    21: 'Defensive Goalkeeper',
  };

  /* Exact PES 2018 -> PES 2021 Playing Style Enum Mapping */
  const PES18_TO_PES21_PLAYSTYLE = {
    0: 0,   // None -> None
    1: 1,   // Goal Poacher -> Goal Poacher
    2: 2,   // Dummy Runner -> Dummy Runner
    3: 3,   // Fox in the Box -> Fox in the Box
    4: 6,   // Prolific Winger -> Prolific Winger
    5: 9,   // Classic No. 10 -> Classic No. 10
    6: 10,  // Hole Player -> Hole Player
    7: 11,  // Box-to-Box -> Box-to-Box
    8: 14,  // Anchor Man -> Anchor Man
    9: 12,  // The Destroyer -> The Destroyer
    10: 19, // Extra Frontman -> Extra Frontman
    11: 4,  // Target Man -> Target Man
    12: 15, // Offensive Full-back -> Offensive Full-back
    13: 17, // Defensive Full-back -> Defensive Full-back
    14: 5,  // Creative Playmaker -> Creative Playmaker
    15: 18, // Build Up -> Build Up
    16: 20, // Offensive Goalkeeper -> Offensive Goalkeeper
    17: 21, // Defensive Goalkeeper -> Defensive Goalkeeper
  };

  /* Identical 7 COM Playing Style Bitflags in PES 18 (0x2E+0) & PES 21 (0x2F+7) */
  const COM_PLAYSTYLE_NAMES = [
    'Trickster',
    'Mazing Run',
    'Speeding Bullet',
    'Incisive Run',
    'Long Ball Expert',
    'Early Cross',
    'Long Ranger',
  ];

  const CORE_23_KEYS = ABILITY_KEYS.filter((k) => k !== 'tightPos' && k !== 'aggress');

  function normName(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[^\p{L}\p{N}]/gu, '')
      .toLowerCase();
  }

  function roleName(posId) {
    return TED_CONST.ROLES[posId] || `POS(${posId})`;
  }

  function playstyle18Name(id) {
    return PES18_PLAYSTYLES[id] ?? `Unknown(${id})`;
  }

  function playstyle21Name(id) {
    return PES21_PLAYSTYLES[id] ?? `Unknown(${id})`;
  }

  function mapPlaystyle18To21(ps18) {
    if (Object.prototype.hasOwnProperty.call(PES18_TO_PES21_PLAYSTYLE, ps18)) {
      return PES18_TO_PES21_PLAYSTYLE[ps18];
    }
    return 0;
  }

  function decodeComPlaystyles(mask7) {
    const active = [];
    for (let bit = 0; bit < COM_PLAYSTYLE_NAMES.length; bit++) {
      if ((mask7 >> bit) & 1) active.push(COM_PLAYSTYLE_NAMES[bit]);
    }
    return active;
  }

  function formatComPlaystyles(mask7) {
    const list = decodeComPlaystyles(mask7);
    return list.length ? list.join(', ') : 'None';
  }

  function formatPhysical(p) {
    return `${p.height} cm / ${p.weight} kg / Age ${p.age}`;
  }

  function isAppearanceValid(arr60) {
    return arr60 && arr60.length === 60 && arr60.some((b) => b !== 0);
  }

  /**
   * Grants A-rating (2) for the player's updated registered position in PES 21 playable positions
   * without touching bit 358 (gkReach).
   */
  function syncPes21PlayablePosition(rec21, posId) {
    if (posId >= 0 && posId <= 8) {
      writeBits(rec21, 0x29, 5 + posId * 2, 2, 2);
    } else if (posId === 9) {
      // LWF -> index 9
      writeBits(rec21, 0x29, 5 + 9 * 2, 2, 2);
    } else if (posId === 11) {
      // SS -> index 10
      writeBits(rec21, 0x29, 5 + 10 * 2, 2, 2);
    } else if (posId === 10) {
      // RWF -> index 11
      writeBits(rec21, 0x29, 5 + 11 * 2, 2, 2);
    } else if (posId === 12) {
      // CF -> bit 357 (0x2C+5)
      writeBits(rec21, 0x2c, 5, 1, 1);
    }
  }

  /* =========================================================================
     2. STEP 1: READ PLAYERS FROM PES 18 (REFERENCE) & PES 21 (TARGET)
     ========================================================================= */

  function extractPlayers(unmasked, is18) {
    const m = is18 ? M18 : M21;
    const dec = unmasked.decrypted;
    const players = [];

    for (let slot = 0; slot < m.SQUAD_MAX; slot++) {
      const squadPid = readU32(dec, m.SQUAD_PIDS + slot * 4);
      if (!squadPid || squadPid === 0xffffffff) break;

      const off = m.PLAYERS_START + slot * m.PLAYER_STRIDE;
      if (off + m.PLAYER_STRIDE > dec.length) break;

      const r = dec.subarray(off, off + m.PLAYER_STRIDE);
      const stats = {};
      for (const [k, bo, bi, w] of is18 ? PES18_STAT_MAP : PES21_STAT_MAP) {
        stats[k] = readBits(r, bo, bi, w);
      }

      const id = readU32(r, 0x00) || squadPid;
      const copyId = readU32(r, 0x04);
      const nat = readU16(r, is18 ? 0x0a : 0x08);
      const height = r[is18 ? 0x0c : 0x0a];
      const weight = r[is18 ? 0x0d : 0x0b];
      const celeb1 = r[is18 ? 0x0e : 0x0c];
      const celeb2 = r[is18 ? 0x0f : 0x0d];
      const age = stats.age;
      const pos = stats.regPos;
      const playstyle = is18 ? readBits(r, 0x21, 3, 5) : readBits(r, 0x22, 2, 5);
      const comPlaystyle = is18 ? readBits(r, 0x2e, 0, 7) : readBits(r, 0x2f, 7, 7);
      const name = readCString(r, is18 ? 0x34 : 0x36, is18 ? 46 : 61);
      const shirt = readCString(r, is18 ? 0x62 : 0x73, is18 ? 18 : 61);
      const jersey = is18 ? dec[m.SQUAD_NUMBERS + slot] : readU16(dec, m.SQUAD_NUMBERS + slot * 2);
      const appearance60 = r.slice(is18 ? 0x80 : 0xfc, is18 ? 0xbc : 0x138);

      players.push({
        slot,
        off,
        id,
        copyId,
        squadPid,
        name,
        shirt,
        jersey,
        nat,
        height,
        weight,
        age,
        pos,
        celeb1,
        celeb2,
        playstyle,
        comPlaystyle,
        appearance60,
        stats,
      });
    }

    return players;
  }

  /* =========================================================================
     3. STEP 2: STRICT 1-TO-1 PLAYER MATCHING ENGINE (NO SQUAD-ORDER GUESSING)
     ========================================================================= */

  function statsMatchWithPreset(p18, p21) {
    // Supports Realistic (0), +3 Modern Boost (+3), and -2 Classic Balance (-2)
    return [0, 3, -2].some((delta) =>
      CORE_23_KEYS.every((k) => clampStat(clampStat(p18.stats[k]) + delta) === clampStat(p21.stats[k]))
    );
  }

  function statsDistance(p18, p21) {
    let best = Infinity;
    for (const delta of [0, 3, -2]) {
      let diff = 0;
      for (const k of CORE_23_KEYS) {
        diff += Math.abs(clampStat(clampStat(p18.stats[k]) + delta) - clampStat(p21.stats[k]));
      }
      if (diff < best) best = diff;
    }
    return best;
  }

  function physicalFullMatch(p18, p21) {
    return p18.height === p21.height && p18.weight === p21.weight && p18.nat === p21.nat && p18.age === p21.age;
  }

  function physicalCoreMatch(p18, p21) {
    return p18.height === p21.height && p18.weight === p21.weight && p18.nat === p21.nat;
  }

  function appearanceMatch(p18, p21) {
    return isAppearanceValid(p18.appearance60) && bytesEqual(p18.appearance60, p21.appearance60);
  }

  /**
   * Matches each PES 21 player to at most ONE PES 18 player using strict mutual uniqueness.
   * Never uses squad index/order. Ambiguous candidates remain NOT MATCHED.
   */
  function matchPlayers(src18, dst21) {
    const usedSrc = new Set();
    const pairs = new Map();

    const runTier = (label, predicate) => {
      const unmatchedDst = dst21.filter((d) => !pairs.has(d));
      if (!unmatchedDst.length) return;

      const candidateMap = unmatchedDst.map((d) => ({
        dst: d,
        cands: src18.filter((s) => !usedSrc.has(s) && predicate(s, d)),
      }));

      // Count how many PES 21 targets claim each PES 18 source in this tier
      const srcClaimCount = new Map();
      for (const { cands } of candidateMap) {
        for (const s of cands) {
          srcClaimCount.set(s, (srcClaimCount.get(s) || 0) + 1);
        }
      }

      // Accept ONLY strictly unique 1-to-1 matches (no ambiguity in either direction)
      for (const { dst, cands } of candidateMap) {
        if (cands.length !== 1) continue;
        const chosen = cands[0];
        if (srcClaimCount.get(chosen) !== 1) continue;
        pairs.set(dst, {
          src: chosen,
          method: label,
          identifier: `${label} [PES18 ID: ${chosen.id} -> PES21 ID: ${dst.id}]`,
        });
        usedSrc.add(chosen);
      }
    };

    // Tier 1: Exact Player ID + (23-Stat Fingerprint OR Physical OR Name)
    runTier('Player ID + Stats/Bio', (s, d) =>
      s.id === d.id && (statsMatchWithPreset(s, d) || physicalCoreMatch(s, d) || (normName(s.name) && normName(s.name) === normName(d.name)))
    );

    // Tier 2: 23-Stat Fingerprint + Full Physical (Height, Weight, Nat, Age) + Position
    runTier('Stats + Full Physical + Pos', (s, d) =>
      statsMatchWithPreset(s, d) && physicalFullMatch(s, d) && s.pos === d.pos
    );

    // Tier 3: 23-Stat Fingerprint + Core Physical (Height, Weight, Nat)
    runTier('Stats + Core Physical', (s, d) =>
      statsMatchWithPreset(s, d) && physicalCoreMatch(s, d)
    );

    // Tier 4: 60B Appearance/Body Binary Fingerprint + Position/Physical
    runTier('Appearance 60B + Pos', (s, d) =>
      appearanceMatch(s, d) && (s.pos === d.pos || s.height === d.height)
    );

    // Tier 5: 23-Stat Fingerprint + Position (distinguishes identical-stat players across positions)
    runTier('Stats + Position', (s, d) =>
      statsMatchWithPreset(s, d) && s.pos === d.pos
    );

    // Tier 6: Unique 23-Stat Fingerprint (handles replaceMode where PES21 uses donor Player ID)
    runTier('23-Stat Fingerprint', (s, d) => statsMatchWithPreset(s, d));

    // Tier 7: Unique Appearance 60B Fingerprint
    runTier('Appearance 60B Exact', (s, d) => appearanceMatch(s, d));

    // Tier 8: Exact Original Player ID / Copy ID (unique 1:1)
    runTier('Original Player ID', (s, d) =>
      s.id === d.id || (d.copyId > 0 && d.copyId !== 0xffffffff && s.id === d.copyId)
    );

    // Tier 9: Normalized Name + Supporting Attribute (Physical, Position, or Close Stats)
    runTier('Name + Physical/Pos', (s, d) => {
      const n1 = normName(s.name);
      const n2 = normName(d.name);
      if (!n1 || n1 !== n2) return false;
      return s.height === d.height || s.nat === d.nat || s.pos === d.pos || statsDistance(s, d) <= 46;
    });

    // Tier 10: Unique Full Physical + Position + Very Close Stats (minor manual edits)
    runTier('Full Physical + Pos + Near Stats', (s, d) =>
      physicalFullMatch(s, d) && s.pos === d.pos && statsDistance(s, d) <= 23
    );

    return pairs;
  }

  /* =========================================================================
     4. STEP 3 & 4: COMPARISON & SAFE AUTO-EDITING ON WORKING COPY
     ========================================================================= */

  function applyPlayerEdits(workDec, src18, dst21, opts) {
    const r = workDec.subarray(dst21.off, dst21.off + M21.PLAYER_STRIDE);

    const targetName = src18.name || dst21.name;
    const targetShirt = (src18.shirt || src18.name || dst21.shirt).toUpperCase().slice(0, 18);
    const targetPos = src18.pos <= 12 ? src18.pos : dst21.pos;
    const targetHeight = src18.height >= 140 && src18.height <= 215 ? src18.height : dst21.height;
    const targetWeight = src18.weight >= 50 && src18.weight <= 115 ? src18.weight : dst21.weight;
    const targetAge = src18.age >= 15 && src18.age <= 50 ? src18.age : dst21.age;
    const targetNat = src18.nat > 0 ? src18.nat : dst21.nat;
    const targetPlaystyle21 = mapPlaystyle18To21(src18.playstyle);
    const targetComMask = src18.comPlaystyle & 0x7f;
    const targetCeleb1 = src18.celeb1;
    const targetCeleb2 = src18.celeb2;

    const changedFields = [];
    const otherChanges = [];

    // 1. Player Name
    if (targetName && targetName !== dst21.name) {
      writeCString(r, 0x36, 61, targetName, true);
      changedFields.push('Player Name');
    }

    // 1b. Shirt Name & Display Name 2
    if (targetShirt && targetShirt !== dst21.shirt) {
      writeCString(r, 0x73, 61, targetShirt, true);
      writeCString(r, 0xb0, 64, targetShirt, true);
      otherChanges.push({ label: 'Shirt Name', before: dst21.shirt || '-', after: targetShirt });
    }

    // 2. Player Position (+ sync PES21 playable position A-rating)
    if (targetPos !== dst21.pos) {
      writeBits(r, 0x20, 13, 4, targetPos);
      syncPes21PlayablePosition(r, targetPos);
      changedFields.push('Position');
    }

    // 3. Player Physical Attributes (Height, Weight, Age)
    let physicalChanged = false;
    if (targetHeight !== dst21.height) {
      r[0x0a] = targetHeight;
      physicalChanged = true;
    }
    if (targetWeight !== dst21.weight) {
      r[0x0b] = targetWeight;
      physicalChanged = true;
    }
    if (targetAge !== dst21.age) {
      writeBits(r, 0x20, 7, 6, targetAge);
      physicalChanged = true;
    }
    if (physicalChanged) {
      changedFields.push('Physical');
    }

    // 3b. Optional Fox Engine 60-byte Physical Build / Appearance sync
    if (opts.syncAppearance && isAppearanceValid(src18.appearance60) && !bytesEqual(src18.appearance60, dst21.appearance60)) {
      r.set(src18.appearance60, 0xfc);
      otherChanges.push({ label: 'Body/Face Build (60B)', before: 'PES 21 Build', after: 'PES 18 Build' });
    }

    // 4. Player Playstyle (PES 18 Enum -> PES 21 Enum)
    if (targetPlaystyle21 !== dst21.playstyle) {
      writeBits(r, 0x22, 2, 5, targetPlaystyle21);
      changedFields.push('Playstyle');
    }

    // 5. Player COM Playstyle (7-bit flags: PES 18 0x2E+0 -> PES 21 0x2F+7)
    if (targetComMask !== dst21.comPlaystyle) {
      writeBits(r, 0x2f, 7, 7, targetComMask);
      changedFields.push('COM Playstyle');
    }

    // 6. Compatible Other Player Info (Nationality, Goal Celebrations)
    if (targetNat !== dst21.nat) {
      writeU16(r, 0x08, targetNat);
      otherChanges.push({ label: 'Nationality ID', before: String(dst21.nat), after: String(targetNat) });
    }
    if (targetCeleb1 !== dst21.celeb1 || targetCeleb2 !== dst21.celeb2) {
      r[0x0c] = targetCeleb1;
      r[0x0d] = targetCeleb2;
      otherChanges.push({
        label: 'Celebrations',
        before: `${dst21.celeb1}/${dst21.celeb2}`,
        after: `${targetCeleb1}/${targetCeleb2}`,
      });
    }

    const expectedAfter = {
      name: targetName,
      shirt: targetShirt,
      pos: targetPos,
      height: targetHeight,
      weight: targetWeight,
      age: targetAge,
      nat: targetNat,
      playstyle: targetPlaystyle21,
      comPlaystyle: targetComMask,
    };

    const totalChanges = changedFields.length + otherChanges.length;

    return {
      changed: totalChanges > 0,
      changedFields,
      otherChanges,
      expectedAfter,
      record: {
        pes21PlayerId: dst21.id,
        pes18PlayerId: src18.id,
        pes21OriginalName: dst21.name,
        pes18ReferenceName: src18.name,
        updatedName: targetName,
        originalPosition: roleName(dst21.pos),
        updatedPosition: roleName(targetPos),
        positionChanged: targetPos !== dst21.pos,
        originalPhysical: formatPhysical(dst21),
        updatedPhysical: `${targetHeight} cm / ${targetWeight} kg / Age ${targetAge}`,
        physicalChanged,
        originalPlaystyle: playstyle21Name(dst21.playstyle),
        updatedPlaystyle: playstyle21Name(targetPlaystyle21),
        pes18SourcePlaystyle: playstyle18Name(src18.playstyle),
        playstyleChanged: targetPlaystyle21 !== dst21.playstyle,
        originalComPlaystyle: formatComPlaystyles(dst21.comPlaystyle),
        updatedComPlaystyle: formatComPlaystyles(targetComMask),
        comPlaystyleChanged: targetComMask !== dst21.comPlaystyle,
        otherChangedAttributes: otherChanges,
        nameChanged: targetName !== dst21.name,
        slotOffset: dst21.off,
        expectedAfter,
      },
    };
  }

  /* =========================================================================
     5. FULL 7-STEP PIPELINE WITH FILE PROTECTION & POST-WRITE VALIDATION
     ========================================================================= */

  function runAutoPlayerEditor(bytes18, bytes21, opts = {}) {
    const t0 = performance.now();

    // STEP 1: READ & VALIDATE SOURCE (PES18) + TARGET (PES21)
    const srcUnmasked = unmaskTedBinary(bytes18);
    const dstUnmasked = unmaskTedBinary(bytes21);

    if (srcUnmasked.version !== 'PES18') {
      throw new Error(`File referensi harus PES 2018 (0x00010017), terdeteksi: ${srcUnmasked.version}.`);
    }
    if (dstUnmasked.version !== 'PES21') {
      throw new Error(`File target harus PES 2021 (0x00010018), terdeteksi: ${dstUnmasked.version}.`);
    }
    if (!srcUnmasked.hashVerified) {
      throw new Error('Validasi SHA-256 file referensi PES 18 gagal. File mungkin rusak.');
    }
    if (!dstUnmasked.hashVerified) {
      throw new Error('Validasi SHA-256 file target PES 21 gagal. File mungkin rusak.');
    }

    const srcTeamName = readCString(srcUnmasked.decrypted, M18.TEAM_NAME, 70) || 'PES18 Source';
    const dstTeamName = readCString(dstUnmasked.decrypted, M21.TEAM_NAME, 70) || 'PES21 Target';
    const dstTeamIdBefore = readU32(dstUnmasked.decrypted, M21.TEAM_ID_0);

    const srcPlayers = extractPlayers(srcUnmasked, true);
    const dstPlayers = extractPlayers(dstUnmasked, false);

    if (!srcPlayers.length) throw new Error('Daftar pemain pada file referensi PES 18 kosong.');
    if (!dstPlayers.length) throw new Error('Daftar pemain pada file target PES 21 kosong.');

    // Working copy ONLY — original bytes18 & bytes21 are NEVER mutated!
    const workDec = new Uint8Array(dstUnmasked.decrypted);

    // STEP 2: STRICT 1-TO-1 PLAYER MATCHING
    const pairs = matchPlayers(srcPlayers, dstPlayers);

    // STEP 3 & 4: COMPARISON & AUTO-EDITING WITH PER-PLAYER ROLLBACK
    const records = dstPlayers.map((d) => {
      const match = pairs.get(d);
      if (!match) {
        return {
          pes21PlayerId: d.id,
          pes18PlayerId: null,
          pes21OriginalName: d.name,
          pes18ReferenceName: '-',
          updatedName: d.name,
          matchingIdentifier: 'No confident 1:1 match found',
          matchMethod: '-',
          originalPosition: roleName(d.pos),
          updatedPosition: roleName(d.pos),
          positionChanged: false,
          originalPhysical: formatPhysical(d),
          updatedPhysical: formatPhysical(d),
          physicalChanged: false,
          originalPlaystyle: playstyle21Name(d.playstyle),
          updatedPlaystyle: playstyle21Name(d.playstyle),
          playstyleChanged: false,
          originalComPlaystyle: formatComPlaystyles(d.comPlaystyle),
          updatedComPlaystyle: formatComPlaystyles(d.comPlaystyle),
          comPlaystyleChanged: false,
          otherChangedAttributes: [],
          nameChanged: false,
          matched: false,
          status: 'NOT MATCHED',
          error: null,
        };
      }

      const playerBackup = workDec.slice(d.off, d.off + M21.PLAYER_STRIDE);
      try {
        const applied = applyPlayerEdits(workDec, match.src, d, opts);
        return {
          ...applied.record,
          matchingIdentifier: match.identifier,
          matchMethod: match.method,
          matched: true,
          status: applied.changed ? 'EDITED' : 'UNCHANGED',
          error: null,
        };
      } catch (err) {
        // Rollback only this player record on error
        workDec.set(playerBackup, d.off);
        return {
          pes21PlayerId: d.id,
          pes18PlayerId: match.src.id,
          pes21OriginalName: d.name,
          pes18ReferenceName: match.src.name,
          updatedName: d.name,
          matchingIdentifier: match.identifier,
          matchMethod: match.method,
          originalPosition: roleName(d.pos),
          updatedPosition: roleName(d.pos),
          positionChanged: false,
          originalPhysical: formatPhysical(d),
          updatedPhysical: formatPhysical(d),
          physicalChanged: false,
          originalPlaystyle: playstyle21Name(d.playstyle),
          updatedPlaystyle: playstyle21Name(d.playstyle),
          playstyleChanged: false,
          originalComPlaystyle: formatComPlaystyles(d.comPlaystyle),
          updatedComPlaystyle: formatComPlaystyles(d.comPlaystyle),
          comPlaystyleChanged: false,
          otherChangedAttributes: [],
          nameChanged: false,
          matched: true,
          status: 'FAILED',
          error: err.message,
        };
      }
    });

    // STEP 5: SAVE CHANGES & RE-SIGN SHA-256 HEADER WITHOUT ALTERING TEAM ID / PLAYER IDS
    const dstTeamIdAfter = readU32(workDec, M21.TEAM_ID_0);
    if (dstTeamIdAfter !== dstTeamIdBefore) {
      throw new Error('Proteksi gagal: Team ID PES 21 terdeteksi berubah secara tidak sah.');
    }

    const packed = packTedBinary(new Uint8Array(dstUnmasked.headerRaw), dstUnmasked.rot, workDec);
    const outBytes = packed.bytes;

    // STEP 7: POST-WRITE BINARY & READ-BACK VALIDATION
    if (outBytes.length !== bytes21.length) {
      throw new Error(`Validasi gagal: ukuran output (${outBytes.length} B) tidak sama dengan PES 21 asli (${bytes21.length} B).`);
    }

    const verified = unmaskTedBinary(outBytes);
    if (!verified.hashVerified || !bytesEqual(verified.decrypted, workDec)) {
      throw new Error('Validasi SHA-256 / byte-level file output PES 21 gagal.');
    }

    // Verify edited player attributes actually persisted inside the re-parsed output binary
    const verifyPlayers = extractPlayers(verified, false);
    const verifyById = new Map(verifyPlayers.map((p) => [p.id, p]));
    for (const rec of records) {
      if (rec.status !== 'EDITED') continue;
      const vp = verifyById.get(rec.pes21PlayerId);
      const exp = rec.expectedAfter;
      if (
        !vp ||
        vp.name !== exp.name ||
        vp.pos !== exp.pos ||
        vp.height !== exp.height ||
        vp.weight !== exp.weight ||
        vp.age !== exp.age ||
        vp.playstyle !== exp.playstyle ||
        vp.comPlaystyle !== exp.comPlaystyle
      ) {
        throw new Error(`Verifikasi read-back gagal pada pemain ID ${rec.pes21PlayerId} (${rec.pes21OriginalName}).`);
      }
    }

    const summary = {
      total: records.length,
      matched: records.filter((r) => r.matched).length,
      edited: records.filter((r) => r.status === 'EDITED').length,
      unchanged: records.filter((r) => r.status === 'UNCHANGED').length,
      failed: records.filter((r) => r.status === 'FAILED').length,
      notMatched: records.filter((r) => r.status === 'NOT MATCHED').length,
    };

    return {
      version: '4.0.0',
      srcTeamName,
      dstTeamName,
      dstTeamId: dstTeamIdAfter,
      sha256Hex: bytesToHex(packed.sha256),
      elapsedMs: performance.now() - t0,
      summary,
      records,
      bytes: outBytes,
    };
  }

  /* =========================================================================
     6. STEP 6: INTEGRATE WITH EXISTING PLAYER EDITOR PAGE (#view-players)
     ========================================================================= */

  let activeResult = null;

  function statusBadgeStyle(status) {
    if (status === 'EDITED') return 'color:#4ade80;font-weight:700';
    if (status === 'UNCHANGED') return 'color:#93c5fd;font-weight:700';
    if (status === 'NOT MATCHED') return 'color:#fbbf24;font-weight:700';
    return 'color:#f87171;font-weight:700';
  }

  function renderComparisonCell(rec) {
    if (rec.status === 'NOT MATCHED') {
      return `<span style="color:#fbbf24">Tidak ditemukan pasangan yang meyakinkan di PES 18 (dilewati demi keamanan).</span>`;
    }
    if (rec.status === 'FAILED') {
      return `<span style="color:#f87171">Error: ${escapeHtml(rec.error || 'Unknown editing error')}</span>`;
    }

    const lines = [];
    const line = (label, before, after, changed) => {
      const style = changed ? 'color:#f5f3ff' : 'color:#6f6a8f';
      const arrow = changed ? '<strong style="color:#c084fc"> &gt; </strong>' : ' &gt; ';
      const afterHtml = changed ? `<strong style="color:#4ade80">${escapeHtml(after)}</strong>` : escapeHtml(after);
      lines.push(`<div style="${style}"><span class="mono">${label}:</span> ${escapeHtml(before)}${arrow}${afterHtml}</div>`);
    };

    line('Player Name', rec.pes21OriginalName, rec.updatedName, rec.nameChanged);
    line('Position', rec.originalPosition, rec.updatedPosition, rec.positionChanged);
    line('Physical', rec.originalPhysical, rec.updatedPhysical, rec.physicalChanged);
    line('Playstyle', rec.originalPlaystyle, rec.updatedPlaystyle, rec.playstyleChanged);
    line('COM Playstyle', rec.originalComPlaystyle, rec.updatedComPlaystyle, rec.comPlaystyleChanged);

    for (const extra of rec.otherChangedAttributes || []) {
      line(extra.label, extra.before, extra.after, true);
    }

    return lines.join('');
  }

  function renderApeTable() {
    const body = $('apeBody');
    const statsEl = $('apeStats');
    if (!activeResult || !body || !statsEl) return;

    const s = activeResult.summary;
    statsEl.textContent =
      `${activeResult.dstTeamName} <- ${activeResult.srcTeamName} | ` +
      `MATCHED: ${s.matched}/${s.total} | EDITED: ${s.edited} | UNCHANGED: ${s.unchanged} | FAILED: ${s.failed} | NOT MATCHED: ${s.notMatched} | ` +
      `SHA-256: ${activeResult.sha256Hex.slice(0, 12)}... (${activeResult.elapsedMs.toFixed(1)} ms)`;

    const query = ($('playerSearchInput')?.value || '').trim().toLowerCase();
    const filterStatus = $('apeStatusFilter')?.value || 'ALL';

    const filtered = activeResult.records.filter((r) => {
      if (filterStatus === 'MATCHED' && !r.matched) return false;
      if (filterStatus !== 'ALL' && filterStatus !== 'MATCHED' && r.status !== filterStatus) return false;
      if (!query) return true;
      const hay = `${r.pes21PlayerId} ${r.pes18PlayerId || ''} ${r.pes21OriginalName} ${r.pes18ReferenceName} ${r.updatedPlaystyle} ${r.updatedComPlaystyle} ${r.status}`.toLowerCase();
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
          <td><strong>${escapeHtml(r.pes18ReferenceName)}</strong></td>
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

    if (!runBtn) return;

    runBtn.addEventListener('click', async () => {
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
          `AUTO PLAYER EDITOR v4.0: "${f21.name}" <= "${f18.name}" | MATCHED:${s.matched}/${s.total}, EDITED:${s.edited}, UNCHANGED:${s.unchanged}, NOT MATCHED:${s.notMatched}, FAILED:${s.failed} | SHA-256:${res.sha256Hex.slice(0, 12)}...`,
          s.failed > 0 ? 'warn' : 'ok'
        );
        showToast(`Auto Player Editor selesai: ${s.edited} pemain diedit, ${s.notMatched} tidak cocok.`, 'ok');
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
      downloadBlob(activeResult.bytes, activeResult.outputFilename);
      addLog(`Downloaded Auto Player Editor output: "${activeResult.outputFilename}" (${activeResult.bytes.length} B)`, 'ok');
    });

    reportBtn?.addEventListener('click', () => {
      if (!activeResult) return;
      const report = {
        tool: 'PES Converter Pro v4.0.0 — Auto Player Editor',
        copyright: '© 2026 Relxzor & Figo Patch',
        sourceTeamPES18: activeResult.srcTeamName,
        targetTeamPES21: activeResult.dstTeamName,
        targetTeamId: activeResult.dstTeamId,
        outputFilename: activeResult.outputFilename,
        outputSha256: activeResult.sha256Hex,
        summary: activeResult.summary,
        records: activeResult.records.map(({ expectedAfter, slotOffset, ...clean }) => clean),
      };
      downloadBlob(
        JSON.stringify(report, null, 2),
        activeResult.outputFilename.replace(/\.ted$/i, '_audit_report.json'),
        'application/json'
      );
    });

    filterEl?.addEventListener('change', () => activeResult && renderApeTable());
    $('playerSearchInput')?.addEventListener('input', () => activeResult && renderApeTable());
  }

  // Expose clean API for debugging or external calls
  window.AutoPlayerEditor = {
    version: '4.0.0',
    run: runAutoPlayerEditor,
    getLastResult: () => activeResult,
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
