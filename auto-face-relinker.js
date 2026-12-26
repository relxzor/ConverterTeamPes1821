/*!
 * PES Player Studio v5.1.0 — Auto Face ID Relinker (PES 2018 -> PES 2021)
 * Copyright (c) 2026 Relxzor & Figo Patch. All Rights Reserved.
 *
 * Authentic Fox Engine Face Relinker:
 * - Zero external libraries | 100% offline (Central Directory ZIP Extractor: Store + Deflate)
 * - Dynamic Face Collection Scanner (inspects real FMDL paths + folder layout, zero fixed assumptions)
 * - 4-Priority Matching Engine (Auto Edit Reference -> Exact Name -> Normalized -> Fuzzy + Ambiguous Guard)
 * - Real FPK / FPKD + FMDL String Table Binary Relinker (supports different ID digit lengths)
 * - Mandatory Post-Relink Binary Read-Back Verification + JSON & Summary Export
 */

(() => {
  const M18 = TED_CONST.PES18;
  const M21 = TED_CONST.PES21;
  const $ = (id) => document.getElementById(id);
  const FACE_PATH_RE = /(\/face\/real\/)(\d+)(\/)/gi;
  const FACE_PATH_SINGLE_RE = /\/face\/real\/(\d+)\//i;

  const afrState = {
    pes21: null,          // { filename, size, teamName, teamId, hashVerified, players[], sourceTag }
    pes18: null,          // { filename, size, teamName, teamId, hashVerified, players[] }
    zipFile: null,        // { filename, size, rawBytes, entriesCount }
    faceDb: null,         // Map<faceIdStr, FaceEntry>
    minifaces: new Map(), // Map<idStr, { path, data }>
    faceScanMeta: null,   // { totalFiles, detectedCount, duplicateIds[], warnings[] }
    mappings: [],         // Array of MappingRow
    mappingValidated: false,
    relinkOutput: null,   // { zipBytes, zipFilename, reportJson, summaryTxt, stats, results[] }
    isBusy: false,
  };

  const PROGRESS_STEPS = [
    { key: 'read18', label: 'Reading PES18 Team' },
    { key: 'read21', label: 'Reading PES21 Team' },
    { key: 'extractZip', label: 'Extracting Face ZIP' },
    { key: 'scanDirs', label: 'Scanning Face Directories' },
    { key: 'buildDb', label: 'Building Face Database' },
    { key: 'match', label: 'Matching Players' },
    { key: 'relink', label: 'Relinking Face IDs' },
    { key: 'validate', label: 'Validating Output' },
    { key: 'packZip', label: 'Generating ZIP' },
  ];

  const stepStatus = Object.fromEntries(PROGRESS_STEPS.map((s) => [s.key, 'Waiting']));

  const yieldUI = () => new Promise((resolve) => setTimeout(resolve, 0));

  /* =========================================================================
     1. PROGRESS & UI STATUS HELPERS (REAL PROGRESS ONLY)
     ========================================================================= */

  function setStep(key, status) {
    stepStatus[key] = status;
    renderProgressSteps();
  }

  function setProgressBar(percent, detailText = '') {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    const fill = $('afrProgressFill');
    const pct = $('afrProgressPct');
    const det = $('afrProgressDetail');
    if (fill) fill.style.width = `${clamped}%`;
    if (pct) pct.textContent = `${clamped}%`;
    if (det && detailText !== undefined) det.textContent = detailText;
  }

  function renderProgressSteps() {
    const el = $('afrStepsList');
    if (!el) return;
    el.innerHTML = PROGRESS_STEPS.map((s) => {
      const st = stepStatus[s.key] || 'Waiting';
      const cls =
        st === 'Completed' ? 'ok' :
        st === 'Processing' ? 'run' :
        st === 'Error' ? 'err' : 'wait';
      return `<div class="afr-step-item ${cls}"><span>${s.label}</span><strong class="mono">${st}</strong></div>`;
    }).join('');
  }

  function resetRelinkProgress() {
    for (const s of PROGRESS_STEPS) {
      if (['read18', 'read21', 'extractZip', 'scanDirs', 'buildDb', 'match'].includes(s.key)) continue;
      stepStatus[s.key] = 'Waiting';
    }
    renderProgressSteps();
  }

  function invalidateRelinkOutput(reason = '') {
    afrState.relinkOutput = null;
    if ($('afrDownloadZipBtn')) $('afrDownloadZipBtn').disabled = true;
    if ($('afrExportJsonBtn')) $('afrExportJsonBtn').disabled = true;
    if (reason) setProgressBar(0, reason);
  }

  function updateActionButtons() {
    const hasZip = !!afrState.zipFile;
    const hasScanned = !!afrState.faceDb;
    const hasTeams = !!(afrState.pes18 && afrState.pes21);
    const hasMappings = afrState.mappings.length > 0;
    const readyCount = afrState.mappings.filter((m) => m.status === 'READY').length;
    const hasDupOrError = afrState.mappings.some((m) => m.status === 'DUPLICATE TARGET ID' || m.status === 'ERROR');

    if ($('afrScanZipBtn')) $('afrScanZipBtn').disabled = afrState.isBusy || !hasZip;
    if ($('afrGenerateMapBtn')) $('afrGenerateMapBtn').disabled = afrState.isBusy || !(hasTeams && hasScanned);
    if ($('afrPreviewMapBtn')) $('afrPreviewMapBtn').disabled = afrState.isBusy || !hasMappings;
    if ($('afrStartRelinkBtn')) {
      const ape = window.AutoPlayerEditor?.getLastResult?.();
      const have21 = !!(afrState.pes21 || ape);
      const have18 = !!(afrState.pes18 || $('ape18')?.files?.[0]);
      $('afrStartRelinkBtn').disabled = afrState.isBusy || !(hasZip && have21 && have18) || hasDupOrError;
    }
    if ($('afrDownloadZipBtn')) $('afrDownloadZipBtn').disabled = afrState.isBusy || !afrState.relinkOutput;
    if ($('afrExportJsonBtn')) $('afrExportJsonBtn').disabled = afrState.isBusy || !afrState.relinkOutput;
  }

  /* =========================================================================
     2. FULL OFFLINE ZIP EXTRACTOR (CENTRAL DIRECTORY + STORE + DEFLATE)
     ========================================================================= */

  async function inflateRawBytes(compressed) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Browser tidak mendukung DecompressionStream("deflate-raw"). Gunakan Chrome/Edge/Firefox terbaru.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressed);
    writer.close();
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }

  function findEocdOffset(bytes) {
    const minOff = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4b &&
        bytes[i + 2] === 0x05 &&
        bytes[i + 3] === 0x06
      ) {
        return i;
      }
    }
    return -1;
  }

  async function extractZipArchive(rawBytes, onProgress) {
    const dv = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
    const eocdOff = findEocdOffset(rawBytes);
    if (eocdOff < 0) {
      throw new Error('File bukan arsip .ZIP yang valid (End of Central Directory tidak ditemukan).');
    }

    const totalEntries = dv.getUint16(eocdOff + 10, true);
    const cdSize = dv.getUint32(eocdOff + 12, true);
    const cdOff = dv.getUint32(eocdOff + 16, true);

    if (cdOff + cdSize > rawBytes.length) {
      throw new Error('Struktur Central Directory ZIP rusak atau terpotong.');
    }

    const files = [];
    let pos = cdOff;

    for (let idx = 0; idx < totalEntries; idx++) {
      if (pos + 46 > rawBytes.length || dv.getUint32(pos, true) !== 0x02014b50) {
        throw new Error(`Signature Central Directory rusak pada entry #${idx + 1}.`);
      }

      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const uncompSize = dv.getUint32(pos + 24, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localHdrOff = dv.getUint32(pos + 42, true);

      const rawName = rawBytes.subarray(pos + 46, pos + 46 + nameLen);
      const path = utf8Decoder.decode(rawName).replace(/\\/g, '/').replace(/^\/+/, '');
      pos += 46 + nameLen + extraLen + commentLen;

      if (!path || path.endsWith('/') || path.startsWith('__MACOSX/')) continue;

      if (localHdrOff + 30 > rawBytes.length || dv.getUint32(localHdrOff, true) !== 0x04034b50) {
        throw new Error(`Local Header ZIP rusak untuk "${path}".`);
      }

      const lNameLen = dv.getUint16(localHdrOff + 26, true);
      const lExtraLen = dv.getUint16(localHdrOff + 28, true);
      const dataStart = localHdrOff + 30 + lNameLen + lExtraLen;
      const compSlice = rawBytes.subarray(dataStart, dataStart + compSize);

      let data;
      if (method === 0) {
        data = new Uint8Array(compSlice);
      } else if (method === 8) {
        data = await inflateRawBytes(compSlice);
      } else {
        throw new Error(`Metode kompresi ZIP (${method}) pada "${path}" tidak didukung. Gunakan ZIP standar (Store/Deflate).`);
      }

      if (uncompSize > 0 && data.length !== uncompSize) {
        throw new Error(`Ukuran hasil ekstrak "${path}" tidak cocok (${data.length} vs ${uncompSize} B).`);
      }

      files.push({ path, data, size: data.length });

      if (onProgress && (idx % 12 === 0 || idx === totalEntries - 1)) {
        onProgress(idx + 1, totalEntries, path);
        await yieldUI();
      }
    }

    return files;
  }

  /* =========================================================================
     3. FOX ENGINE BINARY PARSER & RELINKER (FPK / FPKD + FMDL)
     ========================================================================= */

  function readU64Low(dv, off) {
    const lo = dv.getUint32(off, true);
    const hi = dv.getUint32(off + 4, true);
    return hi * 0x100000000 + lo;
  }

  function writeU64Low(dv, off, value) {
    const lo = value >>> 0;
    const hi = Math.floor(value / 0x100000000) >>> 0;
    dv.setUint32(off, lo, true);
    dv.setUint32(off + 4, hi, true);
  }

  function isFmdlBytes(bytes) {
    return bytes && bytes.length >= 0x40 &&
      bytes[0] === 0x46 && bytes[1] === 0x4d && bytes[2] === 0x44 && bytes[3] === 0x4c;
  }

  function isFpkBytes(bytes) {
    return bytes && bytes.length >= 0x30 &&
      bytes[0] === 0x66 && bytes[1] === 0x6f && bytes[2] === 0x78 &&
      bytes[3] === 0x66 && bytes[4] === 0x70 && bytes[5] === 0x6b;
  }

  function parseFmdlStructure(bytes) {
    if (!isFmdlBytes(bytes)) throw new Error('Header FMDL tidak valid.');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const blocksOff = readU64Low(dv, 0x08);
    const b0Cnt = dv.getUint32(0x20, true);
    const b1Cnt = dv.getUint32(0x24, true);
    const b0Off = dv.getUint32(0x28, true);
    const b0Len = dv.getUint32(0x2c, true);
    const b1Off = dv.getUint32(0x30, true);
    const b1Len = dv.getUint32(0x34, true);

    const sec0 = new Map();
    for (let j = 0; j < b0Cnt; j++) {
      const hdrOff = blocksOff + j * 8;
      const sid = dv.getUint16(hdrOff, true);
      const scnt = dv.getUint16(hdrOff + 2, true);
      const srel = dv.getUint32(hdrOff + 4, true);
      sec0.set(sid, { sid, scnt, srel, hdrOff });
    }

    const sec1 = new Map();
    const sec1List = [];
    const b1HdrStart = blocksOff + b0Cnt * 8;
    for (let j = 0; j < b1Cnt; j++) {
      const hdrOff = b1HdrStart + j * 12;
      const sid = dv.getUint32(hdrOff, true);
      const srel = dv.getUint32(hdrOff + 4, true);
      const slen = dv.getUint32(hdrOff + 8, true);
      const entry = { sid, srel, slen, hdrOff, index: j };
      sec1.set(sid, entry);
      sec1List.push(entry);
    }

    // Panjang blok dalam header FMDL kadang-kadang tak tepat (tool komuniti bacanya secara longgar).
    // Blok teks biasanya yang terakhir, jadi panjang sebenarnya dikira sampai hujung fail.
    let s3Len = 0;
    const s3 = sec1.get(3);
    if (s3) {
      const later = sec1List.filter((x) => x.srel > s3.srel).map((x) => x.srel);
      const end = later.length ? Math.min(b1Off + Math.min(...later), bytes.length) : bytes.length;
      const room = Math.max(0, end - (b1Off + s3.srel));
      s3Len = later.length ? Math.min(s3.slen, room) : room;
    }

    let badStrings = 0;
    const strings = [];
    const strDefSec = sec0.get(12);
    const strBufSec = sec1.get(3);
    if (strDefSec && strBufSec) {
      const bufAbs = b1Off + strBufSec.srel;
      for (let i = 0; i < strDefSec.scnt; i++) {
        const defOff = b0Off + strDefSec.srel + i * 8;
        const b1Id = dv.getUint16(defOff, true);
        const slen = dv.getUint16(defOff + 2, true);
        const soff = dv.getUint32(defOff + 4, true);
        if (b1Id === 3 && bufAbs + soff + slen <= bytes.length) {
          const text = utf8Decoder.decode(bytes.subarray(bufAbs + soff, bufAbs + soff + slen));
          strings.push({ index: i, defOff, soff, slen, text });
        } else if (b1Id === 3) {
          badStrings++;
        }
      }
    }

    const textures = [];
    const texSec = sec0.get(6);
    if (texSec) {
      const byIndex = new Map(strings.map((x) => [x.index, x.text]));
      for (let i = 0; i < texSec.scnt; i++) {
        const off = b0Off + texSec.srel + i * 4;
        const nameIdx = dv.getUint16(off, true);
        const pathIdx = dv.getUint16(off + 2, true);
        textures.push({ file: byIndex.get(nameIdx) || '', pathIdx, path: byIndex.get(pathIdx) || '' });
      }
    }

    return { blocksOff, b0Cnt, b1Cnt, b0Off, b0Len, b1Off, b1Len, sec0, sec1, sec1List, strings, textures, s3Len, badStrings };
  }

  /* Hanya kerosakan sebenar: data yang hilang dari fail */
  function fmdlProblem(info, size) {
    if (info.b0Off + info.b0Len > size) return 'jadual model terpotong';
    for (const sec of info.sec1List) {
      if (sec.sid !== 3 && info.b1Off + sec.srel + sec.slen > size + 16) return `blok data ${sec.sid} terpotong`;
    }
    if (info.badStrings) return 'senarai teks terpotong';
    return '';
  }

  function ftexProblem(data) {
    if (data.length < 0x40 || String.fromCharCode(...data.subarray(0, 4)) !== 'FTEX') return 'bukan fail FTEX';
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const version = dv.getFloat32(4, true);
    if (version < 2.025 || version > 2.045) return 'versi FTEX tidak dikenali';
    if (!dv.getUint16(10, true) || !dv.getUint16(12, true) || !data[0x10]) return 'header FTEX kosong';
    if (data[0x20]) return ''; // data ada dalam .ftexs (disemak berasingan)
    for (let i = 0; i < data[0x10]; i++) {
      const at = 0x40 + i * 16;
      if (at + 16 > data.length) return 'terpotong';
      const off = dv.getUint32(at, true);
      const chunks = dv.getUint16(at + 14, true);
      if (!chunks) {
        if (off + (dv.getUint32(at + 8, true) || dv.getUint32(at + 4, true)) > data.length) return 'terpotong';
        continue;
      }
      for (let k = 0; k < chunks; k++) {
        const h = off + k * 8;
        if (h + 8 > data.length) return 'terpotong';
        if (off + (dv.getUint32(h + 4, true) & 0x7fffffff) + dv.getUint16(h, true) > data.length) return 'terpotong';
      }
    }
    return '';
  }

  /* DDS (DXT1/3/5) -> FTEX. Blok piksel disalin sebulat-bulatnya, jadi kualiti tak berubah. */
  async function ddsToFtex(dds, isNormalMap) {
    const dv = new DataView(dds.buffer, dds.byteOffset, dds.byteLength);
    if (dds.length < 128 || dv.getUint32(0, true) !== 0x20534444 || dv.getUint32(4, true) !== 124) {
      throw new Error('bukan DDS biasa');
    }
    const height = dv.getUint32(12, true);
    const width = dv.getUint32(16, true);
    const fourCC = String.fromCharCode(...dds.subarray(84, 88));
    const format = { DXT1: 2, DXT3: 3, DXT5: 4 }[fourCC];
    if (!(dv.getUint32(80, true) & 4) || !format) throw new Error('hanya DDS DXT1/DXT3/DXT5 disokong');
    if (dv.getUint32(112, true) & 0x200200) throw new Error('cubemap/volume tidak disokong');
    const mipCount = (dv.getUint32(108, true) & 0x400000) && dv.getUint32(28, true) > 1 ? dv.getUint32(28, true) : 1;
    if (!width || !height || width > 8192 || height > 8192 || mipCount > 14) throw new Error('saiz DDS tidak sah');

    const CHUNK = 1 << 14;
    const headerLen = 64 + mipCount * 16;
    const header = new Uint8Array(headerLen);
    const hv = new DataView(header.buffer);
    header.set([0x46, 0x54, 0x45, 0x58]);
    hv.setFloat32(4, 2.03, true);
    hv.setUint16(8, format, true);
    hv.setUint16(10, width, true);
    hv.setUint16(12, height, true);
    hv.setUint16(14, 1, true);
    header[16] = mipCount;
    header[17] = 2;
    hv.setUint16(18, 0x11, true);
    hv.setUint32(20, 1, true);
    hv.setUint32(28, isNormalMap ? 9 : 3, true);

    const parts = [];
    let read = 128;
    let pos = headerLen;
    for (let i = 0; i < mipCount; i++) {
      const size = Math.ceil(Math.max(1, width >> i) / 4) * Math.ceil(Math.max(1, height >> i) / 4) * (format === 2 ? 8 : 16);
      if (read + size > dds.length) throw new Error('DDS terpotong');
      const frame = dds.subarray(read, read + size);
      read += size;
      const count = Math.ceil(size / CHUNK);
      const bodies = [];
      for (let k = 0; k < count; k++) bodies.push(await pipeBytes(frame.slice(k * CHUNK, (k + 1) * CHUNK), CompressionStream));
      const total = count * 8 + bodies.reduce((n, b) => n + b.length, 0);
      const block = new Uint8Array(total + ((8 - (total % 8)) % 8));
      const bv = new DataView(block.buffer);
      let rel = count * 8;
      bodies.forEach((body, k) => {
        bv.setUint16(k * 8, body.length, true);
        bv.setUint16(k * 8 + 2, Math.min(CHUNK, size - k * CHUNK), true);
        bv.setUint32(k * 8 + 4, rel, true);
        block.set(body, rel);
        rel += body.length;
      });
      const at = 64 + i * 16;
      hv.setUint32(at, pos, true);
      hv.setUint32(at + 4, size, true);
      hv.setUint32(at + 8, block.length, true);
      header[at + 12] = i;
      hv.setUint16(at + 14, count, true);
      parts.push(block);
      pos += block.length;
    }
    const out = new Uint8Array(pos);
    out.set(header);
    let at = headerLen;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
  }

  /* Face yang cuma ada .dds (tiada .ftex) akan jadi kelabu: tukar dulu */
  async function prepareFaceEntry(faceEntry) {
    const have = new Set(faceEntry.files.map((f) => normalizeFacePath(f.relPath).toLowerCase()));
    const files = [];
    const converted = [];
    const failed = [];
    for (const f of faceEntry.files) {
      const m = /(^|\/)([^/]+)\.dds$/i.exec(f.relPath);
      // portrait.dds / miniface dalam folder face bukan tekstur model: jangan disentuh
      const isTexture = m && (/(^|\/)sourceimages\//i.test(f.relPath) ||
        (!f.relPath.includes('/') && /^(face|hair|eye|oral|teeth)_/i.test(m[2])));
      if (isTexture) {
        const target = `sourceimages/#windx11/${m[2]}.ftex`;
        if (!have.has(target.toLowerCase())) {
          try {
            files.push({ relPath: target, data: await ddsToFtex(f.data, /_nrm/i.test(m[2])) });
            converted.push(m[2]);
            continue;
          } catch (err) {
            failed.push(`${m[2]}.dds (${err.message})`);
          }
        }
      }
      files.push(f);
    }
    return { entry: converted.length ? { ...faceEntry, files } : faceEntry, converted, failed };
  }

  function extractFaceIdsFromFmdl(bytes) {
    const ids = new Set();
    try {
      const info = parseFmdlStructure(bytes);
      for (const s of info.strings) {
        const m = FACE_PATH_SINGLE_RE.exec(s.text);
        if (m) ids.add(m[1]);
      }
    } catch (_) {
      // ignore non-standard FMDL
    }
    return Array.from(ids);
  }

  const texBase = (file) => String(file).split('/').pop().replace(/\.(dds|tga|ftex|png)$/i, '').toLowerCase();

  /**
   * Which face paths may be rewritten? Only those whose textures really travel with this face.
   * A path to textures that are not in the ZIP (game / other mod assets) must stay as it is,
   * otherwise the texture disappears in game.
   */
  // Hanya tekstur kongsi (mata/gigi/mulut) milik ID lain boleh datang dari game.
  // face_* / hair_* mesti ada dalam ZIP, walaupun nama folder lain dari ID dalam FMDL.
  const isShared = (oldId, absent, ctx) => String(oldId) !== String(ctx.ownId) && !absent.some((f) => /^(face|hair)_/i.test(f));

  function planTexturePath(info, str, oldId, ctx) {
    const files = [...new Set(info.textures.filter((t) => t.pathIdx === str.index).map((t) => texBase(t.file)))];
    if (!files.length) return false; // not a texture reference
    const found = [];
    const absent = [];
    for (const f of files) {
      if (ctx.hasLocal(f) || (oldId !== ctx.ownId && ctx.copyFromDonor(oldId, f))) found.push(f);
      else absent.push(f);
    }
    const note = `${oldId}/${absent.join(', ')}`;
    if (!found.length) {
      // If referencing ANOTHER face ID (e.g. shared base-game eye/teeth/oral/hair), keep path untouched as external warning.
      // Only treat as fatal missing if this face's OWN folder has none of its referenced textures!
      if (isShared(oldId, absent, ctx)) {
        ctx.external.add(note);
      } else {
        ctx.missing.add(note);
      }
      return false;
    }
    if (absent.length) {
      if (isShared(oldId, absent, ctx)) ctx.external.add(note);
      else ctx.missing.add(note);
    }
    return true;
  }

  function relinkFmdlBinary(bytes, targetIdStr, expectedOldId = null, ctx = null) {
    const info = parseFmdlStructure(bytes);
    const strDefSec = info.sec0.get(12);
    const strBufSec = info.sec1.get(3);
    if (!strDefSec || !strBufSec) {
      return { bytes: new Uint8Array(bytes), changes: [] };
    }

    const s3Abs = info.b1Off + strBufSec.srel;
    const prefix = new Uint8Array(bytes.subarray(0, s3Abs));
    const prefixDv = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength);
    let s3Buf = Array.from(bytes.subarray(s3Abs, s3Abs + info.s3Len));
    const suffix = bytes.subarray(s3Abs + info.s3Len);

    const changes = [];
    for (const s of info.strings) {
      FACE_PATH_RE.lastIndex = 0;
      const m = FACE_PATH_SINGLE_RE.exec(s.text);
      if (!m) continue;
      const foundId = m[1];
      if (expectedOldId && foundId !== String(expectedOldId)) continue;
      if (ctx && !planTexturePath(info, s, foundId, ctx)) continue;

      const newText = s.text.replace(FACE_PATH_RE, (_, p1, _old, p3) => `${p1}${targetIdStr}${p3}`);
      if (newText === s.text) {
        changes.push({ strIndex: s.index, before: s.text, after: newText, action: 'unchanged' });
        continue;
      }

      const newBytes = utf8Encoder.encode(newText);
      const atTail = s.soff + s.slen + 1 === s3Buf.length;
      let newOff;

      if (atTail) {
        s3Buf = s3Buf.slice(0, s.soff);
        for (let b = 0; b < newBytes.length; b++) s3Buf.push(newBytes[b]);
        s3Buf.push(0);
        newOff = s.soff;
      } else if (newBytes.length <= s.slen) {
        for (let b = 0; b < newBytes.length; b++) s3Buf[s.soff + b] = newBytes[b];
        for (let b = newBytes.length; b < s.slen; b++) s3Buf[s.soff + b] = 0;
        newOff = s.soff;
      } else {
        // Preserve all existing offsets (including X-FMDL-Extensions), wipe old slot, guarantee NUL separation before append
        for (let b = 0; b < s.slen; b++) s3Buf[s.soff + b] = 0;
        if (s3Buf.length > 0 && s3Buf[s3Buf.length - 1] !== 0) s3Buf.push(0);
        newOff = s3Buf.length;
        for (let b = 0; b < newBytes.length; b++) s3Buf.push(newBytes[b]);
        s3Buf.push(0);
      }

      prefixDv.setUint16(s.defOff + 2, newBytes.length, true);
      prefixDv.setUint32(s.defOff + 4, newOff, true);
      changes.push({ strIndex: s.index, before: s.text, after: newText, action: 'updated' });
    }

    const s3Out = new Uint8Array(s3Buf);
    const delta = s3Out.length - info.s3Len;

    if (delta !== 0) {
      prefixDv.setUint32(strBufSec.hdrOff + 8, s3Out.length, true);
      for (const sec of info.sec1List) {
        if (sec.srel > strBufSec.srel) {
          prefixDv.setUint32(sec.hdrOff + 4, sec.srel + delta, true);
        }
      }
      const isLast = !info.sec1List.some((x) => x.srel > strBufSec.srel);
      prefixDv.setUint32(0x34, isLast ? s3Abs + s3Out.length - info.b1Off : info.b1Len + delta, true);
    }

    const out = new Uint8Array(prefix.length + s3Out.length + suffix.length);
    out.set(prefix, 0);
    out.set(s3Out, prefix.length);
    out.set(suffix, prefix.length + s3Out.length);
    return { bytes: out, changes };
  }

  function parseFpkEntries(fpkBytes) {
    if (!isFpkBytes(fpkBytes)) throw new Error('Header FPK/FPKD tidak valid.');
    const dv = new DataView(fpkBytes.buffer, fpkBytes.byteOffset, fpkBytes.byteLength);
    const totalSizeHdr = dv.getUint32(0x0a, true);
    const entryCount = dv.getUint32(0x24, true);
    const entries = [];
    let minDataOff = fpkBytes.length;

    for (let i = 0; i < entryCount; i++) {
      const base = 0x30 + i * 48;
      if (base + 48 > fpkBytes.length) throw new Error('Tabel entry FPK rusak.');
      const dataOff = readU64Low(dv, base);
      const dataSize = readU64Low(dv, base + 8);
      const nameOff = readU64Low(dv, base + 16);
      const nameLen = readU64Low(dv, base + 24);
      const md5 = fpkBytes.slice(base + 32, base + 48);
      const name = utf8Decoder.decode(fpkBytes.subarray(nameOff, nameOff + nameLen));
      if (dataOff + dataSize > fpkBytes.length) {
        throw new Error(`Entry FPK "${name}" melebihi ukuran file.`);
      }
      if (dataOff < minDataOff) minDataOff = dataOff;
      entries.push({
        index: i,
        base,
        dataOff,
        dataSize,
        nameOff,
        nameLen,
        md5,
        name,
        data: fpkBytes.subarray(dataOff, dataOff + dataSize),
      });
    }

    return { totalSizeHdr, entryCount, minDataOff, entries };
  }

  function extractFaceIdsFromFpk(fpkBytes) {
    const ids = new Set();
    try {
      const parsed = parseFpkEntries(fpkBytes);
      for (const e of parsed.entries) {
        if (isFmdlBytes(e.data)) {
          for (const id of extractFaceIdsFromFmdl(e.data)) ids.add(id);
        } else if (/\.(xml|txt|fox2)$/i.test(e.name)) {
          const text = utf8Decoder.decode(e.data);
          let m;
          FACE_PATH_RE.lastIndex = 0;
          while ((m = FACE_PATH_RE.exec(text)) !== null) ids.add(m[2]);
        }
      }
    } catch (_) {
      // ignore malformed FPK during scan
    }
    return Array.from(ids);
  }

  function relinkFpkArchive(fpkBytes, targetIdStr, expectedOldId = null, ctx = null) {
    const parsed = parseFpkEntries(fpkBytes);
    if (parsed.entryCount === 0) {
      return { bytes: new Uint8Array(fpkBytes), changes: [] };
    }

    const headerRegion = new Uint8Array(fpkBytes.subarray(0, parsed.minDataOff));
    const headerDv = new DataView(headerRegion.buffer, headerRegion.byteOffset, headerRegion.byteLength);
    const chunks = [];
    let curOff = parsed.minDataOff;
    const allChanges = [];

    for (const e of parsed.entries) {
      const pad = (16 - (curOff % 16)) % 16;
      if (pad > 0) {
        chunks.push(new Uint8Array(pad));
        curOff += pad;
      }

      let newData = new Uint8Array(e.data);
      if (isFmdlBytes(e.data)) {
        const res = relinkFmdlBinary(e.data, targetIdStr, expectedOldId, ctx);
        newData = res.bytes;
        for (const c of res.changes) {
          allChanges.push({ entry: e.name, ...c });
        }
      } else if (/\.(xml|txt)$/i.test(e.name)) {
        const txt = utf8Decoder.decode(e.data);
        FACE_PATH_RE.lastIndex = 0;
        if (FACE_PATH_SINGLE_RE.test(txt)) {
          const updated = txt.replace(FACE_PATH_RE, (full, p1, oldId, p3) => {
            if (expectedOldId && oldId !== String(expectedOldId)) return full;
            return `${p1}${targetIdStr}${p3}`;
          });
          if (updated !== txt) {
            newData = utf8Encoder.encode(updated);
            allChanges.push({ entry: e.name, before: `/face/real/${expectedOldId || '*'}/`, after: `/face/real/${targetIdStr}/`, action: 'updated' });
          }
        }
      }

      writeU64Low(headerDv, e.base, curOff);
      writeU64Low(headerDv, e.base + 8, newData.length);
      chunks.push(newData);
      curOff += newData.length;
    }

    const tailPad = (16 - (curOff % 16)) % 16;
    if (tailPad > 0) {
      chunks.push(new Uint8Array(tailPad));
      curOff += tailPad;
    }

    // Update FPK total size (uint32 LE @ 0x0A)
    headerDv.setUint32(0x0a, curOff, true);

    const out = new Uint8Array(curOff);
    out.set(headerRegion, 0);
    let pos = headerRegion.length;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }

    return { bytes: out, changes: allChanges };
  }

  /* =========================================================================
     4. DYNAMIC FACE COLLECTION SCANNER (NO FIXED ZIP LAYOUT ASSUMPTIONS)
     ========================================================================= */

  function detectFaceRootPath(filePath) {
    const parts = filePath.split('/');
    const lower = parts.map((p) => p.toLowerCase());
    // "54861/face/face.fpk" milik folder 54861, bukan folder bernama "face"
    const rootOf = (end) => {
      let n = end;
      while (n > 1 && /^(face|data)$/i.test(parts[n - 1])) n--;
      return parts.slice(0, n).join('/');
    };

    // Look for standard Fox Engine markers inside path ('' = face berada di akar ZIP)
    for (let i = 0; i < lower.length; i++) {
      if (lower[i] === '#win' || lower[i] === 'sourceimages') return rootOf(i);
      if (lower[i] === 'common' && lower[i + 1] === 'character0' && i >= 1) return rootOf(i);
    }

    // Fallback: direct parent folder of a loose face.fpk / face.fpkd / .fmdl / .ftex
    const fname = lower[lower.length - 1];
    if (fname === 'face.fpk' || fname === 'face.fpkd') return rootOf(parts.length - 1);
    if ((fname.endsWith('.fmdl') || fname.endsWith('.ftex')) && parts.length >= 2) {
      return rootOf(parts.length - 1);
    }
    return null;
  }

  function faceFolderLabel(rootPath) {
    const parts = rootPath.split('/').filter(Boolean);
    while (parts.length > 1 && /^(face|faces|data|real|#win)$/i.test(parts[parts.length - 1])) parts.pop();
    return parts[parts.length - 1] || '';
  }

  function extractNumericIdFromFolder(rootPath) {
    const leaf = faceFolderLabel(rootPath);
    if (/^\d{2,10}$/.test(leaf)) return leaf;
    const prefixMatch = /^(\d{2,10})[_\-\s]/.exec(leaf);
    if (prefixMatch) return prefixMatch[1];
    const suffixMatch = /[_\-\s](\d{2,10})$/.exec(leaf);
    if (suffixMatch) return suffixMatch[1];
    // "Nama (54861)", "54861. Nama", "face54861"
    const groups = (leaf.match(/\d+/g) || []).filter((g) => g.length >= 4 && g.length <= 10);
    return groups.length === 1 ? groups[0] : null;
  }

  /* ZIP di dalam ZIP (cth. 54861.zip) dibuka terus ke dalam senarai fail yang sama */
  async function expandNestedZips(files, warnings) {
    for (let i = files.length - 1; i >= 0; i--) {
      const f = files[i];
      if (/\.(rar|7z)$/i.test(f.path)) warnings.push(`"${f.path}" tidak boleh dibuka: tukar ke .zip dahulu.`);
      if (!/\.zip$/i.test(f.path)) continue;
      try {
        const base = f.path.replace(/\.zip$/i, '');
        const inner = await extractZipArchive(f.data);
        files.splice(i, 1, ...inner.filter((x) => !/\.zip$/i.test(x.path))
          .map((x) => ({ ...x, path: `${base}/${x.path}` })));
      } catch (err) {
        warnings.push(`ZIP dalaman "${f.path}" gagal dibuka: ${err.message}`);
      }
    }
  }

  async function scanFaceCollectionFiles(extractedFiles) {
    const warnings = [];
    await expandNestedZips(extractedFiles, warnings);

    // 1. Discover all unique face root directories dynamically
    const rootSet = new Set();
    for (const f of extractedFiles) {
      const root = detectFaceRootPath(f.path);
      if (root !== null) rootSet.add(root);
    }

    // Sort longest-first so nested roots match accurately
    const roots = Array.from(rootSet).sort((a, b) => b.length - a.length);
    const grouped = new Map(roots.map((r) => [r, []]));

    for (const f of extractedFiles) {
      for (const r of roots) {
        if (!r || f.path.startsWith(`${r}/`)) {
          grouped.get(r).push({
            fullPath: f.path,
            relPath: (r ? f.path.slice(r.length + 1) : f.path).replace(/^((face|data)\/)+/i, ''),
            data: f.data,
            size: f.size,
          });
          break;
        }
      }
    }

    // 2. Analyze each discovered face directory & read internal FMDL Face IDs
    const faceDb = new Map();
    const duplicateIds = [];
    let processed = 0;

    for (const [rootPath, files] of grouped.entries()) {
      const internalIds = new Set();
      let fpkCount = 0;
      let fpkdCount = 0;
      let ftexCount = 0;
      let looseFmdlCount = 0;
      let totalSize = 0;

      for (const f of files) {
        totalSize += f.size;
        const lp = f.relPath.toLowerCase();
        if (lp.endsWith('.fpk') && isFpkBytes(f.data)) {
          fpkCount++;
          for (const id of extractFaceIdsFromFpk(f.data)) internalIds.add(id);
        } else if (lp.endsWith('.fpkd') && isFpkBytes(f.data)) {
          fpkdCount++;
          for (const id of extractFaceIdsFromFpk(f.data)) internalIds.add(id);
        } else if (lp.endsWith('.fmdl') && isFmdlBytes(f.data)) {
          looseFmdlCount++;
          for (const id of extractFaceIdsFromFmdl(f.data)) internalIds.add(id);
        } else if (lp.endsWith('.ftex')) {
          ftexCount++;
        }
      }

      const folderId = extractNumericIdFromFolder(rootPath);
      const internalList = Array.from(internalIds);
      const label = faceFolderLabel(rootPath);

      if (folderId && internalList.length && !internalList.includes(folderId)) {
        warnings.push(
          `Folder "${rootPath}" bernama ID ${folderId}, tetapi FMDL internal merujuk ke ID ${internalList.join(', ')} (akan direlink bersih ke target PES21).`
        );
      }

      // Tiada folder yang dibuang: folder tanpa nombor disimpan ikut namanya
      let key = folderId || label || internalList[0] || 'face';
      if (faceDb.has(key)) {
        if (folderId) duplicateIds.push({ faceId: key, first: faceDb.get(key).rootPath, duplicate: rootPath });
        let n = 2;
        while (faceDb.has(`${key} (${n})`)) n++;
        warnings.push(`Dua folder bernama "${key}": "${rootPath}" disimpan sebagai "${key} (${n})".`);
        key = `${key} (${n})`;
      }

      faceDb.set(key, {
        faceId: key,
        folderId,
        label,
        internalFaceIds: internalList,
        rootPath,
        files,
        fileCount: files.length,
        fpkCount,
        fpkdCount,
        ftexCount,
        looseFmdlCount,
        totalSize,
      });

      processed++;
      if (processed % 5 === 0) await yieldUI();
    }

    return {
      faceDb,
      meta: {
        totalFiles: extractedFiles.length,
        detectedCount: faceDb.size,
        duplicateIds,
        warnings,
      },
    };
  }

  /* =========================================================================
     5. TED PLAYER PARSER & 4-PRIORITY MATCHING ENGINE
     ========================================================================= */

  function readTedTeamPlayers(rawBytes, filename) {
    const unmasked = unmaskTedBinary(rawBytes);
    const is18 = unmasked.version === 'PES18';
    const m = is18 ? M18 : M21;
    const dec = unmasked.decrypted;

    const teamId = readU32(dec, m.TEAM_ID_0);
    const teamName = readCString(dec, m.TEAM_NAME, 70) || 'Unnamed Team';
    const players = [];

    for (let slot = 0; slot < m.SQUAD_MAX; slot++) {
      const squadPid = readU32(dec, m.SQUAD_PIDS + slot * 4);
      if (!squadPid || squadPid === 0xffffffff) break;
      const off = m.PLAYERS_START + slot * m.PLAYER_STRIDE;
      if (off + m.PLAYER_STRIDE > dec.length) break;
      const r = dec.subarray(off, off + m.PLAYER_STRIDE);
      const id = readU32(r, 0x00) || squadPid;
      const name = readCString(r, is18 ? 0x34 : 0x36, is18 ? 46 : 61) || `Player_${id}`;
      const shirt = readCString(r, is18 ? 0x62 : 0x73, is18 ? 18 : 61);
      const pos = is18 ? readBits(r, 0x20, 6, 4) : readBits(r, 0x20, 13, 4);
      players.push({ slot, id, name, shirt, pos, posLabel: TED_CONST.ROLES[pos] || `R${pos}` });
    }

    if (!players.length) throw new Error(`Daftar pemain pada "${filename}" kosong.`);

    return {
      filename,
      size: rawBytes.length,
      version: unmasked.version,
      teamId,
      teamName,
      hashVerified: unmasked.hashVerified,
      players,
      rawBytes,
    };
  }

  function normalizeName(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function compactName(str) {
    return normalizeName(str).replace(/\s+/g, '');
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length;
    const n = b.length;
    if (!m) return n;
    if (!n) return m;
    const dp = new Uint16Array(n + 1);
    for (let j = 0; j <= n; j++) dp[j] = j;
    for (let i = 1; i <= m; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= n; j++) {
        const tmp = dp[j];
        const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
        prev = tmp;
      }
    }
    return dp[n];
  }

  function nameSimilarity(a, b) {
    const na = normalizeName(a);
    const nb = normalizeName(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const ca = na.replace(/\s+/g, '');
    const cb = nb.replace(/\s+/g, '');
    if (ca === cb) return 0.98;

    const maxLen = Math.max(na.length, nb.length);
    const levScore = 1 - levenshtein(na, nb) / maxLen;

    const tokA = na.split(' ').filter(Boolean);
    const tokB = nb.split(' ').filter(Boolean);
    const setB = new Set(tokB);
    const shared = tokA.filter((t) => setB.has(t)).length;
    const tokScore = shared / Math.max(tokA.length, tokB.length);

    return Math.max(levScore, levScore * 0.65 + tokScore * 0.35);
  }

  /* ---------- Padankan folder face dengan pemain PES18 ----------
   * Ikut urutan keyakinan; setiap folder dipakai sekali, padanan yang kabur ditinggalkan. */
  const faceNameText = (label) => String(label || '')
    .replace(/\d{2,}/g, ' ')
    .replace(/[_\-.()[\]]/g, ' ')
    .replace(/(^|\s)(faces?|v\d)(?=\s|$)/gi, ' ');

  function assignFaces(players, faceDb) {
    const result = new Map();
    const used = new Set();
    const give = (p, key, how) => { result.set(p.id, { key, how }); used.add(key); };

    for (const p of players) {
      const key = String(p.id);
      if (faceDb.get(key)?.folderId === key) give(p, key, 'ID folder');
    }

    const pass = (how, test) => {
      const open = players.filter((p) => !result.has(p.id)).map((p) => ({
        p,
        keys: [...faceDb].filter(([k, e]) => !used.has(k) && test(p, e)).map(([k]) => k),
      }));
      const claims = new Map();
      for (const { keys } of open) for (const k of keys) claims.set(k, (claims.get(k) || 0) + 1);
      for (const { p, keys } of open) {
        if (keys.length === 1 && claims.get(keys[0]) === 1) give(p, keys[0], how);
      }
    };
    const sameAs = (e, name) => {
      const k = compactName(faceNameText(e.label));
      return !!k && k === compactName(name);
    };

    pass('Nama folder', (p, e) => sameAs(e, p.name));
    pass('Nama jersi', (p, e) => sameAs(e, p.shirt || p.shirtName));
    pass('ID dalam model', (p, e) => !e.folderId && (e.internalFaceIds || []).includes(String(p.id)));
    pass('Nama folder mirip (semak)', (p, e) =>
      compactName(faceNameText(e.label)).length >= 4 && nameSimilarity(faceNameText(e.label), p.name) >= 0.85);
    return result;
  }

  function getAutoEditReferenceMap(pes18Team, pes21Team) {
    const ape = window.AutoPlayerEditor?.getLastResult?.();
    if (!ape || !Array.isArray(ape.records) || !ape.records.length) return null;
    if (ape.dstTeamId !== pes21Team.teamId) return null;

    const p18ById = new Map(pes18Team.players.map((p) => [p.id, p]));
    const map = new Map();
    let validHits = 0;

    for (const rec of ape.records) {
      if (rec.pes21PlayerId && rec.pes18PlayerId && p18ById.has(rec.pes18PlayerId)) {
        map.set(rec.pes21PlayerId, p18ById.get(rec.pes18PlayerId));
        validHits++;
      }
    }

    return validHits > 0 ? map : null;
  }

  function buildFaceMappings(pes18Team, pes21Team, faceDb) {
    const srcPlayers = pes18Team.players;
    const dstPlayers = pes21Team.players;
    const autoEditMap = getAutoEditReferenceMap(pes18Team, pes21Team);

    const usedSrcIds = new Set();
    const faceOf = assignFaces(srcPlayers, faceDb);
    const assigned = new Map(); // dst.id -> { src, method, score, candidates }

    // Helper: assign strictly 1:1 unique matches for a given tier
    const runTier = (methodLabel, findCandidates) => {
      const pending = dstPlayers.filter((d) => !assigned.has(d.id));
      const found = pending.map((d) => ({
        dst: d,
        cands: findCandidates(d).filter((s) => !usedSrcIds.has(s.id)),
      }));

      const claimCounts = new Map();
      for (const { cands } of found) {
        for (const s of cands) claimCounts.set(s.id, (claimCounts.get(s.id) || 0) + 1);
      }

      for (const { dst, cands } of found) {
        if (cands.length === 1 && claimCounts.get(cands[0].id) === 1) {
          assigned.set(dst.id, { src: cands[0], method: methodLabel, ambiguous: false, candidates: cands });
          usedSrcIds.add(cands[0].id);
        } else if (cands.length > 1) {
          assigned.set(dst.id, { src: null, method: `${methodLabel} (Multiple)`, ambiguous: true, candidates: cands });
        } else if (cands.length === 1 && claimCounts.get(cands[0].id) > 1) {
          assigned.set(dst.id, { src: null, method: `${methodLabel} (Shared Source)`, ambiguous: true, candidates: cands });
        }
      }
    };

    // Priority 0 (Highest Trust): Auto Player Editor Reference Mapping
    if (autoEditMap) {
      runTier('Auto Edit Mapping', (d) => {
        const ref = autoEditMap.get(d.id);
        return ref ? [ref] : [];
      });
    }

    // Priority 1: Exact Player Name (case-sensitive / trimmed)
    runTier('Exact Player Name', (d) =>
      srcPlayers.filter((s) => s.name.trim() !== '' && s.name.trim() === d.name.trim())
    );

    // Priority 2: Normalized Name (case, accents, spaces, punctuation)
    runTier('Normalized Name', (d) => {
      const nd = normalizeName(d.name);
      const cd = compactName(d.name);
      if (!nd) return [];
      return srcPlayers.filter((s) => normalizeName(s.name) === nd || compactName(s.name) === cd);
    });

    // Priority 3: Fuzzy Matching (similarity >= 0.80, unambiguous margin >= 0.08)
    runTier('Fuzzy Match', (d) => {
      const scored = srcPlayers
        .filter((s) => !usedSrcIds.has(s.id))
        .map((s) => ({ s, score: nameSimilarity(s.name, d.name) }))
        .filter((x) => x.score >= 0.80)
        .sort((a, b) => b.score - a.score);
      if (!scored.length) return [];
      if (scored.length === 1) return [scored[0].s];
      if (scored[0].score - scored[1].score >= 0.08) return [scored[0].s];
      return scored.slice(0, 3).map((x) => x.s); // Triggers AMBIGUOUS!
    });

    // Construct Mapping Rows
    const rows = dstPlayers.map((d) => {
      const match = assigned.get(d.id);
      if (!match) {
        return {
          pes21PlayerId: d.id,
          pes21Name: d.name,
          pes21Pos: d.posLabel,
          pes18PlayerId: null,
          pes18Name: '-',
          originalFaceId: null,
          matchMethod: 'None',
          ambiguousCandidates: [],
          manualOverride: false,
          status: 'PLAYER NOT MATCHED',
          note: 'Tidak ada pasangan pemain PES18 yang cocok.',
        };
      }

      if (match.ambiguous || !match.src) {
        return {
          pes21PlayerId: d.id,
          pes21Name: d.name,
          pes21Pos: d.posLabel,
          pes18PlayerId: null,
          pes18Name: match.candidates.map((c) => `${c.name} (${c.id})`).join(' / '),
          originalFaceId: null,
          matchMethod: match.method,
          ambiguousCandidates: match.candidates,
          manualOverride: false,
          status: 'AMBIGUOUS',
          note: 'Lebih dari satu kandidat ditemukan. Pilih pasangan secara manual.',
        };
      }

      const srcIdStr = String(match.src.id);
      const faceKey = faceOf.get(match.src.id)?.key || null;
      const faceFound = !!faceKey;
      return {
        pes21PlayerId: d.id,
        pes21Name: d.name,
        pes21Pos: d.posLabel,
        pes18PlayerId: match.src.id,
        pes18Name: match.src.name,
        originalFaceId: faceKey,
        matchMethod: match.method,
        ambiguousCandidates: [],
        manualOverride: false,
        status: faceFound ? 'READY' : 'FACE NOT FOUND',
        note: faceFound
          ? `${faceDb.get(faceKey).fileCount} files (${faceDb.get(faceKey).ftexCount} .ftex) • ${faceOf.get(match.src.id).how}`
          : `Folder face ID ${srcIdStr} tidak ditemukan di ZIP.`,
      };
    });

    recomputeMappingValidation(rows);
    return rows;
  }

  function recomputeMappingValidation(rows) {
    // 1. Detect duplicate PES21 target IDs or duplicate source Face IDs assigned twice
    const targetCounts = new Map();
    const faceUseCounts = new Map();

    for (const r of rows) {
      targetCounts.set(r.pes21PlayerId, (targetCounts.get(r.pes21PlayerId) || 0) + 1);
      if (r.originalFaceId) {
        faceUseCounts.set(r.originalFaceId, (faceUseCounts.get(r.originalFaceId) || 0) + 1);
      }
    }

    for (const r of rows) {
      if (targetCounts.get(r.pes21PlayerId) > 1) {
        r.status = 'DUPLICATE TARGET ID';
        r.note = `Target Player ID ${r.pes21PlayerId} muncul lebih dari satu kali!`;
      } else if (r.originalFaceId && faceUseCounts.get(r.originalFaceId) > 1) {
        r.status = 'AMBIGUOUS';
        r.note = `Face ID ${r.originalFaceId} terpasang pada lebih dari satu pemain PES21!`;
      } else if (r.originalFaceId && afrState.faceDb?.has(r.originalFaceId)) {
        r.status = 'READY';
        const fe = afrState.faceDb.get(r.originalFaceId);
        r.note = `${fe.fileCount} files (${fe.ftexCount} .ftex)`;
      } else if (r.pes18PlayerId && !r.originalFaceId) {
        r.status = 'FACE NOT FOUND';
        r.note = `Folder face ID ${r.pes18PlayerId} tidak ditemukan di ZIP.`;
      }
    }
  }

  /* =========================================================================
     6. AUTOMATIC RELINKING, POST-VERIFICATION & ZIP PACKAGING
     ========================================================================= */

  /* PES only reads textures from sourceimages/#windx11 and models from #Win */
  function normalizeFacePath(relPath) {
    const parts = relPath.split('/');
    const name = parts[parts.length - 1];
    const lower = name.toLowerCase();
    const inSource = parts.length === 1 || parts.some((p) => p.toLowerCase() === 'sourceimages');
    if (/\.ftexs?$/.test(lower) && inSource) return `sourceimages/#windx11/${name}`;
    if (lower === 'face.fpk' || lower === 'face.fpkd') return `#Win/${name}`;
    return relPath;
  }

  const findFtex = (files, base) =>
    files.find((f) => f.relPath.toLowerCase() === `sourceimages/#windx11/${base}.ftex`);

  /* .ftex files with external mip chunks need their .1.ftexs, .2.ftexs ... companions */
  function missingFtexChunks(files) {
    const names = new Set(files.map((f) => f.relPath.toLowerCase()));
    const missing = [];
    for (const f of files) {
      const lp = f.relPath.toLowerCase();
      if (!lp.endsWith('.ftex') || f.data.length < 0x40) continue;
      for (let i = 1; i <= f.data[0x20]; i++) {
        const chunk = lp.replace(/\.ftex$/, `.${i}.ftexs`);
        if (!names.has(chunk)) missing.push(chunk.split('/').pop());
      }
    }
    return missing;
  }

  function relinkFaceFolder(faceEntry, targetIdStr) {
    const files = [];
    const seen = new Set();
    const warnings = [];
    for (const f of faceEntry.files) {
      const relPath = normalizeFacePath(f.relPath);
      if (seen.has(relPath.toLowerCase())) {
        warnings.push(`File ganda diabaikan: ${f.relPath}`);
        continue;
      }
      if (relPath !== f.relPath) warnings.push(`Struktur diperbaiki: ${f.relPath} -> ${relPath}`);
      seen.add(relPath.toLowerCase());
      files.push({ relPath, data: f.data });
    }

    const ctx = {
      ownId: String(faceEntry.folderId || faceEntry.internalFaceIds?.[0] || faceEntry.faceId),
      missing: new Set(),
      external: new Set(),
      hasLocal: (base) => !!findFtex(files, base),
      copyFromDonor: (id, base) => {
        const donor = afrState.faceDb.get(String(id));
        if (!donor) return false;
        const src = donor.files
          .map((f) => ({ relPath: normalizeFacePath(f.relPath), data: f.data }))
          .filter((f) => {
            const n = f.relPath.toLowerCase();
            return n === `sourceimages/#windx11/${base}.ftex` ||
              (n.startsWith(`sourceimages/#windx11/${base}.`) && n.endsWith('.ftexs'));
          });
        if (!findFtex(src, base)) return false;
        files.push(...src);
        warnings.push(`Tekstur ${base} disalin dari folder face ${id}.`);
        return true;
      },
    };

    const changes = [];
    const out = [];
    // FPK/FMDL first: they may pull extra textures into "files"
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const lp = f.relPath.toLowerCase();
      let data = new Uint8Array(f.data); // everything else is kept byte-for-byte
      let res = null;
      if ((lp.endsWith('.fpk') || lp.endsWith('.fpkd')) && isFpkBytes(f.data)) {
        res = relinkFpkArchive(f.data, targetIdStr, null, ctx);
      } else if (lp.endsWith('.fmdl') && isFmdlBytes(f.data)) {
        res = relinkFmdlBinary(f.data, targetIdStr, null, ctx);
      }
      if (res) {
        data = res.bytes;
        for (const c of res.changes) changes.push({ file: f.relPath, ...c });
      }
      out.push({ relPath: f.relPath, data });
    }

    if (ctx.missing.size) warnings.push(`Tekstur tidak ada di ZIP: ${[...ctx.missing].join('; ')}`);
    if (ctx.external.size) {
      warnings.push(`Path dibiarkan (tekstur dari luar ZIP, harus sudah ada di game): ${[...ctx.external].join('; ')}`);
    }
    const chunks = missingFtexChunks(out);
    if (chunks.length) warnings.push(`File .ftexs hilang: ${chunks.join(', ')}`);
    // Face yang tekstur miliknya sendiri hilang/rosak jadi kelabu/belang di game: jangan dikeluarkan.
    // Path eksternal (ID lain / base game) dikekalkan asalkan tidak diubah supaya tetap dibaca oleh Fox Engine.
    const problems = [];
    if (ctx.missing.size) {
      problems.push(`tekstur utama tiada dalam ZIP (${[...ctx.missing].join('; ')})`);
    }
    if (chunks.length) problems.push(`fail .ftexs hilang (${chunks.join(', ')})`);
    const broken = out.filter((f) => f.relPath.toLowerCase().endsWith('.ftex'))
      .map((f) => ({ name: f.relPath.split('/').pop(), why: ftexProblem(f.data) }))
      .filter((x) => x.why).map((x) => `${x.name}: ${x.why}`);
    if (broken.length) problems.push(`fail .ftex rosak (${broken.join(', ')})`);
    if (problems.length) throw new Error(`Face dilangkau supaya tak kelabu/belang: ${problems.join(' | ')}`);
    return { files: out, changes, warnings, missing: [...ctx.missing], external: [...ctx.external] };
  }

  /* Read the OUTPUT back and check every texture reference */
  function verifyRelinkedFaceFiles(sourceFaceEntry, relinkedFiles, targetIdStr, missingList = []) {
    const known = new Set(missingList.flatMap((m) => m.split('/')[1].split(', ')));
    let verifiedFmdls = 0;
    let verifiedTargetPaths = 0;
    let verifiedTextures = 0;

    const checkFmdl = (data, name) => {
      const fi = parseFmdlStructure(data);
      const why = fmdlProblem(fi, data.length);
      if (why) throw new Error(`FMDL "${name}" rosak: ${why}.`);
      verifiedFmdls++;
      for (const t of fi.textures) {
        const m = FACE_PATH_SINGLE_RE.exec(t.path);
        if (!m || m[1] !== targetIdStr) continue;
        verifiedTargetPaths++;
        const base = texBase(t.file);
        if (findFtex(relinkedFiles, base)) verifiedTextures++;
        else if (!known.has(base)) throw new Error(`Tekstur "${base}" dirujuk "${name}" tetapi tidak ada di output.`);
      }
    };

    if (relinkedFiles.length < 1) throw new Error('Folder output kosong.');
    for (const f of relinkedFiles) {
      const lp = f.relPath.toLowerCase();
      if (lp.endsWith('.fmdl') && isFmdlBytes(f.data)) checkFmdl(f.data, f.relPath);
      if (!lp.endsWith('.fpk') || !isFpkBytes(f.data)) continue;
      const parsed = parseFpkEntries(f.data);
      if (parsed.totalSizeHdr !== f.data.length) {
        throw new Error(`Header size FPK (${parsed.totalSizeHdr}) != byteLength (${f.data.length}).`);
      }
      for (const e of parsed.entries) {
        if (e.dataOff % 16 !== 0) throw new Error(`Entry FPK "${e.name}" tidak 16-byte aligned.`);
        if (isFmdlBytes(e.data)) checkFmdl(e.data, e.name);
      }
    }

    const ftexCount = relinkedFiles.filter((f) => f.relPath.toLowerCase().endsWith('.ftex')).length;
    return { verifiedFmdls, verifiedTargetPaths, verifiedTextures, ftexCount };
  }

  /* ---------- Cerahkan tekstur kulit face (FTEX DXT5) ----------
   * Hanya warna hujung (endpoint) blok DXT5 diubah: resolusi, mipmap, alpha dan
   * susunan fail kekal. Kalau format tidak dikenali, fail asal dipakai. */
  const FACE_SKIN_RE = /(^|\/)face_bsm[^/]*\.ftex$/i;

  async function pipeBytes(data, Stream) {
    const out = new Blob([data]).stream().pipeThrough(new Stream('deflate'));
    return new Uint8Array(await new Response(out).arrayBuffer());
  }

  function liftDxt5Colors(block, gamma) {
    const dv = new DataView(block.buffer, block.byteOffset, block.byteLength);
    const lift = (v, max) => Math.round(Math.pow(v / max, gamma) * max);
    for (let o = 8; o + 4 <= block.length; o += 16) {
      for (const at of [o, o + 2]) {
        const c = dv.getUint16(at, true);
        dv.setUint16(at, (lift(c >> 11, 31) << 11) | (lift((c >> 5) & 63, 63) << 5) | lift(c & 31, 31), true);
      }
    }
  }

  async function readFtexMips(data) {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (dv.getUint32(0, true) !== 0x58455446 || dv.getUint16(8, true) !== 4 || data[0x20] !== 0) {
      throw new Error('format FTEX bukan DXT5 tunggal');
    }
    const mips = [];
    for (let i = 0; i < data[0x10]; i++) {
      const entry = 0x40 + i * 16;
      const off = dv.getUint32(entry, true);
      const size = dv.getUint32(entry + 4, true);
      const chunks = [];
      for (let k = 0; k < dv.getUint16(entry + 14, true); k++) {
        const len = dv.getUint16(off + k * 8, true);
        const offRaw = dv.getUint32(off + k * 8 + 4, true);
        const start = off + (offRaw & 0x7fffffff);
        if (start + len > data.length) throw new Error('chunk FTEX di luar fail');
        const body = data.subarray(start, start + len);
        chunks.push(offRaw >>> 31 ? body.slice() : await pipeBytes(body, DecompressionStream));
      }
      if (chunks.reduce((n, c) => n + c.length, 0) !== size) throw new Error('saiz mipmap FTEX tidak sepadan');
      mips.push(chunks);
    }
    return mips;
  }

  async function brightenFtex(data, gamma) {
    const mips = await readFtexMips(data);
    const headerLen = 0x40 + mips.length * 16;
    const header = data.slice(0, headerLen);
    const hv = new DataView(header.buffer);
    const parts = [];
    let pos = headerLen;
    for (let i = 0; i < mips.length; i++) {
      const table = new Uint8Array(mips[i].length * 8);
      const tv = new DataView(table.buffer);
      const bodies = [];
      let rel = table.length;
      for (let k = 0; k < mips[i].length; k++) {
        const plain = mips[i][k];
        if (plain.length % 16) throw new Error('blok DXT5 tidak penuh');
        liftDxt5Colors(plain, gamma);
        const packed = await pipeBytes(plain, CompressionStream);
        const body = packed.length < plain.length ? packed : plain;
        tv.setUint16(k * 8, body.length, true);
        tv.setUint16(k * 8 + 2, plain.length, true);
        tv.setUint32(k * 8 + 4, (rel | (body === plain ? 0x80000000 : 0)) >>> 0, true);
        bodies.push(body);
        rel += body.length;
      }
      hv.setUint32(0x40 + i * 16, pos, true);
      hv.setUint32(0x40 + i * 16 + 8, rel, true);
      parts.push(table, ...bodies);
      pos += rel;
    }
    const out = new Uint8Array(pos);
    out.set(header);
    let at = headerLen;
    for (const part of parts) { out.set(part, at); at += part.length; }
    await readFtexMips(out); // baca semula sebelum dipakai
    return out;
  }

  function addBrightenControl() {
    const anchor = $('afrLiveCpkLayout')?.closest('label');
    if (!anchor || $('afrBrighten')) return;
    const label = document.createElement('label');
    label.style.cssText = 'font-size:12px;margin-right:12px';
    label.innerHTML = 'Cerahkan face <select id="afrBrighten" class="select-input">' +
      '<option value="1">Off (asal)</option><option value="0.9">Sedikit</option><option value="0.8">Lebih cerah</option></select>';
    anchor.before(label);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addBrightenControl);
  else addBrightenControl();

  /* ---------- Minifaces ---------- */
  // 54861.dds, player_54861.dds, 54861_Nama.dds
  const MINIFACE_RE = /^(?:(?:player[_\- ]?)?(\d{2,10})|(?:player[_\- ]?)?(\d{4,10})[_\- ][^/]*)\.(dds|png)$/i;
  const isDds = (d) => d.length > 128 && d[0] === 0x44 && d[1] === 0x44 && d[2] === 0x53 && d[3] === 0x20;
  const isMinifacePath = (p) => !/\/sourceimages\//i.test(`/${p}`) && MINIFACE_RE.test(p.split('/').pop());
  // Miniface yang dinamakan ikut pemain: hanya dalam folder miniface/portrait atau di akar ZIP
  const isNamedMiniface = (p) => /\.dds$/i.test(p) && !/\/sourceimages\//i.test(`/${p}`) &&
    (!p.includes('/') || /(mini|portrait)[^/]*\/[^/]+$/i.test(p)) &&
    !/^(face|hair|eye|oral|teeth|portrait)([_.]|$)/i.test(p.split('/').pop());

  function collectMinifaces(extractedFiles, faceDb, warnings) {
    const found = new Map();
    for (const f of extractedFiles) {
      const file = f.path.split('/').pop();
      let key = null;
      if (isMinifacePath(f.path)) {
        const m = MINIFACE_RE.exec(file);
        key = m[1] || m[2];
      } else if (isNamedMiniface(f.path)) {
        const name = compactName(faceNameText(file.replace(/\.dds$/i, '')));
        if (name) key = `name:${name}`;
      }
      if (!key) continue;
      if (!isDds(f.data)) {
        warnings.push(`Miniface "${f.path}" bukan DDS valid; game butuh .dds (tidak dikonversi).`);
      } else if (found.has(key)) {
        warnings.push(`Miniface ganda untuk ${key.replace('name:', '')}: "${f.path}" diabaikan.`);
      } else {
        found.set(key, { path: f.path, data: f.data });
      }
    }
    for (const [id, face] of faceDb) {
      const p = face.files.find((f) => f.relPath.split('/').pop().toLowerCase() === 'portrait.dds');
      if (p && !found.has(id) && isDds(p.data)) found.set(id, { path: `${face.rootPath}/${p.relPath}`, data: p.data });
    }
    return found;
  }

  /* Ikut ID pemain PES18, kemudian portrait/ID folder face miliknya, kemudian nama */
  function minifaceForPlayer(minifaces, player, faceKey, faceDb) {
    const folderId = faceKey ? faceDb?.get(faceKey)?.folderId : null;
    const keys = [player.id && String(player.id), faceKey, folderId];
    for (const name of [player.name, player.shirt || player.shirtName]) {
      const k = compactName(name);
      if (k) keys.push(`name:${k}`);
    }
    for (const k of keys) if (k && minifaces.has(k)) return minifaces.get(k);
    return null;
  }

  function minifaceFor(row) {
    if (row.status === 'AMBIGUOUS' || row.status === 'DUPLICATE TARGET ID') return null;
    if (!row.pes18PlayerId && !row.originalFaceId) return null;
    const player = { id: row.pes18PlayerId, name: row.pes18PlayerId ? row.pes18Name : '' };
    return minifaceForPlayer(afrState.minifaces, player, row.originalFaceId, afrState.faceDb);
  }

  /* The game shows its generated face instead of the folder face while "edited face/hair" is set */
  function buildFaceFixTed(targetIds) {
    const u = unmaskTedBinary(afrState.pes21.rawBytes);
    const dec = new Uint8Array(u.decrypted);
    let fixed = 0;
    for (const p of afrState.pes21.players) {
      if (!targetIds.has(p.id)) continue;
      const off = M21.PLAYERS_START + p.slot * M21.PLAYER_STRIDE + 0xf4;
      if (dec[off] & 0x03) {
        dec[off] &= ~0x03;
        fixed++;
      }
      const offCopy = M21.PLAYERS_START + p.slot * M21.PLAYER_STRIDE + 0xf8;
      const copyFrom = dec.subarray(offCopy, offCopy + 4);
      const id = new DataView(dec.buffer, dec.byteOffset + offCopy, 4).getUint32(0, true);
      if (id && id !== p.id) {
        copyFrom.fill(0);
        fixed++;
      }
    }
    return fixed ? { fixed, bytes: packTedBinary(new Uint8Array(u.headerRaw), u.rot, dec).bytes } : null;
  }

  async function executeAutoRelinking() {
    if (afrState.isBusy) return;
    const readyRows = afrState.mappings.filter((r) => r.status === 'READY');
    const miniRows = afrState.mappings.filter((r) => minifaceFor(r));
    if (!readyRows.length && !miniRows.length) {
      showToast('Belum ada pemain yang cocok. Jalankan Auto Edit dulu, atau pilih face manual di tabel.', 'warn');
      return;
    }

    const dupExists = afrState.mappings.some((r) => r.status === 'DUPLICATE TARGET ID');
    if (dupExists) {
      showToast('Terdapat DUPLICATE TARGET ID! Selesaikan konflik terlebih dahulu.', 'err');
      return;
    }

    afrState.isBusy = true;
    invalidateRelinkOutput();
    updateActionButtons();

    const useLiveCpkLayout = $('afrLiveCpkLayout') ? $('afrLiveCpkLayout').checked : true;
    const t0 = performance.now();

    try {
      setStep('relink', 'Processing');
      setStep('validate', 'Waiting');
      setStep('packZip', 'Waiting');

      const zipEntries = [];
      const relinkResults = [];
      const processedTargetIds = new Set();
      let successCount = 0;
      let errorCount = 0;

      for (let idx = 0; idx < readyRows.length; idx++) {
        const row = readyRows[idx];
        const targetIdStr = String(row.pes21PlayerId);
        const oldFaceIdStr = String(row.originalFaceId);
        const faceEntry = afrState.faceDb.get(oldFaceIdStr);

        setProgressBar(
          Math.round(((idx + 0.2) / readyRows.length) * 70),
          `Relinking Faces: ${idx + 1} / ${readyRows.length} (${row.pes21Name}: ${oldFaceIdStr} -> ${targetIdStr})`
        );
        await yieldUI();

        try {
          if (!faceEntry) throw new Error(`Face ID ${oldFaceIdStr} hilang dari Face Database.`);
          if (processedTargetIds.has(targetIdStr)) {
            throw new Error(`Target ID ganda terdeteksi saat eksekusi (${targetIdStr}).`);
          }
          processedTargetIds.add(targetIdStr);

          const prepared = await prepareFaceEntry(faceEntry);
          if (prepared.converted.length) addLog(`FACE ${oldFaceIdStr}: DDS ditukar ke FTEX (${prepared.converted.join(', ')}).`, 'ok');
          if (prepared.failed.length) addLog(`FACE ${oldFaceIdStr}: DDS gagal ditukar: ${prepared.failed.join('; ')}`, 'warn');
          const res = relinkFaceFolder(prepared.entry, targetIdStr);
          const relinkedFiles = res.files;
          const binaryChanges = res.changes;
          for (const w of res.warnings) addLog(`FACE ${oldFaceIdStr} -> ${targetIdStr}: ${w}`, 'warn');

          relinkResults.push({
            row,
            faceEntry,
            oldFaceId: oldFaceIdStr,
            targetPlayerId: row.pes21PlayerId,
            relinkedFiles,
            binaryChanges,
            warnings: res.warnings,
            missing: res.missing,
            validation: null,
            ok: true,
            error: null,
          });
        } catch (err) {
          errorCount++;
          row.status = 'ERROR';
          row.note = err.message;
          addLog(`FACE ${oldFaceIdStr} -> ${targetIdStr}: ${err.message}`, 'warn');
          relinkResults.push({
            row,
            faceEntry,
            oldFaceId: oldFaceIdStr,
            targetPlayerId: row.pes21PlayerId,
            relinkedFiles: [],
            binaryChanges: [],
            validation: null,
            ok: false,
            error: err.message,
          });
        }
      }

      setStep('relink', 'Completed');
      setStep('validate', 'Processing');

      // STEP: OUTPUT VALIDATION (Mandatory binary read-back check on EVERY relinked face)
      for (let i = 0; i < relinkResults.length; i++) {
        const item = relinkResults[i];
        setProgressBar(
          70 + Math.round(((i + 1) / Math.max(1, relinkResults.length)) * 15),
          `Validating Output: ${i + 1} / ${relinkResults.length}`
        );
        await yieldUI();

        if (!item.ok) continue;
        try {
          item.validation = verifyRelinkedFaceFiles(item.faceEntry, item.relinkedFiles, String(item.targetPlayerId), item.missing);
          successCount++;
        } catch (err) {
          item.ok = false;
          item.error = `Validation Failed: ${err.message}`;
          item.row.status = 'ERROR';
          item.row.note = item.error;
          errorCount++;
        }
      }

      if (successCount === 0 && !miniRows.length) {
        setStep('validate', 'Error');
        throw new Error('Tidak ada face yang lolos validasi output. Proses dibatalkan.');
      }

      setStep('validate', 'Completed');
      setStep('packZip', 'Processing');
      setProgressBar(88, 'Generating organized PES 2021 ZIP package...');
      await yieldUI();

      const gamma = Number($('afrBrighten')?.value || 1);
      if (gamma < 1) {
        setProgressBar(88, 'Mencerahkan tekstur face...');
        for (const item of relinkResults.filter((x) => x.ok)) {
          for (const f of item.relinkedFiles.filter((x) => FACE_SKIN_RE.test(x.relPath))) {
            try {
              f.data = await brightenFtex(f.data, gamma);
            } catch (err) {
              addLog(`${item.row.pes21Name}: ${f.relPath} kekal asal (${err.message})`, 'warn');
            }
          }
        }
      }

      // Build organized ZIP output
      const folderPrefix = useLiveCpkLayout
        ? 'Face_Relink_Output/Relinked_Faces/Asset/model/character/face/real'
        : 'Face_Relink_Output/Relinked_Faces';

      for (const item of relinkResults) {
        if (!item.ok) continue;
        for (const f of item.relinkedFiles) {
          zipEntries.push({
            name: `${folderPrefix}/${item.targetPlayerId}/${f.relPath}`,
            data: f.data,
          });
        }
      }

      // Minifaces: rename to the PES 21 ID, DDS bytes untouched
      const minifaceResults = [];
      for (const row of miniRows) {
        const mini = minifaceFor(row);
        const target = row.pes21PlayerId;
        zipEntries.push({
          name: `Face_Relink_Output/Relinked_Faces/common/render/symbol/player/${target}.dds`,
          data: mini.data,
        });
        zipEntries.push({ name: `Face_Relink_Output/Minifaces_By_ID/${target}.dds`, data: mini.data });
        minifaceResults.push({ player: row.pes21Name, source: mini.path, targetId: target });
      }

      const faceFix = buildFaceFixTed(new Set(relinkResults.filter((x) => x.ok).map((x) => x.targetPlayerId)));
      if (faceFix) {
        const base = afrState.pes21.filename.replace(/\.ted$/i, '');
        zipEntries.push({ name: `Face_Relink_Output/PES21_TED_FaceFix/${base}_facefix.ted`, data: faceFix.bytes });
      }
      const allWarnings = relinkResults.flatMap((x) => (x.warnings || []).map((w) => `${x.row.pes21Name}: ${w}`));

      const elapsedMs = performance.now() - t0;
      const missingCount = afrState.mappings.filter((r) => r.status === 'FACE NOT FOUND').length;
      const notMatchedCount = afrState.mappings.filter((r) => r.status === 'PLAYER NOT MATCHED').length;
      const ambiguousCount = afrState.mappings.filter((r) => r.status === 'AMBIGUOUS').length;

      const reportObj = {
        tool: 'PES Converter Pro v4.3.0 — Auto Face ID Relinker',
        copyright: '© 2026 Relxzor & Figo Patch',
        generatedAt: new Date().toISOString(),
        elapsedMs: Math.round(elapsedMs),
        pes18Reference: {
          filename: afrState.pes18.filename,
          teamName: afrState.pes18.teamName,
          teamId: afrState.pes18.teamId,
          playerCount: afrState.pes18.players.length,
        },
        pes21Target: {
          filename: afrState.pes21.filename,
          teamName: afrState.pes21.teamName,
          teamId: afrState.pes21.teamId,
          playerCount: afrState.pes21.players.length,
        },
        faceCollection: {
          filename: afrState.zipFile.filename,
          detectedFaceFolders: afrState.faceDb.size,
          layout: useLiveCpkLayout ? 'LiveCPK (Asset/model/character/face/real/<ID>)' : 'Flat (<ID>/)',
        },
        summary: {
          totalPes21Players: afrState.mappings.length,
          facesAvailableInZip: afrState.faceDb.size,
          relinkedVerified: successCount,
          faceNotFound: missingCount,
          playerNotMatched: notMatchedCount,
          ambiguous: ambiguousCount,
          errors: errorCount,
          minifacesRelinked: minifaceResults.length,
          playersWithoutMiniface: afrState.mappings.filter((r) => !minifaceFor(r)).map((r) => r.pes21Name),
          faceEditFlagsCleared: faceFix ? faceFix.fixed : 0,
        },
        minifaces: minifaceResults,
        warnings: allWarnings,
        mappings: afrState.mappings.map((r) => {
          const exec = relinkResults.find((x) => x.row === r);
          return {
            pes18Player: r.pes18Name,
            pes18OriginalFaceId: r.originalFaceId,
            pes21TargetPlayerId: r.pes21PlayerId,
            pes21PlayerName: r.pes21Name,
            matchMethod: r.matchMethod,
            manualOverride: r.manualOverride,
            status: exec ? (exec.ok ? 'RELINKED_VERIFIED' : 'ERROR') : r.status,
            binaryChanges: exec ? exec.binaryChanges : [],
            validation: exec ? exec.validation : null,
            error: exec ? exec.error : null,
          };
        }),
      };

      const reportJson = JSON.stringify(reportObj, null, 2);
      const summaryLines = [
        '========================================================================',
        'PES CONVERTER PRO v4.3.0 — AUTO FACE ID RELINKER SUMMARY',
        'Copyright (c) 2026 Relxzor & Figo Patch',
        '========================================================================',
        `PES18 Reference : ${afrState.pes18.teamName} (${afrState.pes18.filename})`,
        `PES21 Target    : ${afrState.pes21.teamName} (ID ${afrState.pes21.teamId}, ${afrState.pes21.filename})`,
        `Source Face ZIP : ${afrState.zipFile.filename} (${afrState.faceDb.size} face folders detected)`,
        `Relinked & Verified : ${successCount} / ${afrState.mappings.length} players`,
        `Face Not Found      : ${missingCount}`,
        `Player Not Matched  : ${notMatchedCount}`,
        `Ambiguous           : ${ambiguousCount}`,
        `Errors              : ${errorCount}`,
        `Minifaces           : ${minifaceResults.length}`,
        `TED face fix        : ${faceFix ? `${faceFix.fixed} pemain (PES21_TED_FaceFix)` : 'tidak diperlukan'}`,
        '',
        '--- PERINGATAN ---',
        ...(allWarnings.length ? allWarnings : ['(tidak ada)']),
        '',
        '--- RELINKED FACE MAPPING ---',
        ...relinkResults
          .filter((x) => x.ok)
          .map(
            (x) =>
              `${String(x.oldFaceId).padEnd(8)} -> ${String(x.targetPlayerId).padEnd(8)} | ${x.row.pes21Name} (FMDL verified: ${x.validation.verifiedFmdls}, .ftex: ${x.validation.ftexCount})`
          ),
        '',
        '--- PES 2021 INSTALLATION (SIDER LIVECPK) ---',
        '1. Salin ISI folder "Relinked_Faces" (Asset + common) ke root livecpk Sider kamu',
        '   (contoh: Sider/livecpk/Faces/Asset/model/character/face/real/<PES21_ID>/).',
        '2. Pastikan sider.ini memiliki baris: cpk.root = ".\\livecpk\\Faces"',
        '3. Atau pack folder "Relinked_Faces/Asset" menjadi .cpk via CRI Packed File Maker.',
      ];
      const summaryTxt = summaryLines.join('\n');

      zipEntries.push({ name: 'Face_Relink_Output/Face_Relink_Report.json', data: utf8Encoder.encode(reportJson) });
      zipEntries.push({ name: 'Face_Relink_Output/Relink_Summary.txt', data: utf8Encoder.encode(summaryTxt) });

      const zipBytes = buildZipArchive(zipEntries);
      const safeTeam = afrState.pes21.teamName.replace(/[^A-Za-z0-9_\-]/g, '_') || 'PES21_Team';
      const zipFilename = `Face_Relink_${safeTeam}_ID${afrState.pes21.teamId}.zip`;

      afrState.relinkOutput = {
        zipBytes,
        zipFilename,
        reportJson,
        summaryTxt,
        stats: reportObj.summary,
        results: relinkResults,
      };

      setStep('packZip', 'Completed');
      setProgressBar(100, `Completed: ${successCount} / ${readyRows.length} faces relinked & verified (${formatBytes(zipBytes.length)})`);

      renderMappingTable();
      addLog(
        `AUTO FACE RELINKER: ${successCount} faces relinked & verified (${missingCount} not found, ${ambiguousCount} ambiguous, ${errorCount} error) -> ${zipFilename}`,
        errorCount ? 'warn' : 'ok'
      );
      showToast(`Auto Relinking selesai! ${successCount} face terverifikasi siap diunduh.`, 'ok');
      if (typeof showCopyrightOverlay3s === 'function') showCopyrightOverlay3s();
    } catch (err) {
      setProgressBar(0, `Error: ${err.message}`);
      addLog(`Auto Face Relinker gagal: ${err.message}`, 'err');
      showToast(err.message, 'err');
    } finally {
      afrState.isBusy = false;
      updateActionButtons();
    }
  }

  /* =========================================================================
     7. UI RENDERING (UPLOAD CARDS, MAPPING PREVIEW & MANUAL OVERRIDE)
     ========================================================================= */

  function updateUploadCardsUI() {
    if (afrState.pes21) {
      const p = afrState.pes21;
      $('afr21Meta').innerHTML =
        `<strong>${escapeHtml(p.filename)}</strong><br>` +
        `Team: ${escapeHtml(p.teamName)} (ID <span class="mono">${p.teamId}</span>) • ${p.players.length} pemain • ${formatBytes(p.size)}<br>` +
        `<span style="color:${p.hashVerified ? '#4ade80' : '#fbbf24'}">${p.hashVerified ? 'Valid PES 2021 (SHA-256 OK)' : 'PES 2021 Loaded (Unverified Hash)'}</span>`;
    }
    if (afrState.pes18) {
      const p = afrState.pes18;
      $('afr18Meta').innerHTML =
        `<strong>${escapeHtml(p.filename)}</strong><br>` +
        `Team: ${escapeHtml(p.teamName)} (ID <span class="mono">${p.teamId}</span>) • ${p.players.length} pemain • ${formatBytes(p.size)}<br>` +
        `<span style="color:${p.hashVerified ? '#4ade80' : '#fbbf24'}">${p.hashVerified ? 'Valid PES 2018 (SHA-256 OK)' : 'PES 2018 Loaded (Unverified Hash)'}</span>`;
    }
    if (afrState.zipFile) {
      const z = afrState.zipFile;
      const scannedInfo = afrState.faceDb
        ? `<span style="color:#4ade80">Extracted &amp; Scanned: ${afrState.faceDb.size} face folders, ${afrState.minifaces.size} miniface (${afrState.faceScanMeta.totalFiles} files)</span>`
        : `<span style="color:#c4b5fd">ZIP Loaded — Klik "Scan Face Collection" untuk mengekstrak.</span>`;
      $('afrZipMeta').innerHTML =
        `<strong>${escapeHtml(z.filename)}</strong> (${formatBytes(z.size)})<br>${scannedInfo}`;
    }
  }

  function statusStyle(st) {
    return {
      READY: 'color:#4ade80;font-weight:700',
      'FACE NOT FOUND': 'color:#fbbf24;font-weight:700',
      'PLAYER NOT MATCHED': 'color:#93c5fd;font-weight:700',
      AMBIGUOUS: 'color:#f59e0b;font-weight:700',
      'DUPLICATE TARGET ID': 'color:#f87171;font-weight:700',
      ERROR: 'color:#f87171;font-weight:700',
    }[st] || 'color:#c4b5fd';
  }

  function renderMappingTable() {
    const tbody = $('afrMappingBody');
    const summaryEl = $('afrMappingSummary');
    if (!tbody || !summaryEl) return;

    if (!afrState.mappings.length) {
      summaryEl.textContent = 'Belum ada mapping. Upload ketiga file, Scan Face Collection, lalu Generate Face Mapping.';
      tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Belum ada data mapping face.</td></tr>';
      return;
    }

    const cnt = (st) => afrState.mappings.filter((r) => r.status === st).length;
    summaryEl.textContent =
      `Total: ${afrState.mappings.length} | READY: ${cnt('READY')} | FACE NOT FOUND: ${cnt('FACE NOT FOUND')} | ` +
      `NOT MATCHED: ${cnt('PLAYER NOT MATCHED')} | AMBIGUOUS: ${cnt('AMBIGUOUS')} | DUPLICATE: ${cnt('DUPLICATE TARGET ID')} | ERROR: ${cnt('ERROR')}`;

    const allFaceIds = afrState.faceDb ? Array.from(afrState.faceDb.keys()).sort((a, b) => Number(a) - Number(b)) : [];
    const p18NameById = new Map((afrState.pes18?.players || []).map((p) => [String(p.id), p.name]));

    tbody.innerHTML = afrState.mappings
      .map((r, idx) => {
        const opts = [
          `<option value="">-- Tanpa Face / Lewati --</option>`,
          ...allFaceIds.map((fid) => {
            const owner = p18NameById.get(fid) ? ` (${p18NameById.get(fid)})` : '';
            const sel = r.originalFaceId === fid ? ' selected' : '';
            return `<option value="${escapeHtml(fid)}"${sel}>Face ${escapeHtml(fid)}${escapeHtml(owner)}</option>`;
          }),
        ].join('');

        return `
          <tr>
            <td>
              <strong>${escapeHtml(r.pes18Name)}</strong>
              <div style="font-size:11px;color:#8b86a8">PES21: ${escapeHtml(r.pes21Name)} (${escapeHtml(r.pes21Pos)})</div>
            </td>
            <td class="mono accent">${r.originalFaceId ? escapeHtml(r.originalFaceId) : '—'}</td>
            <td class="mono"><strong>${r.pes21PlayerId}</strong></td>
            <td class="mono" style="font-size:11px;color:#c4b5fd">
              ${escapeHtml(r.matchMethod)}
              <div style="color:#8b86a8">${escapeHtml(r.note)}</div>
              <div style="color:${minifaceFor(r) ? '#4ade80' : '#fbbf24'}">Miniface: ${minifaceFor(r) ? 'OK' : 'tidak ada'}</div>
            </td>
            <td>
              <select class="select-input afr-manual-select" data-row-idx="${idx}" style="min-width:175px;font-size:11.5px;padding:5px 8px">
                ${opts}
              </select>
            </td>
            <td class="mono" style="${statusStyle(r.status)}">${escapeHtml(r.status)}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.afr-manual-select').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.rowIdx);
        const row = afrState.mappings[idx];
        const chosenFaceId = e.target.value || null;
        row.originalFaceId = chosenFaceId;
        row.manualOverride = true;
        row.matchMethod = chosenFaceId ? 'Manual Override' : 'Manual Skip';
        if (chosenFaceId) {
          const owner = afrState.pes18?.players.find((p) => String(p.id) === chosenFaceId);
          row.pes18PlayerId = owner ? owner.id : Number(chosenFaceId);
          row.pes18Name = owner ? owner.name : `Custom Face #${chosenFaceId}`;
        } else {
          row.pes18PlayerId = null;
          row.pes18Name = '-';
          row.status = 'PLAYER NOT MATCHED';
          row.note = 'Dilewati secara manual.';
        }
        recomputeMappingValidation(afrState.mappings);
        invalidateRelinkOutput('Manual mapping updated — siap untuk Start Auto Relinking.');
        renderMappingTable();
        updateActionButtons();
      });
    });
  }

  /* =========================================================================
     8. EVENT WIRING & AUTO PLAYER EDITOR INTEGRATION
     ========================================================================= */

  function wireEvents() {
    if (!$('afrSection')) return;
    renderProgressSteps();
    updateActionButtons();

    // Input A: PES21 Team File (.TED)
    $('afr21Input')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        setStep('read21', 'Processing');
        const bytes = new Uint8Array(await f.arrayBuffer());
        const parsed = readTedTeamPlayers(bytes, f.name);
        if (parsed.version !== 'PES21') throw new Error('File harus berformat PES 2021 (.ted).');
        afrState.pes21 = parsed;
        afrState.mappings = [];
        afrState.mappingValidated = false;
        setStep('read21', 'Completed');
        invalidateRelinkOutput();
        updateUploadCardsUI();
        renderMappingTable();
        updateActionButtons();
        showToast(`PES21 Team dimuat: ${parsed.teamName} (${parsed.players.length} pemain)`, 'ok');
      } catch (err) {
        setStep('read21', 'Error');
        showToast(err.message, 'err');
      }
    });

    // Input B: PES18 Reference Team (.TED)
    $('afr18Input')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        setStep('read18', 'Processing');
        const bytes = new Uint8Array(await f.arrayBuffer());
        const parsed = readTedTeamPlayers(bytes, f.name);
        if (parsed.version !== 'PES18') throw new Error('File harus berformat PES 2018 (.ted).');
        afrState.pes18 = parsed;
        afrState.mappings = [];
        afrState.mappingValidated = false;
        setStep('read18', 'Completed');
        invalidateRelinkOutput();
        updateUploadCardsUI();
        renderMappingTable();
        updateActionButtons();
        showToast(`PES18 Reference dimuat: ${parsed.teamName} (${parsed.players.length} pemain)`, 'ok');
      } catch (err) {
        setStep('read18', 'Error');
        showToast(err.message, 'err');
      }
    });

    // Input C: PES18 Face Collection (.ZIP)
    $('afrZipInput')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const rawBytes = new Uint8Array(await f.arrayBuffer());
        afrState.zipFile = { filename: f.name, size: f.size, rawBytes };
        afrState.faceDb = null;
        afrState.faceScanMeta = null;
        afrState.mappings = [];
        afrState.mappingValidated = false;
        setStep('extractZip', 'Waiting');
        setStep('scanDirs', 'Waiting');
        setStep('buildDb', 'Waiting');
        setStep('match', 'Waiting');
        invalidateRelinkOutput('ZIP siap dipindai. Klik "Scan Face Collection".');
        updateUploadCardsUI();
        renderMappingTable();
        updateActionButtons();
        showToast(`ZIP dimuat: ${f.name} (${formatBytes(f.size)})`, 'ok');
      } catch (err) {
        showToast(`Gagal membaca ZIP: ${err.message}`, 'err');
      }
    });

    // Quick Import from Auto Player Editor (reuse existing Auto Edit output + PES18 input!)
    $('afrSyncFromApeBtn')?.addEventListener('click', async () => {
      try {
        const apeRes = window.AutoPlayerEditor?.getLastResult?.();
        const f18 = $('ape18')?.files?.[0];
        if (!apeRes && !f18) {
          return showToast('Jalankan Auto Player Editor di atas terlebih dahulu, atau upload file secara manual.', 'warn');
        }
        if (apeRes?.bytes) {
          setStep('read21', 'Processing');
          afrState.pes21 = readTedTeamPlayers(apeRes.bytes, apeRes.outputFilename || 'AutoEdited_PES21.ted');
          setStep('read21', 'Completed');
        }
        if (f18) {
          setStep('read18', 'Processing');
          const b18 = new Uint8Array(await f18.arrayBuffer());
          afrState.pes18 = readTedTeamPlayers(b18, f18.name);
          setStep('read18', 'Completed');
        }
        afrState.mappings = [];
        afrState.mappingValidated = false;
        invalidateRelinkOutput('Data tim disinkronkan dari Auto Player Editor.');
        updateUploadCardsUI();
        renderMappingTable();
        updateActionButtons();
        showToast('Berhasil sinkron data PES18 & hasil Auto Edit PES21!', 'ok');
      } catch (err) {
        showToast(`Sinkronisasi gagal: ${err.message}`, 'err');
      }
    });

    // Button 1: Scan Face Collection
    async function scanZip() {
      if (!afrState.zipFile || afrState.isBusy) return;
      afrState.isBusy = true;
      updateActionButtons();
      try {
        setStep('extractZip', 'Processing');
        setProgressBar(5, `Extracting ${afrState.zipFile.filename}...`);
        await yieldUI();

        const extracted = await extractZipArchive(afrState.zipFile.rawBytes, (done, total, path) => {
          const pct = 5 + Math.round((done / Math.max(1, total)) * 45);
          setProgressBar(pct, `Extracting ZIP: ${done} / ${total} (${path.split('/').pop()})`);
        });
        setStep('extractZip', 'Completed');

        setStep('scanDirs', 'Processing');
        setProgressBar(60, 'Scanning face directories & inspecting FPK/FMDL headers...');
        await yieldUI();

        const { faceDb, meta } = await scanFaceCollectionFiles(extracted);
        const minifaces = collectMinifaces(extracted, faceDb, meta.warnings);
        for (const face of faceDb.values()) {
          face.files = face.files.filter((f) => !isMinifacePath(f.fullPath));
          face.fileCount = face.files.length;
        }
        afrState.minifaces = minifaces;
        setStep('scanDirs', 'Completed');

        setStep('buildDb', 'Processing');
        setProgressBar(90, 'Building Face ID database...');
        await yieldUI();

        afrState.faceDb = faceDb;
        afrState.faceScanMeta = meta;
        afrState.mappings = [];
        afrState.mappingValidated = false;
        setStep('buildDb', 'Completed');
        setProgressBar(100, `Face Database ready: ${faceDb.size} face folder(s), ${minifaces.size} miniface(s) from ${meta.totalFiles} files.`);

        updateUploadCardsUI();
        renderMappingTable();
        addLog(`FACE SCAN: ${faceDb.size} face folder(s) detected in "${afrState.zipFile.filename}".`, 'ok');
        for (const w of meta.warnings) addLog(`FACE SCAN WARN: ${w}`, 'warn');
        showToast(`Ditemukan ${faceDb.size} folder face & ${minifaces.size} miniface PES 18!`, 'ok');
      } catch (err) {
        setStep('extractZip', 'Error');
        setProgressBar(0, `Error: ${err.message}`);
        addLog(`Face ZIP scan error: ${err.message}`, 'err');
        showToast(err.message, 'err');
      } finally {
        afrState.isBusy = false;
        updateActionButtons();
      }
    }
    $('afrScanZipBtn')?.addEventListener('click', scanZip);

    // Button 2: Generate Face Mapping
    async function generateMapping() {
      if (!afrState.pes18 || !afrState.pes21 || !afrState.faceDb || afrState.isBusy) return;
      afrState.isBusy = true;
      updateActionButtons();
      try {
        setStep('match', 'Processing');
        setProgressBar(40, 'Matching PES18 players with PES21 edited players...');
        await yieldUI();

        afrState.mappings = buildFaceMappings(afrState.pes18, afrState.pes21, afrState.faceDb);
        // PES21 file not edited yet (no player matches): run Auto Edit on it, then map again
        if (!afrState.mappings.some((r) => r.pes18PlayerId) && window.AutoPlayerEditor?.run &&
            afrState.pes18.rawBytes && afrState.pes21.rawBytes) {
          const edited = window.AutoPlayerEditor.run(afrState.pes18.rawBytes, afrState.pes21.rawBytes, {});
          afrState.pes21 = readTedTeamPlayers(edited.bytes,
            (afrState.pes21.filename || 'PES21.ted').replace(/\.ted$/i, '') + '_auto_edited.ted');
          afrState.mappings = buildFaceMappings(afrState.pes18, afrState.pes21, afrState.faceDb);
          updateUploadCardsUI();
          addLog('File PES21 belum diedit: Auto Edit dijalankan otomatis. Pakai file di folder PES21_TED_FaceFix agar nama pemain ikut terganti.', 'warn');
        }
        afrState.mappingValidated = true;
        resetRelinkProgress();
        setStep('match', 'Completed');

        const ready = afrState.mappings.filter((r) => r.status === 'READY').length;
        const missing = afrState.mappings.filter((r) => r.status === 'FACE NOT FOUND').length;
        const amb = afrState.mappings.filter((r) => r.status === 'AMBIGUOUS').length;
        setProgressBar(100, `Mapping selesai: ${ready} READY, ${missing} FACE NOT FOUND, ${amb} AMBIGUOUS.`);

        invalidateRelinkOutput();
        renderMappingTable();
        addLog(`FACE MAPPING: ${ready}/${afrState.mappings.length} READY, ${missing} missing, ${amb} ambiguous.`, 'ok');
        showToast(`Mapping selesai: ${ready} pemain siap direlink.`, 'ok');
      } catch (err) {
        setStep('match', 'Error');
        showToast(err.message, 'err');
      } finally {
        afrState.isBusy = false;
        updateActionButtons();
      }
    }
    $('afrGenerateMapBtn')?.addEventListener('click', generateMapping);

    // Button 3: Preview Relinking (shows structured modal audit before starting)
    $('afrPreviewMapBtn')?.addEventListener('click', () => {
      if (!afrState.mappings.length) return;
      const ready = afrState.mappings.filter((r) => r.status === 'READY');
      const issues = afrState.mappings.filter((r) => r.status !== 'READY');
      $('modalTitle').textContent = `Preview Relinking — ${afrState.pes21.teamName}`;
      $('modalBody').innerHTML = `
        <p style="margin-bottom:10px;color:#4ade80;font-weight:700">
          ${ready.length} face siap direlink ke Player ID PES 21 (${issues.length} dilewati / butuh perhatian).
        </p>
        <div style="max-height:260px;overflow:auto;border:1px solid rgba(168,85,247,0.22);border-radius:10px;padding:10px;margin-bottom:12px;font-family:var(--font-mono);font-size:11.5px">
          ${ready.map((r) => `<div>${escapeHtml(r.originalFaceId)} &rarr; <strong>${r.pes21PlayerId}</strong> &nbsp;|&nbsp; ${escapeHtml(r.pes21Name)}</div>`).join('') || '<div>Tidak ada face READY.</div>'}
        </div>
        <p style="color:#a5a1c4;font-size:12px">Player ID PES 21 dan Team ID tidak akan diubah. Hanya folder face PES 18 serta path <code>/face/real/&lt;ID&gt;/</code> di dalam <code>face.fpk</code> (FMDL) yang diarahkan ke Player ID PES 21.</p>
      `;
      $('detailsModal').classList.remove('hidden');
    });

    // Button 4: Start Auto Relinking
    // One click: load teams -> scan ZIP -> map -> relink faces + minifaces
    async function autoRelinkFace() {
      try {
        const ape = window.AutoPlayerEditor?.getLastResult?.();
        // Without a manual PES21 upload, always follow the latest Auto Edit result
        if (ape?.bytes && !$('afr21Input')?.files?.[0] && afrState.apeSha !== ape.sha256Hex) {
          afrState.pes21 = readTedTeamPlayers(ape.bytes, ape.outputFilename || 'AutoEdited_PES21.ted');
          afrState.apeSha = ape.sha256Hex;
          afrState.mappings = [];
        }
        const f18 = $('ape18')?.files?.[0];
        if (!afrState.pes18 && f18) afrState.pes18 = readTedTeamPlayers(new Uint8Array(await f18.arrayBuffer()), f18.name);
        if (!afrState.pes21 || !afrState.pes18 || !afrState.zipFile) {
          return showToast('Upload PES21 .ted, PES18 .ted dan ZIP face dulu.', 'warn');
        }
        updateUploadCardsUI();
        if (!afrState.faceDb) await scanZip();
        if (!afrState.faceDb) return;
        if (!afrState.mappings.length) await generateMapping();
        await executeAutoRelinking();
      } catch (err) {
        showToast(err.message, 'err');
      }
    }
    $('afrStartRelinkBtn')?.addEventListener('click', autoRelinkFace);
    $('ape18')?.addEventListener('change', updateActionButtons);
    $('apeRun')?.addEventListener('click', () => setTimeout(updateActionButtons, 800));

    // Button 5: Download Relinked Faces (.ZIP)
    $('afrDownloadZipBtn')?.addEventListener('click', () => {
      if (!afrState.relinkOutput) return;
      downloadBlob(afrState.relinkOutput.zipBytes, afrState.relinkOutput.zipFilename, 'application/zip');
      addLog(`Downloaded relinked faces ZIP: "${afrState.relinkOutput.zipFilename}"`, 'ok');
    });

    // Button 6: Export JSON Report
    $('afrExportJsonBtn')?.addEventListener('click', () => {
      if (!afrState.relinkOutput) return;
      downloadBlob(afrState.relinkOutput.reportJson, 'Face_Relink_Report.json', 'application/json');
      addLog('Exported Face_Relink_Report.json', 'ok');
    });
  }

  // Expose clean API for testing & diagnostics
  window.AutoFaceRelinker = {
    version: '5.1.0',
    isMinifacePath,
    ftexProblem,
    getState: () => afrState,
    extractZipArchive,
    scanFaceCollectionFiles,
    parseFpkEntries,
    parseFmdlStructure,
    relinkFmdlBinary,
    relinkFpkArchive,
    relinkFaceFolder,
    verifyRelinkedFaceFiles,
    prepareFaceEntry,
    ddsToFtex,
    buildFaceMappings,
    readTedTeamPlayers,
    collectMinifaces,
    assignFaces,
    minifaceForPlayer,
    isDds,
    buildFaceFixTed,
    brightenFtex,
    readFtexMips,
    FACE_SKIN_RE,
    normalizeFacePath,
    missingFtexChunks,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireEvents);
  } else {
    wireEvents();
  }
})();
