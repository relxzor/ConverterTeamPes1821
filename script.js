/*!
 * PES Player Studio v5.1.0
 * Copyright (c) 2026 Relxzor & Figo Patch. All Rights Reserved.
 * Proprietary Commercial License — Native PES18 -> PES21 SHA-256 & 25-Stat Bitfield Engine
 * Zero External Dependencies | 100% True Offline | Built-in SHA-256, XOR & ZIP Engine
 */

const TED_CONST = {
  MAGIC_PES18: 0x00010017,
  MAGIC_PES21: 0x00010018,
  HEADER_SIZE: 0x50,
  PES18_PAYLOAD_SIZE: 8048,
  PES21_PAYLOAD_SIZE: 14740,
  DEFAULT_ROT_PES18: 18,
  DEFAULT_ROT_PES21: 21,
  PES18: {
    TEAM_ID_0: 0x0000,
    MANAGER_ID_0: 0x0004,
    KIT_SLOTS_HDR: 0x001c,
    TEAM_NAME: 0x0098,
    SHORT_NAME: 0x00de,
    STADIUM_NAME: 0x00e2,
    STADIUM_MAX: 180,
    EMBLEM_FILE: 0x019b,
    MANAGER_ID_1: 0x01e0,
    MANAGER_NAME: 0x01e9,
    SQUAD_TEAM_ID: 0x0238,
    SQUAD_PIDS: 0x023c,
    SQUAD_MAX: 32,
    SQUAD_NUMBERS: 0x02bc,
    TACTICS_TEAM_ID: 0x02dc,
    TACTICS_PRESETS: [0x02e0, 0x0380, 0x0420],
    LINEUP_ORDER: 0x04c0,
    KITS_START: 0x0550,
    KIT_STRIDE: 0x84,
    KIT_NAME_REL: 0x62,
    PLAYERS_START: 0x07e4,
    PLAYER_STRIDE: 188,
  },
  PES21: {
    TEAM_ID_0: 0x0000,
    MANAGER_ID_0: 0x0004,
    KIT_SLOTS_HDR: 0x0030,
    TEAM_NAME: 0x0068,
    SHORT_NAME: 0x00ae,
    STADIUM_NAME: 0x00b2,
    STADIUM_MAX: 180,
    EMBLEM_FILE: 0x01a7,
    MANAGER_ID_1: 0x024c,
    MANAGER_NAME: 0x0255,
    SQUAD_TEAM_ID: 0x02a4,
    SQUAD_PIDS: 0x02a8,
    SQUAD_MAX: 40,
    SQUAD_NUMBERS: 0x0348,
    TACTICS_TEAM_ID: 0x03c0,
    TACTICS_BLOCK_START: 0x03c4,
    TACTICS_BLOCK_LEN: 480,
    TACTICS_PRESETS: [0x03c4, 0x0464, 0x0504],
    LINEUP_ORDER: 0x05a4,
    KITS_START: 0x0634,
    KIT_STRIDE: 0x84,
    KIT_NAME_REL: 0x62,
    PLAYERS_START: 0x08c8,
    PLAYER_STRIDE: 312,
  },
  KIT_FLAGS: [0x00, 0x01, 0x80, 0x02],
  KIT_LABELS: ['Home Kit', 'Away Kit', 'GK Kit', 'Third Kit'],
  ROLES: ['GK', 'CB', 'LB', 'RB', 'DMF', 'CMF', 'LMF', 'RMF', 'AMF', 'LWF', 'RWF', 'SS', 'CF'],
};

const PES18_STAT_MAP = [
  ['offAware', 0x10, 0, 7], ['defAware', 0x10, 7, 7], ['gkAware', 0x10, 14, 7], ['dribbling', 0x10, 21, 7],
  ['finishing', 0x14, 0, 7], ['lowPass', 0x14, 7, 7], ['loftPass', 0x14, 14, 7], ['heading', 0x14, 21, 7],
  ['curl', 0x18, 0, 7], ['gkCatch', 0x18, 7, 7], ['gkClear', 0x18, 14, 7], ['gkReflx', 0x18, 21, 7],
  ['balance', 0x1c, 0, 7], ['physCont', 0x1c, 7, 7], ['kickPow', 0x1c, 14, 7], ['accel', 0x1c, 21, 7],
  ['age', 0x20, 0, 6], ['regPos', 0x20, 6, 4],
  ['ballCtrl', 0x22, 0, 7], ['ballWin', 0x22, 7, 7],
  ['jump', 0x24, 0, 7], ['gkReach', 0x26, 0, 7],
  ['placeKick', 0x2b, 0, 7], ['stamina', 0x2c, 0, 7], ['speed', 0x2d, 1, 7],
  ['form', 0x14, 28, 3], ['injury', 0x18, 28, 2], ['weakAcc', 0x22, 14, 2], ['weakUse', 0x26, 7, 2],
];

const PES21_STAT_MAP = [
  // Susunan 4ccEditor (pes20.cpp): aliran bit bermula pada byte 0x0E
  ['offAware', 0x0e, 0, 7], ['ballCtrl', 0x0e, 7, 7], ['weakUse', 0x0e, 14, 2],
  ['tightPos', 0x10, 0, 7], ['lowPass', 0x10, 7, 7], ['loftPass', 0x10, 14, 7], ['finishing', 0x10, 21, 7],
  ['placeKick', 0x14, 0, 7], ['curl', 0x14, 7, 7], ['speed', 0x14, 14, 7], ['accel', 0x14, 21, 7],
  ['jump', 0x18, 0, 7], ['physCont', 0x18, 7, 7], ['balance', 0x18, 14, 7], ['stamina', 0x18, 21, 7],
  ['ballWin', 0x1c, 0, 7], ['aggress', 0x1c, 7, 7], ['gkAware', 0x1c, 14, 7], ['gkCatch', 0x1c, 21, 7], ['form', 0x1c, 28, 3],
  ['gkReach', 0x20, 0, 7], ['age', 0x20, 7, 6], ['regPos', 0x20, 13, 4],
  ['defAware', 0x24, 0, 7], ['gkClear', 0x24, 7, 7], ['heading', 0x25, 6, 7],
  ['weakAcc', 0x27, 6, 2], ['dribbling', 0x28, 0, 7], ['injury', 0x28, 7, 2],
  ['gkReflx', 0x2c, 6, 7], ['kickPow', 0x2d, 5, 7],
];

// Medan kecil: nilai mentah, bukan stats 40-99
const SMALL_STAT_KEYS = ['form', 'weakUse', 'weakAcc', 'injury'];

const ABILITY_KEYS = [
  'offAware', 'ballCtrl', 'dribbling', 'tightPos', 'lowPass', 'loftPass',
  'finishing', 'heading', 'placeKick', 'curl', 'speed', 'accel', 'kickPow',
  'jump', 'physCont', 'balance', 'stamina', 'defAware', 'ballWin', 'aggress',
  'gkAware', 'gkCatch', 'gkClear', 'gkReflx', 'gkReach',
];

const state = {
  queue: [],
  activeIdx: -1,
  donor: null,
  lastOutput: null,
  logs: [],
  fxTimer: null,
  musicUserMuted: false,
  needsUnmuteOnGesture: false,
};

const utf8Decoder = new TextDecoder('utf-8');
const utf8Encoder = new TextEncoder();

/* =========================================================================
   1. PURE-JS OFFLINE SHA-256 ENGINE
   ========================================================================= */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(data) {
  const len = data.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = (len + 9 + 63) & ~63;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[len] = 0x80;

  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, bitLenHi, false);
  dv.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, h0, false); ov.setUint32(4, h1, false); ov.setUint32(8, h2, false); ov.setUint32(12, h3, false);
  ov.setUint32(16, h4, false); ov.setUint32(20, h5, false); ov.setUint32(24, h6, false); ov.setUint32(28, h7, false);
  return out;
}

function bytesEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function bytesToHex(bytes, maxLen = bytes.length) {
  let out = '';
  const n = Math.min(bytes.length, maxLen);
  for (let i = 0; i < n; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

/* =========================================================================
   2. BINARY & BITFIELD HELPERS + STRICT .TED UNMASKER & SHA-256 PACKER
   ========================================================================= */

function readU32(buf, off) {
  return (buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>> 0;
}

function writeU32(buf, off, val) {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
  buf[off + 2] = (val >>> 16) & 0xff;
  buf[off + 3] = (val >>> 24) & 0xff;
}

function readU16(buf, off) {
  return (buf[off] | (buf[off + 1] << 8)) & 0xffff;
}

function writeU16(buf, off, val) {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
}

function readBits(buf, byteOff, bitOff, width) {
  const totalBit = byteOff * 8 + bitOff;
  let val = 0;
  for (let i = 0; i < width; i++) {
    const b = totalBit + i;
    if (buf[b >> 3] & (1 << (b & 7))) val |= 1 << i;
  }
  return val;
}

function writeBits(buf, byteOff, bitOff, width, value) {
  const totalBit = byteOff * 8 + bitOff;
  const masked = (Math.round(value) >>> 0) & ((1 << width) - 1);
  for (let i = 0; i < width; i++) {
    const b = totalBit + i;
    if ((masked >> i) & 1) buf[b >> 3] |= 1 << (b & 7);
    else buf[b >> 3] &= ~(1 << (b & 7));
  }
}

function clampStat(v) {
  return Math.max(40, Math.min(99, Math.round(Number(v) || 40)));
}

function readCString(buf, off, maxLen) {
  let end = off;
  const limit = Math.min(buf.length, off + maxLen);
  while (end < limit && buf[end] !== 0) end++;
  return utf8Decoder.decode(buf.subarray(off, end)).trim();
}

function writeCString(buf, off, maxLen, str, strictPad = true) {
  if (strictPad) buf.fill(0, off, off + maxLen);
  const encoded = utf8Encoder.encode(str || '');
  const len = Math.min(encoded.length, maxLen - 1);
  buf.set(encoded.subarray(0, len), off);
  buf[off + len] = 0;
}

function escapeLuaString(str) {
  return String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

function escapeCsvCell(val) {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

function unmaskTedBinary(rawBytes) {
  if (!rawBytes || rawBytes.length < TED_CONST.HEADER_SIZE + 16) {
    throw new Error('File too small to be a valid PES .ted archive.');
  }

  const magic = readU32(rawBytes, 0x00);
  const headerSize = readU32(rawBytes, 0x04);
  const payloadSize = readU32(rawBytes, 0x08);

  let version = null;
  let expectedPayload = 0;
  let preferredRot = 0;

  if (magic === TED_CONST.MAGIC_PES18) {
    version = 'PES18';
    expectedPayload = TED_CONST.PES18_PAYLOAD_SIZE;
    preferredRot = TED_CONST.DEFAULT_ROT_PES18;
  } else if (magic === TED_CONST.MAGIC_PES21) {
    version = 'PES21';
    expectedPayload = TED_CONST.PES21_PAYLOAD_SIZE;
    preferredRot = TED_CONST.DEFAULT_ROT_PES21;
  } else {
    throw new Error(
      `Invalid .ted magic (0x${magic.toString(16).padStart(8, '0')}). Only PES 2018 (0x00010017) and PES 2021 (0x00010018) files are accepted.`
    );
  }

  if (headerSize !== TED_CONST.HEADER_SIZE) {
    throw new Error(`Invalid .ted header size (${headerSize} bytes; expected 80).`);
  }
  if (payloadSize !== expectedPayload) {
    throw new Error(`Invalid ${version} payload size (${payloadSize} bytes; expected ${expectedPayload}).`);
  }
  if (rawBytes.length !== headerSize + payloadSize) {
    throw new Error(`Corrupt ${version} file length (${rawBytes.length} bytes; expected ${headerSize + payloadSize}).`);
  }

  const headerRaw = rawBytes.slice(0, headerSize);
  const key = rawBytes.slice(48, 80);
  const payload = rawBytes.slice(headerSize, headerSize + payloadSize);

  const rotOrder = [preferredRot];
  for (let r = 0; r < 32; r++) if (r !== preferredRot) rotOrder.push(r);

  const candidate = new Uint8Array(payload.length);
  for (const rot of rotOrder) {
    for (let i = 0; i < payload.length; i++) candidate[i] = payload[i] ^ key[(i + rot) % 32];
    if (bytesEqual(sha256Bytes(candidate), key)) {
      return {
        version, magic, headerSize, payloadSize, headerRaw, key, rot,
        hashVerified: true, confidence: 100, decrypted: new Uint8Array(candidate),
      };
    }
  }

  const probeLen = Math.min(256, payload.length);
  const probeStart = payload.length - probeLen;
  let bestRot = preferredRot;
  let bestZeros = -1;
  for (let rot = 0; rot < 32; rot++) {
    let zeros = 0;
    for (let i = 0; i < probeLen; i++) {
      const idx = probeStart + i;
      if ((payload[idx] ^ key[(idx + rot) % 32]) === 0) zeros++;
    }
    if (zeros > bestZeros) { bestZeros = zeros; bestRot = rot; }
  }

  const confidence = Math.round((bestZeros / probeLen) * 100);
  if (confidence < 40) {
    throw new Error(`SHA-256 verification failed and payload looks like invalid data (${confidence}% null-tail match).`);
  }

  const decrypted = new Uint8Array(payload.length);
  for (let i = 0; i < payload.length; i++) decrypted[i] = payload[i] ^ key[(i + bestRot) % 32];

  return {
    version, magic, headerSize, payloadSize, headerRaw, key, rot: bestRot,
    hashVerified: false, confidence, decrypted,
  };
}

function packTedBinary(headerRaw, rot, decrypted) {
  const newHash = sha256Bytes(decrypted);
  const out = new Uint8Array(TED_CONST.HEADER_SIZE + decrypted.length);
  out.set(headerRaw.subarray(0, 48), 0);
  writeU32(out, 0x04, TED_CONST.HEADER_SIZE);
  writeU32(out, 0x08, decrypted.length);
  out.set(newHash, 48);

  const safeRot = ((Number(rot) || TED_CONST.DEFAULT_ROT_PES21) % 32 + 32) % 32;
  for (let i = 0; i < decrypted.length; i++) {
    out[TED_CONST.HEADER_SIZE + i] = decrypted[i] ^ newHash[(i + safeRot) % 32];
  }
  return { bytes: out, sha256: newHash, rot: safeRot };
}

function createNeutralPes21PlayerRecord() {
  const rec = new Uint8Array(TED_CONST.PES21.PLAYER_STRIDE);
  writeBits(rec, 0x0e, 14, 2, 1);
  writeBits(rec, 0x20, 28, 4, 1);
  writeBits(rec, 0x24, 31, 1, 1);
  writeBits(rec, 0x28, 8, 2, 1);
  rec.set([0x75, 0x79, 0x76, 0x67, 0x77, 0xa7, 0x78, 0x00, 0x00, 0x40], 0xfc);
  return rec;
}

/* =========================================================================
   3. FULL 25-STAT BITFIELD PARSERS (PES 2018 & PES 2021)
   ========================================================================= */

function decodePlayerStats(rec, is18) {
  const stats = {};
  if (is18) {
    for (const [key, bo, bi, w] of PES18_STAT_MAP) stats[key] = readBits(rec, bo, bi, w);
    for (const k of Object.keys(stats)) {
      if (k !== 'age' && k !== 'regPos' && !SMALL_STAT_KEYS.includes(k)) stats[k] = clampStat(stats[k]);
    }
    stats.age = Math.max(15, Math.min(50, stats.age || 23));
    stats.regPos = Math.min(12, stats.regPos || 0);
    stats.tightPos = clampStat(stats.ballCtrl * 0.55 + stats.dribbling * 0.35 + stats.balance * 0.10);
    stats.aggress = clampStat(stats.ballWin * 0.50 + stats.physCont * 0.30 + stats.defAware * 0.20);
  } else {
    for (const [key, bo, bi, w] of PES21_STAT_MAP) stats[key] = readBits(rec, bo, bi, w);
    for (const k of ABILITY_KEYS) stats[k] = clampStat(stats[k]);
    stats.age = Math.max(15, Math.min(50, stats.age || 23));
    stats.regPos = Math.min(12, stats.regPos || 0);
  }
  return stats;
}

function encodePlayerStatsToPes21(rec21, stats, presetMode = 'realistic') {
  const delta = presetMode === 'boost' ? 3 : presetMode === 'classic' ? -2 : 0;
  for (const [key, bo, bi, w] of PES21_STAT_MAP) {
    let val = stats[key];
    if (ABILITY_KEYS.includes(key)) val = clampStat((val ?? 60) + delta);
    else if (key === 'age') val = Math.max(15, Math.min(50, val || 23));
    else if (key === 'regPos') val = Math.min(12, val || 0);
    else if (SMALL_STAT_KEYS.includes(key)) {
      if (val === undefined) continue; // kekalkan nilai donor
    }
    writeBits(rec21, bo, bi, w, val);
  }
}

function parseTedToUniversal(unmasked, filename) {
  const is18 = unmasked.version === 'PES18';
  const map = is18 ? TED_CONST.PES18 : TED_CONST.PES21;
  const dec = unmasked.decrypted;

  const teamId = readU32(dec, map.TEAM_ID_0);
  const managerId = readU32(dec, map.MANAGER_ID_0);
  const teamName = readCString(dec, map.TEAM_NAME, 70) || 'Unnamed Club';
  const shortName = readCString(dec, map.SHORT_NAME, 4) || teamName.slice(0, 3).toUpperCase();
  const stadiumName = readCString(dec, map.STADIUM_NAME, map.STADIUM_MAX);
  const emblemFile = readCString(dec, map.EMBLEM_FILE, 64);
  const managerName = readCString(dec, map.MANAGER_NAME, 48) || 'Coach';

  const squadPids = [];
  const shirtNumbers = [];
  for (let i = 0; i < map.SQUAD_MAX; i++) {
    const pid = readU32(dec, map.SQUAD_PIDS + i * 4);
    if (pid === 0 || pid === 0xffffffff) break;
    squadPids.push(pid);
    const num = is18 ? dec[map.SQUAD_NUMBERS + i] : readU16(dec, map.SQUAD_NUMBERS + i * 2);
    shirtNumbers.push(num || i + 1);
  }

  const preset0 = map.TACTICS_PRESETS[0];
  const formation = [];
  for (let i = 0; i < 11; i++) {
    const roleIdx = dec[preset0 + i];
    formation.push({
      slot: i,
      roleIdx,
      role: TED_CONST.ROLES[roleIdx] || `R${roleIdx}`,
      x: dec[preset0 + 11 + i * 2],
      y: dec[preset0 + 11 + i * 2 + 1],
    });
  }
  const lineupOrder = Array.from(dec.subarray(map.LINEUP_ORDER, map.LINEUP_ORDER + map.SQUAD_MAX));

  const kits = [];
  for (let k = 0; k < 4; k++) {
    const kOff = map.KITS_START + k * map.KIT_STRIDE;
    kits.push({
      index: k,
      label: TED_CONST.KIT_LABELS[k],
      flag: TED_CONST.KIT_FLAGS[k],
      rawKitId: readU32(dec, kOff),
      pngName: readCString(dec, kOff + map.KIT_NAME_REL, map.KIT_STRIDE - map.KIT_NAME_REL),
    });
  }

  const players = [];
  for (let i = 0; i < squadPids.length; i++) {
    const off = map.PLAYERS_START + i * map.PLAYER_STRIDE;
    if (off + map.PLAYER_STRIDE > dec.length) break;
    const rec = dec.slice(off, off + map.PLAYER_STRIDE);
    const id = readU32(rec, 0x00) || squadPids[i];
    const copyId = readU32(rec, 0x04);
    const nationality = is18 ? readU16(rec, 0x0a) : readU16(rec, 0x08);
    const height = is18 ? rec[0x0c] : rec[0x0a];
    const weight = is18 ? rec[0x0d] : rec[0x0b];
    const celeb1 = is18 ? rec[0x0e] : rec[0x0c];
    const celeb2 = is18 ? rec[0x0f] : rec[0x0d];
    const name = is18 ? readCString(rec, 0x34, 46) : readCString(rec, 0x36, 61);
    const shirtName = is18 ? readCString(rec, 0x62, 18) : readCString(rec, 0x73, 61);
    const appearance60 = is18 ? rec.slice(0x80, 0xbc) : rec.slice(0xfc, 0x138);
    const stats = decodePlayerStats(rec, is18);

    players.push({
      index: i, id, copyId,
      shirtNumber: shirtNumbers[i] || i + 1,
      nationality: nationality || 1,
      height: height >= 140 && height <= 215 ? height : 178,
      weight: weight >= 50 && weight <= 115 ? weight : 74,
      celeb1, celeb2,
      name: name || `Player ${i + 1}`,
      shirtName: (shirtName || name || `PLAYER ${i + 1}`).toUpperCase().slice(0, 18),
      stats, appearance60, rawRecord: rec,
    });
  }

  return {
    filename, version: unmasked.version, teamId, targetTeamId: teamId, managerId,
    teamName, shortName, stadiumName, emblemFile, managerName,
    formation, lineupOrder, kits, players, unmasked,
  };
}

/* =========================================================================
   4. RELINK TEAM ID & TEAM CONVERSION ENGINE (SHA-256 SIGNED + REPLACE MODE)
   ========================================================================= */

function computeKitSlotId(teamId, slotFlag) {
  return (((teamId & 0xffff) << 14) | (slotFlag & 0xff)) >>> 0;
}

function applyPes21TeamIdRelink(dec21, newTeamId, patchKitBitfields = true) {
  const m = TED_CONST.PES21;
  writeU32(dec21, m.TEAM_ID_0, newTeamId);
  writeU32(dec21, m.SQUAD_TEAM_ID, newTeamId);
  writeU32(dec21, m.TACTICS_TEAM_ID, newTeamId);

  if (patchKitBitfields) {
    for (let k = 0; k < 4; k++) {
      const kitId = computeKitSlotId(newTeamId, TED_CONST.KIT_FLAGS[k]);
      writeU32(dec21, m.KIT_SLOTS_HDR + k * 4, kitId);
      writeU32(dec21, m.KITS_START + k * m.KIT_STRIDE, kitId);
    }
  }
}

function buildSiderLuaScript(teamName, targetTeamId, playerCount) {
  const safeSlug = (teamName || 'Club').replace(/[^A-Za-z0-9]/g, '_') || 'Club';
  const luaTeamName = escapeLuaString(teamName || 'Club');
  return `-- PES Player Studio v5.1 — Copyright Relxzor & Figo Patch
-- Team: ${luaTeamName} | Target PES21 Team ID: ${targetTeamId}
-- Install: Copy to Sider/modules/team_audit_${safeSlug}.lua and add to sider.ini

local m = {}
local TARGET_TEAM_ID = ${targetTeamId}
local TEAM_NAME = "${luaTeamName}"
local SQUAD_COUNT = ${playerCount}

function m.init(ctx)
  ctx.register("set_teams", function(ctx, home, away)
    if home == TARGET_TEAM_ID or away == TARGET_TEAM_ID then
      log(string.format("[Relxzor-Figo-Converter] Active Club: %s (ID %d, %d players)", TEAM_NAME, TARGET_TEAM_ID, SQUAD_COUNT))
    end
  end)
end

return m`;
}

function fitSquadToSlots(team, slots) {
  const players = team.players.slice();
  let lineup = team.lineupOrder.slice();
  const dropped = [];
  const rating = (p) => {
    const keys = p.stats.regPos === 0
      ? ['gkAware', 'gkCatch', 'gkClear', 'gkReflx', 'gkReach']
      : ['offAware', 'ballCtrl', 'dribbling', 'lowPass', 'finishing', 'speed', 'stamina', 'defAware'];
    return keys.reduce((sum, k) => sum + (p.stats[k] || 40), 0) / keys.length;
  };

  while (players.length > slots) {
    const starters = new Set(lineup.slice(0, 11));
    const keepers = players.filter((p) => p.stats.regPos === 0).length;
    let worst = -1;
    players.forEach((p, i) => {
      if (starters.has(i) || (p.stats.regPos === 0 && keepers <= 2)) return;
      if (worst < 0 || rating(p) <= rating(players[worst])) worst = i;
    });
    if (worst < 0) worst = players.length - 1;
    dropped.push(players[worst].name);
    players.splice(worst, 1);
    lineup = lineup.filter((v) => v !== worst).map((v) => (v !== 255 && v > worst ? v - 1 : v));
  }
  return { team: { ...team, players, lineupOrder: lineup }, dropped };
}

function readDonorSquad(donorDec) {
  const m = TED_CONST.PES21;
  const squad = [];
  for (let i = 0; i < m.SQUAD_MAX; i++) {
    const pid = readU32(donorDec, m.SQUAD_PIDS + i * 4);
    if (pid === 0 || pid === 0xffffffff) break;
    const off = m.PLAYERS_START + i * m.PLAYER_STRIDE;
    const rec = donorDec.slice(off, off + m.PLAYER_STRIDE);
    squad.push({ pid, rec, copyId: readU32(rec, 0x04), regPos: readBits(rec, 0x20, 13, 4) });
  }
  return squad;
}

function pickDonorTemplate(squad, slot, regPos) {
  if (squad[slot] && squad[slot].regPos === regPos) return squad[slot];
  return squad.find((d) => d.regPos === regPos) || null;
}

function compileToPes21(team, donorObj, options, overrideTargetId = null) {
  const t0 = performance.now();
  const isSource21 = team.version === 'PES21';

  let container;
  if (isSource21) {
    container = {
      filename: `${team.filename} (Self PES21 Container)`,
      version: 'PES21',
      headerRaw: team.unmasked.headerRaw,
      rot: team.unmasked.rot,
      decrypted: team.unmasked.decrypted,
    };
  } else {
    if (!donorObj || donorObj.version !== 'PES21') {
      throw new Error('PES 2021 Donor file is required to convert a PES 2018 team. Please load a real PES 2021 .ted file as Donor first.');
    }
    container = donorObj;
  }

  const dec21 = new Uint8Array(container.decrypted);
  const m21 = TED_CONST.PES21;
  const strictPad = options.strictPadding !== false;

  const targetTeamId =
    overrideTargetId !== null
      ? Number(overrideTargetId)
      : options.autoRelink && donorObj
      ? readU32(donorObj.decrypted, m21.TEAM_ID_0)
      : Number(team.targetTeamId) || team.teamId;

  if (!Number.isInteger(targetTeamId) || targetTeamId < 1 || targetTeamId > 65535) {
    throw new Error(`Invalid target Team ID (${targetTeamId}). Must be between 1 and 65535.`);
  }

  writeCString(dec21, m21.TEAM_NAME, 70, team.teamName, strictPad);
  writeCString(dec21, m21.SHORT_NAME, 4, (team.shortName || 'CLB').toUpperCase(), strictPad);
  writeCString(dec21, m21.STADIUM_NAME, m21.STADIUM_MAX, team.stadiumName || '', strictPad);

  if (options.convertKits && team.emblemFile) {
    writeCString(dec21, m21.EMBLEM_FILE, 64, team.emblemFile, strictPad);
  }
  // A PES 18 manager ID does not exist in the PES 21 database: keep the donor's manager record
  // (same rule as player IDs) unless the user typed a different ID in the club editor.
  const keepDonorManager =
    !isSource21 && team.managerId === readU32(team.unmasked.decrypted, TED_CONST.PES18.MANAGER_ID_0);
  const managerId = keepDonorManager
    ? readU32(container.decrypted, m21.MANAGER_ID_0) || 100025
    : team.managerId || 100025;
  writeU32(dec21, m21.MANAGER_ID_0, managerId);
  writeU32(dec21, m21.MANAGER_ID_1, managerId);
  writeCString(dec21, m21.MANAGER_NAME, 48, team.managerName || 'Coach', strictPad);

  // "Edited" flags: without them PES 21 keeps showing its own database names
  const changed = (off, len) =>
    !isSource21 || !bytesEqual(dec21.subarray(off, off + len), container.decrypted.subarray(off, off + len));
  if (changed(m21.TEAM_NAME, 70) || changed(m21.SHORT_NAME, 4)) dec21[0x17] |= 0x40; // team name / short name
  if (changed(m21.STADIUM_NAME, m21.STADIUM_MAX)) dec21[0x1b] |= 0xc0; // stadium + stadium name
  if (changed(m21.MANAGER_NAME, 48)) dec21[m21.MANAGER_NAME - 1] |= 0x01; // coach

  applyPes21TeamIdRelink(dec21, targetTeamId, options.patchKitBitfields !== false);

  if (options.convertKits) {
    for (let k = 0; k < 4; k++) {
      const kit = team.kits[k];
      if (!kit) continue;
      const kOff = m21.KITS_START + k * m21.KIT_STRIDE;
      if (kit.pngName) writeCString(dec21, kOff + m21.KIT_NAME_REL, m21.KIT_STRIDE - m21.KIT_NAME_REL, kit.pngName, strictPad);
    }
  }

  const srcDec = team.unmasked.decrypted;
  if (isSource21) {
    dec21.set(srcDec.subarray(m21.TACTICS_BLOCK_START, m21.TACTICS_BLOCK_START + m21.TACTICS_BLOCK_LEN), m21.TACTICS_BLOCK_START);
    dec21.set(srcDec.subarray(m21.LINEUP_ORDER, m21.LINEUP_ORDER + m21.SQUAD_MAX), m21.LINEUP_ORDER);
  } else {
    for (let p = 0; p < 3; p++) {
      const srcPreset = TED_CONST.PES18.TACTICS_PRESETS[p];
      const dstPreset = m21.TACTICS_PRESETS[p];
      dec21.set(srcDec.subarray(srcPreset, srcPreset + 99), dstPreset);
      dec21.set(srcDec.subarray(srcPreset + 140, srcPreset + 145), dstPreset + 140);
    }
  }

  dec21.fill(0, m21.SQUAD_PIDS, m21.SQUAD_PIDS + m21.SQUAD_MAX * 4);
  dec21.fill(0, m21.SQUAD_NUMBERS, m21.SQUAD_NUMBERS + m21.SQUAD_MAX * 2);
  dec21.fill(0, m21.PLAYERS_START, m21.PLAYERS_START + m21.SQUAD_MAX * m21.PLAYER_STRIDE);

  const donorSquad = isSource21 ? [] : readDonorSquad(container.decrypted);
  const replaceMode =
    !isSource21 &&
    !options.remapPlayerIds &&
    targetTeamId === readU32(container.decrypted, m21.TEAM_ID_0);
  const reservedPids = new Set(donorSquad.map((d) => d.pid));
  let extraPlayers = 0;
  let droppedPlayers = [];
  if (replaceMode && options.extraMode === 'fit' && team.players.length > donorSquad.length) {
    const fitted = fitSquadToSlots(team, donorSquad.length);
    team = fitted.team;
    droppedPlayers = fitted.dropped;
  }

  const usedNumbers = new Set();
  const maxCount = Math.min(team.players.length, m21.SQUAD_MAX);

  for (let i = 0; i < maxCount; i++) {
    const p = team.players[i];
    const slotDonor = replaceMode ? donorSquad[i] : null;
    let finalPid = options.keepPlayerId ? p.id : (Number(options.playerIdBase) || 1048576) + i;
    if (slotDonor) {
      finalPid = slotDonor.pid;
    } else if (replaceMode) {
      extraPlayers++;
      finalPid = (Number(options.playerIdBase) || 1048576) + targetTeamId * 64 + i;
      while (reservedPids.has(finalPid)) finalPid += 64;
    }

    let jersey = Number(p.shirtNumber) || i + 1;
    if (options.fixNumbers) {
      while (usedNumbers.has(jersey) || jersey < 1 || jersey > 99) jersey = (jersey % 99) + 1;
      usedNumbers.add(jersey);
    }

    writeU32(dec21, m21.SQUAD_PIDS + i * 4, finalPid);
    writeU16(dec21, m21.SQUAD_NUMBERS + i * 2, jersey);

    const dstOff = m21.PLAYERS_START + i * m21.PLAYER_STRIDE;
    let rec21;
    if (isSource21 && p.rawRecord && p.rawRecord.length === m21.PLAYER_STRIDE) {
      rec21 = new Uint8Array(p.rawRecord);
    } else {
      const tpl = pickDonorTemplate(donorSquad, i, p.stats ? p.stats.regPos : 0);
      rec21 = tpl ? new Uint8Array(tpl.rec) : createNeutralPes21PlayerRecord();
      if (tpl && !options.keepAppearance) {
        rec21.set(createNeutralPes21PlayerRecord().subarray(0xfc), 0xfc);
      }
    }

    writeU32(rec21, 0x00, finalPid);
    const copyId = slotDonor ? slotDonor.copyId : options.keepPlayerId && !replaceMode ? p.copyId : finalPid;
    writeU32(rec21, 0x04, copyId);
    writeU16(rec21, 0x08, p.nationality || 1);
    rec21[0x0a] = Math.max(145, Math.min(212, Number(p.height) || 178));
    rec21[0x0b] = Math.max(52, Math.min(115, Number(p.weight) || 74));
    rec21[0x0c] = p.celeb1 || 0;
    rec21[0x0d] = p.celeb2 || 0;

    if (p.stats && (options.updateStats || !isSource21)) {
      encodePlayerStatsToPes21(rec21, p.stats, options.updateStats ? options.statPreset || 'realistic' : 'realistic');
    }

    writeCString(rec21, 0x36, 61, p.name, strictPad);
    const shirtClean = (p.shirtName || p.name).toUpperCase().slice(0, 18);
    writeCString(rec21, 0x73, 61, shirtClean, strictPad);
    writeCString(rec21, 0xb0, 64, shirtClean, strictPad);

    writeU32(rec21, 0xf0, finalPid);
    // +0xF8 = "base copy" appearance ID. A donor/transferred player can carry another player's ID
    // here, which makes PES 2021 show that face and ignore the face folder of finalPid.
    if (!isSource21) writeU32(rec21, 0xf8, 0);
    if (options.keepAppearance && p.appearance60 && p.appearance60.length === 60) {
      rec21.set(p.appearance60, 0xfc);
    }

    dec21.set(rec21, dstOff);
  }

  for (let i = 0; i < m21.SQUAD_MAX; i++) {
    if (i < maxCount) {
      const idx = team.lineupOrder[i];
      dec21[m21.LINEUP_ORDER + i] = idx !== undefined && idx < maxCount ? idx : i;
    } else {
      dec21[m21.LINEUP_ORDER + i] = i;
    }
  }

  const outHeader = new Uint8Array(container.headerRaw);
  const packed = packTedBinary(outHeader, container.rot, dec21);
  const elapsedMs = performance.now() - t0;

  const prefix = (document.getElementById('prefFilePrefix')?.value || 'PES21_').trim();
  const baseName = team.teamName.replace(/[^A-Za-z0-9_\- ]/g, '').replace(/\s+/g, '_') || 'ConvertedTeam';
  const outFilename = `${prefix}${baseName}_ID${targetTeamId}.ted`;
  const siderLua = buildSiderLuaScript(team.teamName, targetTeamId, maxCount);
  const kitMapLine = `${targetTeamId}, "Custom\\${team.teamName.replace(/[^A-Za-z0-9_\- ]/g, '')}"`;

  return {
    filename: outFilename, bytes: packed.bytes, sha256Hex: bytesToHex(packed.sha256), xorRot: packed.rot,
    decrypted: dec21, sourceTeamName: team.teamName, shortName: team.shortName, stadiumName: team.stadiumName,
    sourceVersion: team.version, sourceMagic: team.unmasked.magic, sourceTeamId: team.teamId, targetTeamId,
    playerCount: maxCount, wipedSlots: m21.SQUAD_MAX - maxCount, statPreset: options.statPreset || 'realistic',
    elapsedMs, donorUsed: container.filename, replaceMode, extraPlayers, droppedPlayers, siderLua, kitMapLine,
  };
}

/* =========================================================================
   5. PURE-JS ZIP ARCHIVER (STORE MODE)
   ========================================================================= */

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipArchive(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8Encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);

    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    localChunks.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralChunks.push(central);
    offset += local.length;
  }

  const centralSize = centralChunks.reduce((s, a) => s + a.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const c of localChunks) { out.set(c, pos); pos += c.length; }
  for (const c of centralChunks) { out.set(c, pos); pos += c.length; }
  out.set(eocd, pos);
  return out;
}

/* =========================================================================
   6. 3-SECOND COPYRIGHT OVERLAY & AUTOPLAY LAGU.MP3 ENGINE
   ========================================================================= */

function showCopyrightOverlay3s() {
  const overlay = document.getElementById('fxCopyrightOverlay');
  if (!overlay) return;
  clearTimeout(state.fxTimer);
  overlay.classList.remove('show', 'hidden');
  void overlay.offsetWidth;
  overlay.classList.add('show');
  state.fxTimer = setTimeout(() => {
    overlay.classList.remove('show');
    overlay.classList.add('hidden');
  }, 3000);
}

function initBackgroundMusic() {
  const audio = document.getElementById('bgMusic');
  const toggleBtn = document.getElementById('musicToggleBtn');
  const iconOn = document.getElementById('musicIconOn');
  const iconOff = document.getElementById('musicIconOff');
  const label = document.getElementById('musicStatusLabel');
  if (!audio) return;

  audio.autoplay = true;
  audio.loop = true;
  audio.preload = 'auto';
  audio.volume = 0.5;

  const UNLOCK_EVENTS = ['click', 'keydown', 'touchend'];

  const syncAudioUI = () => {
    const isMutedOrPaused = audio.muted || audio.paused;
    iconOn?.classList.toggle('hidden', isMutedOrPaused);
    iconOff?.classList.toggle('hidden', !isMutedOrPaused);
    if (label) label.textContent = isMutedOrPaused ? 'Off Mute Lagu' : 'Mute Lagu';
  };

  const removeUnlockListeners = () => {
    UNLOCK_EVENTS.forEach((evt) => document.removeEventListener(evt, unlockAudio, true));
  };

  const startAutoplay = () => {
    if (state.musicUserMuted) return;
    audio.muted = false;
    const p = audio.play();
    if (p !== undefined) {
      p.then(() => {
        state.needsUnmuteOnGesture = false;
        syncAudioUI();
        removeUnlockListeners();
      }).catch(() => {
        state.needsUnmuteOnGesture = true;
        audio.muted = true;
        audio.play().catch(() => {});
        syncAudioUI();
      });
    }
  };

  function unlockAudio(e) {
    if (e.target && e.target.closest('#musicToggleBtn')) return;
    if (!state.musicUserMuted && (state.needsUnmuteOnGesture || audio.paused || audio.muted)) {
      audio.muted = false;
      audio.play().then(() => {
        state.needsUnmuteOnGesture = false;
        syncAudioUI();
        removeUnlockListeners();
      }).catch(() => {});
    }
  }

  startAutoplay();
  audio.addEventListener('canplaythrough', () => {
    if (!state.musicUserMuted && (audio.paused || state.needsUnmuteOnGesture)) startAutoplay();
  }, { once: true });
  window.addEventListener('load', () => {
    if (!state.musicUserMuted && (audio.paused || state.needsUnmuteOnGesture)) startAutoplay();
  }, { once: true });

  UNLOCK_EVENTS.forEach((evt) => document.addEventListener(evt, unlockAudio, { capture: true, passive: true }));

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !state.musicUserMuted && audio.paused) {
      audio.muted = false;
      audio.play().then(syncAudioUI).catch(() => {});
    }
  });

  toggleBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (audio.muted || audio.paused) {
      state.musicUserMuted = false;
      state.needsUnmuteOnGesture = false;
      audio.muted = false;
      audio.play().then(() => {
        syncAudioUI();
        removeUnlockListeners();
      }).catch(() => showToast('Pastikan file lagu.mp3 ada di folder yang sama dengan index.html.', 'warn'));
    } else {
      state.musicUserMuted = true;
      state.needsUnmuteOnGesture = false;
      audio.muted = true;
      syncAudioUI();
    }
  });

  audio.addEventListener('play', syncAudioUI);
  audio.addEventListener('pause', syncAudioUI);
  audio.addEventListener('volumechange', syncAudioUI);
  audio.addEventListener('error', () => {
    if (label) label.textContent = 'lagu.mp3 missing';
    addLog('Background audio "lagu.mp3" not found in project folder.', 'warn');
  });

  syncAudioUI();
}

