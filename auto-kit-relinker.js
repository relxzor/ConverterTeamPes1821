/*!
 * PES Player Studio v5.1.0 — Auto Kit Relinker Module (PES 2021)
 * Copyright (c) 2026 Relxzor & Figo Patch. All Rights Reserved.
 *
 * Authentic PES 2021 Kit Collection Scanner, Multi-Factor Matcher,
 * Visual Kit Previewer & Non-Destructive Import Image / WEPES Relinker.
 * Zero External Dependencies | 100% Local Offline
 */

(() => {
  const M21 = TED_CONST.PES21;
  const $ = (id) => document.getElementById(id);

  /* =========================================================================
     1. MODULE STATE & PROGRESS STEPS
     ========================================================================= */

  const akrState = {
    zipFile: null,        // { filename, size, rawBytes }
    kitFolders: [],       // Array<KitFolderEntry>
    kitByKey: new Map(),  // folderKey -> KitFolderEntry
    refMappings: [],      // Parsed from map_teams.txt / mapping.json / csv inside ZIP
    zipScanMeta: null,    // { totalFiles, folderCount, totalHome, totalAway, totalGk, refFiles[], warnings[] }
    teams: [],            // Array<Pes21TeamEntry>
    mappings: [],         // Array<KitMappingRow>
    mappingReady: false,
    output: null,         // { zipBytes, zipFilename, reportJson, summaryTxt, stats }
    previewUrls: [],      // Tracked ObjectURLs for cleanup
    isBusy: false,
  };

  const AKR_STEPS = [
    { key: 'readTed', label: 'Reading PES21 Team (.TED)' },
    { key: 'extractZip', label: 'Extracting Kit Collection (.ZIP)' },
    { key: 'scanKits', label: 'Scanning Kit Folders & PNGs' },
    { key: 'parseRef', label: 'Parsing Codename / Map Files' },
    { key: 'matchKits', label: 'Matching Kits to Teams' },
    { key: 'relink', label: 'Relinking & Validating Kits' },
    { key: 'packZip', label: 'Generating Output ZIP' },
  ];

  const stepStates = Object.fromEntries(AKR_STEPS.map((s) => [s.key, 'Waiting']));
  const yieldUI = () => new Promise((r) => setTimeout(r, 0));

  function setStep(key, status) {
    stepStates[key] = status;
    renderSteps();
  }

  function setProgress(pct, detail) {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    if ($('akrProgressFill')) $('akrProgressFill').style.width = `${p}%`;
    if ($('akrProgressPct')) $('akrProgressPct').textContent = `${p}%`;
    if ($('akrProgressDetail') && detail !== undefined) $('akrProgressDetail').textContent = detail;
  }

  function renderSteps() {
    const el = $('akrStepsList');
    if (!el) return;
    el.innerHTML = AKR_STEPS.map((s) => {
      const st = stepStates[s.key] || 'Waiting';
      const cls = st === 'Completed' ? 'ok' : st === 'Processing' ? 'run' : st === 'Error' ? 'err' : 'wait';
      return `<div class="afr-step-item ${cls}"><span>${s.label}</span><strong class="mono">${st}</strong></div>`;
    }).join('');
  }

  function revokePreviewUrls() {
    for (const u of akrState.previewUrls) {
      try { URL.revokeObjectURL(u); } catch (_) {}
    }
    akrState.previewUrls = [];
  }

  function createBlobUrl(bytes, mime = 'image/png') {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    akrState.previewUrls.push(url);
    return url;
  }

  function invalidateOutput(msg = '') {
    akrState.output = null;
    if (msg) setProgress(0, msg);
    updateButtons();
  }

  function updateButtons() {
    const hasZip = !!akrState.zipFile;
    const hasScanned = akrState.kitFolders.length > 0;
    const hasTeams = akrState.teams.length > 0;
    const hasRelinkable = akrState.mappings.some((m) => m.status === 'READY' || m.status === 'PARTIAL');
    const hasBlocker = akrState.mappings.some((m) => m.status === 'DUPLICATE FOLDER');

    if ($('akrScanZipBtn')) $('akrScanZipBtn').disabled = akrState.isBusy || !hasZip;
    if ($('akrAutoMatchBtn')) $('akrAutoMatchBtn').disabled = akrState.isBusy || !(hasScanned && hasTeams);
    if ($('akrStartRelinkBtn')) {
      $('akrStartRelinkBtn').disabled = akrState.isBusy || !akrState.mappingReady || !hasRelinkable || hasBlocker;
    }
    if ($('akrDownloadZipBtn')) $('akrDownloadZipBtn').disabled = akrState.isBusy || !akrState.output;
    if ($('akrExportJsonBtn')) $('akrExportJsonBtn').disabled = akrState.isBusy || !akrState.output;

    const badge = $('navKitBadge');
    if (badge) {
      const matched = akrState.mappings.filter((m) => m.folderKey).length;
      badge.textContent = akrState.teams.length ? `${matched}/${akrState.teams.length}` : String(akrState.kitFolders.length);
    }
  }

  /* =========================================================================
     2. ZIP EXTRACTION (REUSES AutoFaceRelinker OR BUILT-IN FALLBACK)
     ========================================================================= */

  async function extractZipBytes(rawBytes, onProgress) {
    if (window.AutoFaceRelinker && typeof window.AutoFaceRelinker.extractZipArchive === 'function') {
      return window.AutoFaceRelinker.extractZipArchive(rawBytes, onProgress);
    }

    const dv = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
    let eocdOff = -1;
    const minOff = Math.max(0, rawBytes.length - 65557);
    for (let i = rawBytes.length - 22; i >= minOff; i--) {
      if (rawBytes[i] === 0x50 && rawBytes[i + 1] === 0x4b && rawBytes[i + 2] === 0x05 && rawBytes[i + 3] === 0x06) {
        eocdOff = i;
        break;
      }
    }
    if (eocdOff < 0) throw new Error('File bukan arsip .ZIP yang valid.');

    const total = dv.getUint16(eocdOff + 10, true);
    const cdOff = dv.getUint32(eocdOff + 16, true);
    const files = [];
    let pos = cdOff;

    for (let idx = 0; idx < total; idx++) {
      if (pos + 46 > rawBytes.length || dv.getUint32(pos, true) !== 0x02014b50) {
        throw new Error(`Central Directory ZIP rusak di entry #${idx + 1}.`);
      }
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localHdrOff = dv.getUint32(pos + 42, true);

      const path = utf8Decoder.decode(rawBytes.subarray(pos + 46, pos + 46 + nameLen)).replace(/\\/g, '/').replace(/^\/+/, '');
      pos += 46 + nameLen + extraLen + commentLen;
      if (!path || path.endsWith('/') || path.startsWith('__MACOSX/')) continue;

      const lNameLen = dv.getUint16(localHdrOff + 26, true);
      const lExtraLen = dv.getUint16(localHdrOff + 28, true);
      const dataStart = localHdrOff + 30 + lNameLen + lExtraLen;
      const slice = rawBytes.subarray(dataStart, dataStart + compSize);

      let data;
      if (method === 0) {
        data = new Uint8Array(slice);
      } else if (method === 8) {
        const ds = new DecompressionStream('deflate-raw');
        const w = ds.writable.getWriter();
        w.write(slice);
        w.close();
        const reader = ds.readable.getReader();
        const chunks = [];
        let len = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          len += value.length;
        }
        data = new Uint8Array(len);
        let p = 0;
        for (const c of chunks) { data.set(c, p); p += c.length; }
      } else {
        throw new Error(`Metode kompresi ZIP (${method}) pada "${path}" tidak didukung.`);
      }

      files.push({ path, data, size: data.length });
      if (onProgress && (idx % 12 === 0 || idx === total - 1)) {
        onProgress(idx + 1, total, path);
        await yieldUI();
      }
    }
    return files;
  }

  /* =========================================================================
     3. PNG HEADER VALIDATOR & PES 2021 STRIP CLASSIFIER
     ========================================================================= */

  function inspectPngBinary(bytes) {
    if (!bytes || bytes.length < 24) {
      return { valid: false, width: 0, height: 0, stripType: 'INVALID', reason: 'File terlalu kecil (<24 B)' };
    }
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    for (let i = 0; i < 8; i++) {
      if (bytes[i] !== sig[i]) {
        return { valid: false, width: 0, height: 0, stripType: 'INVALID', reason: 'Bukan signature PNG valid' };
      }
    }
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = dv.getUint32(16, false);
    const height = dv.getUint32(20, false);
    const bitDepth = bytes[24];
    const colorType = bytes[25];

    let stripType = 'Custom PNG';
    let pes21Compatible = true;
    let note = `${width}x${height}`;

    if (width === 2048 && height === 2048) {
      stripType = 'Strip (L) 2048x2048';
    } else if (width === 1024 && height === 1024) {
      stripType = 'Strip (S) 1024x1024';
    } else if (width === 512 && height === 512) {
      stripType = 'Emblem / S 512x512';
    } else if (width !== height || width < 256) {
      stripType = `Non-Standard (${width}x${height})`;
      pes21Compatible = false;
      note = 'Disarankan 2048x2048 (Strip L) atau 1024x1024 (Strip S)';
    }

    return { valid: true, width, height, bitDepth, colorType, stripType, pes21Compatible, note };
  }

  /* =========================================================================
     4. DYNAMIC KIT ZIP SCANNER & REFERENCE MAPPING PARSER
     ========================================================================= */

  function normalizeText(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[_\-\.\/\\]+/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function stripClubNoise(str) {
    const noise = new Set(['fc', 'cf', 'sc', 'ac', 'as', 'us', 'ss', 'cd', 'ud', 'rc', 'rcd', 'afc', 'club', 'team', 'kits', 'kit', 'pes21', 'pes18', 'pes', 'oel', 'rex']);
    const tokens = normalizeText(str).split(' ').filter((t) => t && !noise.has(t));
    return tokens.join(' ') || normalizeText(str);
  }

  function sanitizeCodename(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_\-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
  }

  function classifyKitSlot(filename, relSubfolder = '') {
    const fn = filename.toLowerCase();
    const sub = relSubfolder.toLowerCase();
    if (!fn.endsWith('.png')) return null;

    if (fn === 'home.png') return { slot: 'home', priority: 100 };
    if (fn === 'away.png') return { slot: 'away', priority: 100 };
    if (fn === 'gk.png' || fn === 'gk1.png') return { slot: 'gk', priority: 100 };
    if (fn === 'third.png' || fn === '3rd.png') return { slot: 'third', priority: 100 };
    if (fn === 'emblem.png' || fn === 'logo.png' || fn === 'crest.png') return { slot: 'emblem', priority: 100 };

    if (/(^|[_\-\s])(home|p1)([_\-\s]?1)?\.png$/.test(fn) || sub === 'p1') return { slot: 'home', priority: 85 };
    if (/(^|[_\-\s])(away|p2)([_\-\s]?1)?\.png$/.test(fn) || sub === 'p2') return { slot: 'away', priority: 85 };
    if (/(^|[_\-\s])(gk|g1|goalkeeper|keeper)([_\-\s]?1)?\.png$/.test(fn) || sub === 'g1') return { slot: 'gk', priority: 85 };
    if (/(^|[_\-\s])(third|3rd|p3)([_\-\s]?1)?\.png$/.test(fn) || sub === 'p3') return { slot: 'third', priority: 80 };
    if (/(^|[_\-\s])(emblem|logo|crest|badge)\.png$/.test(fn)) return { slot: 'emblem', priority: 80 };

    if (fn.includes('home')) return { slot: 'home', priority: 60 };
    if (fn.includes('away')) return { slot: 'away', priority: 60 };
    if (fn.includes('gk') || fn.includes('keeper')) return { slot: 'gk', priority: 60 };
    if (fn.includes('third') || fn.includes('3rd')) return { slot: 'third', priority: 55 };

    return null;
  }

  function extractTeamIdFromString(str) {
    const clean = String(str || '').trim();
    if (/^\d{1,6}$/.test(clean)) return Number(clean);
    const m1 = /(?:^|[_\-\s])id[_\-]?(\d{1,6})(?:$|[_\-\s])/i.exec(clean);
    if (m1) return Number(m1[1]);
    const m2 = /^(\d{1,6})[_\-\s]/.exec(clean);
    if (m2) return Number(m2[1]);
    const m3 = /[_\-\s](\d{1,6})$/.exec(clean);
    if (m3) return Number(m3[1]);
    return null;
  }

  function parseReferenceMappingsFromZip(extractedFiles) {
    const refMappings = [];
    const refFiles = [];

    for (const f of extractedFiles) {
      const lp = f.path.toLowerCase();
      const base = lp.split('/').pop();

      if (base.endsWith('.json') && (base.includes('map') || base.includes('kit') || base.includes('team'))) {
        try {
          const obj = JSON.parse(utf8Decoder.decode(f.data));
          const list = Array.isArray(obj) ? obj : (obj.teams || obj.mappings || obj.kits || []);
          if (Array.isArray(list)) {
            refFiles.push(f.path);
            for (const item of list) {
              if (!item || typeof item !== 'object') continue;
              const teamId = Number(item.teamId ?? item.team_id ?? item.id) || null;
              const codename = String(item.codename ?? item.folder ?? item.code ?? '').trim();
              const teamName = String(item.teamName ?? item.team_name ?? item.name ?? '').trim();
              if (teamId || codename || teamName) {
                refMappings.push({ sourceFile: f.path, teamId, codename, teamName });
              }
            }
          }
        } catch (_) {}
      } else if ((base === 'map_teams.txt' || base === 'map.txt' || base.includes('kit_map') || base.endsWith('.csv')) && f.size < 2 * 1024 * 1024) {
        try {
          const text = utf8Decoder.decode(f.data);
          const lines = text.split(/\r?\n/);
          let hits = 0;
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith(';')) continue;
            const parts = line.split(',').map((s) => s.trim().replace(/^["']|["']$/g, ''));
            if (parts.length >= 2 && /^\d{1,6}$/.test(parts[0])) {
              const teamId = Number(parts[0]);
              const pathPart = parts[1].replace(/\\/g, '/');
              const codename = pathPart.split('/').filter(Boolean).pop() || pathPart;
              const teamName = parts[2] || codename;
              refMappings.push({ sourceFile: f.path, teamId, codename, fullMapPath: pathPart, teamName });
              hits++;
            }
          }
          if (hits > 0) refFiles.push(f.path);
        } catch (_) {}
      }
    }

    return { refMappings, refFiles };
  }

  function resolveKitTeamRoot(filePath) {
    const parts = filePath.split('/');
    if (parts.length < 2) return '__ROOT__';
    const parent = parts[parts.length - 2].toLowerCase();
    if (['p1', 'p2', 'p3', 'p4', 'g1', 'g2', 'home', 'away', 'gk', 'kits', 'strip', 'strips', 'textures'].includes(parent) && parts.length >= 3) {
      return parts.slice(0, parts.length - 2).join('/');
    }
    return parts.slice(0, parts.length - 1).join('/');
  }

  async function scanKitCollectionZip(extractedFiles) {
    revokePreviewUrls();
    const { refMappings, refFiles } = parseReferenceMappingsFromZip(extractedFiles);

    const folderMap = new Map();
    for (const f of extractedFiles) {
      const lower = f.path.toLowerCase();
      if (refFiles.includes(f.path)) continue;

      const root = resolveKitTeamRoot(f.path);
      if (!folderMap.has(root)) folderMap.set(root, []);
      const relPath = root === '__ROOT__' ? f.path : f.path.slice(root.length + 1);
      folderMap.get(root).push({ fullPath: f.path, relPath, filename: f.path.split('/').pop(), data: f.data, size: f.size, lower });
    }

    const kitFolders = [];
    const warnings = [];
    let totalHome = 0, totalAway = 0, totalGk = 0;
    let idx = 0;

    for (const [rootPath, files] of folderMap.entries()) {
      const slots = { home: null, away: null, gk: null, third: null, emblem: null };
      const supportingFiles = [];
      let totalSize = 0;

      for (const f of files) {
        totalSize += f.size;
        const subFolder = f.relPath.includes('/') ? f.relPath.split('/')[0] : '';
        const cls = classifyKitSlot(f.filename, subFolder);

        if (cls) {
          const pngInfo = inspectPngBinary(f.data);
          const candidate = {
            slot: cls.slot,
            priority: cls.priority,
            filename: f.filename,
            relPath: f.relPath,
            fullPath: f.fullPath,
            size: f.size,
            data: f.data,
            pngInfo,
            previewUrl: pngInfo.valid ? createBlobUrl(f.data, 'image/png') : null,
          };
          if (!slots[cls.slot] || candidate.priority > slots[cls.slot].priority) {
            slots[cls.slot] = candidate;
          }
          if (!pngInfo.valid) {
            warnings.push(`File "${f.fullPath}" bukan PNG valid (${pngInfo.reason}).`);
          }
        } else {
          supportingFiles.push({
            filename: f.filename,
            relPath: f.relPath,
            fullPath: f.fullPath,
            size: f.size,
            data: f.data,
          });
        }
      }

      if (!slots.home && !slots.away && !slots.gk && !slots.third) continue;

      if (slots.home?.pngInfo.valid) totalHome++;
      if (slots.away?.pngInfo.valid) totalAway++;
      if (slots.gk?.pngInfo.valid) totalGk++;

      const folderName = rootPath === '__ROOT__' ? 'Root_Kits' : rootPath.split('/').pop();
      const folderTeamId = extractTeamIdFromString(folderName);

      const linkedRef = refMappings.find(
        (rm) =>
          normalizeText(rm.codename) === normalizeText(folderName) ||
          (rm.fullMapPath && rootPath.toLowerCase().endsWith(rm.fullMapPath.toLowerCase())) ||
          (folderTeamId && rm.teamId === folderTeamId)
      );

      const codename = sanitizeCodename(linkedRef?.codename || folderName) || `KIT_${idx + 1}`;

      kitFolders.push({
        key: rootPath,
        rootPath,
        folderName,
        codename,
        detectedTeamId: linkedRef?.teamId || folderTeamId || null,
        refTeamName: linkedRef?.teamName || null,
        slots,
        supportingFiles,
        totalSize,
        validKitCount: ['home', 'away', 'gk'].filter((k) => slots[k]?.pngInfo.valid).length,
      });

      idx++;
      if (idx % 8 === 0) await yieldUI();
    }

    kitFolders.sort((a, b) => a.folderName.localeCompare(b.folderName));

    return {
      kitFolders,
      refMappings,
      meta: {
        totalFiles: extractedFiles.length,
        folderCount: kitFolders.length,
        totalHome,
        totalAway,
        totalGk,
        refFiles,
        warnings,
      },
    };
  }

  /* =========================================================================
     5. PES 2021 .TED TEAM PARSER
     ========================================================================= */

  function parsePes21TedForKits(rawBytes, filename) {
    const unmasked = unmaskTedBinary(rawBytes);
    if (unmasked.version !== 'PES21') {
      throw new Error(`"${filename}" bukan file PES 2021 (.ted). Terdeteksi: ${unmasked.version}.`);
    }

    const dec = unmasked.decrypted;
    const teamId = readU32(dec, M21.TEAM_ID_0);
    const teamName = readCString(dec, M21.TEAM_NAME, 70) || filename.replace(/\.ted$/i, '');
    const shortName = readCString(dec, M21.SHORT_NAME, 4) || teamName.slice(0, 3).toUpperCase();
    const stadiumName = readCString(dec, M21.STADIUM_NAME, M21.STADIUM_MAX);
    const emblemFile = readCString(dec, M21.EMBLEM_FILE, 64);
    const managerName = readCString(dec, M21.MANAGER_NAME, 48);

    let playerCount = 0;
    for (let i = 0; i < M21.SQUAD_MAX; i++) {
      const pid = readU32(dec, M21.SQUAD_PIDS + i * 4);
      if (!pid || pid === 0xffffffff) break;
      playerCount++;
    }

    const existingKits = [];
    for (let k = 0; k < 4; k++) {
      const kOff = M21.KITS_START + k * M21.KIT_STRIDE;
      const kitId = readU32(dec, kOff);
      const pngName = readCString(dec, kOff + M21.KIT_NAME_REL, M21.KIT_STRIDE - M21.KIT_NAME_REL);
      existingKits.push({ slot: k, label: TED_CONST.KIT_LABELS[k], kitId, pngName });
    }

    const fileStem = filename.replace(/\.ted$/i, '').replace(/^(PES21_|OEL_|RELINK_\d+_)/i, '');
    const kitPngHints = existingKits
      .map((k) => k.pngName.replace(/\.png$/i, '').replace(/\b(home|away|gk|third|p1|p2|g1|p3|1|2)\b/gi, '').trim())
      .filter(Boolean);

    return {
      key: `${teamId}_${filename}`,
      filename,
      size: rawBytes.length,
      rawBytes: new Uint8Array(rawBytes),
      unmasked,
      teamId,
      teamName,
      shortName,
      stadiumName,
      emblemFile,
      managerName,
      playerCount,
      existingKits,
      fileStem,
      kitPngHints,
      hashVerified: unmasked.hashVerified,
    };
  }

  /* =========================================================================
     6. MULTI-FACTOR AUTO KIT MATCHING ENGINE (WITH AMBIGUOUS DETECTION)
     ========================================================================= */

  function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    const dp = new Uint16Array(n + 1);
    for (let j = 0; j <= n; j++) dp[j] = j;
    for (let i = 1; i <= m; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= n; j++) {
        const tmp = dp[j];
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
        prev = tmp;
      }
    }
    return dp[n];
  }

  function similarity(a, b) {
    const na = stripClubNoise(a);
    const nb = stripClubNoise(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const ca = na.replace(/\s+/g, '');
    const cb = nb.replace(/\s+/g, '');
    if (ca === cb) return 0.98;
    if (ca.length >= 4 && cb.length >= 4 && (ca.includes(cb) || cb.includes(ca))) {
      const ratio = Math.min(ca.length, cb.length) / Math.max(ca.length, cb.length);
      if (ratio >= 0.55) return 0.85 + ratio * 0.1;
    }
    const lev = 1 - levenshtein(na, nb) / Math.max(na.length, nb.length);
    const tokA = na.split(' ').filter(Boolean);
    const tokB = new Set(nb.split(' ').filter(Boolean));
    const shared = tokA.filter((t) => tokB.has(t)).length;
    const tok = shared / Math.max(tokA.length, tokB.size);
    return Math.max(lev, lev * 0.6 + tok * 0.4);
  }

  function buildKitMappings(teams, kitFolders, refMappings) {
    const usedFolderKeys = new Set();
    const assigned = new Map();

    const runTier = (label, findCandidates) => {
      const pending = teams.filter((t) => !assigned.has(t.key));
      const found = pending.map((t) => ({
        team: t,
        cands: findCandidates(t).filter((kf) => !usedFolderKeys.has(kf.key)),
      }));

      const claims = new Map();
      for (const { cands } of found) {
        for (const kf of cands) claims.set(kf.key, (claims.get(kf.key) || 0) + 1);
      }

      for (const { team, cands } of found) {
        if (cands.length === 1 && claims.get(cands[0].key) === 1) {
          assigned.set(team.key, { folder: cands[0], method: label, ambiguous: false, candidates: cands });
          usedFolderKeys.add(cands[0].key);
        } else if (cands.length > 1) {
          assigned.set(team.key, { folder: null, method: `${label} (Multiple)`, ambiguous: true, candidates: cands });
        } else if (cands.length === 1 && claims.get(cands[0].key) > 1) {
          assigned.set(team.key, { folder: null, method: `${label} (Shared)`, ambiguous: true, candidates: cands });
        }
      }
    };

    if (refMappings && refMappings.length) {
      runTier('Reference Map File', (t) => {
        const refs = refMappings.filter(
          (rm) => rm.teamId === t.teamId || (rm.teamName && normalizeText(rm.teamName) === normalizeText(t.teamName))
        );
        if (!refs.length) return [];
        const matched = [];
        for (const rm of refs) {
          for (const kf of kitFolders) {
            if (
              (rm.teamId && kf.detectedTeamId === rm.teamId) ||
              normalizeText(kf.folderName) === normalizeText(rm.codename) ||
              normalizeText(kf.codename) === normalizeText(rm.codename)
            ) {
              if (!matched.includes(kf)) matched.push(kf);
            }
          }
        }
        return matched;
      });
    }

    runTier('Team ID Match', (t) =>
      kitFolders.filter((kf) => kf.detectedTeamId !== null && kf.detectedTeamId === t.teamId)
    );

    runTier('Codename / Exact Name', (t) => {
      const nt = normalizeText(t.teamName);
      const st = stripClubNoise(t.teamName);
      const sh = normalizeText(t.shortName);
      const fs = stripClubNoise(t.fileStem);
      const hints = t.kitPngHints.map((h) => stripClubNoise(h)).filter(Boolean);

      return kitFolders.filter((kf) => {
        const nf = normalizeText(kf.folderName);
        const sf = stripClubNoise(kf.folderName);
        const nc = normalizeText(kf.codename);
        const nr = kf.refTeamName ? normalizeText(kf.refTeamName) : '';
        return (
          nf === nt || sf === st || nc === nt || (nr && nr === nt) ||
          (sh.length === 3 && (nf === sh || nc === sh)) ||
          (fs && sf === fs) ||
          hints.some((h) => h.length >= 3 && (sf === h || nf === h))
        );
      });
    });

    runTier('Fuzzy Name Match', (t) => {
      const scored = kitFolders
        .filter((kf) => !usedFolderKeys.has(kf.key))
        .map((kf) => {
          const s1 = similarity(t.teamName, kf.folderName);
          const s2 = similarity(t.teamName, kf.codename);
          const s3 = kf.refTeamName ? similarity(t.teamName, kf.refTeamName) : 0;
          const s4 = t.fileStem ? similarity(t.fileStem, kf.folderName) : 0;
          return { kf, score: Math.max(s1, s2, s3, s4) };
        })
        .filter((x) => x.score >= 0.72)
        .sort((a, b) => b.score - a.score);

      if (!scored.length) return [];
      if (scored.length === 1) return [scored[0].kf];
      if (scored[0].score - scored[1].score >= 0.08) return [scored[0].kf];
      return scored.slice(0, 3).map((x) => x.kf);
    });

    const rows = teams.map((team) => {
      const m = assigned.get(team.key);
      if (!m) {
        return {
          teamKey: team.key,
          team,
          folderKey: null,
          codename: sanitizeCodename(team.shortName || team.teamName).toUpperCase().slice(0, 12),
          matchMethod: 'None',
          ambiguousCandidates: [],
          manualOverride: false,
          status: 'NOT MATCHED',
          note: 'Tidak ada folder kit yang cocok di ZIP. Pilih manual jika tersedia.',
        };
      }
      if (m.ambiguous || !m.folder) {
        return {
          teamKey: team.key,
          team,
          folderKey: null,
          codename: sanitizeCodename(team.shortName || team.teamName).toUpperCase().slice(0, 12),
          matchMethod: m.method,
          ambiguousCandidates: m.candidates,
          manualOverride: false,
          status: 'AMBIGUOUS',
          note: `Kandidat: ${m.candidates.map((c) => c.folderName).join(' / ')}. Pilih manual.`,
        };
      }
      return {
        teamKey: team.key,
        team,
        folderKey: m.folder.key,
        codename: m.folder.codename,
        matchMethod: m.method,
        ambiguousCandidates: [],
        manualOverride: false,
        status: 'READY',
        note: '',
      };
    });

    recomputeMappingStatuses(rows);
    return rows;
  }

  function recomputeMappingStatuses(rows) {
    const folderUsage = new Map();
    for (const r of rows) {
      if (r.folderKey) folderUsage.set(r.folderKey, (folderUsage.get(r.folderKey) || 0) + 1);
    }

    for (const r of rows) {
      if (!r.folderKey) {
        if (r.status !== 'AMBIGUOUS') r.status = 'NOT MATCHED';
        continue;
      }

      const kf = akrState.kitByKey.get(r.folderKey);
      if (!kf) {
        r.status = 'MISSING KITS';
        r.note = 'Folder kit tidak ditemukan.';
        continue;
      }

      if (folderUsage.get(r.folderKey) > 1) {
        r.status = 'DUPLICATE FOLDER';
        r.note = `Folder "${kf.folderName}" dipakai oleh lebih dari satu team!`;
        continue;
      }

      const missing = [];
      if (!kf.slots.home?.pngInfo.valid) missing.push('Home');
      if (!kf.slots.away?.pngInfo.valid) missing.push('Away');
      if (!kf.slots.gk?.pngInfo.valid) missing.push('GK');

      if (missing.length === 3) {
        r.status = 'MISSING KITS';
        r.note = 'Tidak ada PNG kit valid (Home/Away/GK).';
      } else if (missing.length > 0) {
        r.status = 'PARTIAL';
        r.note = `Kit tersedia: ${3 - missing.length}/3 (Missing: ${missing.join(', ')})`;
      } else {
        r.status = 'READY';
        r.note = `Lengkap: Home, Away, GK (${kf.slots.home.pngInfo.stripType})`;
      }
    }
  }

  /* =========================================================================
     7. AUTO KIT RELINKING & PES 2021 IMPORT IMAGE / WEPES ZIP BUILDER
     ========================================================================= */

  function buildKitOrderFiles(linkedNames) {
    const orderLines = [];
    if (linkedNames.home) orderLines.push('p1');
    if (linkedNames.away) orderLines.push('p2');
    if (linkedNames.third) orderLines.push('p3');
    const gkLines = [];
    if (linkedNames.gk) gkLines.push('g1');
    return {
      orderText: orderLines.length ? orderLines.join('\n') + '\n' : '',
      gkOrderText: gkLines.length ? gkLines.join('\n') + '\n' : '',
    };
  }

  function makeSafeKitPngName(codename, teamId, suffix) {
    const cleanCode = sanitizeCodename(codename || 'TEAM').slice(0, 14) || 'TEAM';
    const tail = `_${teamId}_${suffix}.png`;
    const maxPrefix = Math.max(3, 33 - tail.length);
    return `${cleanCode.slice(0, maxPrefix)}${tail}`;
  }

  function buildLinkedTedCopy(teamEntry, slotFilenames, emblemFilename) {
    const workDec = new Uint8Array(teamEntry.unmasked.decrypted);
    const slotOrder = [
      { idx: 0, file: slotFilenames.home },
      { idx: 1, file: slotFilenames.away },
      { idx: 2, file: slotFilenames.gk },
      { idx: 3, file: slotFilenames.third },
    ];

    const maxKitStrBuf = M21.KIT_STRIDE - M21.KIT_NAME_REL;
    for (const s of slotOrder) {
      if (!s.file) continue;
      const kOff = M21.KITS_START + s.idx * M21.KIT_STRIDE;
      writeCString(workDec, kOff + M21.KIT_NAME_REL, maxKitStrBuf, s.file, true);
    }

    if (emblemFilename) {
      writeCString(workDec, M21.EMBLEM_FILE, 64, emblemFilename, true);
    }

    const packed = packTedBinary(new Uint8Array(teamEntry.unmasked.headerRaw), teamEntry.unmasked.rot, workDec);
    const verify = unmaskTedBinary(packed.bytes);
    if (!verify.hashVerified || packed.bytes.length !== teamEntry.rawBytes.length) {
      throw new Error(`Verifikasi SHA-256 salinan .TED untuk ${teamEntry.teamName} gagal.`);
    }
    return { bytes: packed.bytes, sha256Hex: bytesToHex(packed.sha256) };
  }

  async function runAutoKitRelinking() {
    if (akrState.isBusy) return;
    const targets = akrState.mappings.filter((r) => r.status === 'READY' || r.status === 'PARTIAL');
    if (!targets.length) {
      return showToast('Tidak ada team berstatus READY atau PARTIAL untuk direlink.', 'warn');
    }

    akrState.isBusy = true;
    invalidateOutput();
    updateButtons();

    const includeLinkedTed = $('akrIncludeLinkedTed') ? $('akrIncludeLinkedTed').checked : true;
    const includeSiderKitserver = $('akrIncludeSider') ? $('akrIncludeSider').checked : true;
    const t0 = performance.now();

    try {
      setStep('relink', 'Processing');
      setStep('packZip', 'Waiting');

      const zipEntries = [];
      const kitserverMapLines = ['# PES Converter Pro v4.5 — Sider Kitserver map_teams.txt (Relxzor & Figo Patch)'];
      const results = [];

      let totalHomeKit = 0;
      let totalAwayKit = 0;
      let totalGkKit = 0;
      let missingKits = 0;
      let failedRelinking = 0;

      for (let i = 0; i < targets.length; i++) {
        const row = targets[i];
        const team = row.team;
        const kf = akrState.kitByKey.get(row.folderKey);

        setProgress(
          Math.round(((i + 0.3) / targets.length) * 75),
          `Relinking Kits: ${i + 1} / ${targets.length} (${team.teamName} • ID ${team.teamId})`
        );
        await yieldUI();

        try {
          if (!kf) throw new Error('Folder kit tidak ditemukan di memori.');
          const code = sanitizeCodename(row.codename || team.shortName || team.teamName) || `TEAM_${team.teamId}`;
          const teamDirName = `${code}_ID${team.teamId}`;

          const linkedNames = { home: null, away: null, gk: null, third: null };
          const writtenFiles = [];
          const teamMissing = [];

          const processSlot = (slotKey, suffix, kitserverSub) => {
            const kitObj = kf.slots[slotKey];
            if (!kitObj || !kitObj.pngInfo.valid) {
              if (slotKey !== 'third') {
                teamMissing.push(slotKey.toUpperCase());
                missingKits++;
              }
              return;
            }

            const outPngName = makeSafeKitPngName(code, team.teamId, suffix);
            linkedNames[slotKey] = outPngName;

            const stripBucket = kitObj.pngInfo.width >= 2048 ? 'Import_Image_Strip_L' : 'Import_Image_Strip_S';
            zipEntries.push({
              name: `Kit_Relink_Output/WEPES/${stripBucket}/${outPngName}`,
              data: new Uint8Array(kitObj.data),
            });

            zipEntries.push({
              name: `Kit_Relink_Output/WEPES/Teams/${teamDirName}/${outPngName}`,
              data: new Uint8Array(kitObj.data),
            });

            if (includeLinkedTed) {
              zipEntries.push({
                name: `Kit_Relink_Output/WEPES/Import_Team_Ready/${outPngName}`,
                data: new Uint8Array(kitObj.data),
              });
            }

            if (includeSiderKitserver) {
              zipEntries.push({
                name: `Kit_Relink_Output/Sider_Kitserver/${teamDirName}/${kitserverSub}/${outPngName}`,
                data: new Uint8Array(kitObj.data),
              });
            }

            writtenFiles.push({
              slot: slotKey,
              sourceFile: kitObj.fullPath,
              outputPng: outPngName,
              dimensions: `${kitObj.pngInfo.width}x${kitObj.pngInfo.height}`,
              stripType: kitObj.pngInfo.stripType,
              size: kitObj.size,
            });

            if (slotKey === 'home') totalHomeKit++;
            if (slotKey === 'away') totalAwayKit++;
            if (slotKey === 'gk') totalGkKit++;
          };

          processSlot('home', 'p1', 'p1');
          processSlot('away', 'p2', 'p2');
          processSlot('gk', 'g1', 'g1');
          processSlot('third', 'p3', 'p3');

          let linkedEmblem = null;
          if (kf.slots.emblem?.pngInfo.valid) {
            linkedEmblem = makeSafeKitPngName(code, team.teamId, 'emblem');
            zipEntries.push({
              name: `Kit_Relink_Output/WEPES/Import_Image_Emblems/${linkedEmblem}`,
              data: new Uint8Array(kf.slots.emblem.data),
            });
            if (includeLinkedTed) {
              zipEntries.push({
                name: `Kit_Relink_Output/WEPES/Import_Team_Ready/${linkedEmblem}`,
                data: new Uint8Array(kf.slots.emblem.data),
              });
            }
          }

          for (const sup of kf.supportingFiles) {
            zipEntries.push({
              name: `Kit_Relink_Output/WEPES/Teams/${teamDirName}/supporting/${sup.relPath}`,
              data: new Uint8Array(sup.data),
            });
          }

          if (includeSiderKitserver) {
            const { orderText, gkOrderText } = buildKitOrderFiles(linkedNames);
            if (orderText) {
              zipEntries.push({
                name: `Kit_Relink_Output/Sider_Kitserver/${teamDirName}/order.ini`,
                data: utf8Encoder.encode(orderText),
              });
            }
            if (gkOrderText) {
              zipEntries.push({
                name: `Kit_Relink_Output/Sider_Kitserver/${teamDirName}/gk_order.ini`,
                data: utf8Encoder.encode(gkOrderText),
              });
            }
            kitserverMapLines.push(`${team.teamId}, "${teamDirName}"`);
          }

          let tedCopyMeta = null;
          if (includeLinkedTed) {
            const linkedTed = buildLinkedTedCopy(team, linkedNames, linkedEmblem);
            const tedOutName = team.filename.replace(/\.ted$/i, '') + '_kitlinked.ted';
            zipEntries.push({
              name: `Kit_Relink_Output/WEPES/Import_Team_Ready/${tedOutName}`,
              data: linkedTed.bytes,
            });
            tedCopyMeta = { filename: tedOutName, sha256: linkedTed.sha256Hex };
          }

          results.push({
            ok: true,
            teamId: team.teamId,
            teamName: team.teamName,
            shortName: team.shortName,
            codename: code,
            sourceFolder: kf.rootPath,
            matchMethod: row.matchMethod,
            writtenFiles,
            missingSlots: teamMissing,
            linkedTedCopy: tedCopyMeta,
            error: null,
          });
        } catch (err) {
          failedRelinking++;
          results.push({
            ok: false,
            teamId: team.teamId,
            teamName: team.teamName,
            codename: row.codename,
            sourceFolder: row.folderKey,
            matchMethod: row.matchMethod,
            writtenFiles: [],
            missingSlots: [],
            linkedTedCopy: null,
            error: err.message,
          });
        }
      }

      const unmatchedRows = akrState.mappings.filter((r) => r.status !== 'READY' && r.status !== 'PARTIAL');
      const totalTeamMatched = results.filter((r) => r.ok).length;

      if (totalTeamMatched === 0) {
        setStep('relink', 'Error');
        throw new Error('Tidak ada kit team yang berhasil direlink.');
      }

      setStep('relink', 'Completed');
      setStep('packZip', 'Processing');
      setProgress(85, 'Packaging PES 2021 Import Image & Kitserver ZIP...');
      await yieldUI();

      if (includeSiderKitserver) {
        zipEntries.push({
          name: 'Kit_Relink_Output/Sider_Kitserver/map_teams.txt',
          data: utf8Encoder.encode(kitserverMapLines.join('\n') + '\n'),
        });
        const ksNote = [
          'CATATAN SIDER KITSERVER PES 2021:',
          '1. Folder WEPES/Import_Team_Ready dan WEPES/Import_Image_Strip_* berisi .PNG siap pakai langsung via Edit Mode PES 2021.',
          '2. Untuk Sider Kitserver (content/kit-server), Kitserver membaca file .FTEX + config.txt di dalam folder p1/p2/p3/g1.',
          '   Konversi file .PNG di folder ini ke .FTEX menggunakan Kit Studio 2021 / FtexTool jika ingin memasang via Kitserver.',
        ].join('\n') + '\n';
        zipEntries.push({
          name: 'Kit_Relink_Output/Sider_Kitserver/README_KITSERVER.txt',
          data: utf8Encoder.encode(ksNote),
        });
      }

      const elapsedMs = Math.round(performance.now() - t0);
      const stats = {
        totalTeamsUploaded: akrState.teams.length,
        totalTeamMatched,
        totalHomeKit,
        totalAwayKit,
        totalGkKit,
        missingKits,
        failedRelinking,
        unmatchedTeams: unmatchedRows.length,
        elapsedMs,
      };

      const reportObj = {
        tool: 'PES Converter Pro v4.5.0 — Auto Kit Relinker',
        copyright: '© 2026 Relxzor & Figo Patch',
        generatedAt: new Date().toISOString(),
        sourceKitZip: akrState.zipFile.filename,
        options: { includeLinkedTed, includeSiderKitserver },
        stats,
        teams: results,
        unmatched: unmatchedRows.map((r) => ({
          teamId: r.team.teamId,
          teamName: r.team.teamName,
          status: r.status,
          note: r.note,
        })),
      };

      const reportJson = JSON.stringify(reportObj, null, 2);
      const summaryTxt = [
        '========================================================================',
        'PES CONVERTER PRO v4.5.0 — AUTO KIT RELINKER SUMMARY',
        'Copyright (c) 2026 Relxzor & Figo Patch',
        '========================================================================',
        `Source Kit ZIP       : ${akrState.zipFile.filename}`,
        `Total Team Matched   : ${stats.totalTeamMatched} / ${stats.totalTeamsUploaded}`,
        `Total Home Kit       : ${stats.totalHomeKit}`,
        `Total Away Kit       : ${stats.totalAwayKit}`,
        `Total GK Kit         : ${stats.totalGkKit}`,
        `Missing Kits         : ${stats.missingKits}`,
        `Failed Relinking     : ${stats.failedRelinking}`,
        '',
        '--- RELINKED TEAMS ---',
        ...results.filter((r) => r.ok).map((r) =>
          `ID ${String(r.teamId).padEnd(5)} | ${r.teamName} (${r.codename}) <- ${r.sourceFolder} | Kits: ${r.writtenFiles.map((w) => `${w.slot.toUpperCase()}=${w.outputPng}`).join(', ')}`
        ),
        '',
        '--- CARA PASANG DI PES 2021 (IMPORT IMAGE — PALING AMAN) ---',
        '1. Salin folder "WEPES" ke: Documents/KONAMI/eFootball PES 2021 SEASON UPDATE/WEPES/',
        '2. Buka PES 2021 -> Edit -> Import/Export -> Import Images.',
        '3. Pilih Strip (L) untuk file di Import_Image_Strip_L (2048x2048) atau Strip (S) untuk 1024x1024.',
        '4. Buka Edit -> Teams -> pilih tim -> Strip -> Paste Image untuk Home, Away, dan GK.',
        '',
        '--- CARA PASANG CEPAT (IMPORT TEAM) ---',
        'Jika opsi "Sertakan Salinan .TED Terhubung" aktif, salin seluruh isi folder',
        '"WEPES/Import_Team_Ready/" (file .ted + .png bersamaan) ke folder WEPES lalu',
        'gunakan Edit -> Import/Export -> Import Team.',
      ].join('\n');

      zipEntries.push({ name: 'Kit_Relink_Output/Kit_Relink_Report.json', data: utf8Encoder.encode(reportJson) });
      zipEntries.push({ name: 'Kit_Relink_Output/Kit_Relink_Summary.txt', data: utf8Encoder.encode(summaryTxt) });

      const zipBytes = buildZipArchive(zipEntries);
      const zipFilename =
        targets.length === 1
          ? `PES21_Kits_${sanitizeCodename(targets[0].team.teamName)}_ID${targets[0].team.teamId}.zip`
          : `PES21_Relinked_Kits_${totalTeamMatched}_Teams.zip`;

      akrState.output = { zipBytes, zipFilename, reportJson, summaryTxt, stats };

      setStep('packZip', 'Completed');
      setProgress(100, `Selesai: ${totalTeamMatched} team, ${totalHomeKit} Home / ${totalAwayKit} Away / ${totalGkKit} GK (${formatBytes(zipBytes.length)})`);

      renderReportMetrics(stats);
      addLog(
        `AUTO KIT RELINKER: ${totalTeamMatched} team(s) relinked (${totalHomeKit} Home, ${totalAwayKit} Away, ${totalGkKit} GK, ${missingKits} missing) -> ${zipFilename}`,
        failedRelinking ? 'warn' : 'ok'
      );
      showToast(`Auto Kit Relinking selesai! ${totalTeamMatched} team siap diunduh.`, 'ok');
      if (typeof showCopyrightOverlay3s === 'function') showCopyrightOverlay3s();
    } catch (err) {
      setProgress(0, `Error: ${err.message}`);
      addLog(`Auto Kit Relinker gagal: ${err.message}`, 'err');
      showToast(err.message, 'err');
    } finally {
      akrState.isBusy = false;
      updateButtons();
    }
  }

  /* =========================================================================
     8. UI RENDERING (METRICS, MAPPING TABLE & VISUAL KIT PREVIEW CARDS)
     ========================================================================= */

  function renderReportMetrics(stats) {
    const s = stats || {
      totalTeamMatched: akrState.mappings.filter((r) => r.status === 'READY' || r.status === 'PARTIAL').length,
      totalHomeKit: akrState.mappings.reduce((acc, r) => acc + (r.folderKey && akrState.kitByKey.get(r.folderKey)?.slots.home?.pngInfo.valid ? 1 : 0), 0),
      totalAwayKit: akrState.mappings.reduce((acc, r) => acc + (r.folderKey && akrState.kitByKey.get(r.folderKey)?.slots.away?.pngInfo.valid ? 1 : 0), 0),
      totalGkKit: akrState.mappings.reduce((acc, r) => acc + (r.folderKey && akrState.kitByKey.get(r.folderKey)?.slots.gk?.pngInfo.valid ? 1 : 0), 0),
      missingKits: akrState.mappings.reduce((acc, r) => {
        if (!r.folderKey) return acc;
        const kf = akrState.kitByKey.get(r.folderKey);
        if (!kf) return acc;
        return acc + ['home', 'away', 'gk'].filter((k) => !kf.slots[k]?.pngInfo.valid).length;
      }, 0),
      failedRelinking: akrState.mappings.filter((r) => r.status === 'DUPLICATE FOLDER').length,
    };

    if ($('akrStatMatched')) $('akrStatMatched').textContent = String(s.totalTeamMatched);
    if ($('akrStatHome')) $('akrStatHome').textContent = String(s.totalHomeKit);
    if ($('akrStatAway')) $('akrStatAway').textContent = String(s.totalAwayKit);
    if ($('akrStatGk')) $('akrStatGk').textContent = String(s.totalGkKit);
    if ($('akrStatMissing')) $('akrStatMissing').textContent = String(s.missingKits);
    if ($('akrStatFailed')) $('akrStatFailed').textContent = String(s.failedRelinking);
  }

  function updateUploadUI() {
    if (akrState.zipFile) {
      const z = akrState.zipFile;
      const meta = akrState.zipScanMeta;
      $('akrZipInfo').innerHTML = meta
        ? `<strong>${escapeHtml(z.filename)}</strong> (${formatBytes(z.size)})<br>` +
          `<span style="color:#4ade80">Scanned: ${meta.folderCount} kit folder(s) • Home: ${meta.totalHome} | Away: ${meta.totalAway} | GK: ${meta.totalGk}</span>` +
          (meta.refFiles.length ? `<br><span style="color:#c4b5fd">Reference map detected: ${escapeHtml(meta.refFiles.join(', '))}</span>` : '')
        : `<strong>${escapeHtml(z.filename)}</strong> (${formatBytes(z.size)})<br><span style="color:#c4b5fd">Klik "Scan Kit Collection" untuk mengekstrak &amp; memindai folder jersey.</span>`;
    } else {
      $('akrZipInfo').textContent = 'Upload arsip .ZIP berisi folder kit (home.png, away.png, gk.png).';
    }

    if (akrState.teams.length) {
      const first = akrState.teams[0];
      const listPreview =
        akrState.teams.length === 1
          ? `<strong>${escapeHtml(first.teamName)}</strong> (ID <span class="mono">${first.teamId}</span> • ${escapeHtml(first.shortName)}) • ${first.playerCount} pemain`
          : `<strong>${akrState.teams.length} PES 2021 Teams Loaded</strong> (${escapeHtml(akrState.teams.slice(0, 3).map((t) => `${t.teamName} [${t.teamId}]`).join(', '))}${akrState.teams.length > 3 ? '...' : ''})`;
      $('akrTedInfo').innerHTML = `${listPreview}<br><span style="color:#4ade80">Valid PES 2021 .TED target(s) siap dicocokkan.</span>`;
    } else {
      $('akrTedInfo').textContent = 'Upload 1 atau lebih file .TED PES 2021 hasil conversion (atau klik Sync dari Studio).';
    }
  }

  function statusColor(st) {
    return {
      READY: 'color:#4ade80;font-weight:700',
      PARTIAL: 'color:#38bdf8;font-weight:700',
      AMBIGUOUS: 'color:#f59e0b;font-weight:700',
      'MISSING KITS': 'color:#fbbf24;font-weight:700',
      'NOT MATCHED': 'color:#93c5fd;font-weight:700',
      'DUPLICATE FOLDER': 'color:#f87171;font-weight:700',
    }[st] || 'color:#c4b5fd';
  }

  function renderKitSlotPreviewHtml(slotObj, slotLabel) {
    if (!slotObj || !slotObj.pngInfo.valid) {
      return `
        <div class="akr-kit-thumb missing">
          <div class="akr-kit-placeholder">MISSING</div>
          <div class="akr-kit-caption">
            <strong>${slotLabel}</strong>
            <span>Tidak ditemukan</span>
          </div>
        </div>
      `;
    }
    return `
      <div class="akr-kit-thumb" data-zoom-src="${slotObj.previewUrl}" data-zoom-title="${escapeHtml(slotLabel)} — ${escapeHtml(slotObj.filename)} (${slotObj.pngInfo.width}x${slotObj.pngInfo.height})">
        <img src="${slotObj.previewUrl}" alt="${escapeHtml(slotLabel)}" loading="lazy" />
        <div class="akr-kit-caption">
          <strong>${slotLabel}</strong>
          <span class="mono">${slotObj.pngInfo.width}x${slotObj.pngInfo.height} • ${formatBytes(slotObj.size)}</span>
        </div>
      </div>
    `;
  }

  function renderMappingsAndPreviews() {
    const tbody = $('akrMappingBody');
    const grid = $('akrPreviewGrid');
    const badge = $('akrMatchSummaryBadge');

    if (!akrState.mappings.length) {
      if (badge) badge.textContent = 'Belum ada matching';
      if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Upload Kit ZIP &amp; Team PES 2021 (.TED), klik "Scan Kit Collection", lalu "Auto Match Kits".</td></tr>';
      if (grid) grid.innerHTML = '<div class="empty-state">Preview Home Kit, Away Kit, dan Goalkeeper Kit akan tampil di sini setelah matching selesai.</div>';
      renderReportMetrics();
      return;
    }

    const ready = akrState.mappings.filter((r) => r.status === 'READY' || r.status === 'PARTIAL').length;
    const amb = akrState.mappings.filter((r) => r.status === 'AMBIGUOUS').length;
    if (badge) badge.textContent = `Matched: ${ready}/${akrState.mappings.length} | Ambiguous: ${amb}`;

    const folderOptsHtml = (selectedKey) => [
      '<option value="">-- Tidak Dipasangkan / Lewati --</option>',
      ...akrState.kitFolders.map((kf) => {
        const sel = selectedKey === kf.key ? ' selected' : '';
        const idTag = kf.detectedTeamId ? ` [ID ${kf.detectedTeamId}]` : '';
        return `<option value="${escapeHtml(kf.key)}"${sel}>${escapeHtml(kf.folderName)}${idTag} (H:${kf.slots.home ? 'Y' : '-'} A:${kf.slots.away ? 'Y' : '-'} G:${kf.slots.gk ? 'Y' : '-'})</option>`;
      }),
    ].join('');

    if (tbody) {
      tbody.innerHTML = akrState.mappings
        .map((r, idx) => {
          const kf = r.folderKey ? akrState.kitByKey.get(r.folderKey) : null;
          return `
            <tr>
              <td>
                <strong>${escapeHtml(r.team.teamName)}</strong>
                <div class="mono" style="font-size:11px;color:#8b86a8">ID ${r.team.teamId} • ${escapeHtml(r.team.shortName)}</div>
              </td>
              <td class="mono accent">${escapeHtml(kf ? kf.codename : r.codename)}</td>
              <td class="mono" style="font-size:11.5px">${kf ? escapeHtml(kf.rootPath) : '—'}</td>
              <td style="font-size:11.5px;color:#c4b5fd">
                ${escapeHtml(r.matchMethod)}
                <div style="color:#8b86a8">${escapeHtml(r.note)}</div>
              </td>
              <td>
                <select class="select-input akr-manual-select" data-row-idx="${idx}" style="min-width:190px;font-size:11.5px;padding:5px 8px">
                  ${folderOptsHtml(r.folderKey)}
                </select>
              </td>
              <td class="mono" style="${statusColor(r.status)}">${escapeHtml(r.status)}</td>
            </tr>
          `;
        })
        .join('');

      tbody.querySelectorAll('.akr-manual-select').forEach((sel) => {
        sel.addEventListener('change', (e) => {
          const idx = Number(e.target.dataset.rowIdx);
          const row = akrState.mappings[idx];
          const chosen = e.target.value || null;
          row.folderKey = chosen;
          row.manualOverride = true;
          row.matchMethod = chosen ? 'Manual Selection' : 'Manual Skip';
          if (chosen && akrState.kitByKey.has(chosen)) {
            row.codename = akrState.kitByKey.get(chosen).codename;
          } else {
            row.status = 'NOT MATCHED';
            row.note = 'Dilewati secara manual.';
          }
          recomputeMappingStatuses(akrState.mappings);
          invalidateOutput('Mapping diperbarui secara manual — klik Start Auto Kit Relinking.');
          renderMappingsAndPreviews();
          updateButtons();
        });
      });
    }

    if (grid) {
      grid.innerHTML = akrState.mappings
        .map((r) => {
          const kf = r.folderKey ? akrState.kitByKey.get(r.folderKey) : null;
          return `
            <div class="akr-preview-card">
              <div class="akr-preview-head">
                <div>
                  <strong>${escapeHtml(r.team.teamName)}</strong>
                  <span class="mono" style="font-size:11px;color:#a5a1c4">ID ${r.team.teamId} • Codename: ${escapeHtml(kf ? kf.codename : r.codename)}</span>
                </div>
                <span class="mono-pill" style="${statusColor(r.status)}">${escapeHtml(r.status)}</span>
              </div>
              <div class="akr-kit-row-3">
                ${renderKitSlotPreviewHtml(kf?.slots.home, 'Home Kit (P1)')}
                ${renderKitSlotPreviewHtml(kf?.slots.away, 'Away Kit (P2)')}
                ${renderKitSlotPreviewHtml(kf?.slots.gk, 'Goalkeeper Kit (G1)')}
              </div>
            </div>
          `;
        })
        .join('');

      grid.querySelectorAll('.akr-kit-thumb[data-zoom-src]').forEach((card) => {
        card.addEventListener('click', () => {
          const src = card.getAttribute('data-zoom-src');
          const title = card.getAttribute('data-zoom-title') || 'Kit Preview';
          $('modalTitle').textContent = title;
          $('modalBody').innerHTML = `<div style="text-align:center"><img src="${src}" alt="Kit Zoom" style="max-width:100%;max-height:64vh;border-radius:10px;border:1px solid rgba(168,85,247,0.4)" /></div>`;
          $('detailsModal').classList.remove('hidden');
        });
      });
    }

    renderReportMetrics();
  }

  /* =========================================================================
     9. EVENT WIRING
     ========================================================================= */

  function wireEvents() {
    if (!$('view-kits')) return;
    renderSteps();
    renderReportMetrics();
    updateButtons();

    const zipInput = $('akrZipInput');
    const zipDrop = $('akrZipDrop');
    const loadZip = async (file) => {
      if (!file || !file.name.toLowerCase().endsWith('.zip')) {
        return showToast('Pilih file .ZIP yang valid berisi koleksi kit PES 2021.', 'warn');
      }
      try {
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        akrState.zipFile = { filename: file.name, size: file.size, rawBytes };
        akrState.kitFolders = [];
        akrState.kitByKey.clear();
        akrState.refMappings = [];
        akrState.zipScanMeta = null;
        akrState.mappings = [];
        akrState.mappingReady = false;
        setStep('extractZip', 'Waiting');
        setStep('scanKits', 'Waiting');
        setStep('parseRef', 'Waiting');
        setStep('matchKits', 'Waiting');
        setStep('relink', 'Waiting');
        setStep('packZip', 'Waiting');
        invalidateOutput('Kit Collection ZIP dimuat. Klik "Scan Kit Collection".');
        updateUploadUI();
        renderMappingsAndPreviews();
        updateButtons();
        showToast(`Kit ZIP dimuat: ${file.name} (${formatBytes(file.size)})`, 'ok');
      } catch (err) {
        showToast(`Gagal membaca ZIP: ${err.message}`, 'err');
      }
    };

    zipInput?.addEventListener('change', (e) => { loadZip(e.target.files?.[0]); e.target.value = ''; });
    zipDrop?.addEventListener('click', () => zipInput?.click());
    zipDrop?.addEventListener('dragover', (e) => { e.preventDefault(); zipDrop.classList.add('dragover'); });
    zipDrop?.addEventListener('dragleave', () => zipDrop.classList.remove('dragover'));
    zipDrop?.addEventListener('drop', (e) => {
      e.preventDefault();
      zipDrop.classList.remove('dragover');
      loadZip(e.dataTransfer.files?.[0]);
    });

    const tedInput = $('akrTedInput');
    const tedDrop = $('akrTedDrop');
    const loadTeds = async (fileList) => {
      const files = Array.from(fileList || []).filter((f) => f.name.toLowerCase().endsWith('.ted'));
      if (!files.length) return showToast('Pilih minimal satu file .TED PES 2021.', 'warn');
      setStep('readTed', 'Processing');
      let added = 0;
      const existingKeys = new Set(akrState.teams.map((t) => t.key));

      for (const f of files) {
        try {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const parsed = parsePes21TedForKits(bytes, f.name);
          if (!existingKeys.has(parsed.key)) {
            akrState.teams.push(parsed);
            existingKeys.add(parsed.key);
          }
          added++;
          addLog(`KIT RELINKER: Loaded PES21 team "${parsed.teamName}" (ID ${parsed.teamId}, ${parsed.playerCount} players)`, 'ok');
        } catch (err) {
          addLog(`KIT RELINKER rejected "${f.name}": ${err.message}`, 'err');
          showToast(err.message, 'err');
        }
      }

      if (added > 0) {
        setStep('readTed', 'Completed');
        akrState.mappings = [];
        akrState.mappingReady = false;
        invalidateOutput(`${akrState.teams.length} team PES 2021 siap dicocokkan.`);
        updateUploadUI();
        renderMappingsAndPreviews();
        updateButtons();
        showToast(`Berhasil memuat ${added} file team PES 2021 (.TED).`, 'ok');
      } else if (!akrState.teams.length) {
        setStep('readTed', 'Error');
      }
    };

    tedInput?.addEventListener('change', (e) => { loadTeds(e.target.files); e.target.value = ''; });
    tedDrop?.addEventListener('click', () => tedInput?.click());
    tedDrop?.addEventListener('dragover', (e) => { e.preventDefault(); tedDrop.classList.add('dragover'); });
    tedDrop?.addEventListener('dragleave', () => tedDrop.classList.remove('dragover'));
    tedDrop?.addEventListener('drop', (e) => {
      e.preventDefault();
      tedDrop.classList.remove('dragover');
      loadTeds(e.dataTransfer.files);
    });

    $('akrClearTedsBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      akrState.teams = [];
      akrState.mappings = [];
      akrState.mappingReady = false;
      setStep('readTed', 'Waiting');
      setStep('matchKits', 'Waiting');
      invalidateOutput('Daftar team PES 2021 dikosongkan.');
      updateUploadUI();
      renderMappingsAndPreviews();
      updateButtons();
    });

    $('akrSyncFromStudioBtn')?.addEventListener('click', () => {
      try {
        let synced = 0;
        const existingKeys = new Set(akrState.teams.map((t) => t.key));

        const apeRes = window.AutoPlayerEditor?.getLastResult?.();
        if (apeRes?.bytes) {
          const parsed = parsePes21TedForKits(apeRes.bytes, apeRes.outputFilename || 'AutoEdited_PES21.ted');
          if (!existingKeys.has(parsed.key)) {
            akrState.teams.push(parsed);
            existingKeys.add(parsed.key);
            synced++;
          }
        }

        if (typeof state !== 'undefined' && state.lastOutput?.bytes) {
          const parsed = parsePes21TedForKits(state.lastOutput.bytes, state.lastOutput.filename || 'Converted_PES21.ted');
          if (!existingKeys.has(parsed.key)) {
            akrState.teams.push(parsed);
            existingKeys.add(parsed.key);
            synced++;
          }
        }

        if (!synced) {
          return showToast('Belum ada hasil Convert / Auto Edit baru yang tersedia. Upload file .TED secara manual.', 'warn');
        }
        setStep('readTed', 'Completed');
        akrState.mappings = [];
        akrState.mappingReady = false;
        invalidateOutput('Team PES 2021 disinkronkan dari Studio.');
        updateUploadUI();
        renderMappingsAndPreviews();
        updateButtons();
        showToast(`Berhasil sinkron ${synced} team PES 2021 dari Studio!`, 'ok');
      } catch (err) {
        showToast(`Sinkronisasi gagal: ${err.message}`, 'err');
      }
    });

    $('akrScanZipBtn')?.addEventListener('click', async () => {
      if (!akrState.zipFile || akrState.isBusy) return;
      akrState.isBusy = true;
      updateButtons();
      try {
        setStep('extractZip', 'Processing');
        setProgress(5, `Extracting ${akrState.zipFile.filename}...`);
        await yieldUI();

        const extracted = await extractZipBytes(akrState.zipFile.rawBytes, (done, total, p) => {
          setProgress(5 + Math.round((done / Math.max(1, total)) * 45), `Extracting ZIP: ${done} / ${total} (${p.split('/').pop()})`);
        });
        setStep('extractZip', 'Completed');

        setStep('scanKits', 'Processing');
        setStep('parseRef', 'Processing');
        setProgress(65, 'Scanning folders, PNG IHDR headers & reference mappings...');
        await yieldUI();

        const { kitFolders, refMappings, meta } = await scanKitCollectionZip(extracted);
        akrState.kitFolders = kitFolders;
        akrState.kitByKey = new Map(kitFolders.map((k) => [k.key, k]));
        akrState.refMappings = refMappings;
        akrState.zipScanMeta = meta;
        akrState.mappings = [];
        akrState.mappingReady = false;

        setStep('scanKits', 'Completed');
        setStep('parseRef', 'Completed');
        setProgress(100, `Scan selesai: ${kitFolders.length} kit folder ditemukan (Home:${meta.totalHome}, Away:${meta.totalAway}, GK:${meta.totalGk}).`);

        updateUploadUI();
        renderMappingsAndPreviews();
        addLog(`KIT SCAN: ${kitFolders.length} kit folder(s) found in "${akrState.zipFile.filename}" (H:${meta.totalHome}, A:${meta.totalAway}, G:${meta.totalGk}).`, 'ok');
        for (const w of meta.warnings) addLog(`KIT SCAN WARN: ${w}`, 'warn');
        showToast(`Ditemukan ${kitFolders.length} folder kit jersey!`, 'ok');
      } catch (err) {
        setStep('extractZip', 'Error');
        setProgress(0, `Error: ${err.message}`);
        addLog(`Kit ZIP scan error: ${err.message}`, 'err');
        showToast(err.message, 'err');
      } finally {
        akrState.isBusy = false;
        updateButtons();
      }
    });

    $('akrAutoMatchBtn')?.addEventListener('click', async () => {
      if (!akrState.teams.length || !akrState.kitFolders.length || akrState.isBusy) return;
      akrState.isBusy = true;
      updateButtons();
      try {
        setStep('matchKits', 'Processing');
        setProgress(40, 'Matching kit folders against PES 2021 team identities...');
        await yieldUI();

        akrState.mappings = buildKitMappings(akrState.teams, akrState.kitFolders, akrState.refMappings);
        akrState.mappingReady = true;
        setStep('matchKits', 'Completed');
        setStep('relink', 'Waiting');
        setStep('packZip', 'Waiting');

        const ready = akrState.mappings.filter((r) => r.status === 'READY' || r.status === 'PARTIAL').length;
        const amb = akrState.mappings.filter((r) => r.status === 'AMBIGUOUS').length;
        setProgress(100, `Matching selesai: ${ready}/${akrState.mappings.length} team cocok (${amb} ambiguous). Periksa preview lalu jalankan Relinking.`);

        invalidateOutput();
        renderMappingsAndPreviews();
        addLog(`KIT MATCHING: ${ready}/${akrState.mappings.length} teams matched (${amb} ambiguous).`, 'ok');
        showToast(`Auto Matching selesai: ${ready} team cocok.`, 'ok');
      } catch (err) {
        setStep('matchKits', 'Error');
        showToast(err.message, 'err');
      } finally {
        akrState.isBusy = false;
        updateButtons();
      }
    });

    $('akrStartRelinkBtn')?.addEventListener('click', runAutoKitRelinking);

    $('akrDownloadZipBtn')?.addEventListener('click', () => {
      if (!akrState.output) return;
      downloadBlob(akrState.output.zipBytes, akrState.output.zipFilename, 'application/zip');
      addLog(`Downloaded relinked kit ZIP: "${akrState.output.zipFilename}"`, 'ok');
    });

    $('akrExportJsonBtn')?.addEventListener('click', () => {
      if (!akrState.output) return;
      downloadBlob(akrState.output.reportJson, 'Kit_Relink_Report.json', 'application/json');
      addLog('Exported Kit_Relink_Report.json', 'ok');
    });
  }

  window.AutoKitRelinker = {
    version: '5.1.0',
    buildKitOrderFiles,
    getState: () => akrState,
    inspectPngBinary,
    parsePes21TedForKits,
    scanKitCollectionZip,
    buildKitMappings,
    makeSafeKitPngName,
    buildLinkedTedCopy,
    extractZipBytes,
    recomputeMappingStatuses,
    sanitizeCodename,
    parseReferenceMappingsFromZip,
    renderKitSlotPreviewHtml,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireEvents);
  } else {
    wireEvents();
  }
})();
