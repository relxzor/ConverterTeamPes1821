/*!
 * PES 2018 Team Convert PES 2021 — PES Player Studio v5.0.0
 * Unified All-in-One Conversion Session & Pipeline Orchestrator
 * Copyright (c) 2026 Relxzor & Figo Patch. All Rights Reserved.
 *
 * Connects Team Conversion, Auto Player Editor, Face Relinker, Miniface Relinker,
 * Enhanced Face Quality (FTEX DXT5), Auto Kit Relinker, and StatCheck into one
 * real, validated, resumable 13-stage pipeline with shared session state.
 */

(() => {
  const $ = (id) => document.getElementById(id);
  const yieldUI = () => new Promise((r) => setTimeout(r, 0));

  const STAGES = [
    { id: 'read18',    label: 'Reading PES18 Reference',      weight: 5 },
    { id: 'read21',    label: 'Reading PES21 Target Team',    weight: 5 },
    { id: 'convert',   label: 'Converting Team Data',         weight: 10 },
    { id: 'autoEdit',  label: 'Editing Player Attributes',    weight: 12 },
    { id: 'idMap',     label: 'Building Player ID Mapping',   weight: 5 },
    { id: 'scanFace',  label: 'Scanning Face Collection',     weight: 12 },
    { id: 'relinkFace',label: 'Relinking Player Faces',       weight: 12 },
    { id: 'relinkMini',label: 'Relinking Minifaces',          weight: 6 },
    { id: 'enhance',   label: 'Enhancing Face Quality',       weight: 8 },
    { id: 'scanKit',   label: 'Scanning Kit Collection',      weight: 7 },
    { id: 'relinkKit', label: 'Relinking Team Kits',          weight: 7 },
    { id: 'validate',  label: 'Validating Final Output',      weight: 6 },
    { id: 'packOut',   label: 'Generating Download Files',    weight: 5 },
  ];

  const session = {
    version: '5.0.0',
    startedAt: null,
    completedAt: null,
    isRunning: false,
    failedStageId: null,

    // Raw uploaded inputs (NEVER mutated)
    inputs: {
      pes18: null,    // { filename, size, bytes, parsedTeam, teamName, teamId, playerCount, hashVerified }
      pes21: null,    // { filename, size, bytes, parsedTeam, teamName, teamId, playerCount, hashVerified }
      faceZip: null,  // { filename, size, bytes }
      kitZip: null,   // { filename, size, bytes }
    },

    // Real-time stage state
    stages: Object.fromEntries(STAGES.map((s) => [s.id, { status: 'Waiting', detail: '', ms: 0, error: null }])),
    progressPct: 0,
    filesProcessed: 0,
    liveLogs: [],
    warnings: [],
    errors: [],

    // Intermediate unified data passed stage -> stage
    convertedTed: null,       // Step 3 compileToPes21 result
    autoEditResult: null,     // Step 4 AutoPlayerEditor.run result
    playerIdMap: [],          // Step 5 single source of truth [{ pes18Id, pes21Id, pes18Name, pes21OriginalName, updatedName, matchMethod, status, record }]
    faceScan: null,           // Step 6 { faceDb, minifaces, meta, extractedCount }
    faceMappings: [],         // Step 7 mappings bound to playerIdMap
    faceRelinkItems: [],      // Step 7 relinked & verified face folders (standard)
    enhancedFaceItems: [],    // Step 9 DXT5 enhanced face folders (if gamma < 1)
    minifaceItems: [],        // Step 8 relinked DDS minifaces
    faceFixAppliedCount: 0,
    kitScan: null,            // Step 10 { kitFolders, kitByKey, refMappings, meta }
    kitMappings: [],          // Step 11 kit matching rows
    kitRelinkResult: null,    // Step 11 relinked kit artifacts
    finalTedBytes: null,      // Final validated PES21 .TED (after AutoEdit + FaceFix + KitLink)
    finalTedFilename: '',
    finalTedSha256: '',
    statCheckResult: null,    // Step 12 StatCheck.compare result

    // Final validated downloadable artifacts
    outputs: {
      ted: null,              // { filename, bytes, size, sha256 }
      facesZip: null,         // { filename, bytes, size, count }
      minifacesZip: null,     // { filename, bytes, size, count }
      enhancedFacesZip: null, // { filename, bytes, size, count, gamma, enhancedTextures }
      kitsZip: null,          // { filename, bytes, size, home, away, gk }
      completeZip: null,      // { filename, bytes, size, entryCount }
      reportJson: null,       // { filename, text, size }
    },
  };

  window.ConversionSession = session;

  /* =========================================================================
     1. LIVE LOGGING & REAL PROGRESS VISUALIZATION
     ========================================================================= */

  function pushLiveLog(msg, level = 'info') {
    const ts = new Date().toTimeString().slice(0, 8);
    session.liveLogs.unshift({ ts, msg, level });
    if (session.liveLogs.length > 400) session.liveLogs.length = 400;
    if (level === 'warn') session.warnings.push(`[${ts}] ${msg}`);
    if (level === 'err') session.errors.push(`[${ts}] ${msg}`);

    if (typeof addLog === 'function') addLog(`[v5] ${msg}`, level);

    const box = $('v5LiveLog');
    if (box) {
      box.innerHTML = session.liveLogs
        .slice(0, 120)
        .map((l) => `<div class="log-line ${l.level}">[${l.ts}] ${escapeHtml(l.msg)}</div>`)
        .join('');
    }
    const cnt = $('v5LogCount');
    if (cnt) cnt.textContent = `${session.liveLogs.length} events`;
  }

  function computeOverallPct() {
    let totalW = 0;
    let doneW = 0;
    for (const s of STAGES) {
      totalW += s.weight;
      const st = session.stages[s.id].status;
      if (st === 'Completed' || st === 'Skipped') doneW += s.weight;
      else if (st === 'Processing') doneW += s.weight * 0.45;
    }
    return Math.round((doneW / totalW) * 100);
  }

  function setStage(id, status, detail = '', ms = 0, error = null) {
    session.stages[id] = { status, detail, ms, error };
    session.progressPct = computeOverallPct();
    renderPipelineUI();
  }

  function renderPipelineUI(headlineText) {
    const fill = $('v5ProgressFill');
    const pct = $('v5ProgressPct');
    const filesEl = $('v5FilesCounter');
    const statusHead = $('v5ProgressHeadline');
    if (fill) fill.style.width = `${session.progressPct}%`;
    if (pct) pct.textContent = `${session.progressPct}%`;
    if (filesEl) filesEl.textContent = `${session.filesProcessed} file(s) processed`;
    if (statusHead && headlineText !== undefined) statusHead.textContent = headlineText;

    const list = $('v5StagesGrid');
    if (!list) return;
    list.innerHTML = STAGES.map((s, idx) => {
      const info = session.stages[s.id];
      const cls =
        info.status === 'Completed' ? 'ok' :
        info.status === 'Processing' ? 'run' :
        info.status === 'Error' ? 'err' :
        info.status === 'Skipped' ? 'skip' : 'wait';
      const rightText = info.status === 'Completed' && info.ms ? `Done (${Math.round(info.ms)}ms)` : info.status;
      return `
        <div class="v5-stage-card ${cls}">
          <div class="v5-stage-top">
            <span class="v5-stage-num">${String(idx + 1).padStart(2, '0')}</span>
            <span class="v5-stage-name">${s.label}</span>
            <strong class="mono v5-stage-state">${escapeHtml(rightText)}</strong>
          </div>
          ${info.detail ? `<div class="v5-stage-detail">${escapeHtml(info.detail)}</div>` : ''}
        </div>
      `;
    }).join('');
  }

  function resetAllStages() {
    for (const s of STAGES) {
      session.stages[s.id] = { status: 'Waiting', detail: '', ms: 0, error: null };
    }
    session.progressPct = 0;
    session.filesProcessed = 0;
    session.failedStageId = null;
    session.warnings = [];
    session.errors = [];
    session.outputs = {
      ted: null, facesZip: null, minifacesZip: null,
      enhancedFacesZip: null, kitsZip: null, completeZip: null, reportJson: null,
    };
    renderPipelineUI('Siap menjalankan Complete Conversion.');
    renderOutputCenter();
  }

  /* =========================================================================
     2. UPLOAD HANDLERS & VALIDATION INDICATORS (4 DASHBOARD UPLOAD SECTIONS)
     ========================================================================= */

  function hasValidZipEocd(bytes) {
    if (!bytes || bytes.length < 22) return false;
    const minOff = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
        return true;
      }
    }
    return false;
  }

  function updateUploadCards() {
    const p18 = session.inputs.pes18;
    const p21 = session.inputs.pes21;
    const fz = session.inputs.faceZip;
    const kz = session.inputs.kitZip;

    const setBadge = (id, text, cls) => {
      const el = $(id);
      if (!el) return;
      el.textContent = text;
      el.className = `v5-valid-pill ${cls}`;
    };

    if (p18) {
      setBadge('v5Badge18', p18.hashVerified ? 'VERIFIED PES18' : 'LOADED PES18', 'ok');
      $('v5Meta18').innerHTML =
        `<strong>${escapeHtml(p18.filename)}</strong> (${formatBytes(p18.size)})<br>` +
        `Team: <span class="accent">${escapeHtml(p18.teamName)}</span> • ID <span class="mono">${p18.teamId}</span> • ${p18.playerCount} pemain`;
      $('v5Card18')?.classList.add('loaded');
    } else {
      setBadge('v5Badge18', 'REQUIRED', 'req');
      $('v5Meta18').textContent = 'Drop atau klik untuk upload file .TED tim PES 2018 asli.';
      $('v5Card18')?.classList.remove('loaded');
    }

    if (p21) {
      setBadge('v5Badge21', p21.hashVerified ? 'VERIFIED PES21' : 'LOADED PES21', 'ok');
      $('v5Meta21').innerHTML =
        `<strong>${escapeHtml(p21.filename)}</strong> (${formatBytes(p21.size)})<br>` +
        `Target: <span class="accent">${escapeHtml(p21.teamName)}</span> • ID <span class="mono">${p21.teamId}</span> • ${p21.playerCount} slot`;
      $('v5Card21')?.classList.add('loaded');
    } else {
      setBadge('v5Badge21', 'REQUIRED', 'req');
      $('v5Meta21').textContent = 'Drop atau klik untuk upload file .TED tim PES 2021 target.';
      $('v5Card21')?.classList.remove('loaded');
    }

    if (fz) {
      setBadge('v5BadgeFaceZip', 'ZIP VALID', 'ok');
      $('v5MetaFaceZip').innerHTML =
        `<strong>${escapeHtml(fz.filename)}</strong> (${formatBytes(fz.size)})<br>` +
        (session.faceScan
          ? `<span style="color:#4ade80">${session.faceScan.faceDb.size} Face Folders • ${session.faceScan.minifaces.size} DDS Minifaces</span>`
          : 'Siap dipindai untuk Face FPK/FMDL & Miniface DDS.');
      $('v5CardFaceZip')?.classList.add('loaded');
    } else {
      setBadge('v5BadgeFaceZip', 'OPTIONAL', 'opt');
      $('v5MetaFaceZip').textContent = 'Drop atau klik untuk upload ZIP koleksi Face + Miniface DDS PES 18.';
      $('v5CardFaceZip')?.classList.remove('loaded');
    }

    if (kz) {
      setBadge('v5BadgeKitZip', 'ZIP VALID', 'ok');
      $('v5MetaKitZip').innerHTML =
        `<strong>${escapeHtml(kz.filename)}</strong> (${formatBytes(kz.size)})<br>` +
        (session.kitScan
          ? `<span style="color:#4ade80">${session.kitScan.kitFolders.length} Kit Folders (H:${session.kitScan.meta.totalHome} A:${session.kitScan.meta.totalAway} G:${session.kitScan.meta.totalGk})</span>`
          : 'Siap dipindai untuk home.png, away.png, gk.png & codename.');
      $('v5CardKitZip')?.classList.add('loaded');
    } else {
      setBadge('v5BadgeKitZip', 'OPTIONAL', 'opt');
      $('v5MetaKitZip').textContent = 'Drop atau klik untuk upload ZIP koleksi Kits (home.png, away.png, gk.png).';
      $('v5CardKitZip')?.classList.remove('loaded');
    }

    // Topbar donor indicator sync
    const donorBtn = $('donorStatusBtn');
    const donorText = $('donorStatusText');
    if (donorText) {
      donorText.textContent = p21 ? `PES21 Target: ${p21.teamName} (ID ${p21.teamId})` : 'PES21 Target: Not Loaded';
    }
    donorBtn?.classList.toggle('ok-border', !!p21);
    donorBtn?.classList.toggle('warn-border', !p21);

    // Enable Start Complete Conversion when both required .TED files are loaded
    const startBtn = $('v5StartConversionBtn');
    const resumeBtn = $('v5ResumeBtn');
    if (startBtn) startBtn.disabled = session.isRunning || !(p18 && p21);
    if (resumeBtn) {
      resumeBtn.classList.toggle('hidden', !session.failedStageId || session.isRunning);
      resumeBtn.disabled = session.isRunning || !session.failedStageId;
    }
  }

  async function handleUploadPes18(file) {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const unmasked = unmaskTedBinary(bytes);
      if (unmasked.version !== 'PES18') {
        throw new Error(`File "${file.name}" adalah ${unmasked.version}. Upload file PES 2018 (.ted) di slot ini.`);
      }
      const parsed = parseTedToUniversal(unmasked, file.name);
      session.inputs.pes18 = {
        filename: file.name,
        size: bytes.length,
        bytes,
        unmasked,
        parsedTeam: parsed,
        teamName: parsed.teamName,
        teamId: parsed.teamId,
        playerCount: parsed.players.length,
        hashVerified: unmasked.hashVerified,
      };
      resetAllStages();
      updateUploadCards();
      pushLiveLog(`PES18 loaded: "${file.name}" — ${parsed.teamName} (ID ${parsed.teamId}, ${parsed.players.length} pemain).`, 'ok');
      showToast(`PES18 Reference dimuat: ${parsed.teamName}`, 'ok');
    } catch (err) {
      pushLiveLog(`PES18 upload gagal: ${err.message}`, 'err');
      showToast(err.message, 'err');
    }
  }

  async function handleUploadPes21(file) {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const unmasked = unmaskTedBinary(bytes);
      if (unmasked.version !== 'PES21') {
        throw new Error(`File "${file.name}" adalah ${unmasked.version}. Upload file PES 2021 (.ted) di slot ini.`);
      }
      const parsed = parseTedToUniversal(unmasked, file.name);
      session.inputs.pes21 = {
        filename: file.name,
        size: bytes.length,
        bytes,
        unmasked,
        parsedTeam: parsed,
        teamName: parsed.teamName,
        teamId: parsed.teamId,
        playerCount: parsed.players.length,
        hashVerified: unmasked.hashVerified,
      };
      resetAllStages();
      updateUploadCards();
      pushLiveLog(`PES21 Target loaded: "${file.name}" — ${parsed.teamName} (ID ${parsed.teamId}, ${parsed.players.length} slot).`, 'ok');
      showToast(`PES21 Target dimuat: ${parsed.teamName}`, 'ok');
    } catch (err) {
      pushLiveLog(`PES21 upload gagal: ${err.message}`, 'err');
      showToast(err.message, 'err');
    }
  }

  async function handleUploadFaceZip(file) {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!hasValidZipEocd(bytes)) {
        throw new Error(`"${file.name}" bukan arsip .ZIP yang valid.`);
      }
      session.inputs.faceZip = { filename: file.name, size: bytes.length, bytes };
      session.faceScan = null;
      if (!session.failedStageId) resetAllStages();
      updateUploadCards();
      pushLiveLog(`Face + Miniface ZIP loaded: "${file.name}" (${formatBytes(bytes.length)}).`, 'ok');
      showToast(`Face + Miniface ZIP dimuat (${formatBytes(bytes.length)})`, 'ok');
    } catch (err) {
      pushLiveLog(`Face ZIP upload gagal: ${err.message}`, 'err');
      showToast(err.message, 'err');
    }
  }

  async function handleUploadKitZip(file) {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!hasValidZipEocd(bytes)) {
        throw new Error(`"${file.name}" bukan arsip .ZIP yang valid.`);
      }
      session.inputs.kitZip = { filename: file.name, size: bytes.length, bytes };
      session.kitScan = null;
      if (!session.failedStageId) resetAllStages();
      updateUploadCards();
      pushLiveLog(`Kits Collection ZIP loaded: "${file.name}" (${formatBytes(bytes.length)}).`, 'ok');
      showToast(`Kits ZIP dimuat (${formatBytes(bytes.length)})`, 'ok');
    } catch (err) {
      pushLiveLog(`Kit ZIP upload gagal: ${err.message}`, 'err');
      showToast(err.message, 'err');
    }
  }

  /* =========================================================================
     3. UNIFIED 13-STAGE CONVERSION PIPELINE (RESUMABLE + STRICT VALIDATION)
     ========================================================================= */

  function getDashboardOptions() {
    return {
      statPreset: $('v5StatPreset')?.value || $('statPresetSelect')?.value || 'realistic',
      enhanceGamma: Number($('v5EnhanceGamma')?.value || 0.9),
      syncAppearance: $('v5SyncAppearance') ? $('v5SyncAppearance').checked : true,
      extraMode: $('v5ExtraMode')?.value || $('optExtraPlayers')?.value || 'fit',
      includeSiderKitserver: true,
      liveCpkLayout: true,
    };
  }

  async function runUnifiedConversion(resumeFromStageId = null) {
    if (session.isRunning) return;
    if (!session.inputs.pes18 || !session.inputs.pes21) {
      return showToast('Upload PES18 Original Team (.TED) dan PES21 Target Team (.TED) terlebih dahulu!', 'warn');
    }

    // Verify all required engines exist (catches any missing module immediately)
    if (!window.AutoPlayerEditor?.run) {
      return showToast('Error: Modul AutoPlayerEditor tidak dimuat!', 'err');
    }
    if (!window.AutoFaceRelinker?.extractZipArchive || !window.AutoFaceRelinker?.relinkFaceFolder) {
      return showToast('Error: Modul AutoFaceRelinker tidak lengkap!', 'err');
    }
    if (!window.AutoKitRelinker?.scanKitCollectionZip || !window.AutoKitRelinker?.buildKitMappings) {
      return showToast('Error: Modul AutoKitRelinker tidak lengkap!', 'err');
    }

    session.isRunning = true;
    const startIdx = resumeFromStageId ? Math.max(0, STAGES.findIndex((s) => s.id === resumeFromStageId)) : 0;
    if (startIdx === 0) {
      session.startedAt = new Date().toISOString();
      session.completedAt = null;
      session.liveLogs = [];
      resetAllStages();
      pushLiveLog('Memulai PES Player Studio v5.0 Complete Conversion Pipeline...', 'info');
    } else {
      session.failedStageId = null;
      pushLiveLog(`Melanjutkan pipeline dari stage "${STAGES[startIdx].label}"...`, 'info');
    }

    updateUploadCards();
    const opts = getDashboardOptions();
    const shouldRun = (id) => STAGES.findIndex((s) => s.id === id) >= startIdx;

    const runStage = async (id, fn) => {
      if (!shouldRun(id)) return;
      const stageMeta = STAGES.find((s) => s.id === id);
      const t0 = performance.now();
      setStage(id, 'Processing', 'Sedang berjalan...');
      renderPipelineUI(`Stage ${STAGES.indexOf(stageMeta) + 1}/${STAGES.length}: ${stageMeta.label}...`);
      await yieldUI();
      try {
        const res = await fn();
        const ms = performance.now() - t0;
        const status = res?.skipped ? 'Skipped' : 'Completed';
        setStage(id, status, res?.detail || '', ms, null);
      } catch (err) {
        const ms = performance.now() - t0;
        session.failedStageId = id;
        setStage(id, 'Error', err.message, ms, err.message);
        pushLiveLog(`STAGE GAGAL [${stageMeta.label}]: ${err.message}`, 'err');
        throw err;
      }
    };

    try {
      // STAGE 1: Reading PES18 Reference
      await runStage('read18', async () => {
        const p18 = session.inputs.pes18;
        const check = unmaskTedBinary(p18.bytes);
        if (check.version !== 'PES18') throw new Error('File sumber bukan PES 2018.');
        p18.unmasked = check;
        p18.parsedTeam = parseTedToUniversal(check, p18.filename);
        p18.afrTeam = window.AutoFaceRelinker.readTedTeamPlayers(p18.bytes, p18.filename);
        session.filesProcessed++;
        pushLiveLog(`Stage 1 OK: ${p18.teamName} (ID ${p18.teamId}, ${p18.playerCount} pemain PES18).`, 'ok');
        return { detail: `${p18.teamName} • ${p18.playerCount} pemain` };
      });

      // STAGE 2: Reading PES21 Target Team
      await runStage('read21', async () => {
        const p21 = session.inputs.pes21;
        const check = unmaskTedBinary(p21.bytes);
        if (check.version !== 'PES21') throw new Error('File target bukan PES 2021.');
        p21.unmasked = check;
        p21.parsedTeam = parseTedToUniversal(check, p21.filename);
        session.filesProcessed++;
        pushLiveLog(`Stage 2 OK: Target ${p21.teamName} (ID ${p21.teamId}, ${p21.playerCount} slot PES21).`, 'ok');
        return { detail: `${p21.teamName} (ID ${p21.teamId}) • ${p21.playerCount} slot` };
      });

      // STAGE 3: Converting Team Data (PES18 -> PES21 via existing compileToPes21 in Replace Mode)
      await runStage('convert', async () => {
        const p18 = session.inputs.pes18;
        const p21 = session.inputs.pes21;
        const donorObj = {
          filename: p21.filename,
          version: 'PES21',
          headerRaw: new Uint8Array(p21.unmasked.headerRaw),
          rot: p21.unmasked.rot,
          hashVerified: p21.unmasked.hashVerified,
          decrypted: new Uint8Array(p21.unmasked.decrypted),
        };
        const teamCopy = { ...p18.parsedTeam, targetTeamId: p21.teamId };
        const convOpts = {
          updateStats: true,
          keepPlayerId: true,
          convertKits: true,
          autoRelink: false,
          patchKitBitfields: true,
          extraMode: opts.extraMode,
          remapPlayerIds: false,
          playerIdBase: 1048576,
          statPreset: opts.statPreset,
          strictPadding: true,
          fixNumbers: true,
          keepAppearance: opts.syncAppearance,
        };
        session.convertedTed = compileToPes21(teamCopy, donorObj, convOpts, p21.teamId);
        session.filesProcessed++;
        const dropMsg = session.convertedTed.droppedPlayers?.length
          ? ` | Dropped surplus: ${session.convertedTed.droppedPlayers.join(', ')}`
          : '';
        pushLiveLog(
          `Stage 3 OK: Team converted (${session.convertedTed.playerCount} pemain, Target ID ${p21.teamId}, preset ${opts.statPreset})${dropMsg}.`,
          session.convertedTed.droppedPlayers?.length ? 'warn' : 'ok'
        );
        return { detail: `${session.convertedTed.playerCount} pemain • Team ID ${p21.teamId}` };
      });

      // STAGE 4: Editing Player Attributes (AutoPlayerEditor v4.1)
      await runStage('autoEdit', async () => {
        const res = window.AutoPlayerEditor.run(
          session.inputs.pes18.bytes,
          session.convertedTed.bytes,
          { syncAppearance: opts.syncAppearance }
        );
        const outName = session.convertedTed.filename.replace(/\.ted$/i, '') + '_v5.ted';
        session.autoEditResult = { ...res, outputFilename: outName };
        session.finalTedBytes = new Uint8Array(res.bytes);
        session.finalTedFilename = outName;
        session.finalTedSha256 = res.sha256Hex;

        // Sync directly into AutoPlayerEditor UI!
        if (typeof window.AutoPlayerEditor.loadFromSession === 'function') {
          window.AutoPlayerEditor.loadFromSession(session.autoEditResult);
        }

        const s = res.summary;
        pushLiveLog(
          `Stage 4 OK: Auto Edit selesai (EDITED:${s.edited}, NOT EDITED:${s.notEdited}, WARNING:${s.warnings}, ERROR:${s.errors}).`,
          s.errors ? 'warn' : 'ok'
        );
        return { detail: `${s.edited}/${s.total} diedit • ${s.warnings} warning` };
      });

      // STAGE 5: Building Unified Player ID Mapping (Single Source of Truth!)
      await runStage('idMap', async () => {
        const recs = session.autoEditResult?.records || [];
        if (!recs.length) throw new Error('Auto Edit tidak menghasilkan record pemain.');

        session.playerIdMap = recs.map((r, idx) => ({
          slot: idx,
          pes18Id: r.pes18PlayerId || null,
          pes21Id: r.pes21PlayerId,
          pes18Name: r.pes18ReferenceName || '-',
          pes21OriginalName: r.pes21OriginalName || '-',
          updatedName: r.updatedName || r.pes21OriginalName || '-',
          position: r.updatedPosition || '-',
          matchMethod: r.matchMethod || 'Auto Edit',
          matchingIdentifier: r.matchingIdentifier || '',
          status: r.status,
          record: r,
        }));

        const mappedCnt = session.playerIdMap.filter((m) => m.pes18Id).length;
        pushLiveLog(`Stage 5 OK: Unified Player ID Map terbangun (${mappedCnt}/${session.playerIdMap.length} pemain PES18 -> PES21).`, 'ok');
        return { detail: `${mappedCnt}/${session.playerIdMap.length} ID pairs locked` };
      });

      // STAGE 6: Scanning Face Collection + Minifaces ZIP
      await runStage('scanFace', async () => {
        if (!session.inputs.faceZip) {
          session.faceScan = null;
          session.faceMappings = [];
          session.faceRelinkItems = [];
          session.minifaceItems = [];
          session.enhancedFaceItems = [];
          pushLiveLog('Stage 6 Skipped: Tidak ada Face + Miniface ZIP yang diupload.', 'warn');
          return { skipped: true, detail: 'Tidak ada ZIP diupload' };
        }

        const extracted = await window.AutoFaceRelinker.extractZipArchive(
          session.inputs.faceZip.bytes,
          (done, total) => {
            renderPipelineUI(`Stage 6/13: Extracting Face ZIP (${done} / ${total} entries)...`);
          }
        );
        const { faceDb, meta } = await window.AutoFaceRelinker.scanFaceCollectionFiles(extracted);
        const minifaces = window.AutoFaceRelinker.collectMinifaces(extracted, faceDb, meta.warnings);

        session.faceScan = { faceDb, minifaces, meta, extractedCount: extracted.length };
        session.filesProcessed += extracted.length;
        updateUploadCards();
        pushLiveLog(`Stage 6 OK: Ditemukan ${faceDb.size} folder face & ${minifaces.size} miniface DDS dari ${extracted.length} file.`, 'ok');
        for (const w of meta.warnings.slice(0, 15)) pushLiveLog(`Face Scan Warning: ${w}`, 'warn');
        return { detail: `${faceDb.size} faces • ${minifaces.size} DDS minifaces` };
      });

      // STAGE 7: Relinking Player Faces (using Stage 5 playerIdMap directly!)
      await runStage('relinkFace', async () => {
        if (!session.faceScan) {
          return { skipped: true, detail: 'Dilewati (no Face ZIP)' };
        }
        await rebuildFacesFromSession(opts, false);
        const okCnt = session.faceRelinkItems.filter((x) => x.ok).length;
        const missCnt = session.faceMappings.filter((x) => x.status === 'FACE NOT FOUND').length;
        return { detail: `${okCnt} face direlink • ${missCnt} missing` };
      });

      // STAGE 8: Relinking Minifaces (using Stage 5 playerIdMap directly!)
      await runStage('relinkMini', async () => {
        if (!session.faceScan) {
          return { skipped: true, detail: 'Dilewati (no Face ZIP)' };
        }
        const { minifaces } = session.faceScan;
        const miniList = [];
        let linked = 0;

        for (const row of session.faceMappings) {
          const origId = row.originalFaceId || (row.pes18Id ? String(row.pes18Id) : null);
          const found = origId ? (minifaces.get(origId) || minifaces.get(String(row.pes18Id))) : null;
          if (found) {
            const validDds = window.AutoFaceRelinker.isDds(found.data);
            miniList.push({
              pes18Id: origId,
              pes21Id: row.pes21Id,
              playerName: row.playerName,
              sourcePath: found.path,
              liveCpkPath: `common/render/symbol/player/player_${row.pes21Id}.dds`,
              byIdPath: `${row.pes21Id}.dds`,
              size: found.data.length,
              data: new Uint8Array(found.data),
              validDds,
              status: validDds ? 'RELINKED' : 'INVALID DDS',
            });
            if (validDds) {
              linked++;
              session.filesProcessed++;
            }
          } else {
            miniList.push({
              pes18Id: origId || '-',
              pes21Id: row.pes21Id,
              playerName: row.playerName,
              sourcePath: '-',
              liveCpkPath: '-',
              byIdPath: '-',
              size: 0,
              data: null,
              validDds: false,
              status: 'MISSING',
            });
          }
        }

        session.minifaceItems = miniList;
        pushLiveLog(`Stage 8 OK: ${linked}/${miniList.length} miniface DDS berhasil direlink & divalidasi.`, linked ? 'ok' : 'warn');
        return { detail: `${linked}/${miniList.length} DDS minifaces` };
      });

      // STAGE 9: Enhancing Face Quality (FTEX DXT5 Skin Enhancement)
      await runStage('enhance', async () => {
        if (!session.faceScan || !session.faceRelinkItems.some((x) => x.ok)) {
          session.enhancedFaceItems = [];
          return { skipped: true, detail: 'Tidak ada face untuk di-enhance' };
        }
        const gamma = opts.enhanceGamma;
        if (!(gamma < 1)) {
          session.enhancedFaceItems = [];
          pushLiveLog('Stage 9 Skipped: Enhanced Face Quality diset ke Off (Original Texture).', 'info');
          return { skipped: true, detail: 'Mode Original (Gamma 1.0)' };
        }

        const enhancedItems = [];
        let enhancedTexCount = 0;
        let fallbackTexCount = 0;
        const okFaces = session.faceRelinkItems.filter((x) => x.ok);

        for (let i = 0; i < okFaces.length; i++) {
          const item = okFaces[i];
          renderPipelineUI(`Stage 9/13: Enhancing Face Quality (${i + 1} / ${okFaces.length}: ${item.playerName})...`);
          await yieldUI();

          const clonedFiles = [];
          let itemEnhanced = 0;
          for (const f of item.relinkedFiles) {
            if (window.AutoFaceRelinker.FACE_SKIN_RE.test(f.relPath)) {
              try {
                const brightened = await window.AutoFaceRelinker.brightenFtex(f.data, gamma);
                clonedFiles.push({ relPath: f.relPath, data: brightened, enhanced: true });
                enhancedTexCount++;
                itemEnhanced++;
                session.filesProcessed++;
              } catch (err) {
                clonedFiles.push({ relPath: f.relPath, data: new Uint8Array(f.data), enhanced: false });
                fallbackTexCount++;
                pushLiveLog(`Enhance fallback [${item.playerName} / ${f.relPath}]: ${err.message}`, 'warn');
              }
            } else {
              clonedFiles.push({ relPath: f.relPath, data: new Uint8Array(f.data), enhanced: false });
            }
          }
          enhancedItems.push({ ...item, relinkedFiles: clonedFiles, enhancedTexCount: itemEnhanced, gamma });
        }

        session.enhancedFaceItems = enhancedItems;
        pushLiveLog(`Stage 9 OK: Enhanced Face Quality (gamma ${gamma}) memproses ${enhancedTexCount} tekstur kulit FTEX (${fallbackTexCount} fallback).`, 'ok');
        return { detail: `${enhancedTexCount} FTEX enhanced (gamma ${gamma})` };
      });

      // STAGE 10: Scanning Kit Collection ZIP
      await runStage('scanKit', async () => {
        if (!session.inputs.kitZip) {
          session.kitScan = null;
          session.kitMappings = [];
          session.kitRelinkResult = null;
          pushLiveLog('Stage 10 Skipped: Tidak ada Kits Collection ZIP yang diupload.', 'warn');
          return { skipped: true, detail: 'Tidak ada ZIP diupload' };
        }

        const extracted = await window.AutoKitRelinker.extractZipBytes(
          session.inputs.kitZip.bytes,
          (done, total) => {
            renderPipelineUI(`Stage 10/13: Extracting Kits ZIP (${done} / ${total})...`);
          }
        );
        const { kitFolders, refMappings, meta } = await window.AutoKitRelinker.scanKitCollectionZip(extracted);
        const kitByKey = new Map(kitFolders.map((k) => [k.key, k]));
        session.kitScan = { kitFolders, kitByKey, refMappings, meta };
        session.filesProcessed += extracted.length;
        updateUploadCards();
        pushLiveLog(`Stage 10 OK: Ditemukan ${kitFolders.length} folder kit (Home:${meta.totalHome}, Away:${meta.totalAway}, GK:${meta.totalGk}).`, 'ok');
        return { detail: `${kitFolders.length} folder (H:${meta.totalHome} A:${meta.totalAway} G:${meta.totalGk})` };
      });

      // STAGE 11: Relinking Team Kits (using converted PES21 team!)
      await runStage('relinkKit', async () => {
        if (!session.kitScan) {
          return { skipped: true, detail: 'Dilewati (no Kits ZIP)' };
        }
        await rebuildKitsFromSession(false);
        const kr = session.kitRelinkResult;
        if (!kr || !kr.matched) {
          return { detail: 'Tidak ditemukan folder kit cocok (pilih manual di halaman Kit Relinker)' };
        }
        return { detail: `${kr.codename} • H:${kr.homeCount} A:${kr.awayCount} G:${kr.gkCount}` };
      });

      // STAGE 12: Validating Final Output (SHA-256 + Independent StatCheck + Integrity)
      await runStage('validate', async () => {
        if (!session.finalTedBytes) throw new Error('Final PES21 .TED tidak terbentuk.');
        const verTed = unmaskTedBinary(session.finalTedBytes);
        if (verTed.version !== 'PES21' || !verTed.hashVerified || session.finalTedBytes.length !== 14820) {
          throw new Error('Validasi akhir SHA-256 / ukuran file PES21 .TED gagal!');
        }
        session.finalTedSha256 = bytesToHex(verTed.key);

        if (window.StatCheck?.compare) {
          session.statCheckResult = window.StatCheck.compare(session.inputs.pes18.bytes, session.finalTedBytes);
          const sc = session.statCheckResult;
          pushLiveLog(
            `Stage 12 StatCheck: ${sc.rows.length} pemain diverifikasi (${sc.compared - sc.bad}/${sc.compared} stat cocok persis).`,
            sc.bad ? 'warn' : 'ok'
          );
        }

        // Sync active team into script.js views (Team & Tactics, Relink ID, Database & Sider, Hex Inspector)
        if (window.TeamConverterEngine?.syncActiveSessionTeam) {
          window.TeamConverterEngine.syncActiveSessionTeam(session.finalTedBytes, session.finalTedFilename);
        }

        return { detail: `SHA-256 OK • ${session.statCheckResult ? `${session.statCheckResult.rows.length} pemain audited` : 'Binary OK'}` };
      });

      // STAGE 13: Generating Download Files (All 7 validated artifacts)
      await runStage('packOut', async () => {
        await buildAllDownloadOutputs(opts);
        session.completedAt = new Date().toISOString();
        const readyFiles = Object.values(session.outputs).filter(Boolean).length;
        pushLiveLog(`Stage 13 OK: ${readyFiles} file output berhasil dibuat & divalidasi.`, 'ok');
        return { detail: `${readyFiles} file output siap diunduh` };
      });

      renderPipelineUI(`Complete Conversion selesai! (${session.inputs.pes18.teamName} -> PES21 ID ${session.inputs.pes21.teamId})`);
      renderAllOutputPages();
      showToast('Complete Conversion v5.0 berhasil! Semua output siap diunduh.', 'ok');
      if (typeof showCopyrightOverlay3s === 'function') showCopyrightOverlay3s();
    } catch (err) {
      renderPipelineUI(`Pipeline berhenti pada error: ${err.message}`);
      renderAllOutputPages();
      showToast(`Conversion gagal: ${err.message}`, 'err');
    } finally {
      session.isRunning = false;
      updateUploadCards();
      renderOutputCenter();
    }
  }

  /* =========================================================================
     4. MODULAR REBUILDERS (USED BY PIPELINE & MANUAL OVERRIDES ON INFO PAGES)
     ========================================================================= */

  async function rebuildFacesFromSession(opts, alsoRebuildOutputs = true) {
    const { faceDb } = session.faceScan;
    window.AutoFaceRelinker.getState().faceDb = faceDb; // dipakai relinker untuk salin tekstur
    const faceRows = session.playerIdMap.map((pm) => {
      const fid = pm.pes18Id ? String(pm.pes18Id) : null;
      const hasFace = fid && faceDb.has(fid);
      return {
        pes21Id: pm.pes21Id,
        pes18Id: pm.pes18Id,
        playerName: pm.updatedName,
        pes18Name: pm.pes18Name,
        originalFaceId: hasFace ? fid : null,
        matchMethod: pm.matchMethod,
        manualOverride: false,
        status: hasFace ? 'READY' : (fid ? 'FACE NOT FOUND' : 'PLAYER NOT MATCHED'),
        note: hasFace ? `${faceDb.get(fid).fileCount} files (${faceDb.get(fid).ftexCount} .ftex)` : `Folder face ${fid || '-'} tidak ada di ZIP`,
      };
    });

    // Preserve any existing manual overrides if rebuilding from Face page
    if (alsoRebuildOutputs && session.faceMappings.length === faceRows.length) {
      session.faceMappings.forEach((oldRow, i) => {
        if (oldRow.manualOverride) {
          faceRows[i].originalFaceId = oldRow.originalFaceId;
          faceRows[i].manualOverride = true;
          faceRows[i].matchMethod = 'Manual Override';
          faceRows[i].status = oldRow.originalFaceId && faceDb.has(oldRow.originalFaceId) ? 'READY' : 'FACE NOT FOUND';
        }
      });
    }

    session.faceMappings = faceRows;
    const relinkItems = [];
    const targetIdsWithFace = new Set();

    for (let i = 0; i < faceRows.length; i++) {
      const row = faceRows[i];
      if (row.status !== 'READY' || !row.originalFaceId) continue;
      const faceEntry = faceDb.get(row.originalFaceId);
      try {
        const prepared = await window.AutoFaceRelinker.prepareFaceEntry(faceEntry);
        if (prepared.converted.length) pushLiveLog(`${row.playerName}: DDS ditukar ke FTEX (${prepared.converted.join(', ')})`, 'ok');
        if (prepared.failed.length) pushLiveLog(`${row.playerName}: DDS gagal ditukar: ${prepared.failed.join('; ')}`, 'warn');
        const res = window.AutoFaceRelinker.relinkFaceFolder(prepared.entry, String(row.pes21Id));
        const val = window.AutoFaceRelinker.verifyRelinkedFaceFiles(faceEntry, res.files, String(row.pes21Id), res.missing);
        relinkItems.push({
          ok: true,
          row,
          playerName: row.playerName,
          oldFaceId: row.originalFaceId,
          targetPlayerId: row.pes21Id,
          relinkedFiles: res.files,
          binaryChanges: res.changes,
          missingTextures: res.missing,
          validation: val,
          error: null,
        });
        targetIdsWithFace.add(row.pes21Id);
        session.filesProcessed += res.files.length;
        row.status = 'RELINKED';
        row.note = `Verified: ${val.verifiedFmdls} FMDL, ${val.ftexCount} .ftex${res.missing.length ? ` (${res.missing.length} missing tex)` : ''}`;
      } catch (err) {
        row.status = 'ERROR';
        row.note = err.message;
        relinkItems.push({
          ok: false,
          row,
          playerName: row.playerName,
          oldFaceId: row.originalFaceId,
          targetPlayerId: row.pes21Id,
          relinkedFiles: [],
          binaryChanges: [],
          missingTextures: [],
          validation: null,
          error: err.message,
        });
        pushLiveLog(`Face relink error [${row.playerName}]: ${err.message}`, 'err');
      }
      if (i % 4 === 0) await yieldUI();
    }

    session.faceRelinkItems = relinkItems;

    // Apply PES21 FaceFix (clears edited-face/hair flag 0x03 at +0xF4) directly to finalTedBytes so folder faces show up in-game!
    if (targetIdsWithFace.size > 0 && session.finalTedBytes) {
      const u = unmaskTedBinary(session.finalTedBytes);
      const dec = new Uint8Array(u.decrypted);
      let fixed = 0;
      const m21 = TED_CONST.PES21;
      for (let slot = 0; slot < m21.SQUAD_MAX; slot++) {
        const pid = readU32(dec, m21.SQUAD_PIDS + slot * 4);
        if (!pid || pid === 0xffffffff) break;
        if (!targetIdsWithFace.has(pid)) continue;
        const off = m21.PLAYERS_START + slot * m21.PLAYER_STRIDE + 0xf4;
        if (dec[off] & 0x03) {
          dec[off] &= ~0x03;
          fixed++;
        }
      }
      // Warna kulit badan mesti ikut pemain PES18 asal supaya sepadan dengan tekstur muka
      // (bait 0x21 dalam blok rupa: PES18 0xA1, PES21 0x11D; nilai 7 tiada dalam PES18/21)
      let skinChecked = 0;
      let skinFixed = 0;
      const players18 = session.inputs.pes18?.parsedTeam?.players || [];
      for (let slot = 0; slot < m21.SQUAD_MAX; slot++) {
        const pid = readU32(dec, m21.SQUAD_PIDS + slot * 4);
        if (!pid || pid === 0xffffffff) break;
        const row = faceRows.find((r) => r.status === 'RELINKED' && r.pes21Id === pid);
        const source = row && players18.find((p) => p.id === row.pes18Id);
        if (!source?.appearance60) continue;
        const off = m21.PLAYERS_START + slot * m21.PLAYER_STRIDE + 0x11d;
        let skin = source.appearance60[0x21] & 7;
        if (skin === 7) skin = 0;
        skinChecked++;
        if ((dec[off] & 7) !== skin) {
          dec[off] = (dec[off] & ~7) | skin;
          skinFixed++;
        }
      }
      if (skinChecked) pushLiveLog(`Warna kulit: ${skinChecked} pemain face disamakan dengan PES18 (${skinFixed} diperbetulkan).`, 'ok');
      if (fixed > 0 || skinFixed > 0) {
        const packed = packTedBinary(new Uint8Array(u.headerRaw), u.rot, dec);
        session.finalTedBytes = packed.bytes;
        session.finalTedSha256 = bytesToHex(packed.sha256);
        session.faceFixAppliedCount = fixed;
        if (fixed > 0) pushLiveLog(`FaceFix diterapkan pada ${fixed} pemain di .TED final agar face folder langsung tampil di PES 2021.`, 'ok');
      }
    }

    pushLiveLog(`Stage 7 OK: ${relinkItems.filter((x) => x.ok).length} face berhasil direlink & diverifikasi biner.`, 'ok');

    if (alsoRebuildOutputs) {
      await buildAllDownloadOutputs(opts || getDashboardOptions());
      renderAllOutputPages();
      renderOutputCenter();
      showToast('Face output berhasil diperbarui dari override manual!', 'ok');
    }
  }

  async function rebuildKitsFromSession(alsoRebuildOutputs = true) {
    const { kitFolders, kitByKey, refMappings } = session.kitScan;
    const tedTeam = window.AutoKitRelinker.parsePes21TedForKits(session.finalTedBytes, session.finalTedFilename);

    // If not already manually overridden, run Auto Kit Matching
    if (!alsoRebuildOutputs || !session.kitMappings.length) {
      session.kitMappings = window.AutoKitRelinker.buildKitMappings([tedTeam], kitFolders, refMappings);
    }

    const row = session.kitMappings[0];
    // ZIP hanya berisi satu folder kit: itu pasti kit untuk team ini, walau namanya berbeda
    if (row && !row.folderKey && kitFolders.length === 1) {
      row.folderKey = kitFolders[0].key;
      row.codename = kitFolders[0].codename;
      row.matchMethod = 'Satu folder kit dalam ZIP';
      row.status = 'READY';
      row.note = '';
      pushLiveLog(`Kit: nama folder "${kitFolders[0].folderName}" tidak sama dengan team, dipakai karena cuma satu folder.`, 'info');
    }
    if (!row || !row.folderKey || !kitByKey.has(row.folderKey)) {
      session.kitRelinkResult = { matched: false, row, team: tedTeam, homeCount: 0, awayCount: 0, gkCount: 0, missingCount: 3, zipEntries: [] };
      pushLiveLog(`Stage 11 Warning: Tidak ditemukan folder kit otomatis untuk "${tedTeam.teamName}" (status: ${row?.status || 'NOT MATCHED'}).`, 'warn');
      return;
    }

    const kf = kitByKey.get(row.folderKey);
    const code = window.AutoKitRelinker.sanitizeCodename(row.codename || tedTeam.shortName || tedTeam.teamName) || `TEAM_${tedTeam.teamId}`;
    const teamDirName = `${code}_ID${tedTeam.teamId}`;
    const kitZipEntries = [];
    const linkedNames = { home: null, away: null, gk: null, third: null };
    const writtenFiles = [];
    let homeCount = 0, awayCount = 0, gkCount = 0, missingCount = 0;

    const addSlot = (slotKey, suffix, ksSub) => {
      const kObj = kf.slots[slotKey];
      if (!kObj || !kObj.pngInfo.valid) {
        if (slotKey !== 'third') missingCount++;
        return;
      }
      const outPng = window.AutoKitRelinker.makeSafeKitPngName(code, tedTeam.teamId, suffix);
      linkedNames[slotKey] = outPng;
      const bucket = kObj.pngInfo.width >= 2048 ? 'Import_Image_Strip_L' : 'Import_Image_Strip_S';
      kitZipEntries.push({ name: `WEPES/${bucket}/${outPng}`, data: new Uint8Array(kObj.data) });
      kitZipEntries.push({ name: `WEPES/Import_Team_Ready/${outPng}`, data: new Uint8Array(kObj.data) });
      kitZipEntries.push({ name: `Sider_Kitserver/${teamDirName}/${ksSub}/${outPng}`, data: new Uint8Array(kObj.data) });
      writtenFiles.push({
        slot: slotKey,
        outputPng: outPng,
        dimensions: `${kObj.pngInfo.width}x${kObj.pngInfo.height}`,
        stripType: kObj.pngInfo.stripType,
        size: kObj.size,
      });
      session.filesProcessed++;
      if (slotKey === 'home') homeCount++;
      if (slotKey === 'away') awayCount++;
      if (slotKey === 'gk') gkCount++;
    };

    addSlot('home', 'p1', 'p1');
    addSlot('away', 'p2', 'p2');
    addSlot('gk', 'g1', 'g1');
    addSlot('third', 'p3', 'p3');

    let linkedEmblem = null;
    if (kf.slots.emblem?.pngInfo.valid) {
      linkedEmblem = window.AutoKitRelinker.makeSafeKitPngName(code, tedTeam.teamId, 'emblem');
      kitZipEntries.push({ name: `WEPES/Import_Image_Emblems/${linkedEmblem}`, data: new Uint8Array(kf.slots.emblem.data) });
      kitZipEntries.push({ name: `WEPES/Import_Team_Ready/${linkedEmblem}`, data: new Uint8Array(kf.slots.emblem.data) });
    }

    const orderLines = ['p1', 'p2'];
    if (linkedNames.third) orderLines.push('p3');
    kitZipEntries.push({ name: `Sider_Kitserver/${teamDirName}/order.ini`, data: utf8Encoder.encode(orderLines.join('\n') + '\n') });
    kitZipEntries.push({ name: `Sider_Kitserver/${teamDirName}/gk_order.ini`, data: utf8Encoder.encode('g1\n') });
    kitZipEntries.push({ name: `Sider_Kitserver/map_teams.txt`, data: utf8Encoder.encode(`# PES Player Studio v5.0\n${tedTeam.teamId}, "${teamDirName}"\n`) });

    // Non-destructively link kit PNG names into finalTedBytes (SHA-256 verified!)
    const linkedTed = window.AutoKitRelinker.buildLinkedTedCopy(tedTeam, linkedNames, linkedEmblem);
    session.finalTedBytes = linkedTed.bytes;
    session.finalTedSha256 = linkedTed.sha256Hex;
    kitZipEntries.push({ name: `WEPES/Import_Team_Ready/${session.finalTedFilename}`, data: linkedTed.bytes });

    session.kitRelinkResult = {
      matched: true,
      row,
      team: tedTeam,
      kitFolder: kf,
      codename: code,
      teamDirName,
      homeCount,
      awayCount,
      gkCount,
      missingCount,
      writtenFiles,
      zipEntries: kitZipEntries,
    };

    pushLiveLog(`Stage 11 OK: Kits "${kf.folderName}" -> ${tedTeam.teamName} (ID ${tedTeam.teamId}, H:${homeCount} A:${awayCount} G:${gkCount}).`, 'ok');

    if (alsoRebuildOutputs) {
      await buildAllDownloadOutputs(getDashboardOptions());
      renderAllOutputPages();
      renderOutputCenter();
      showToast('Kit output berhasil diperbarui dari override manual!', 'ok');
    }
  }

  /* =========================================================================
     5. BUILD ALL 7 VALIDATED DOWNLOAD ARTIFACTS + COMPLETE PACKAGE ZIP
     ========================================================================= */

  async function buildAllDownloadOutputs(opts) {
    const safeClub = (session.inputs.pes18.teamName || 'Team').replace(/[^A-Za-z0-9_\-]/g, '_');
    const tid = session.inputs.pes21.teamId;

    // 1. Converted PES21 Team (.TED)
    session.outputs.ted = {
      filename: session.finalTedFilename,
      bytes: session.finalTedBytes,
      size: session.finalTedBytes.length,
      sha256: session.finalTedSha256,
    };

    // 2. Relinked Player Faces (.ZIP)
    const okFaces = session.faceRelinkItems.filter((x) => x.ok);
    if (okFaces.length > 0) {
      const fEntries = [];
      for (const item of okFaces) {
        for (const f of item.relinkedFiles) {
          fEntries.push({ name: `Asset/model/character/face/real/${item.targetPlayerId}/${f.relPath}`, data: f.data });
        }
      }
      const fZip = buildZipArchive(fEntries);
      session.outputs.facesZip = {
        filename: `Relinked_Faces_${safeClub}_ID${tid}.zip`,
        bytes: fZip,
        size: fZip.length,
        count: okFaces.length,
      };
    } else {
      session.outputs.facesZip = null;
    }

    // 3. Relinked Minifaces (.ZIP)
    const okMinis = session.minifaceItems.filter((m) => m.status === 'RELINKED' && m.data);
    if (okMinis.length > 0) {
      const mEntries = [];
      for (const m of okMinis) {
        mEntries.push({ name: m.liveCpkPath, data: m.data });
        mEntries.push({ name: `Minifaces_By_ID/${m.byIdPath}`, data: m.data });
      }
      const mZip = buildZipArchive(mEntries);
      session.outputs.minifacesZip = {
        filename: `Relinked_Minifaces_${safeClub}_ID${tid}.zip`,
        bytes: mZip,
        size: mZip.length,
        count: okMinis.length,
      };
    } else {
      session.outputs.minifacesZip = null;
    }

    // 4. Enhanced Faces Output (.ZIP)
    if (session.enhancedFaceItems.length > 0) {
      const eEntries = [];
      let totalEnhTex = 0;
      for (const item of session.enhancedFaceItems) {
        totalEnhTex += item.enhancedTexCount || 0;
        for (const f of item.relinkedFiles) {
          eEntries.push({ name: `Asset/model/character/face/real/${item.targetPlayerId}/${f.relPath}`, data: f.data });
        }
      }
      const eZip = buildZipArchive(eEntries);
      session.outputs.enhancedFacesZip = {
        filename: `Enhanced_Faces_${safeClub}_ID${tid}.zip`,
        bytes: eZip,
        size: eZip.length,
        count: session.enhancedFaceItems.length,
        gamma: opts.enhanceGamma,
        enhancedTextures: totalEnhTex,
      };
    } else {
      session.outputs.enhancedFacesZip = null;
    }

    // 5. Relinked Kits (.ZIP)
    if (session.kitRelinkResult?.matched && session.kitRelinkResult.zipEntries.length > 0) {
      const kZip = buildZipArchive(session.kitRelinkResult.zipEntries);
      session.outputs.kitsZip = {
        filename: `Relinked_Kits_${safeClub}_ID${tid}.zip`,
        bytes: kZip,
        size: kZip.length,
        home: session.kitRelinkResult.homeCount,
        away: session.kitRelinkResult.awayCount,
        gk: session.kitRelinkResult.gkCount,
      };
    } else {
      session.outputs.kitsZip = null;
    }

    // 6. Conversion Report (.JSON)
    const reportObj = {
      tool: 'PES 2018 Team Convert PES 2021 — PES Player Studio v5.0.0',
      copyright: '© 2026 Relxzor & Figo Patch. All Rights Reserved.',
      startedAt: session.startedAt,
      completedAt: new Date().toISOString(),
      inputs: {
        pes18: { filename: session.inputs.pes18.filename, teamName: session.inputs.pes18.teamName, teamId: session.inputs.pes18.teamId, players: session.inputs.pes18.playerCount },
        pes21: { filename: session.inputs.pes21.filename, teamName: session.inputs.pes21.teamName, teamId: session.inputs.pes21.teamId, players: session.inputs.pes21.playerCount },
        faceZip: session.inputs.faceZip ? session.inputs.faceZip.filename : null,
        kitZip: session.inputs.kitZip ? session.inputs.kitZip.filename : null,
      },
      options: opts,
      stages: session.stages,
      summary: {
        targetTeamId: tid,
        finalTedSha256: session.finalTedSha256,
        playersMapped: session.playerIdMap.length,
        playersEdited: session.autoEditResult?.summary?.edited || 0,
        facesRelinked: okFaces.length,
        enhancedFaces: session.enhancedFaceItems.length,
        minifacesRelinked: okMinis.length,
        kitsMatched: session.kitRelinkResult?.matched ? 1 : 0,
        statCheck: session.statCheckResult
          ? { compared: session.statCheckResult.compared, mismatched: session.statCheckResult.bad, playersChecked: session.statCheckResult.rows.length }
          : null,
        warningsCount: session.warnings.length,
        errorsCount: session.errors.length,
      },
      playerMapping: session.playerIdMap.map(({ record, ...clean }) => clean),
      faceMapping: session.faceMappings,
      minifaceMapping: session.minifaceItems.map(({ data, ...clean }) => clean),
      kitResult: session.kitRelinkResult
        ? { matched: session.kitRelinkResult.matched, codename: session.kitRelinkResult.codename, writtenFiles: session.kitRelinkResult.writtenFiles }
        : null,
      warnings: session.warnings,
      errors: session.errors,
    };

    const reportText = JSON.stringify(reportObj, null, 2);
    session.outputs.reportJson = {
      filename: `Conversion_Report_${safeClub}_ID${tid}.json`,
      text: reportText,
      size: reportText.length,
    };

    // 7. Complete Conversion Package (.ZIP) — ALL validated files in one clean ready-to-install archive!
    const masterEntries = [];
    masterEntries.push({ name: `WEPES/${session.finalTedFilename}`, data: session.finalTedBytes });

    // Prefer Enhanced Faces in Sider_LiveCPK if enabled, otherwise Standard Relinked Faces
    const activeFacesForMaster = session.enhancedFaceItems.length > 0 ? session.enhancedFaceItems : okFaces;
    for (const item of activeFacesForMaster) {
      for (const f of item.relinkedFiles) {
        masterEntries.push({ name: `Sider_LiveCPK/Asset/model/character/face/real/${item.targetPlayerId}/${f.relPath}`, data: f.data });
      }
    }
    for (const m of okMinis) {
      masterEntries.push({ name: `Sider_LiveCPK/${m.liveCpkPath}`, data: m.data });
      masterEntries.push({ name: `Minifaces_By_ID/${m.byIdPath}`, data: m.data });
    }
    if (session.kitRelinkResult?.matched) {
      for (const ke of session.kitRelinkResult.zipEntries) {
        masterEntries.push({ name: `Kits/${ke.name}`, data: ke.data });
        // PNG kit + emblem ditaruh di WEPES/ bersebelahan .TED supaya terbaca saat Import Team
        if (ke.name.startsWith('WEPES/Import_Team_Ready/') && ke.name.endsWith('.png')) {
          masterEntries.push({ name: `WEPES/${ke.name.split('/').pop()}`, data: ke.data });
        }
      }
    }

    const readme = [
      '========================================================================',
      'PES 2018 TEAM CONVERT PES 2021 — PES PLAYER STUDIO v5.0.0',
      'Copyright (c) 2026 Relxzor & Figo Patch. All Rights Reserved.',
      '========================================================================',
      `Source PES18 : ${session.inputs.pes18.teamName} (${session.inputs.pes18.filename})`,
      `Target PES21 : ${session.inputs.pes21.teamName} (ID ${tid})`,
      `Output .TED  : WEPES/${session.finalTedFilename} (SHA-256: ${session.finalTedSha256})`,
      `Faces        : ${okFaces.length} relinked (${session.enhancedFaceItems.length ? `Enhanced gamma ${opts.enhanceGamma}` : 'Original FTEX'})`,
      `Minifaces    : ${okMinis.length} DDS relinked`,
      `Kits         : ${session.kitRelinkResult?.matched ? `Home:${session.kitRelinkResult.homeCount} Away:${session.kitRelinkResult.awayCount} GK:${session.kitRelinkResult.gkCount}` : 'None'}`,
      '',
      'CARA PASANG DI PES 2021 PC:',
      '1. TEAM (.TED): Salin isi folder WEPES/ ke Documents/KONAMI/eFootball PES 2021 SEASON UPDATE/WEPES/',
      '   (file .ted dan .png harus satu folder), lalu Import Team di Edit Mode PES 2021.',
      '2. FACES & MINIFACES (SIDER): Salin isi folder Sider_LiveCPK/ (Asset + common) ke root LiveCPK Sider kamu.',
      '3. KITS: PNG kit sudah ada di WEPES/. Jika setelah Import Team kit belum berubah,',
      '   gunakan Import Images -> Strip, atau salin Kits/Sider_Kitserver/ ke Kitserver Sider.',
    ].join('\n');

    masterEntries.push({ name: `Reports/${session.outputs.reportJson.filename}`, data: utf8Encoder.encode(reportText) });
    masterEntries.push({ name: 'README_INSTALL.txt', data: utf8Encoder.encode(readme) });

    const masterZip = buildZipArchive(masterEntries);
    session.outputs.completeZip = {
      filename: `PES21_Complete_Conversion_${safeClub}_ID${tid}_v5.zip`,
      bytes: masterZip,
      size: masterZip.length,
      entryCount: masterEntries.length,
    };
  }

  /* =========================================================================
     6. RENDER FINAL OUTPUT CENTER + ALL 5 OUTPUT INFORMATION PAGES
     ========================================================================= */

  function renderOutputCenter() {
    const o = session.outputs;
    const setCard = (btnId, metaId, artifact, fallbackText, activeText) => {
      const btn = $(btnId);
      const meta = $(metaId);
      if (btn) btn.disabled = !artifact;
      if (meta) meta.textContent = artifact ? activeText : fallbackText;
    };

    setCard('v5DlTedBtn', 'v5OutTedMeta', o.ted, 'Belum dibuat',
      o.ted ? `${o.ted.filename} • ${formatBytes(o.ted.size)} • SHA-256 OK` : '');
    setCard('v5DlFacesBtn', 'v5OutFacesMeta', o.facesZip, 'Tidak tersedia / belum scan',
      o.facesZip ? `${o.facesZip.count} faces • ${formatBytes(o.facesZip.size)}` : '');
    setCard('v5DlMinisBtn', 'v5OutMinisMeta', o.minifacesZip, 'Tidak tersedia / belum scan',
      o.minifacesZip ? `${o.minifacesZip.count} DDS • ${formatBytes(o.minifacesZip.size)}` : '');
    setCard('v5DlEnhancedBtn', 'v5OutEnhancedMeta', o.enhancedFacesZip, 'Enhanced Off atau tidak ada face',
      o.enhancedFacesZip ? `${o.enhancedFacesZip.count} faces • ${o.enhancedFacesZip.enhancedTextures} FTEX (gamma ${o.enhancedFacesZip.gamma})` : '');
    setCard('v5DlKitsBtn', 'v5OutKitsMeta', o.kitsZip, 'Tidak tersedia / belum cocok',
      o.kitsZip ? `H:${o.kitsZip.home} A:${o.kitsZip.away} G:${o.kitsZip.gk} • ${formatBytes(o.kitsZip.size)}` : '');
    setCard('v5DlCompleteBtn', 'v5OutCompleteMeta', o.completeZip, 'Selesaikan conversion dulu',
      o.completeZip ? `${o.completeZip.entryCount} files • ${formatBytes(o.completeZip.size)}` : '');
    setCard('v5DlReportBtn', 'v5OutReportMeta', o.reportJson, 'Belum ada laporan',
      o.reportJson ? `${o.reportJson.filename} • ${formatBytes(o.reportJson.size)}` : '');

    const dlAllBtn = $('v5DownloadAllBtn');
    if (dlAllBtn) dlAllBtn.disabled = !o.completeZip;

    // Update sidebar badges
    if ($('navPlayerBadge')) $('navPlayerBadge').textContent = String(session.playerIdMap.length || 0);
    if ($('navFaceBadge')) $('navFaceBadge').textContent = String(session.faceRelinkItems.filter((x) => x.ok).length);
    if ($('navMiniBadge')) $('navMiniBadge').textContent = String(session.minifaceItems.filter((x) => x.status === 'RELINKED').length);
    if ($('navKitBadge')) $('navKitBadge').textContent = session.kitRelinkResult?.matched ? '1/1' : '0';
  }

  function renderFaceInfoPage() {
    const tbody = $('v5FaceInfoBody');
    const sum = $('v5FaceInfoSummary');
    if (!tbody || !sum) return;

    if (!session.faceMappings.length) {
      sum.textContent = 'Belum ada data face dari Dashboard session. Upload Face + Miniface ZIP di Dashboard lalu jalankan Complete Conversion.';
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Menunggu hasil Dashboard Conversion Session.</td></tr>';
      if ($('v5FaceRebuildBtn')) $('v5FaceRebuildBtn').disabled = true;
      return;
    }

    const okCnt = session.faceRelinkItems.filter((x) => x.ok).length;
    const missCnt = session.faceMappings.filter((x) => x.status === 'FACE NOT FOUND').length;
    const enhCnt = session.enhancedFaceItems.reduce((a, b) => a + (b.enhancedTexCount || 0), 0);
    sum.textContent = `Relinked: ${okCnt}/${session.faceMappings.length} | Missing Faces: ${missCnt} | Enhanced FTEX: ${enhCnt} | FaceFix TED: ${session.faceFixAppliedCount}`;
    if ($('v5FaceRebuildBtn')) $('v5FaceRebuildBtn').disabled = false;

    const allFaceIds = session.faceScan ? Array.from(session.faceScan.faceDb.keys()).sort((a, b) => Number(a) - Number(b)) : [];

    tbody.innerHTML = session.faceMappings
      .map((r, idx) => {
        const exec = session.faceRelinkItems.find((x) => x.targetPlayerId === r.pes21Id);
        const enh = session.enhancedFaceItems.find((x) => x.targetPlayerId === r.pes21Id);
        const color = r.status === 'RELINKED' ? '#4ade80' : r.status === 'FACE NOT FOUND' ? '#fbbf24' : '#f87171';
        const optsHtml = [
          '<option value="">-- Tanpa Face --</option>',
          ...allFaceIds.map((fid) => `<option value="${escapeHtml(fid)}"${r.originalFaceId === fid ? ' selected' : ''}>Face ${escapeHtml(fid)}</option>`),
        ].join('');

        return `
          <tr>
            <td><strong>${escapeHtml(r.playerName)}</strong><div style="font-size:11px;color:#8b86a8">PES18: ${escapeHtml(r.pes18Name)}</div></td>
            <td class="mono accent">${r.originalFaceId || '—'}</td>
            <td class="mono"><strong>${r.pes21Id}</strong></td>
            <td style="font-size:11.5px;color:#c4b5fd">
              ${escapeHtml(r.note)}
              ${enh ? `<div style="color:#4ade80">Enhanced: ${enh.enhancedTexCount} FTEX (gamma ${enh.gamma})</div>` : ''}
              ${exec?.missingTextures?.length ? `<div style="color:#fbbf24">Missing tex: ${escapeHtml(exec.missingTextures.join(', '))}</div>` : ''}
            </td>
            <td>
              <select class="select-input v5-face-override" data-idx="${idx}" style="font-size:11.5px;padding:4px 8px">${optsHtml}</select>
            </td>
            <td class="mono" style="color:${color};font-weight:700">${escapeHtml(r.status)}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.v5-face-override').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        const row = session.faceMappings[idx];
        row.originalFaceId = e.target.value || null;
        row.manualOverride = true;
        row.status = row.originalFaceId ? 'READY' : 'FACE NOT FOUND';
      });
    });
  }

  function renderMinifaceInfoPage() {
    const tbody = $('v5MiniInfoBody');
    const sum = $('v5MiniInfoSummary');
    if (!tbody || !sum) return;

    if (!session.minifaceItems.length) {
      sum.textContent = 'Belum ada data miniface DDS dari Dashboard session.';
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Menunggu hasil Dashboard Conversion Session.</td></tr>';
      return;
    }

    const okCnt = session.minifaceItems.filter((m) => m.status === 'RELINKED').length;
    const missCnt = session.minifaceItems.filter((m) => m.status === 'MISSING').length;
    sum.textContent = `Relinked DDS: ${okCnt}/${session.minifaceItems.length} | Missing: ${missCnt} | Path: common/render/symbol/player/player_<ID>.dds`;

    tbody.innerHTML = session.minifaceItems
      .map((m) => {
        const color = m.status === 'RELINKED' ? '#4ade80' : m.status === 'MISSING' ? '#fbbf24' : '#f87171';
        return `
          <tr>
            <td><strong>${escapeHtml(m.playerName)}</strong></td>
            <td class="mono accent">${escapeHtml(String(m.pes18Id))}</td>
            <td class="mono"><strong>${m.pes21Id}</strong></td>
            <td class="mono" style="font-size:11px">${escapeHtml(m.sourcePath)}</td>
            <td class="mono" style="font-size:11px;color:#c4b5fd">${m.validDds ? `${escapeHtml(m.liveCpkPath)} (${formatBytes(m.size)})` : '—'}</td>
            <td class="mono" style="color:${color};font-weight:700">${escapeHtml(m.status)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function renderKitInfoPage() {
    const tbody = $('v5KitInfoBody');
    const grid = $('v5KitPreviewGrid');
    const sum = $('v5KitInfoSummary');
    if (!tbody || !grid || !sum) return;

    if (!session.kitScan || !session.kitMappings.length) {
      sum.textContent = 'Belum ada data kit dari Dashboard session. Upload Kits Collection ZIP di Dashboard lalu jalankan Complete Conversion.';
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Menunggu hasil Dashboard Conversion Session.</td></tr>';
      grid.innerHTML = '<div class="empty-state">Preview Home Kit, Away Kit, dan GK Kit akan tampil otomatis setelah conversion selesai.</div>';
      if ($('v5KitRebuildBtn')) $('v5KitRebuildBtn').disabled = true;
      return;
    }

    if ($('v5KitRebuildBtn')) $('v5KitRebuildBtn').disabled = false;
    const kr = session.kitRelinkResult;
    sum.textContent = kr?.matched
      ? `Team: ${kr.team.teamName} (ID ${kr.team.teamId}) • Codename: ${kr.codename} • Home:${kr.homeCount} Away:${kr.awayCount} GK:${kr.gkCount} Missing:${kr.missingCount}`
      : 'Folder kit belum cocok otomatis — pilih folder secara manual di bawah lalu klik Rebuild Kit Output.';

    const allFolders = session.kitScan.kitFolders;
    const kitByKey = session.kitScan.kitByKey;

    tbody.innerHTML = session.kitMappings
      .map((r, idx) => {
        const kf = r.folderKey ? kitByKey.get(r.folderKey) : null;
        const optsHtml = [
          '<option value="">-- Pilih Folder Kit Manual --</option>',
          ...allFolders.map((f) => `<option value="${escapeHtml(f.key)}"${r.folderKey === f.key ? ' selected' : ''}>${escapeHtml(f.folderName)} (H:${f.slots.home ? 'Y' : '-'} A:${f.slots.away ? 'Y' : '-'} G:${f.slots.gk ? 'Y' : '-'})</option>`),
        ].join('');
        const col = r.status === 'READY' ? '#4ade80' : r.status === 'PARTIAL' ? '#38bdf8' : '#fbbf24';
        return `
          <tr>
            <td><strong>${escapeHtml(r.team.teamName)}</strong><div class="mono" style="font-size:11px;color:#8b86a8">ID ${r.team.teamId}</div></td>
            <td class="mono accent">${escapeHtml(kf ? kf.codename : r.codename)}</td>
            <td class="mono" style="font-size:11.5px">${kf ? escapeHtml(kf.rootPath) : '—'}</td>
            <td style="font-size:11.5px;color:#c4b5fd">${escapeHtml(r.matchMethod)}<div style="color:#8b86a8">${escapeHtml(r.note)}</div></td>
            <td><select class="select-input v5-kit-override" data-idx="${idx}" style="font-size:11.5px;padding:4px 8px">${optsHtml}</select></td>
            <td class="mono" style="color:${col};font-weight:700">${escapeHtml(r.status)}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.v5-kit-override').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        const row = session.kitMappings[idx];
        row.folderKey = e.target.value || null;
        row.manualOverride = true;
        row.matchMethod = row.folderKey ? 'Manual Override' : 'Manual Skip';
        if (row.folderKey && kitByKey.has(row.folderKey)) {
          row.codename = kitByKey.get(row.folderKey).codename;
          row.status = 'READY';
        } else {
          row.status = 'NOT MATCHED';
        }
      });
    });

    const thumb = window.AutoKitRelinker.renderKitSlotPreviewHtml;
    grid.innerHTML = session.kitMappings
      .map((r) => {
        const kf = r.folderKey ? kitByKey.get(r.folderKey) : null;
        return `
          <div class="akr-preview-card">
            <div class="akr-preview-head">
              <div>
                <strong>${escapeHtml(r.team.teamName)}</strong>
                <span class="mono" style="font-size:11px;color:#a5a1c4">ID ${r.team.teamId} • Codename: ${escapeHtml(kf ? kf.codename : r.codename)}</span>
              </div>
              <span class="mono-pill">${escapeHtml(r.status)}</span>
            </div>
            <div class="akr-kit-row-3">
              ${thumb(kf?.slots.home, 'Home Kit (P1)')}
              ${thumb(kf?.slots.away, 'Away Kit (P2)')}
              ${thumb(kf?.slots.gk, 'Goalkeeper Kit (G1)')}
            </div>
          </div>
        `;
      })
      .join('');

    grid.querySelectorAll('.akr-kit-thumb[data-zoom-src]').forEach((card) => {
      card.addEventListener('click', () => {
        $('modalTitle').textContent = card.getAttribute('data-zoom-title') || 'Kit Preview';
        $('modalBody').innerHTML = `<div style="text-align:center"><img src="${card.getAttribute('data-zoom-src')}" alt="Kit Zoom" style="max-width:100%;max-height:64vh;border-radius:10px;border:1px solid rgba(168,85,247,0.4)" /></div>`;
        $('detailsModal').classList.remove('hidden');
      });
    });
  }

  function renderReportInfoPage() {
    const stageBody = $('v5ReportStagesBody');
    const statBox = $('v5ReportStatCheck');
    const warnBox = $('v5ReportWarnings');
    if (!stageBody) return;

    stageBody.innerHTML = STAGES.map((s, idx) => {
      const st = session.stages[s.id];
      const col = st.status === 'Completed' ? '#4ade80' : st.status === 'Error' ? '#f87171' : st.status === 'Skipped' ? '#93c5fd' : '#a5a1c4';
      return `
        <tr>
          <td class="mono">${idx + 1}</td>
          <td><strong>${s.label}</strong></td>
          <td class="mono" style="color:${col};font-weight:700">${escapeHtml(st.status)}</td>
          <td class="mono">${st.ms ? `${Math.round(st.ms)} ms` : '—'}</td>
          <td style="font-size:12px;color:#c4b5fd">${escapeHtml(st.detail || st.error || '—')}</td>
        </tr>
      `;
    }).join('');

    if (statBox) {
      const sc = session.statCheckResult;
      if (!sc) {
        statBox.innerHTML = '<div class="empty-state">StatCheck otomatis akan tampil di sini setelah Stage 12 selesai.</div>';
      } else {
        const ok = sc.compared - sc.bad;
        const pct = sc.compared ? Math.round((ok / sc.compared) * 100) : 0;
        statBox.innerHTML = `
          <div style="margin-bottom:8px;font-weight:700;color:${sc.bad ? '#fbbf24' : '#4ade80'}">
            Independent StatCheck: ${sc.rows.length} pemain diperiksa — ${ok}/${sc.compared} nilai stat sama (${pct}%).
          </div>
          <div style="max-height:220px;overflow:auto;font-family:var(--font-mono);font-size:11.5px;display:flex;flex-direction:column;gap:4px">
            ${sc.rows.map((r) => `<div style="color:${r.diffs.length ? '#fbbf24' : '#86efac'}">${r.diffs.length ? '[DIFF]' : '[OK]'} ${escapeHtml(r.name)}${r.diffs.length ? ': ' + escapeHtml(r.diffs.join(', ')) : ''}</div>`).join('')}
          </div>
        `;
      }
    }

    if (warnBox) {
      const all = [...session.errors.map((e) => ({ t: 'err', m: e })), ...session.warnings.map((w) => ({ t: 'warn', m: w }))];
      warnBox.innerHTML = all.length
        ? all.map((x) => `<div class="log-line ${x.t}">${escapeHtml(x.m)}</div>`).join('')
        : '<div class="log-line ok">Zero errors or warnings recorded in this session.</div>';
    }
  }

  function renderAllOutputPages() {
    renderFaceInfoPage();
    renderMinifaceInfoPage();
    renderKitInfoPage();
    renderReportInfoPage();
  }

  /* =========================================================================
     7. WIRE ALL V5 DASHBOARD & OUTPUT PAGE EVENTS
     ========================================================================= */

  function bindDropZone(boxId, inputId, onFiles) {
    const box = $(boxId);
    const inp = $(inputId);
    if (!box || !inp) return;
    box.addEventListener('click', () => inp.click());
    inp.addEventListener('change', (e) => {
      if (e.target.files?.[0]) onFiles(e.target.files[0]);
      e.target.value = '';
    });
    box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('dragover'); });
    box.addEventListener('dragleave', () => box.classList.remove('dragover'));
    box.addEventListener('drop', (e) => {
      e.preventDefault();
      box.classList.remove('dragover');
      if (e.dataTransfer.files?.[0]) onFiles(e.dataTransfer.files[0]);
    });
  }

  function initV5Studio() {
    if (!$('v5StartConversionBtn')) return;

    bindDropZone('v5Card18', 'v5Input18', handleUploadPes18);
    bindDropZone('v5Card21', 'v5Input21', handleUploadPes21);
    bindDropZone('v5CardFaceZip', 'v5InputFaceZip', handleUploadFaceZip);
    bindDropZone('v5CardKitZip', 'v5InputKitZip', handleUploadKitZip);

    // Topbar donor shortcut clicks Input 2 (PES21 Target)
    $('donorStatusBtn')?.addEventListener('click', (e) => {
      e.stopImmediatePropagation();
      $('v5Input21')?.click();
    }, true);

    $('v5StartConversionBtn')?.addEventListener('click', () => runUnifiedConversion(null));
    $('v5ResumeBtn')?.addEventListener('click', () => runUnifiedConversion(session.failedStageId));

    // Final Output Download Buttons (all validated artifacts!)
    $('v5DlTedBtn')?.addEventListener('click', () => {
      const o = session.outputs.ted;
      if (o) downloadBlob(o.bytes, o.filename);
    });
    $('v5DlFacesBtn')?.addEventListener('click', () => {
      const o = session.outputs.facesZip;
      if (o) downloadBlob(o.bytes, o.filename, 'application/zip');
    });
    $('v5DlMinisBtn')?.addEventListener('click', () => {
      const o = session.outputs.minifacesZip;
      if (o) downloadBlob(o.bytes, o.filename, 'application/zip');
    });
    $('v5DlEnhancedBtn')?.addEventListener('click', () => {
      const o = session.outputs.enhancedFacesZip;
      if (o) downloadBlob(o.bytes, o.filename, 'application/zip');
    });
    $('v5DlKitsBtn')?.addEventListener('click', () => {
      const o = session.outputs.kitsZip;
      if (o) downloadBlob(o.bytes, o.filename, 'application/zip');
    });
    $('v5DlCompleteBtn')?.addEventListener('click', () => {
      const o = session.outputs.completeZip;
      if (o) downloadBlob(o.bytes, o.filename, 'application/zip');
    });
    $('v5DownloadAllBtn')?.addEventListener('click', () => {
      const o = session.outputs.completeZip;
      if (o) downloadBlob(o.bytes, o.filename, 'application/zip');
    });
    $('v5DlReportBtn')?.addEventListener('click', () => {
      const o = session.outputs.reportJson;
      if (o) downloadBlob(o.text, o.filename, 'application/json');
    });
    $('v5ReportDlJsonBtn')?.addEventListener('click', () => {
      const o = session.outputs.reportJson;
      if (o) downloadBlob(o.text, o.filename, 'application/json');
    });

    // Manual override rebuild buttons on Face & Kit Output Info Pages
    $('v5FaceRebuildBtn')?.addEventListener('click', () => {
      if (session.faceScan && !session.isRunning) rebuildFacesFromSession(getDashboardOptions(), true);
    });
    $('v5KitRebuildBtn')?.addEventListener('click', () => {
      if (session.kitScan && !session.isRunning) rebuildKitsFromSession(true);
    });

    resetAllStages();
    updateUploadCards();
    renderAllOutputPages();
    pushLiveLog('PES Player Studio v5.0.0 ready — Upload PES18 .TED, PES21 .TED, Face+Miniface ZIP & Kits ZIP.', 'info');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initV5Studio);
  } else {
    initV5Studio();
  }
})();