/* =========================================================================
   7. UI RENDERING, STATE INVALIDATION & INTERACTIVITY
   ========================================================================= */

function addLog(msg, level = 'info') {
  const ts = new Date().toTimeString().slice(0, 8);
  state.logs.unshift({ ts, msg, level });
  const consoleEl = document.getElementById('logsConsole');
  const badge = document.getElementById('logCountBadge');
  if (badge) badge.textContent = `${state.logs.length} entries`;
  if (consoleEl) {
    consoleEl.innerHTML = state.logs
      .map((l) => `<div class="log-line ${l.level}">[${l.ts}] ${escapeHtml(l.msg)}</div>`)
      .join('');
  }
}

function showToast(msg, type = 'ok') {
  const wrap = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadBlob(bytesOrStr, filename, mime = 'application/octet-stream') {
  const blob = new Blob([bytesOrStr], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(2)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

function getActiveTeam() {
  return state.activeIdx >= 0 ? state.queue[state.activeIdx] : null;
}

function invalidateLastOutput(reason = '') {
  state.lastOutput = null;
  document.getElementById('resultStatusIcon')?.classList.remove('success');
  document.getElementById('resultBanner')?.classList.remove('success');
  const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  const setD = (id, v) => { const e = document.getElementById(id); if (e) e.disabled = v; };
  setT('resultHeading', 'Conversion Engine Ready');
  setT('resultSubheading', reason ? `${reason} — Click Convert Now to rebuild output.` : 'Load a real PES 2021 donor and source .ted file, then click Convert Now.');
  setT('resultBannerTitle', reason ? 'Changes pending conversion' : 'Awaiting conversion');
  setT('resultBannerDesc', 'Every converted .ted output is re-signed with a fresh SHA-256 header digest & XOR mask.');
  setT('metricTime', '00:00.00');
  setT('metricPlayers', '0');
  setT('metricSize', '0 KB');
  setD('viewDetailsBtn', true);
  setD('downloadResultBtn', true);
  setD('downloadBundleBtn', true);
}

function clearTacticsCanvas() {
  const canvas = document.getElementById('tacticsCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0b1915';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function switchView(viewId) {
  document.querySelectorAll('.view-section').forEach((s) => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
  document.getElementById(`view-${viewId}`)?.classList.add('active');
  document.querySelector(`.nav-item[data-view="${viewId}"]`)?.classList.add('active');
  if (viewId === 'converter') renderTacticsCanvas();
  if (viewId === 'database') renderHexInspector();

  const audio = document.getElementById('bgMusic');
  if (audio && !state.musicUserMuted && (audio.paused || state.needsUnmuteOnGesture)) {
    audio.muted = false;
    audio.play().then(() => { state.needsUnmuteOnGesture = false; }).catch(() => {});
  }
}

function getConversionOptions() {
  const chk = (id, def = false) => { const e = document.getElementById(id); return e ? !!e.checked : def; };
  const val = (id, def = '') => { const e = document.getElementById(id); return e ? e.value : def; };
  return {
    updateStats: chk('optUpdateStats', true),
    keepPlayerId: chk('optKeepPlayerId', true) && !chk('relinkRemapPlayerIds', false),
    convertKits: chk('optConvertKits', true),
    autoRelink: chk('optAutoRelink', false),
    patchKitBitfields: chk('relinkPatchKitBitfield', true),
    extraMode: val('optExtraPlayers', 'fit') || 'fit',
    remapPlayerIds: chk('relinkRemapPlayerIds', false),
    playerIdBase: Number(val('relinkPlayerBaseInput', '1048576')) || 1048576,
    statPreset: val('statPresetSelect', 'realistic') || 'realistic',
    strictPadding: chk('prefStrictPadding', true),
    fixNumbers: chk('prefFixNumbers', true),
    keepAppearance: chk('prefKeepAppearance', true),
  };
}

function renderResultUI(result) {
  const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  const setD = (id, v) => { const e = document.getElementById(id); if (e) e.disabled = v; };
  document.getElementById('resultStatusIcon')?.classList.add('success');
  document.getElementById('resultBanner')?.classList.add('success');
  setT('resultHeading', 'Conversion Completed & SHA-256 Signed');
  setT('resultSubheading', `Container: ${result.donorUsed} | Target Team ID: ${result.targetTeamId} | ${result.wipedSlots} residual slots wiped`);
  setT('resultBannerTitle', `${result.sourceTeamName} ready for PES 2021 (SHA-256: ${result.sha256Hex.slice(0, 12)}...)`);
  setT('resultBannerDesc', `Output: ${result.filename} — Copy to WEPES folder and import in PES 2021 Edit Mode.`);
  setT('metricTime', `${(result.elapsedMs / 1000).toFixed(3)}s`);
  setT('metricPlayers', `${result.playerCount}`);
  setT('metricSize', formatBytes(result.bytes.length));
  setD('viewDetailsBtn', false);
  setD('downloadResultBtn', false);
  setD('downloadBundleBtn', false);
}

async function handleSourceFiles(fileList) {
  const files = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.ted'));
  if (!files.length) return showToast('Please select valid .ted team files.', 'warn');

  let loadedCount = 0;
  for (const file of files) {
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const unmasked = unmaskTedBinary(buf);
      const team = parseTedToUniversal(unmasked, file.name);

      if (unmasked.version === 'PES21' && !state.donor) {
        state.donor = {
          filename: file.name,
          version: 'PES21',
          headerRaw: new Uint8Array(unmasked.headerRaw),
          rot: unmasked.rot,
          hashVerified: unmasked.hashVerified,
          decrypted: new Uint8Array(unmasked.decrypted),
        };
        updateDonorUI();
        addLog(`Auto-registered real PES21 Donor Template from "${file.name}" (XOR rot=${unmasked.rot}, SHA-256=${unmasked.hashVerified ? 'OK' : 'UNVERIFIED'}).`, 'ok');
      }

      state.queue.push(team);
      state.activeIdx = state.queue.length - 1;
      loadedCount++;
      addLog(`Loaded "${file.name}" [${team.version}] | Team: ${team.teamName} (ID: ${team.teamId}) | ${team.players.length} players | SHA-256: ${unmasked.hashVerified ? 'VERIFIED' : 'UNVERIFIED'}`, 'ok');
    } catch (err) {
      addLog(`Rejected "${file.name}": ${err.message}`, 'err');
      showToast(`Rejected ${file.name}: ${err.message}`, 'err');
    }
  }

  if (loadedCount > 0) {
    syncTargetsToDonor();
    invalidateLastOutput('New source team loaded');
    refreshAllViews();
    const active = getActiveTeam();
    if (active) showToast(`Decrypted ${active.teamName} (${active.version})`, 'ok');
  }
}

async function handleDonorFile(file) {
  if (!file) return;
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const unmasked = unmaskTedBinary(buf);
    if (unmasked.version !== 'PES21') {
      return showToast('Donor template MUST be a real PES 2021 (.ted) file (Magic 0x00010018).', 'warn');
    }
    state.donor = {
      filename: file.name,
      version: 'PES21',
      headerRaw: new Uint8Array(unmasked.headerRaw),
      rot: unmasked.rot,
      hashVerified: unmasked.hashVerified,
      decrypted: new Uint8Array(unmasked.decrypted),
    };
    updateDonorUI();
    syncTargetsToDonor();
    invalidateLastOutput('PES 2021 Donor updated');
    refreshAllViews();
    addLog(`Loaded real PES21 Donor: "${file.name}" (${unmasked.payloadSize} B, XOR rot=${unmasked.rot}, SHA-256=${unmasked.hashVerified ? 'VERIFIED' : 'UNVERIFIED'})`, 'ok');
    showToast(`Real PES21 Donor active: ${file.name}`, 'ok');
  } catch (err) {
    addLog(`Donor rejected: ${err.message}`, 'err');
    showToast(`Invalid donor: ${err.message}`, 'err');
  }
}

function updateDonorUI() {
  const d = state.donor;
  const btn = document.getElementById('donorStatusBtn');
  const warnBanner = document.getElementById('donorWarningBanner');
  const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  setT('donorStatusText', d ? `PES21 Target: ${d.filename}` : 'PES21 Target: Awaiting Upload');
  setT('sideDonorMeta', d ? `Active Real Donor: ${d.filename} (14,820 B, XOR rot=${d.rot}, SHA-256 ${d.hashVerified ? 'OK' : 'WARN'})` : 'No Donor loaded — Required before converting PES 2018 teams');
  btn?.classList.toggle('warn-border', !d);
  btn?.classList.toggle('ok-border', !!d);
  warnBanner?.classList.toggle('hidden', !!d);
}

function resetRelinkPointersUI() {
  for (let i = 0; i <= 6; i++) {
    const el = document.getElementById(`ptrVal${i}`);
    if (el) el.textContent = '—';
  }
  document.getElementById('kitBitfieldPreview').textContent = 'Base: 0x00000000';
}

function syncTargetsToDonor() {
  if (!state.donor) return;
  const donorId = readU32(state.donor.decrypted, TED_CONST.PES21.TEAM_ID_0);
  state.queue.forEach((t) => {
    if (t.version === 'PES18') t.targetTeamId = donorId;
  });
}

function refreshAllViews() {
  const team = getActiveTeam();
  const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  const setV = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
  const setH = (id, v) => { const e = document.getElementById(id); if (e) e.innerHTML = v; };

  setT('navPlayerBadge', team ? team.players.length : 0);

  if (!team) {
    setT('fileFormatBadge', 'TED');
    setT('fileXorBadge', 'IDLE');
    setT('infoFileName', 'No file loaded');
    document.getElementById('infoVerifiedDot')?.classList.remove('ok');
    setT('infoTeamName', '—');
    setT('infoVersion', '—');
    setT('infoFileSize', '—');
    setT('infoPlayers', '—');
    setT('infoTeamId', '—');

    ['editTeamName', 'editShortName', 'editStadiumName', 'editManagerName', 'editManagerId', 'editEmblemFile', 'relinkTargetIdInput', 'quickRelinkInput'].forEach((id) => setV(id, ''));
    setT('relinkCurrentId', '—');
    resetRelinkPointersUI();

    setH('kitsEditorList', '<div class="empty-state">Jalankan Complete Conversion di Dashboard atau muat file .TED untuk memeriksa slot kit.</div>');
    setT('formationSummaryBadge', 'No Tactics Loaded');
    setH('tacticsLineupList', '<div class="empty-state">Koordinat Starting XI akan muncul setelah conversion berjalan.</div>');
    clearTacticsCanvas();

    setH('playerEditorBody', '<tr><td colspan="9" class="empty-cell">Jalankan Complete Conversion di Dashboard untuk memuat data skuad 25-stat.</td></tr>');
    setT('siderPreviewCode', '-- Jalankan Complete Conversion di Dashboard untuk men-generate Sider map_teams.txt & Lua.');
    setT('hexMetaInfo', 'Payload: 0 B');
    setT('hexViewerOutput', 'Jalankan Complete Conversion di Dashboard untuk inspeksi heksadesimal payload PES21.');
  } else {
    setT('fileFormatBadge', team.version);
    setT('fileXorBadge', team.unmasked.hashVerified ? `SHA OK R:${team.unmasked.rot}` : `XOR:${team.unmasked.rot}`);
    setT('infoFileName', team.filename);
    document.getElementById('infoVerifiedDot')?.classList.add('ok');
    setT('infoTeamName', `${team.teamName} (${team.shortName})`);
    setT('infoVersion', `${team.version} (0x${team.unmasked.magic.toString(16)})`);
    setT('infoFileSize', formatBytes(team.unmasked.payloadSize + 80));
    setT('infoPlayers', `${team.players.length} Players`);
    setT('infoTeamId', team.targetTeamId !== team.teamId ? `${team.teamId} -> ${team.targetTeamId}` : `${team.teamId}`);

    setV('editTeamName', team.teamName);
    setV('editShortName', team.shortName);
    setV('editStadiumName', team.stadiumName || '');
    setV('editManagerName', team.managerName);
    setV('editManagerId', team.managerId);
    setV('editEmblemFile', team.emblemFile || '');

    setT('relinkCurrentId', team.teamId);
    setV('relinkTargetIdInput', team.targetTeamId);
    setV('quickRelinkInput', team.targetTeamId);
    updateRelinkPointerPreview(team.targetTeamId);

    renderKitsEditor(team);
    renderTacticsCanvas();
    renderPlayerEditor(team);
    renderSiderPreview(team);
    renderHexInspector();
  }

  renderBatchTable();
}

function updateRelinkPointerPreview(tid) {
  if (!document.getElementById('ptrVal0')) return;
  const id = Number(tid) || 0;
  const hex32 = (v) => `0x${(v >>> 0).toString(16).padStart(8, '0').toUpperCase()}`;
  document.getElementById('ptrVal0').textContent = `${id} (${hex32(id)})`;
  document.getElementById('ptrVal1').textContent = `${id} (${hex32(id)})`;
  document.getElementById('ptrVal2').textContent = `${id} (${hex32(id)})`;
  document.getElementById('ptrVal3').textContent = hex32(computeKitSlotId(id, 0x00));
  document.getElementById('ptrVal4').textContent = hex32(computeKitSlotId(id, 0x01));
  document.getElementById('ptrVal5').textContent = hex32(computeKitSlotId(id, 0x80));
  document.getElementById('ptrVal6').textContent = hex32(computeKitSlotId(id, 0x02));
  document.getElementById('kitBitfieldPreview').textContent = `Base: ${hex32(computeKitSlotId(id, 0))}`;
}

function renderKitsEditor(team) {
  const wrap = document.getElementById('kitsEditorList');
  if (!wrap) return;
  wrap.innerHTML = team.kits
    .map((k, idx) => {
      const slotHex = `0x${computeKitSlotId(team.targetTeamId, k.flag).toString(16).padStart(8, '0').toUpperCase()}`;
      return `<div class="kit-row"><span class="kit-slot-label">${k.label}</span><input type="text" class="mono kit-png-input" data-kit-idx="${idx}" value="${escapeHtml(k.pngName)}" placeholder="No PNG texture linked" /><span class="mono-pill">${slotHex}</span></div>`;
    })
    .join('');

  wrap.querySelectorAll('.kit-png-input').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      team.kits[Number(e.target.dataset.kitIdx)].pngName = e.target.value;
      invalidateLastOutput('Kit filename modified');
    });
  });
}

function renderTacticsCanvas() {
  const team = getActiveTeam();
  const canvas = document.getElementById('tacticsCanvas');
  const listEl = document.getElementById('tacticsLineupList');
  if (!canvas || !team) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  ctx.fillStyle = '#0b1915';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(168, 85, 247, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(22, 18, W - 44, H - 36);
  ctx.beginPath();
  ctx.moveTo(W / 2, 18);
  ctx.lineTo(W / 2, H - 18);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(22, H / 2 - 75, 95, 150);
  ctx.strokeRect(W - 117, H / 2 - 75, 95, 150);

  document.getElementById('formationSummaryBadge').textContent = `${team.teamName} • 11 Active Nodes`;

  const lineupRows = [];
  team.formation.forEach((node, idx) => {
    const playerIdx = team.lineupOrder[idx] < team.players.length ? team.lineupOrder[idx] : idx;
    const pl = team.players[playerIdx];
    const px = 42 + Math.min(100, node.x) * ((W - 84) / 100);
    const py = 32 + Math.min(100, node.y) * ((H - 64) / 100);

    ctx.beginPath();
    ctx.arc(px, py, 14, 0, Math.PI * 2);
    ctx.fillStyle = idx === 0 ? '#f59e0b' : '#7c3aed';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#f5f3ff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(node.role, px, py);

    if (pl) {
      ctx.font = '600 10px Segoe UI, sans-serif';
      ctx.fillStyle = '#e9d5ff';
      ctx.fillText(pl.shirtName.slice(0, 12), px, py + 22);
    }

    lineupRows.push(`<div class="lineup-row"><span><strong class="mono accent">${node.role}</strong> &nbsp;${pl ? escapeHtml(pl.name) : 'Slot ' + (idx + 1)}</span><span class="mono">#${pl ? pl.shirtNumber : idx + 1} (${node.x},${node.y})</span></div>`);
  });

  listEl.innerHTML = lineupRows.join('');
}

function renderPlayerEditor(team) {
  const tbody = document.getElementById('playerEditorBody');
  if (!tbody) return;
  const query = (document.getElementById('playerSearchInput').value || '').toLowerCase();
  const filtered = team.players.filter((p) => p.name.toLowerCase().includes(query) || String(p.id).includes(query));

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-cell">No players match your filter.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((p) => {
      const s = p.stats || {};
      const posLabel = TED_CONST.ROLES[s.regPos] || 'CF';
      const statSummary =
        s.regPos === 0
          ? `GK:${s.gkAware} CT:${s.gkCatch} CL:${s.gkClear} RF:${s.gkReflx} RC:${s.gkReach}`
          : `OA:${s.offAware} BC:${s.ballCtrl} DR:${s.dribbling} TP:${s.tightPos} SPD:${s.speed} AG:${s.aggress}`;
      return `<tr>
        <td class="mono">${p.index + 1}</td>
        <td><input type="number" min="1" max="99" value="${p.shirtNumber}" data-pidx="${p.index}" data-field="shirtNumber" class="mono" style="width:56px" /></td>
        <td><span class="mono-pill">${posLabel}</span></td>
        <td><input type="number" min="15" max="50" value="${s.age || 23}" data-pidx="${p.index}" data-field="age" class="mono" style="width:54px" /></td>
        <td><input type="number" value="${p.id}" data-pidx="${p.index}" data-field="id" class="mono" style="width:88px" /></td>
        <td><input type="text" value="${escapeHtml(p.name)}" data-pidx="${p.index}" data-field="name" /></td>
        <td><input type="text" value="${escapeHtml(p.shirtName)}" data-pidx="${p.index}" data-field="shirtName" class="mono uppercase" style="width:128px" /></td>
        <td class="mono">${p.height}/${p.weight}</td>
        <td class="mono" style="color:#4ade80;font-size:11px">${statSummary}</td>
      </tr>`;
    })
    .join('');

  tbody.querySelectorAll('input').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      const p = team.players[Number(e.target.dataset.pidx)];
      const field = e.target.dataset.field;
      if (field === 'age') p.stats.age = Math.max(15, Math.min(50, Number(e.target.value) || 23));
      else if (['shirtNumber', 'id'].includes(field)) p[field] = Number(e.target.value) || 0;
      else p[field] = e.target.value;
      invalidateLastOutput(`Player "${p.name}" modified`);
      renderSiderPreview(team);
    });
  });
}

function renderBatchTable() {
  const tbody = document.getElementById('batchTableBody');
  if (!tbody) return;
  if (!state.queue.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-cell">No files queued.</td></tr>';
    return;
  }
  tbody.innerHTML = state.queue
    .map((t, idx) => `<tr style="${idx === state.activeIdx ? 'background: rgba(147,51,234,0.16);' : ''}">
      <td class="mono">${idx + 1}</td>
      <td class="mono">${escapeHtml(t.filename)}</td>
      <td><span class="mono-pill">${t.version}</span></td>
      <td><strong>${escapeHtml(t.teamName)}</strong></td>
      <td class="mono">${t.players.length}</td>
      <td class="mono">${t.teamId}</td>
      <td><input type="number" min="1" max="65535" value="${t.targetTeamId}" data-bidx="${idx}" class="mono batch-tid-input" style="width:92px" /></td>
      <td style="color:${t.unmasked.hashVerified ? '#4ade80' : '#fbbf24'}">${t.unmasked.hashVerified ? 'SHA-256 OK' : 'Unverified'}</td>
      <td>
        <button class="btn-ghost-sm batch-select-btn" data-bidx="${idx}">Select</button>
        <button class="btn-ghost-sm batch-remove-btn" data-bidx="${idx}">Remove</button>
      </td>
    </tr>`)
    .join('');
}

function renderSiderPreview(team) {
  if (!document.getElementById('siderPreviewCode')) return;
  const safeSlug = team.teamName.replace(/[^A-Za-z0-9_\- ]/g, '').trim() || 'Converted_Club';
  const kitMapLine = `# Sider Kitserver map_teams.txt\n${team.targetTeamId}, "Custom\\${safeSlug}"\n\n`;
  document.getElementById('siderPreviewCode').textContent =
    kitMapLine + buildSiderLuaScript(team.teamName, team.targetTeamId, team.players.length);
}

function renderHexInspector() {
  const team = getActiveTeam();
  const out = document.getElementById('hexViewerOutput');
  if (!out) return;
  if (!team) {
    document.getElementById('hexMetaInfo').textContent = 'Payload: 0 B';
    out.textContent = 'Jalankan Complete Conversion di Dashboard untuk inspeksi heksadesimal payload PES21.';
    return;
  }
  const useConverted = state.lastOutput && state.lastOutput.sourceTeamId === team.teamId;
  const buf = useConverted ? state.lastOutput.decrypted : team.unmasked.decrypted;
  const isPes21Buf = useConverted || team.version === 'PES21';
  const label = useConverted ? `Converted PES21 (${state.lastOutput.sourceTeamName})` : `Active ${team.version} Payload`;
  document.getElementById('hexMetaInfo').textContent = `${label}: ${buf.length} B`;

  // Map logical sections cleanly to exact PES 2021 vs PES 2018 offsets
  const rawChoice = document.getElementById('hexSectionSelect')?.value || '0';
  const map21 = { '0': 0x0000, '104': 0x0068, '568': 0x02a4, '732': 0x03c0, '1360': 0x0634, '2020': 0x08c8 };
  const map18 = { '0': 0x0000, '104': 0x0098, '568': 0x0238, '732': 0x02dc, '1360': 0x0550, '2020': 0x07e4 };
  const resolvedOff = isPes21Buf ? (map21[rawChoice] ?? (Number(rawChoice) || 0)) : (map18[rawChoice] ?? (Number(rawChoice) || 0));
  const start = Math.min(resolvedOff, Math.max(0, buf.length - 16));
  const len = Math.min(384, buf.length - start);
  const lines = [];
  for (let i = 0; i < len; i += 16) {
    const off = start + i;
    const slice = buf.subarray(off, Math.min(buf.length, off + 16));
    const hex = Array.from(slice).map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ');
    const asc = Array.from(slice).map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${off.toString(16).padStart(4, '0').toUpperCase()}  ${hex}  |${asc}|`);
  }
  out.textContent = lines.join('\n');
}

/* =========================================================================
   8. EVENT WIRING
   ========================================================================= */

document.addEventListener('DOMContentLoaded', () => {
  initBackgroundMusic();

  document.querySelectorAll('.nav-item').forEach((btn) => btn.addEventListener('click', () => switchView(btn.dataset.view)));
  document.querySelectorAll('[data-goto]').forEach((btn) => btn.addEventListener('click', () => switchView(btn.dataset.goto)));

  [
    'optUpdateStats', 'optKeepPlayerId', 'optConvertKits', 'optAutoRelink',
    'relinkPatchKitBitfield', 'relinkRemapPlayerIds', 'relinkPlayerBaseInput',
    'statPresetSelect', 'prefFilePrefix', 'prefStrictPadding', 'prefFixNumbers', 'prefKeepAppearance', 'optExtraPlayers',
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      if (state.lastOutput) invalidateLastOutput('Conversion settings changed');
    });
  });

  const sourceInput = document.getElementById('sourceFileInput');
  const dropzone = document.getElementById('dropzone');
  document.getElementById('chooseFilesBtn')?.addEventListener('click', (e) => { e.stopPropagation(); sourceInput.click(); });
  dropzone?.addEventListener('click', () => sourceInput.click());
  document.getElementById('batchAddFilesBtn')?.addEventListener('click', () => sourceInput.click());
  sourceInput?.addEventListener('change', (e) => { handleSourceFiles(e.target.files); e.target.value = ''; });
  dropzone?.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
  dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone?.addEventListener('drop', (e) => { e.preventDefault(); dropzone.classList.remove('dragover'); handleSourceFiles(e.dataTransfer.files); });

  const donorInput = document.getElementById('donorFileInput');
  ['donorStatusBtn', 'loadDonorQuickBtn', 'sideLoadDonorBtn', 'bannerLoadDonorBtn'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', () => donorInput.click());
  });
  donorInput?.addEventListener('change', (e) => { handleDonorFile(e.target.files[0]); e.target.value = ''; });

  document.getElementById('clearActiveBtn')?.addEventListener('click', () => {
    if (state.activeIdx >= 0) {
      state.queue.splice(state.activeIdx, 1);
      state.activeIdx = state.queue.length ? 0 : -1;
      invalidateLastOutput(state.queue.length ? 'Active team removed' : '');
      refreshAllViews();
      showToast('Cleared active file and reset stale outputs.', 'info');
    }
  });

  document.getElementById('quickRelinkApplyBtn')?.addEventListener('click', () => {
    const team = getActiveTeam();
    if (!team) return showToast('Load a .ted file first.', 'warn');
    const newId = Number(document.getElementById('quickRelinkInput').value);
    if (!Number.isInteger(newId) || newId < 1 || newId > 65535) return showToast('Enter a valid Team ID (1–65535).', 'warn');
    team.targetTeamId = newId;
    invalidateLastOutput(`Target Team ID changed to ${newId}`);
    refreshAllViews();
    addLog(`Relink queued: ${team.teamName} Team ID ${team.teamId} -> ${newId} (+4 kit bitfields).`, 'ok');
    showToast(`Team ID set to ${newId}. Click Convert Now to rebuild.`, 'ok');
  });

  document.getElementById('relinkTargetIdInput')?.addEventListener('input', (e) => updateRelinkPointerPreview(e.target.value));
  document.querySelectorAll('.btn-chip[data-preset-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.presetId);
      document.getElementById('relinkTargetIdInput').value = id;
      updateRelinkPointerPreview(id);
    });
  });

  async function rebuildActiveTeamInPlace(reasonLabel, overrideTargetId = null) {
    const team = getActiveTeam();
    if (!team) {
      showToast('Jalankan Complete Conversion di Dashboard terlebih dahulu.', 'warn');
      return null;
    }
    if (team.version === 'PES18' && !state.donor) {
      showToast('Load PES 2021 Target Team (.ted) terlebih dahulu.', 'err');
      return null;
    }
    const targetId = overrideTargetId !== null ? Number(overrideTargetId) : Number(team.targetTeamId || team.teamId);
    if (!Number.isInteger(targetId) || targetId < 1 || targetId > 65535) {
      showToast('Invalid Team ID (1–65535).', 'warn');
      return null;
    }
    team.targetTeamId = targetId;
    try {
      // Preserve already-converted PES21 stats without double-applying +3/-2 preset delta
      const opts = {
        ...getConversionOptions(),
        autoRelink: false,
        updateStats: false,
        keepAppearance: true,
      };
      const result = compileToPes21(team, state.donor, opts, targetId);
      state.lastOutput = result;
      const outName = team.filename && team.version === 'PES21' && overrideTargetId === null
        ? team.filename
        : result.filename;
      result.filename = outName;

      // Refresh parsed active team from the newly re-signed binary so Hex/UI stay exact
      const refreshed = parseTedToUniversal(unmaskTedBinary(result.bytes), outName);
      state.queue[state.activeIdx] = refreshed;
      refreshAllViews();

      // Push updated .TED straight back into Unified v5 Conversion Session & Download Center!
      if (window.ConversionSession?.applyExternalTedUpdate) {
        await window.ConversionSession.applyExternalTedUpdate(result.bytes, outName, result.sha256Hex, reasonLabel);
      }

      addLog(`${reasonLabel}: "${outName}" re-signed (ID:${targetId}, SHA-256:${result.sha256Hex.slice(0, 12)}...).`, 'ok');
      return result;
    } catch (err) {
      addLog(`${reasonLabel} gagal: ${err.message}`, 'err');
      showToast(`${reasonLabel} gagal: ${err.message}`, 'err');
      return null;
    }
  }

  document.getElementById('applyFullRelinkBtn')?.addEventListener('click', async () => {
    const newId = Number(document.getElementById('relinkTargetIdInput').value);
    const res = await rebuildActiveTeamInPlace(`Team ID Relink -> ${newId}`, newId);
    if (res) showToast(`Team ID di-relink ke ${newId} & .TED final di-update (SHA-256 OK).`, 'ok');
  });

  document.getElementById('directRelinkDownloadBtn')?.addEventListener('click', async () => {
    const team = getActiveTeam();
    if (!team) return showToast('Jalankan Complete Conversion di Dashboard terlebih dahulu.', 'warn');
    const newId = Number(document.getElementById('relinkTargetIdInput').value);
    const res = await rebuildActiveTeamInPlace(`Direct Relink -> ${newId}`, newId);
    if (!res) return;
    const outName = `RELINK_${newId}_${res.filename.replace(/^RELINK_\d+_/, '')}`;
    downloadBlob(res.bytes, outName);
    showToast(`Exported relinked PES 2021 .ted (ID ${newId})`, 'ok');
    showCopyrightOverlay3s();
  });

  document.getElementById('saveTeamMetaBtn')?.addEventListener('click', async () => {
    const team = getActiveTeam();
    if (!team) return showToast('Jalankan Complete Conversion di Dashboard terlebih dahulu.', 'warn');
    team.teamName = document.getElementById('editTeamName').value.trim() || team.teamName;
    team.shortName = document.getElementById('editShortName').value.trim().toUpperCase().slice(0, 3) || team.shortName;
    team.stadiumName = document.getElementById('editStadiumName').value.trim();
    team.managerName = document.getElementById('editManagerName').value.trim() || team.managerName;
    team.managerId = Number(document.getElementById('editManagerId').value) || team.managerId;
    team.emblemFile = document.getElementById('editEmblemFile').value.trim();
    const res = await rebuildActiveTeamInPlace('Club Metadata & Kits Update');
    if (res) showToast('Metadata tim, stadion & kit disimpan langsung ke .TED final (SHA-256 OK)!', 'ok');
  });

  document.getElementById('saveSquadEditsBtn')?.addEventListener('click', async () => {
    const res = await rebuildActiveTeamInPlace('Squad 25-Stat Manual Edit');
    if (res) showToast('Perubahan skuad disimpan ke .TED final & Download Center diperbarui!', 'ok');
  });

  document.getElementById('convertNowBtn')?.addEventListener('click', () => {
    const team = getActiveTeam();
    if (!team) return showToast('Please load a PES18 or PES21 .ted team file first.', 'warn');
    if (team.version === 'PES18' && !state.donor) {
      addLog('Blocked conversion: Real PES 2021 donor .ted is required for PES 2018 teams.', 'err');
      return showToast('Donor PES 2021 wajib dimuat dulu sebelum convert file PES 2018!', 'err');
    }

    invalidateLastOutput('Compiling binary');
    if (team.version === 'PES18' && state.donor) {
      const donorId = readU32(state.donor.decrypted, TED_CONST.PES21.TEAM_ID_0);
      const remap = document.getElementById('relinkRemapPlayerIds').checked;
      if (team.targetTeamId !== donorId || remap) {
        return showToast(`Target ID mesti ${donorId} (ID donor) dan Shift Player IDs mesti off, kalau tak game tolak pemain.`, 'err');
      }
    }

    try {
      const opts = getConversionOptions();
      const result = compileToPes21(team, state.donor, opts);
      state.lastOutput = result;
      renderResultUI(result);

      addLog(`CONVERT SUCCESS: "${team.filename}" -> "${result.filename}" | ID:${result.targetTeamId} | ${result.playerCount} players | SHA-256:${result.sha256Hex.slice(0, 16)}... in ${result.elapsedMs.toFixed(1)}ms`, 'ok');
      showToast(`Converted ${result.sourceTeamName} & signed SHA-256!`, 'ok');

      if (team.version === 'PES18') {
        if (result.replaceMode) {
          addLog(`Replace mode: reusing donor Player IDs for Team ID ${result.targetTeamId}.${result.extraPlayers ? ` ${result.extraPlayers} player(s) created with new IDs.` : ''}${result.droppedPlayers.length ? ` Left out: ${result.droppedPlayers.join(', ')}.` : ''}`, result.extraPlayers || result.droppedPlayers.length ? 'warn' : 'ok');
          if (result.extraPlayers) showToast(`${result.extraPlayers} pemain baru dicipta (ID baru) — semak dalam game.`, 'warn');
          if (result.droppedPlayers.length) showToast(`Tak dimasukkan: ${result.droppedPlayers.join(', ')}`, 'warn');
        } else {
          addLog('Target ID differs from donor team: Player IDs are not taken from the donor.', 'warn');
          showToast('Untuk ganti team: guna donor yang di-export dari team sasaran (ID sama).', 'warn');
        }
      }
      renderHexInspector();
      showCopyrightOverlay3s();
    } catch (err) {
      invalidateLastOutput('Conversion failed');
      addLog(`Conversion error: ${err.message}`, 'err');
      showToast(`Conversion failed: ${err.message}`, 'err');
    }
  });

  document.getElementById('downloadResultBtn')?.addEventListener('click', () => {
    if (state.lastOutput) downloadBlob(state.lastOutput.bytes, state.lastOutput.filename);
  });

  document.getElementById('downloadBundleBtn')?.addEventListener('click', () => {
    const snap = state.lastOutput;
    if (!snap) return;
    const readme =
      `PES PLAYER STUDIO v5.0 — Copyright Relxzor & Figo Patch\n` +
      `Team: ${snap.sourceTeamName} (${snap.shortName})\n` +
      `Stadium: ${snap.stadiumName || 'Default'}\n` +
      `Target PES21 Team ID: ${snap.targetTeamId}\n` +
      `Players Converted: ${snap.playerCount} (Unused donor slots wiped: ${snap.wipedSlots})\n` +
      `SHA-256 Header Digest: ${snap.sha256Hex}\n` +
      `Container Used: ${snap.donorUsed}\n\n` +
      `INSTALL INSTRUCTIONS:\n` +
      `1. Copy WEPES/${snap.filename} to Documents/KONAMI/eFootball PES 2021 SEASON UPDATE/WEPES/\n` +
      `2. Open PES 2021 -> Edit -> Import/Export -> Import Team.\n` +
      `3. Select ${snap.filename} and check "Apply player and squad data".\n`;

    const zipBytes = buildZipArchive([
      { name: `WEPES/${snap.filename}`, data: snap.bytes },
      { name: 'Sider/map_teams.txt', data: utf8Encoder.encode(`# Relxzor & Figo Patch\n${snap.kitMapLine}\n`) },
      { name: `Sider/team_audit_${snap.targetTeamId}.lua`, data: utf8Encoder.encode(snap.siderLua) },
      { name: 'README_INSTALL.txt', data: utf8Encoder.encode(readme) },
    ]);
    downloadBlob(zipBytes, `WEPES_${snap.shortName}_ID${snap.targetTeamId}_PES21.zip`, 'application/zip');
    showToast(`Exported WEPES .ZIP snapshot for ${snap.sourceTeamName}!`, 'ok');
  });

  document.getElementById('viewDetailsBtn')?.addEventListener('click', () => {
    const snap = state.lastOutput;
    if (!snap) return;
    document.getElementById('modalTitle').textContent = `Binary Conversion Audit — ${snap.sourceTeamName}`;
    document.getElementById('modalBody').innerHTML = `
      <div class="kv-grid" style="grid-template-columns: 185px 1fr; gap: 8px 12px; margin-bottom: 14px;">
        <span>Source Format</span><strong class="mono">${snap.sourceVersion} (Magic 0x${snap.sourceMagic.toString(16)})</strong>
        <span>Target Format</span><strong class="mono">PES21 (Magic 0x00010018, 14,740 B payload)</strong>
        <span>Container Used</span><strong class="mono">${escapeHtml(snap.donorUsed)}</strong>
        <span>Relinked Team ID</span><strong class="mono accent">${snap.sourceTeamId} &rarr; ${snap.targetTeamId}</strong>
        <span>SHA-256 Digest</span><strong class="mono" style="color:#4ade80">${snap.sha256Hex.slice(0, 32)}...</strong>
        <span>XOR Rotation</span><strong class="mono">${snap.xorRot}</strong>
        <span>Stadium Written</span><strong class="mono">${escapeHtml(snap.stadiumName || '(Empty)')} @ 0x00B2</strong>
        <span>Stat Mapping Mode</span><strong class="mono">${snap.statPreset} (312B, 25 stats)</strong>
        <span>Players / Wiped</span><strong class="mono">${snap.playerCount} written / ${snap.wipedSlots} donor slots zeroed</strong>
        <span>Output File</span><strong class="mono">${escapeHtml(snap.filename)} (${snap.bytes.length} bytes)</strong>
      </div>
      <p style="color:#a5a1c4">Header bytes <code>0x30–0x4F</code> were re-signed with the exact <code>SHA-256</code> of the compiled payload and re-masked at rotation ${snap.xorRot}.</p>
    `;
    document.getElementById('detailsModal')?.classList.remove('hidden');
  });
  document.getElementById('closeModalBtn')?.addEventListener('click', () => document.getElementById('detailsModal')?.classList.add('hidden'));

  document.getElementById('qtFixErrorsBtn')?.addEventListener('click', () => {
    const team = getActiveTeam();
    if (!team) return showToast('Load a .ted file first.', 'warn');
    let fixes = 0;
    const seenNums = new Set();
    const seenPids = new Set();
    team.players.forEach((p, idx) => {
      if (seenNums.has(p.shirtNumber) || p.shirtNumber < 1 || p.shirtNumber > 99) {
        let n = 1;
        while (seenNums.has(n)) n++;
        p.shirtNumber = n;
        fixes++;
      }
      seenNums.add(p.shirtNumber);
      if (seenPids.has(p.id) || p.id === 0) { p.id = 1048576 + idx; fixes++; }
      seenPids.add(p.id);
      if (!p.shirtName) { p.shirtName = p.name.toUpperCase().slice(0, 18); fixes++; }
    });
    if (fixes > 0) invalidateLastOutput(`Auto-Fix repaired ${fixes} issue(s)`);
    refreshAllViews();
    addLog(`Auto-Fix complete on ${team.teamName}: ${fixes} issue(s) repaired.`, 'ok');
    showToast(`Auto-Fix finished (${fixes} repairs).`, 'ok');
  });

  document.getElementById('qtCheckCompatBtn')?.addEventListener('click', () => {
    const team = getActiveTeam();
    if (!team) return showToast('Load a .ted file first.', 'warn');
    const warnings = [];
    const passed = [
      `Header Magic & exact payload size verified (${team.version}, ${team.unmasked.payloadSize} B)`,
      `25-stat bitfields decoded for ${team.players.length} players`,
      `Target Team ID valid (${team.targetTeamId})`,
    ];

    if (team.unmasked.hashVerified) passed.push(`Source SHA-256 integrity verified at XOR rotation ${team.unmasked.rot}`);
    else warnings.push('Source file SHA-256 header did not match payload; output will be re-signed with a valid SHA-256.');

    if (team.version === 'PES18' && !state.donor) warnings.push('No real PES 2021 .ted donor loaded — conversion is blocked until a real PES 2021 donor is provided.');
    else passed.push(team.version === 'PES21' ? 'Self PES 2021 container will be used' : `Real PES 2021 donor loaded (${state.donor.filename})`);

    if (team.players.length < 11) warnings.push(`Squad has only ${team.players.length} players (minimum 11 required).`);
    else passed.push(`Squad size within PES 2021 bounds (${team.players.length}/40)`);

    if (new Set(team.players.map((p) => p.shirtNumber)).size !== team.players.length) warnings.push('Duplicate jersey numbers detected (run Fix Team Errors).');
    else passed.push('All jersey numbers unique');

    if (new Set(team.players.map((p) => p.id)).size !== team.players.length) warnings.push('Duplicate Player IDs detected (run Fix Team Errors).');
    else passed.push('All Player IDs unique');

    if (team.teamName.length > 68) warnings.push('Team name exceeds 68 bytes and will be truncated.');

    document.getElementById('modalTitle').textContent = `Pre-Import Structural Audit — ${team.teamName}`;
    document.getElementById('modalBody').innerHTML = `
      <p style="margin-bottom:10px;color:${warnings.length ? '#fbbf24' : '#4ade80'};font-weight:700">
        ${warnings.length ? `Structural Audit Completed with ${warnings.length} Warning(s)` : 'Structural Audit Passed (Ready to Convert & Sign)'}
      </p>
      ${warnings.length ? `<div style="margin-bottom:12px"><strong style="color:#fbbf24">Warnings:</strong><ul class="check-list" style="margin-top:6px">${warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>` : ''}
      <div><strong style="color:#c4b5fd">Checks Passed:</strong><ul class="check-list" style="margin-top:6px">${passed.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul></div>
      <p style="margin-top:12px;font-size:11.5px;color:#a5a1c4">Note: Always test final import inside PES 2021 Edit Mode matching the donor's Data Pack version.</p>
    `;
    document.getElementById('detailsModal')?.classList.remove('hidden');
  });

  document.getElementById('batchConvertAllBtn')?.addEventListener('click', () => {
    if (!state.queue.length) return showToast('Queue is empty.', 'warn');
    const hasPes18 = state.queue.some((t) => t.version === 'PES18');
    if (hasPes18 && !state.donor) {
      addLog('Blocked batch conversion: Queue contains PES 2018 teams but no real PES 2021 donor is loaded.', 'err');
      return showToast('Load a real PES 2021 .ted Donor first before batch converting PES 2018 teams!', 'err');
    }

    const opts = getConversionOptions();
    const donorBaseId = state.donor ? readU32(state.donor.decrypted, TED_CONST.PES21.TEAM_ID_0) || 199 : 199;
    const entries = [];
    const usedNames = new Map();
    const usedIds = new Set();
    const failed = [];
    const mapLines = ['# PES Player Studio v5.1 — Batch Kitserver map_teams.txt (Relxzor & Figo Patch)'];

    state.queue.forEach((t, idx) => {
      try {
        let assignedId = opts.autoRelink ? donorBaseId + idx : Number(t.targetTeamId) || t.teamId;
        while (usedIds.has(assignedId)) assignedId++;
        usedIds.add(assignedId);

        const res = compileToPes21(t, state.donor, { ...opts, autoRelink: false }, assignedId);
        let finalName = res.filename;
        const lower = finalName.toLowerCase();
        if (usedNames.has(lower)) {
          const count = usedNames.get(lower) + 1;
          usedNames.set(lower, count);
          finalName = finalName.replace(/\.ted$/i, `_${count}.ted`);
        } else {
          usedNames.set(lower, 1);
        }

        entries.push({ name: `WEPES/${finalName}`, data: res.bytes });
        mapLines.push(`${res.targetTeamId}, "Custom\\${t.teamName.replace(/[^A-Za-z0-9_\- ]/g, '')}_${res.targetTeamId}"`);
      } catch (err) {
        failed.push({ file: t.filename, error: err.message });
        addLog(`Batch skipped "${t.filename}": ${err.message}`, 'err');
      }
    });

    if (!entries.length) return showToast('Batch conversion failed for all queued teams. Check Audit Logs.', 'err');

    entries.push({ name: 'Sider/map_teams.txt', data: utf8Encoder.encode(mapLines.join('\n')) });
    const zip = buildZipArchive(entries);
    const okCount = entries.length - 1;
    downloadBlob(zip, `PES21_BATCH_${okCount}_TEAMS.zip`, 'application/zip');

    if (failed.length) {
      addLog(`Batch finished: ${okCount} succeeded, ${failed.length} failed.`, 'warn');
      showToast(`Exported ${okCount} team(s); ${failed.length} failed (see Logs).`, 'warn');
    } else {
      addLog(`Batch converted & SHA-256 signed ${okCount} teams cleanly.`, 'ok');
      showToast(`Exported ${okCount} SHA-256 signed teams in ZIP!`, 'ok');
    }
    showCopyrightOverlay3s();
  });

  document.getElementById('playerSearchInput')?.addEventListener('input', () => {
    const team = getActiveTeam();
    if (team) renderPlayerEditor(team);
  });

  document.getElementById('exportCsvBtn')?.addEventListener('click', () => {
    const team = getActiveTeam();
    if (!team) return showToast('Jalankan Complete Conversion di Dashboard terlebih dahulu.', 'warn');
    const rows = ['Index,Number,Pos,Age,PlayerID,Name,ShirtName,Height,Weight,OffAware,BallCtrl,Dribbling,TightPos,LowPass,LoftPass,Finishing,Heading,PlaceKick,Curl,Speed,Accel,KickPow,Jump,PhysCont,Balance,Stamina,DefAware,BallWin,Aggress,GKAware,GKCatch,GKClear,GKReflx,GKReach,Form,WeakAcc,WeakUse,Injury'];
    team.players.forEach((p) => {
      const s = p.stats || {};
      rows.push([
        p.index + 1, p.shirtNumber, TED_CONST.ROLES[s.regPos] || 'CF', s.age, p.id,
        escapeCsvCell(p.name), escapeCsvCell(p.shirtName), p.height, p.weight,
        s.offAware, s.ballCtrl, s.dribbling, s.tightPos, s.lowPass, s.loftPass, s.finishing,
        s.heading, s.placeKick, s.curl, s.speed, s.accel, s.kickPow, s.jump, s.physCont,
        s.balance, s.stamina, s.defAware, s.ballWin, s.aggress,
        s.gkAware, s.gkCatch, s.gkClear, s.gkReflx, s.gkReach,
        s.form ?? '', s.weakAcc ?? '', s.weakUse ?? '', s.injury ?? '',
      ].join(','));
    });
    downloadBlob(rows.join('\n'), `${team.shortName}_squad_full25.csv`, 'text/csv');
    showToast(`Exported complete 25-stat CSV for ${team.teamName}.`, 'ok');
  });

  document.getElementById('exportJsonBtn')?.addEventListener('click', () => {
    const team = getActiveTeam();
    if (!team) return showToast('Load a .ted file first.', 'warn');
    const clean = {
      copyright: '© 2026 Relxzor & Figo Patch',
      version: '5.0.0',
      teamName: team.teamName, shortName: team.shortName, stadiumName: team.stadiumName,
      sourceVersion: team.version, sourceTeamId: team.teamId, targetTeamId: team.targetTeamId,
      manager: { id: team.managerId, name: team.managerName },
      emblemFile: team.emblemFile,
      kits: team.kits.map((k) => ({ slot: k.label, png: k.pngName })),
      players: team.players.map((p) => ({
        id: p.id, number: p.shirtNumber, name: p.name, shirtName: p.shirtName,
        height: p.height, weight: p.weight, nationality: p.nationality, stats: p.stats,
      })),
    };
    downloadBlob(JSON.stringify(clean, null, 2), `${team.shortName}_universal.json`, 'application/json');
  });

  document.getElementById('exportKitMapBtn')?.addEventListener('click', () => {
    const team = getActiveTeam();
    if (!team) return showToast('Load a .ted file first.', 'warn');
    const safeName = team.teamName.replace(/["\r\n]/g, '').trim() || 'Club';
    downloadBlob(`# Sider Kitserver map_teams.txt — Relxzor & Figo Patch\n${team.targetTeamId}, "Custom\\${safeName}"\n`, 'map_teams.txt', 'text/plain');
  });

  document.getElementById('exportSiderLuaBtn')?.addEventListener('click', () => {
    const team = getActiveTeam();
    if (!team) return showToast('Load a .ted file first.', 'warn');
    downloadBlob(buildSiderLuaScript(team.teamName, team.targetTeamId, team.players.length), `team_audit_${team.targetTeamId}.lua`, 'text/plain');
  });

  document.getElementById('copyPreviewBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(document.getElementById('siderPreviewCode').textContent);
    showToast('Copied Sider code to clipboard.', 'ok');
  });

  document.getElementById('hexSectionSelect')?.addEventListener('change', renderHexInspector);
  document.getElementById('tabHexBtn')?.addEventListener('click', () => {
    document.getElementById('hexPanel')?.classList.remove('hidden');
    document.getElementById('logsPanel')?.classList.add('hidden');
    document.getElementById('tabHexBtn')?.classList.add('active');
    document.getElementById('tabLogsBtn')?.classList.remove('active');
  });
  document.getElementById('tabLogsBtn')?.addEventListener('click', () => {
    document.getElementById('hexPanel')?.classList.add('hidden');
    document.getElementById('logsPanel')?.classList.remove('hidden');
    document.getElementById('tabLogsBtn')?.classList.add('active');
    document.getElementById('tabHexBtn')?.classList.remove('active');
  });
  document.getElementById('clearLogsBtn')?.addEventListener('click', () => {
    state.logs = [];
    document.getElementById('logsConsole').innerHTML = '';
    document.getElementById('logCountBadge').textContent = '0 entries';
  });

  updateDonorUI();
  invalidateLastOutput();
  addLog('PES Player Studio v5.1.0 initialized (Relxzor & Figo Patch). Team Conversion + Auto Player Editor + Auto Face ID Relinker ready.', 'info');
});

/* =========================================================================
   9. PUBLIC GLOBAL ENGINE API (TOP-LEVEL — ALWAYS AVAILABLE FOR v5 STUDIO)
   ========================================================================= */
window.TeamConverterEngine = {
  version: '5.1.0',
  getState: () => state,
  unmaskTedBinary,
  packTedBinary,
  parseTedToUniversal,
  compileToPes21,
  applyPes21TeamIdRelink,
  computeKitSlotId,
  buildSiderLuaScript,
  buildZipArchive,
  refreshAllViews,
  renderHexInspector,
  renderTacticsCanvas,
  renderPlayerEditor,
  updateDonorUI,
  syncActiveSessionTeam(tedBytes, filename) {
    const unmasked = unmaskTedBinary(tedBytes);
    const parsed = parseTedToUniversal(unmasked, filename);
    state.queue = [parsed];
    state.activeIdx = 0;
    if (unmasked.version === 'PES21') {
      state.donor = {
        filename,
        version: 'PES21',
        headerRaw: new Uint8Array(unmasked.headerRaw),
        rot: unmasked.rot,
        hashVerified: unmasked.hashVerified,
        decrypted: new Uint8Array(unmasked.decrypted),
      };
      state.lastOutput = {
        filename,
        bytes: new Uint8Array(tedBytes),
        sha256Hex: bytesToHex(unmasked.key),
        xorRot: unmasked.rot,
        decrypted: new Uint8Array(unmasked.decrypted),
        sourceTeamName: parsed.teamName,
        shortName: parsed.shortName,
        stadiumName: parsed.stadiumName,
        sourceVersion: 'PES21',
        sourceMagic: unmasked.magic,
        sourceTeamId: parsed.teamId,
        targetTeamId: parsed.teamId,
        playerCount: parsed.players.length,
        wipedSlots: TED_CONST.PES21.SQUAD_MAX - parsed.players.length,
      };
      updateDonorUI();
    }
    refreshAllViews();
    return parsed;
  },
  clearActiveSession() {
    state.queue = [];
    state.activeIdx = -1;
    state.donor = null;
    state.lastOutput = null;
    updateDonorUI();
    refreshAllViews();
  },
};
