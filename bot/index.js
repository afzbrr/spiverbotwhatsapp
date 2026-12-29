import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import pino from 'pino';
import sharp from 'sharp';
import { GoogleGenAI, Type } from '@google/genai';
import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  downloadMediaMessage,
  jidNormalizedUser,
  Browsers,
  prepareWAMessageMedia,
  generateWAMessageFromContent,
  getBinaryNodeChild,
  S_WHATSAPP_NET,
  generateMessageIDV2,
  getUrlFromDirectPath,
  normalizeMessageContent,
} from '@whiskeysockets/baileys';

import { createRequire } from 'module';
import {
  isOwnerNumber,
  isUserVip,
  lookupUserByJid,
  getUser,
  saveUser,
  useLimit,
  addCoin,
  claimDailyBonus,
  getAllUsers,
  processExpiriesAndResets,
  clearVipExpiryNotif,
  clearGroupSewaLeave,
  getGroup,
  saveGroup,
  getAllGroups,
  getActiveMute,
  muteUser,
  unmuteUser,
  isGroupBanned,
  banUser,
  unbanUser,
  addAbsen,
  getAbsenToday,
  clearAbsenToday,
  setCouple,
  getCouples,
  getAnonymousSession,
  startAnonymousSession,
  leaveAnonymousSession,
  getActiveGame,
  getSetting,
  setSetting,
  getDashboardStats,
  saveMenfessSession,
  getMenfessReplyTarget,
  getLastMenfessSender,
} from './db.js';

import {
  getMainMenu,
  getMenuDownload,
  getMenuGame,
  getMenuGrup,
  getMenuFun,
  getMenuStiker,
  getMenuRandom,
  getMenuAnonymous,
  getMenuAi,
  getMenuOwner,
  getMenuBuy,
} from './menus.js';

import {
  isGameCommand,
  isRichGameCommand,
  startGame,
  handleRichGameCommand,
  handleGameAnswer,
} from './games.js';
import {
  downloadMedia,
  extractFirstUrl,
  fetchMediaBuffer,
  fetchMediaWithMeta,
  videoBufferToAudio,
} from './downloader.js';
import {
  getBotStickerMeta,
  formatLocalNumber,
  addExifToWebp,
  imageToWebpSticker,
  videoToWebpSticker,
  webpToPng,
  createBratSticker,
  createBratVidSticker,
  createAttpSticker,
  createQcSticker,
  createIphoneEmojiSticker,
  createTextSticker,
  fetchEmojiMix,
  mediaBufferToOggOpus,
  mediaBufferToM4aAac,
  createAudioVisualSticker,
} from './sticker.js';

const require = createRequire(import.meta.url);
const QRCodeLib = require('qrcode-terminal/vendor/QRCode');
const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, '..', 'web');
const SESSION_DIR = path.resolve(__dirname, '..', 'session');
const VO_CACHE_DIR = path.resolve(__dirname, '..', 'data', 'vo_cache');
const SAUDIO_CACHE_DIR = path.resolve(__dirname, '..', 'data', 'saudio_cache');

// Global pairing & status state
global.pairingCode = null;
global.pairingPhone = process.env.PHONE_NUMBER || '';
global.pairingError = null;
global.latestQrDataUrl = null;
global.botStatus = 'offline';
global.botSock = null;

// Ready-to-pair handshake tracking & keep-alive / offline catch-up
let socketReadyForPairing = false;
let pairingReadyWaiters = [];
let reconnectTimer = null;
let keepAliveTimer = null;
let maintenanceTimer = null;
let startingSince = 0;
let lastPresenceOkAt = 0;
let presenceFailures = 0;
let offlineResumeCutoffTs = Math.floor(Date.now() / 1000) - 300;
let pairingCodeIssuedAt = 0;
let pairingSocketReadyAt = 0;
let pairingInFlightPromise = null;
let pairingInFlightPhone = '';
let envAutoPairAttempted = false;
let cachedWaVersion = null;
const pairingCooldownByPhone = new Map();
const PAIRING_RATE_LIMIT_COOLDOWN_MS = 35 * 1000;
const processedIncomingIds = new Set();
const botSentMsgIds = new Set();
const privateLockWarnCache = new Map();
const lastPinnedMsgMap = new Map();

function findContextInfo(mObj) {
  if (!mObj || typeof mObj !== 'object') return null;
  for (const val of Object.values(mObj)) {
    if (val && typeof val === 'object' && val.contextInfo) {
      return val.contextInfo;
    }
  }
  return null;
}

function isViewOnceMessage(m) {
  let cur = m;
  for (let i = 0; i < 6 && cur && typeof cur === 'object'; i++) {
    if (cur.viewOnceMessage || cur.viewOnceMessageV2 || cur.viewOnceMessageV2Extension) {
      return true;
    }
    const inner =
      cur.ephemeralMessage?.message ||
      cur.documentWithCaptionMessage?.message ||
      cur.editedMessage?.message ||
      cur.associatedChildMessage?.message;
    if (inner) {
      cur = inner;
      continue;
    }
    break;
  }
  const norm = normalizeMessageContent(m) || m;
  return Boolean(
    norm?.imageMessage?.viewOnce ||
      norm?.videoMessage?.viewOnce ||
      norm?.ptvMessage?.viewOnce ||
      norm?.audioMessage?.viewOnce ||
      norm?.documentMessage?.viewOnce ||
      norm?.stickerMessage?.viewOnce ||
      norm?.extendedTextMessage?.viewOnce ||
      norm?.conversation?.viewOnce
  );
}

function sanitizeVoId(msgId = '') {
  return String(msgId).replace(/[^A-Za-z0-9_-]/g, '_');
}

function pruneVoCacheDisk(maxItems = 80) {
  try {
    if (!fs.existsSync(VO_CACHE_DIR)) return;
    const files = fs
      .readdirSync(VO_CACHE_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const full = path.join(VO_CACHE_DIR, f);
        return { name: f, mtimeMs: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (files.length <= maxItems) return;
    for (const old of files.slice(maxItems)) {
      const base = old.name.slice(0, -5);
      fs.unlinkSync(path.join(VO_CACHE_DIR, `${base}.json`));
      const binPath = path.join(VO_CACHE_DIR, `${base}.bin`);
      if (fs.existsSync(binPath)) fs.unlinkSync(binPath);
    }
  } catch {
    // ignore prune error
  }
}

async function cacheViewOnceMediaOnArrival(sock, msg) {
  try {
    const msgId = msg?.key?.id;
    if (!msgId || !msg?.message) return;
    const raw = normalizeMessageContent(msg.message) || msg.message;
    let mediaType = '';
    let inner = null;
    if (raw?.imageMessage) { mediaType = 'image'; inner = raw.imageMessage; }
    else if (raw?.videoMessage) { mediaType = 'video'; inner = raw.videoMessage; }
    else if (raw?.ptvMessage) { mediaType = 'ptv'; inner = raw.ptvMessage; }
    else if (raw?.audioMessage) { mediaType = 'audio'; inner = raw.audioMessage; }
    else if (raw?.documentMessage) { mediaType = 'document'; inner = raw.documentMessage; }
    else if (raw?.stickerMessage) { mediaType = 'sticker'; inner = raw.stickerMessage; }

    const voText = extractText({ message: raw }).trim();
    if (!mediaType && !voText) return;

    fs.mkdirSync(VO_CACHE_DIR, { recursive: true });
    const safeId = sanitizeVoId(msgId);
    const metaPath = path.join(VO_CACHE_DIR, `${safeId}.json`);
    const binPath = path.join(VO_CACHE_DIR, `${safeId}.bin`);

    let hasBin = false;
    if (mediaType && inner) {
      const buf = await safeDownloadMedia(sock, msg);
      if (buf && buf.length > 0 && buf.length <= 25 * 1024 * 1024) {
        fs.writeFileSync(binPath, buf);
        hasBin = true;
      }
    }

    const meta = {
      id: msgId,
      mediaType,
      hasBin,
      caption: inner?.caption || '',
      mimetype: inner?.mimetype || '',
      ptt: Boolean(inner?.ptt),
      fileName: inner?.fileName || '',
      text: voText || '',
      ts: Date.now(),
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta), 'utf8');
    pruneVoCacheDisk(80);
  } catch {
    // ignore pre-cache errors
  }
}

function readCachedViewOnceMedia(msgId) {
  try {
    if (!msgId) return null;
    const safeId = sanitizeVoId(msgId);
    const metaPath = path.join(VO_CACHE_DIR, `${safeId}.json`);
    if (!fs.existsSync(metaPath)) return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const binPath = path.join(VO_CACHE_DIR, `${safeId}.bin`);
    const buffer = meta.hasBin && fs.existsSync(binPath) ? fs.readFileSync(binPath) : null;
    return { ...meta, buffer };
  } catch {
    return null;
  }
}

function extractStickerMessage(m) {
  if (!m || typeof m !== 'object') return null;
  const norm = normalizeMessageContent(m) || m;
  if (norm?.stickerMessage) return norm.stickerMessage;
  let cur = m;
  for (let i = 0; i < 6 && cur && typeof cur === 'object'; i++) {
    if (cur.stickerMessage) return cur.stickerMessage;
    const inner =
      cur.audioStickerMessage?.message ||
      cur.ephemeralMessage?.message ||
      cur.viewOnceMessage?.message ||
      cur.viewOnceMessageV2?.message ||
      cur.viewOnceMessageV2Extension?.message ||
      cur.associatedChildMessage?.message;
    if (inner) {
      cur = inner;
      continue;
    }
    break;
  }
  return null;
}

function pruneSaudioCacheDisk(maxItems = 60) {
  try {
    if (!fs.existsSync(SAUDIO_CACHE_DIR)) return;
    const files = fs
      .readdirSync(SAUDIO_CACHE_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const full = path.join(SAUDIO_CACHE_DIR, f);
        return { name: f, mtimeMs: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (files.length <= maxItems) return;
    for (const old of files.slice(maxItems)) {
      const base = old.name.slice(0, -5);
      for (const ext of ['.json', '.ogg', '.webp']) {
        const p = path.join(SAUDIO_CACHE_DIR, `${base}${ext}`);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
  } catch {
    // ignore prune error
  }
}

function saveSaudioCache(msgId, { webpBuf = null, audioBuf = null, isAnimated = false, seconds = 5 } = {}) {
  try {
    if (!msgId || !audioBuf || !audioBuf.length) return;
    fs.mkdirSync(SAUDIO_CACHE_DIR, { recursive: true });
    const safeId = sanitizeVoId(msgId);
    let hasWebp = false;
    if (webpBuf && webpBuf.length > 0 && webpBuf.length <= 5 * 1024 * 1024) {
      fs.writeFileSync(path.join(SAUDIO_CACHE_DIR, `${safeId}.webp`), webpBuf);
      hasWebp = true;
    }
    fs.writeFileSync(path.join(SAUDIO_CACHE_DIR, `${safeId}.ogg`), audioBuf);
    fs.writeFileSync(
      path.join(SAUDIO_CACHE_DIR, `${safeId}.json`),
      JSON.stringify({ id: msgId, hasWebp, hasAudio: true, isAnimated: Boolean(isAnimated), seconds, ts: Date.now() }),
      'utf8'
    );
    pruneSaudioCacheDisk(60);
  } catch {
    // ignore cache write error
  }
}

function readCachedSaudio(msgId) {
  try {
    if (!msgId) return null;
    const safeId = sanitizeVoId(msgId);
    const metaPath = path.join(SAUDIO_CACHE_DIR, `${safeId}.json`);
    if (!fs.existsSync(metaPath)) return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const oggPath = path.join(SAUDIO_CACHE_DIR, `${safeId}.ogg`);
    const webpPath = path.join(SAUDIO_CACHE_DIR, `${safeId}.webp`);
    const audioBuf = meta.hasAudio && fs.existsSync(oggPath) ? fs.readFileSync(oggPath) : null;
    const webpBuf = meta.hasWebp && fs.existsSync(webpPath) ? fs.readFileSync(webpPath) : null;
    if (!audioBuf) return null;
    return { ...meta, audioBuf, webpBuf };
  } catch {
    return null;
  }
}

async function cacheIncomingAudioStickerOnArrival(sock, msg) {
  try {
    const msgId = msg?.key?.id;
    const stk = extractStickerMessage(msg?.message);
    if (!msgId || !stk?.audioMessage) return;
    const rawAudio = await safeDownloadMedia(sock, {
      key: msg.key,
      message: { audioMessage: stk.audioMessage },
    });
    if (!rawAudio?.length) return;
    const audioRes = await mediaBufferToOggOpus(rawAudio);
    if (!audioRes?.buffer?.length) return;
    const webpBuf = await safeDownloadMedia(sock, {
      key: msg.key,
      message: { stickerMessage: stk },
    });
    saveSaudioCache(msgId, {
      webpBuf,
      audioBuf: audioRes.buffer,
      isAnimated: Boolean(stk.isAnimated || webpBuf?.includes(Buffer.from('ANIM'))),
      seconds: audioRes.seconds,
    });
  } catch {
    // ignore pre-cache errors
  }
}

const OFFICIAL_CHANNEL_CODE = '0029Vb9t3yr1nozFJxUl7C2h';
const OFFICIAL_CHANNEL_URL = `https://whatsapp.com/channel/${OFFICIAL_CHANNEL_CODE}`;
const WELCOME_MANDATORY_TEXT =
  `halo selamat datang di SPIVER BOT, ketik ".menu" untuk melihat semua menu, jangan di spam ya botnya, harap sabar dan satu satu agar tidak ke ban nomor botnya\n\n` +
  `sebelum menggunakan bot wajib masuk ke saluran info bot di bawah:\n` +
  `${OFFICIAL_CHANNEL_URL}\n\n` +
  `jika tidak masuk ke saluran, bot tidak bisa digunakan`;

let officialChannelCache = { ts: 0, info: null };

async function getOfficialChannelInfo(sock) {
  if (officialChannelCache.info && Date.now() - officialChannelCache.ts < 5 * 60 * 1000) {
    return officialChannelCache.info;
  }
  try {
    const meta = await withTimeout(
      sock.newsletterMetadata('invite', OFFICIAL_CHANNEL_CODE),
      6000,
      null
    );
    const parsed = parseChannelMetaResult(meta, '');
    if (parsed?.jid) {
      officialChannelCache = { ts: Date.now(), info: parsed };
      return parsed;
    }
  } catch {
    // ignore lookup failure
  }
  return officialChannelCache.info;
}

async function verifyChannelScreenshot(sock, imgBuffer) {
  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false,
      reason: 'Sistem verifikasi AI belum aktif (GEMINI_API_KEY tidak tersedia). Hubungi Owner untuk verifikasi.',
    };
  }
  try {
    const normalizedBuf = await sharp(imgBuffer)
      .rotate()
      .resize(1024, 1920, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toBuffer();

    const channelInfo = await getOfficialChannelInfo(sock);
    const officialName = channelInfo?.name || '';
    const expectedNameHint = officialName
      ? `Nama saluran resmi target adalah "${officialName}" (boleh sedikit terpotong atau berbeda spasi/kapital/emoji, tetapi jika nama saluran jelas berbeda milik orang lain maka channel_matches HARUS false).`
      : `Pastikan ini halaman Saluran WhatsApp resmi info SPIVER BOT (atau jika nama tidak terbaca jelas, pastikan bukan saluran acak/berita umum).`;

    const prompt = `Analisis screenshot ini secara KETAT untuk memverifikasi apakah user SUDAH mengikuti (join/follow) Saluran WhatsApp resmi.
Aturan evaluasi:
1. is_whatsapp_channel: true HANYA jika gambar benar-benar screenshot antarmuka Saluran WhatsApp (WhatsApp Channel header/info/feed). Jika foto biasa, chat biasa, atau editan aneh, isi false.
2. shows_following: true HANYA jika terlihat jelas user SUDAH mengikuti saluran tersebut (misalnya tombol bertuliskan "Mengikuti", "Following", "Diikuti", atau ikon lonceng/status sudah bergabung di info saluran dan TIDAK ada tombol "Ikuti" / "Follow" / "+ Ikuti"). Jika tombol masih bertuliskan "Ikuti", "Follow", "+ Ikuti", atau status belum bergabung, isi false.
3. channel_matches: ${expectedNameHint}
Isi reason_id dengan alasan singkat berbahasa Indonesia.`;

    const resp = await rejectOnTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { data: normalizedBuf.toString('base64'), mimeType: 'image/jpeg' } },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              is_whatsapp_channel: { type: Type.BOOLEAN },
              shows_following: { type: Type.BOOLEAN },
              channel_matches: { type: Type.BOOLEAN },
              detected_channel_name: { type: Type.STRING },
              detected_button_text: { type: Type.STRING },
              reason_id: { type: Type.STRING },
            },
            required: ['is_whatsapp_channel', 'shows_following', 'channel_matches', 'reason_id'],
          },
        },
      }),
      25000,
      'Pengecekan screenshot saluran timeout.'
    );

    const parsed = JSON.parse(resp?.text || '{}');
    const isChannel = Boolean(parsed.is_whatsapp_channel);
    const isFollowing = Boolean(parsed.shows_following);
    const isMatch = Boolean(parsed.channel_matches);

    if (!isChannel) {
      return {
        ok: false,
        reason: parsed.reason_id || 'Gambar bukan screenshot halaman Saluran WhatsApp yang valid.',
      };
    }
    if (!isMatch) {
      return {
        ok: false,
        reason:
          parsed.reason_id ||
          `Nama saluran di screenshot (${parsed.detected_channel_name || 'tidak terbaca'}) tidak cocok dengan saluran resmi ${officialName || 'SPIVER BOT'}.`,
      };
    }
    if (!isFollowing) {
      return {
        ok: false,
        reason:
          parsed.reason_id ||
          `Terlihat kamu belum menekan tombol *Ikuti / Follow* (status terbaca: "${parsed.detected_button_text || 'Ikuti'}").`,
      };
    }
    return { ok: true, reason: parsed.reason_id || 'Terverifikasi mengikuti saluran resmi.' };
  } catch (err) {
    console.error('[verifyChannelScreenshot] error:', err?.message || err);
    return {
      ok: false,
      reason: 'Sistem pengecekan screenshot sedang sibuk. Silakan kirim ulang screenshot dengan perintah *.verif*.',
    };
  }
}

async function markUserChannelVerified(verified, ...jids) {
  const uniqueKeys = [
    ...new Set(
      jids
        .flat()
        .filter(Boolean)
        .map((j) => jidNormalizedUser(String(j)))
    ),
  ];
  const nowIso = verified ? new Date().toISOString() : null;
  for (const k of uniqueKeys) {
    await getUser(k, '', { aliasJids: uniqueKeys });
    await saveUser(k, {
      channel_verified: Boolean(verified),
      channel_verified_at: nowIso,
      linked_jid: uniqueKeys.find((x) => x !== k) || null,
    });
  }
}

function qrToSvgDataUrl(qrText) {
  if (!qrText) return null;
  try {
    const qr = new QRCodeLib(-1, QRErrorCorrectLevel.L);
    qr.addData(qrText);
    qr.make();
    const count = qr.getModuleCount();
    const cell = 6;
    const margin = 4 * cell;
    const size = count * cell + margin * 2;
    const rects = [];
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules[r][c]) {
          rects.push(`<rect x="${margin + c * cell}" y="${margin + r * cell}" width="${cell}" height="${cell}"/>`);
        }
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#ffffff"/><g fill="#0b0e14">${rects.join('')}</g></svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  } catch {
    return null;
  }
}

function isRateLimitError(err) {
  const msg = String(err?.message || err?.output?.payload?.message || '');
  const status = Number(err?.output?.statusCode || err?.data || err?.status || 0);
  return status === 429 || /rate[-_\s]?overlimit|too many requests|\b429\b/i.test(msg);
}

function getPhoneCooldownRemainingSec(phone = '') {
  const key = normalizePhone(phone) || '__global__';
  const until = pairingCooldownByPhone.get(key) || 0;
  if (until <= Date.now()) {
    pairingCooldownByPhone.delete(key);
    return 0;
  }
  return Math.max(1, Math.ceil((until - Date.now()) / 1000));
}

function formatCooldownMessage(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const dur = mins > 0 ? `${mins} menit ${secs} detik` : `${secs} detik`;
  return `WhatsApp sedang membatasi permintaan kode pairing (rate limit). Tunggu ${dur} lalu coba lagi sekali saja, atau langsung scan QR Code di bawah!`;
}

function getLatestPairingCooldownSec(phone = '') {
  if (phone) return getPhoneCooldownRemainingSec(phone);
  let maxSec = 0;
  for (const key of [...pairingCooldownByPhone.keys()]) {
    const sec = getPhoneCooldownRemainingSec(key);
    if (sec > maxSec) maxSec = sec;
  }
  return maxSec;
}

function rememberId(set, id, max = 1500) {
  if (!id) return;
  set.add(id);
  if (set.size > max) {
    const first = set.values().next().value;
    if (first) set.delete(first);
  }
}

function notifyPairingReady() {
  socketReadyForPairing = true;
  const waiters = [...pairingReadyWaiters];
  pairingReadyWaiters = [];
  for (const w of waiters) {
    w.resolve(true);
  }
}

function rejectPairingReady(reason) {
  socketReadyForPairing = false;
  const waiters = [...pairingReadyWaiters];
  pairingReadyWaiters = [];
  for (const w of waiters) {
    w.reject(new Error(reason));
  }
}

function waitForPairingReady(timeoutMs = 15000) {
  if (socketReadyForPairing && global.botSock) {
    return Promise.resolve(true);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pairingReadyWaiters = pairingReadyWaiters.filter((w) => w.resolve !== wrappedResolve);
      reject(new Error('Koneksi handshake WhatsApp timeout. Silakan coba klik Minta Kode Pairing lagi.'));
    }, timeoutMs);

    const wrappedResolve = (val) => {
      clearTimeout(timer);
      resolve(val);
    };
    const wrappedReject = (err) => {
      clearTimeout(timer);
      reject(err);
    };

    pairingReadyWaiters.push({ resolve: wrappedResolve, reject: wrappedReject });
  });
}

// Global crash guards agar bot berjalan 24/7 nonstop & tidak mati mendadak
if (!global.__spiverProcessGuardsInstalled) {
  global.__spiverProcessGuardsInstalled = true;
  process.on('uncaughtException', (err) => {
    console.error('[SPIVER BOT:uncaughtException]', err?.stack || err?.message || err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[SPIVER BOT:unhandledRejection]', reason?.stack || reason?.message || reason);
  });
}

// In-memory runtime trackers (message count, sider, birthdays, cache media & nama kontak)
const groupMessageCounts = new Map();
const groupLastActive = new Map();
const groupBirthdays = new Map();
const viewOnceCache = new Map();
const recentMsgCache = new Map();
const contactNamesCache = new Map();
const groupMetaCache = new Map();
const chatQueues = new Map();
const pendingChannelInvites = new Map();
const songLyricsDrafts = new Map();
const silentPino = pino({ level: 'silent' });
let watchdogStarted = false;

function rememberMapItem(map, key, val, max = 2500) {
  if (!key) return;
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  if (map.size > max) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
}

function isReadableContactName(name = '') {
  const clean = String(name || '').trim();
  if (!clean) return false;
  if (/^\+?\d{6,}$/.test(clean.replace(/[\s-]/g, ''))) return false;
  return true;
}

function rememberContactName(jid, name) {
  if (!jid || !isReadableContactName(name)) return;
  const clean = String(name).trim();
  const norm = jidNormalizedUser(String(jid));
  if (norm) rememberMapItem(contactNamesCache, norm, clean, 4000);
  if (!norm.endsWith('@lid')) {
    const digits = normalizePhone(norm.split('@')[0]);
    if (digits.length >= 7) rememberMapItem(contactNamesCache, digits, clean, 4000);
  }
}

async function withTimeout(promise, ms = 4500, fallback = null) {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function enqueueChatTask(chatId, fn) {
  const prev = chatQueues.get(chatId) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(() =>
      Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Chat task timeout (150s)')), 150000)
        ),
      ])
    )
    .catch((err) => {
      console.error('[QueueTask] error:', err?.message || err);
    })
    .finally(() => {
      if (chatQueues.get(chatId) === next) {
        chatQueues.delete(chatId);
      }
    });
  chatQueues.set(chatId, next);
  return next;
}

async function getGroupMetadataCached(sock, chatId) {
  const cached = groupMetaCache.get(chatId);
  if (cached && Date.now() - cached.ts < 30000 && cached.meta) {
    return cached.meta;
  }
  const meta = await withTimeout(sock.groupMetadata(chatId), 6000, cached?.meta || null);
  if (meta) {
    groupMetaCache.set(chatId, { meta, ts: Date.now() });
    for (const p of meta.participants || []) {
      const pName = p.notify || p.name || p.verifiedName || '';
      if (isReadableContactName(pName)) {
        if (p.id) rememberContactName(p.id, pName);
        if (p.phoneNumber) rememberContactName(p.phoneNumber, pName);
        if (p.lid) rememberContactName(p.lid, pName);
      }
    }
  }
  return meta;
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function rejectOnTimeout(promise, ms = 60000, label = 'Permintaan AI timeout, silakan coba lagi.') {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateTextWithFallback(ai, { contents, config }) {
  const modelsToTry = ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  let lastErr = null;
  for (let i = 0; i < modelsToTry.length; i++) {
    try {
      const resp = await rejectOnTimeout(
        ai.models.generateContent({
          model: modelsToTry[i],
          contents,
          ...(config ? { config } : {}),
        }),
        25000,
        'Layanan AI teks timeout.'
      );
      if (resp && (resp.text || resp.candidates?.length)) {
        return resp;
      }
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || '');
      if (/503|429|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error('Layanan AI teks sedang sibuk, silakan coba lagi sebentar.');
}

let hordeModelsCache = { ts: 0, models: [] };

async function getActiveHordeAnimeModels() {
  if (Date.now() - hordeModelsCache.ts < 120000 && hordeModelsCache.models.length) {
    return hordeModelsCache.models;
  }
  try {
    const res = await fetch('https://stablehorde.net/api/v2/status/models', {
      headers: { 'Client-Agent': 'spiver-bot:1.0:faiz' },
    });
    if (!res.ok) return [];
    const list = await res.json();
    const active = Array.isArray(list)
      ? list
          .filter((m) => Number(m?.count || 0) > 0 && /anime|anything|counterfeit|meina|2dn|526mix|pastel|aam|cet|dreamshaper|deliberate/i.test(String(m?.name || '')))
          .sort((a, b) => Number(b.performance || 0) - Number(a.performance || 0))
          .slice(0, 6)
          .map((m) => m.name)
      : [];
    hordeModelsCache = { ts: Date.now(), models: active };
    return active;
  } catch {
    return [];
  }
}

async function generateViaHorde({ prompt, sourceImageBuf = null, animeStyle = false }) {
  let width = 512;
  let height = 512;
  let sourceBase64 = null;

  if (sourceImageBuf) {
    const meta = await sharp(sourceImageBuf).rotate().metadata().catch(() => null);
    const origW = meta?.width || 512;
    const origH = meta?.height || 512;
    if (origW > origH * 1.15) {
      width = 640;
      height = 512;
    } else if (origH > origW * 1.15) {
      width = 512;
      height = 640;
    }
    const prepared = await sharp(sourceImageBuf)
      .rotate()
      .resize(width, height, { fit: 'cover' })
      .webp({ quality: 90 })
      .toBuffer();
    sourceBase64 = prepared.toString('base64');
  }

  const animeModels = animeStyle ? await getActiveHordeAnimeModels() : [];
  const payload = {
    prompt,
    params: {
      width,
      height,
      steps: sourceBase64 ? 22 : 20,
      cfg_scale: 7.5,
      n: 1,
      ...(sourceBase64 ? { denoising_strength: 0.56 } : {}),
    },
    ...(sourceBase64 ? { source_image: sourceBase64, source_processing: 'img2img' } : {}),
    ...(animeModels.length ? { models: animeModels } : {}),
    nsfw: false,
    censor_nsfw: true,
    r2: true,
  };

  const submitRes = await rejectOnTimeout(
    fetch('https://stablehorde.net/api/v2/generate/async', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: process.env.HORDE_API_KEY || '0000000000',
        'Client-Agent': 'spiver-bot:1.0:faiz',
      },
      body: JSON.stringify(payload),
    }),
    20000,
    'Server generator gambar sedang lambat merespons.'
  );
  const submitData = await submitRes.json().catch(() => null);
  if (!submitRes.ok || !submitData?.id) {
    throw new Error(submitData?.message || `Gagal memulai pembuatan gambar (${submitRes.status})`);
  }

  const jobId = submitData.id;
  const deadline = Date.now() + 115000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    const chkRes = await fetch(`https://stablehorde.net/api/v2/generate/check/${jobId}`, {
      headers: { 'Client-Agent': 'spiver-bot:1.0:faiz' },
    }).catch(() => null);
    if (!chkRes || !chkRes.ok) continue;
    const chk = await chkRes.json().catch(() => null);
    if (chk?.faulted) {
      throw new Error('Worker pembuat gambar mengalami gangguan, silakan coba ulang.');
    }
    if (chk?.done) {
      const finRes = await fetch(`https://stablehorde.net/api/v2/generate/status/${jobId}`, {
        headers: { 'Client-Agent': 'spiver-bot:1.0:faiz' },
      });
      const fin = await finRes.json().catch(() => null);
      const genItem = fin?.generations?.[0];
      if (!genItem?.img) {
        throw new Error('Gambar tidak dihasilkan oleh worker.');
      }
      let rawImgBuf;
      if (String(genItem.img).startsWith('http')) {
        const imgResp = await fetch(genItem.img);
        if (!imgResp.ok) throw new Error('Gagal mengunduh hasil gambar.');
        rawImgBuf = Buffer.from(await imgResp.arrayBuffer());
      } else {
        rawImgBuf = Buffer.from(genItem.img, 'base64');
      }
      return await sharp(rawImgBuf).jpeg({ quality: 92 }).toBuffer();
    }
  }
  throw new Error('Antrean generator gambar sedang penuh (timeout). Silakan coba lagi sebentar.');
}

async function enhancePromptWithGeminiText(ai, rawPrompt, mode = 'photo') {
  if (!ai) return rawPrompt;
  try {
    const instr =
      mode === 'sticker'
        ? `Translate and turn this into a concise English image prompt for a cute isolated sticker illustration with clean white border: "${rawPrompt}". Output ONLY the English prompt.`
        : `Translate and enhance this into a vivid, detailed English image generation prompt (max 50 words, no quotes/markdown): "${rawPrompt}". Output ONLY the English prompt.`;
    const resp = await generateTextWithFallback(ai, { contents: instr });
    const out = (resp?.text || '').trim().replace(/^["']|["']$/g, '');
    return out || rawPrompt;
  } catch {
    return rawPrompt;
  }
}

async function describePhotoForAnime(ai, normalizedJpegBuf) {
  const baseTags =
    'high quality Japanese anime illustration, vibrant cel shading, clean lineart, studio anime style, detailed eyes, beautiful lighting';
  if (!ai) return baseTags;
  try {
    const resp = await generateTextWithFallback(ai, {
      contents: {
        parts: [
          { inlineData: { data: normalizedJpegBuf.toString('base64'), mimeType: 'image/jpeg' } },
          {
            text: 'Describe the main subject in this photo (gender/age appearance, hairstyle, hair color, expression, pose, clothing, accessories, and background) in concise English descriptive tags for an anime img2img prompt (max 45 words, comma-separated, no markdown).',
          },
        ],
      },
    });
    const desc = (resp?.text || '').trim().replace(/\n+/g, ', ');
    return desc ? `${baseTags}, ${desc}` : baseTags;
  } catch {
    return baseTags;
  }
}

async function generateImageWithFallback(ai, contents, fallbackOpts = null) {
  const normalizedContents =
    typeof contents === 'string'
      ? { parts: [{ text: contents }] }
      : contents;
  const modelsToTry = ['gemini-3.1-flash-lite-image', 'gemini-nano-banana-3'];
  let lastErr = null;
  let textFeedback = '';

  if (ai) {
    for (const model of modelsToTry) {
      try {
        const resp = await rejectOnTimeout(
          ai.models.generateContent({
            model,
            contents: normalizedContents,
          }),
          45000,
          'Waktu pembuatan gambar Gemini habis (timeout).'
        );
        if (!resp) continue;
        for (const part of resp.candidates?.[0]?.content?.parts ?? []) {
          if (part.thought) continue;
          if (part.inlineData?.data) {
            return Buffer.from(part.inlineData.data, 'base64');
          }
          if (part.text) {
            textFeedback = String(part.text).trim();
          }
        }
      } catch (err) {
        lastErr = err;
        console.error(`[generateImageWithFallback:${model}]`, err?.message || err);
      }
    }
  }

  if (fallbackOpts) {
    const hordePrompt = fallbackOpts.hordePrompt || (typeof contents === 'string' ? contents : 'digital illustration');
    return await generateViaHorde({
      prompt: hordePrompt,
      sourceImageBuf: fallbackOpts.sourceImageBuf || null,
      animeStyle: Boolean(fallbackOpts.animeStyle),
    });
  }

  if (lastErr) throw lastErr;
  if (textFeedback) {
    throw new Error(`Model tidak mengembalikan gambar (${textFeedback.slice(0, 140)})`);
  }
  return null;
}

function formatAiErrorMessage(prefix, err) {
  const raw = String(err?.message || 'API error');
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return `${prefix}: Kuota API gambar Gemini habis atau memerlukan GEMINI_API_KEY tier berbayar (aktifkan billing/paid key di Settings > Secrets).`;
  }
  if (/403|PERMISSION_DENIED|API_KEY_INVALID|401/i.test(raw)) {
    return `${prefix}: GEMINI_API_KEY tidak valid atau belum memiliki izin untuk model gambar. Silakan periksa di Settings > Secrets.`;
  }
  if (/503|UNAVAILABLE/i.test(raw)) {
    return `${prefix}: Server AI sedang padat sementara, silakan coba beberapa detik lagi.`;
  }
  return `${prefix}: ${raw.slice(0, 200)}`;
}

function normalizePhone(raw = '') {
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8') && digits.length >= 9 && digits.length <= 13) {
    digits = '62' + digits;
  }
  return digits;
}

function formatPairingCode(code = '') {
  const clean = String(code).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return clean || code;
}

function isOwnerSender(...jids) {
  return jids.filter(Boolean).some((j) => isOwnerNumber(j));
}

async function resolveSenderIdentity(sock, msg, chatId, isGroup) {
  const rawSender = isGroup ? msg.key.participant || chatId : chatId;
  const altJid = isGroup ? msg.key.participantAlt : msg.key.remoteJidAlt;
  let canonicalJid = jidNormalizedUser(rawSender || chatId);
  let senderLid = String(rawSender || '').endsWith('@lid')
    ? jidNormalizedUser(rawSender)
    : String(altJid || '').endsWith('@lid')
      ? jidNormalizedUser(altJid)
      : '';

  if (altJid && !String(altJid).endsWith('@lid')) {
    canonicalJid = jidNormalizedUser(altJid);
  } else if (String(canonicalJid).endsWith('@lid')) {
    try {
      const pn = await sock.signalRepository?.lidMapping?.getPNForLID(canonicalJid);
      if (pn) {
        canonicalJid = jidNormalizedUser(pn);
      }
    } catch {
      // ignore LID mapping error
    }
  }

  if (!senderLid && canonicalJid && !canonicalJid.endsWith('@lid')) {
    try {
      const mappedLid = await sock.signalRepository?.lidMapping?.getLIDForPN(canonicalJid);
      if (mappedLid) senderLid = jidNormalizedUser(mappedLid);
    } catch {
      // ignore
    }
  }

  const aliasJids = [
    ...new Set(
      [rawSender, altJid, senderLid]
        .filter(Boolean)
        .map((j) => jidNormalizedUser(String(j)))
        .filter((j) => j && j !== canonicalJid)
    ),
  ];

  const isOwner = isOwnerSender(canonicalJid, rawSender, altJid, ...aliasJids);
  return { senderId: canonicalJid, rawSenderId: rawSender, altJid, senderLid, aliasJids, isOwner };
}

function isParticipantAdmin(p) {
  return p?.admin === 'admin' || p?.admin === 'superadmin' || Boolean(p?.admin);
}

function buildJidCandidates(...jids) {
  const jidSet = new Set();
  const digitSet = new Set();
  for (const raw of jids) {
    if (!raw) continue;
    const norm = jidNormalizedUser(String(raw));
    if (norm) jidSet.add(norm);
    const digits = normalizePhone(String(raw).split('@')[0].split(':')[0]);
    if (digits.length >= 7 && !String(raw).endsWith('@lid')) {
      digitSet.add(digits);
    }
  }
  return { jidSet, digitSet };
}

function matchParticipant(p, { jidSet, digitSet }) {
  if (!p) return false;
  const fields = [p.id, p.phoneNumber, p.lid].filter(Boolean);
  for (const f of fields) {
    const norm = jidNormalizedUser(String(f));
    if (jidSet.has(norm)) return true;
    if (!norm.endsWith('@lid')) {
      const digits = normalizePhone(norm.split('@')[0]);
      if (digits && digitSet.has(digits)) return true;
    }
  }
  return false;
}

function getParticipantMentionJid(p) {
  return jidNormalizedUser(p?.phoneNumber || p?.id || '');
}

async function resolveJidAndName(sock, rawJid, groupMeta = null, cachedName = '') {
  if (!rawJid) return { jid: '', displayName: 'User' };
  const origNorm = jidNormalizedUser(String(rawJid));
  let resolvedJid = origNorm;

  if (resolvedJid.endsWith('@lid')) {
    const lidCandidates = buildJidCandidates(resolvedJid);
    const matched = (groupMeta?.participants || []).find((p) => matchParticipant(p, lidCandidates));
    if (matched?.phoneNumber) {
      resolvedJid = jidNormalizedUser(matched.phoneNumber);
    } else if (matched?.id && !String(matched.id).endsWith('@lid')) {
      resolvedJid = jidNormalizedUser(matched.id);
    } else {
      const pn = await sock.signalRepository?.lidMapping?.getPNForLID(resolvedJid).catch(() => null);
      if (pn) resolvedJid = jidNormalizedUser(pn);
    }
  }

  const digits = !resolvedJid.endsWith('@lid') ? normalizePhone(resolvedJid.split('@')[0]) : '';
  const cand = buildJidCandidates(rawJid, resolvedJid);
  const participant = (groupMeta?.participants || []).find((p) => matchParticipant(p, cand));

  let recentPushName = '';
  for (const item of recentMsgCache.values()) {
    if (!item || !isReadableContactName(item.pushName)) continue;
    if (
      item.senderId === resolvedJid ||
      item.senderId === origNorm ||
      item.rawSenderId === origNorm ||
      item.rawSenderId === rawJid
    ) {
      recentPushName = item.pushName;
      break;
    }
  }

  const dbResolved = resolvedJid ? lookupUserByJid(resolvedJid) : null;
  const dbRaw = origNorm && origNorm !== resolvedJid ? lookupUserByJid(origNorm) : null;

  let displayName = '';
  const checks = [
    cachedName,
    contactNamesCache.get(origNorm),
    contactNamesCache.get(resolvedJid),
    digits ? contactNamesCache.get(digits) : '',
    participant?.notify,
    participant?.name,
    participant?.verifiedName,
    recentPushName,
    dbResolved?.push_name,
    dbResolved?.name,
    dbRaw?.push_name,
    dbRaw?.name,
  ];

  // Cek jika ternyata itu nomor bot sendiri
  const botNorm = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
  if (botNorm && resolvedJid === botNorm) {
    checks.push(sock.user?.name, sock.authState?.creds?.me?.name);
  }

  for (const c of checks) {
    if (isReadableContactName(c)) {
      displayName = String(c).trim();
      break;
    }
  }

  if (displayName) {
    rememberContactName(origNorm, displayName);
    if (resolvedJid !== origNorm) rememberContactName(resolvedJid, displayName);
  } else {
    displayName = !resolvedJid.endsWith('@lid')
      ? formatLocalNumber(resolvedJid)
      : 'Pengguna WhatsApp';
  }

  return { jid: resolvedJid, displayName };
}

async function resolveMentionsInText(sock, text = '', mentionedJids = [], groupMeta = null) {
  let out = String(text || '');
  if (!out || !out.includes('@')) return out;

  const digitToName = new Map();
  const registerMention = async (jid) => {
    if (!jid) return;
    const norm = jidNormalizedUser(String(jid));
    const userPart = norm.split('@')[0].split(':')[0];
    const res = await resolveJidAndName(sock, norm, groupMeta);
    const chosenName = isReadableContactName(res?.displayName) ? res.displayName : '';
    if (!chosenName) return;
    if (userPart) digitToName.set(userPart, chosenName);
    if (!norm.endsWith('@lid')) {
      const pnDigits = normalizePhone(userPart);
      if (pnDigits) digitToName.set(pnDigits, chosenName);
    }
    if (res?.jid && !res.jid.endsWith('@lid')) {
      const resDigits = normalizePhone(res.jid.split('@')[0]);
      if (resDigits) digitToName.set(resDigits, chosenName);
    }
  };

  for (const mj of mentionedJids || []) {
    await registerMention(mj);
  }

  const rawTokens = [...new Set([...out.matchAll(/@(\d{6,20})/g)].map((m) => m[1]))];
  for (const tok of rawTokens) {
    if (digitToName.has(tok)) continue;
    const matchedPart = (groupMeta?.participants || []).find((p) => {
      const ids = [p.id, p.phoneNumber, p.lid].filter(Boolean);
      return ids.some((id) => {
        const u = jidNormalizedUser(String(id)).split('@')[0].split(':')[0];
        return u === tok || (!String(id).endsWith('@lid') && normalizePhone(u) === normalizePhone(tok));
      });
    });
    if (matchedPart) {
      await registerMention(matchedPart.phoneNumber || matchedPart.id || matchedPart.lid);
      continue;
    }
    const pnNorm = normalizePhone(tok);
    if (pnNorm.length >= 8 && pnNorm.length <= 15) {
      await registerMention(`${pnNorm}@s.whatsapp.net`);
    }
    if (!digitToName.has(tok)) {
      await registerMention(`${tok}@lid`);
    }
  }

  out = out.replace(/@(\d{6,20})\b/g, (full, digits) => {
    const resolved = digitToName.get(digits) || digitToName.get(normalizePhone(digits));
    return resolved ? `@${resolved}` : full;
  });

  return out;
}

function extractChannelRef(input = '') {
  const text = String(input || '').trim();
  const urlMatch = text.match(/https?:\/\/(?:www\.)?(?:whatsapp\.com|chat\.whatsapp\.com)\/channel\/([A-Za-z0-9_-]+)/i) ||
    text.match(/(?:whatsapp\.com)\/channel\/([A-Za-z0-9_-]+)/i);
  if (urlMatch) {
    return { type: 'invite', key: urlMatch[1], rawMatch: urlMatch[0] };
  }
  const jidMatch = text.match(/(\d{10,}@newsletter)/i);
  if (jidMatch) {
    return { type: 'jid', key: jidMatch[1], rawMatch: jidMatch[0] };
  }
  return null;
}

function parseChannelMetaResult(meta, fallbackKey = '') {
  if (!meta) return null;
  const jid = meta.id || (fallbackKey.endsWith('@newsletter') ? fallbackKey : '');
  const name = meta.thread_metadata?.name?.text || meta.name || jid || 'Channel WhatsApp';
  const role = String(meta.viewer_metadata?.role || 'GUEST').toUpperCase();
  const invite = meta.thread_metadata?.invite || meta.invite || '';
  return { jid, name, role, invite, raw: meta };
}

async function verifyChannelAdminRole(sock, channelJid, currentRole = 'GUEST') {
  let role = String(currentRole || 'GUEST').toUpperCase();
  let name = '';
  let jidMeta = null;

  try {
    jidMeta = await sock.newsletterMetadata('jid', channelJid);
    const parsed = parseChannelMetaResult(jidMeta, channelJid);
    if (parsed?.name) name = parsed.name;
    if (parsed?.role && parsed.role !== 'GUEST') {
      role = parsed.role;
    }
  } catch {
    // ignore jid metadata lookup failure
  }

  if (role === 'ADMIN' || role === 'OWNER') {
    return { isAdmin: true, role, name, meta: jidMeta };
  }

  // Fallback: query admin_count hanya diizinkan oleh server WhatsApp untuk ADMIN / OWNER
  try {
    const adminCount = await sock.newsletterAdminCount(channelJid);
    if (typeof adminCount === 'number' && adminCount >= 1) {
      return { isAdmin: true, role: 'ADMIN', name, meta: jidMeta };
    }
  } catch {
    // bukan admin channel
  }

  return { isAdmin: false, role, name, meta: jidMeta };
}

async function resolveChannelInfo(sock, argStr, msg) {
  const ref = extractChannelRef(argStr);
  if (ref) {
    try {
      const meta = await sock.newsletterMetadata(ref.type, ref.key);
      const parsed = parseChannelMetaResult(meta, ref.key);
      if (parsed?.jid) {
        // Query bertipe 'invite' sering mengembalikan viewer_metadata.role = GUEST walau bot sudah ADMIN,
        // jadi wajib verifikasi ulang memakai 'jid' + newsletterAdminCount.
        const verified = await verifyChannelAdminRole(sock, parsed.jid, parsed.role);
        return {
          ...parsed,
          name: verified.name || parsed.name,
          role: verified.role || parsed.role,
          rawMatch: ref.rawMatch,
        };
      }
    } catch (err) {
      if (ref.type === 'jid') {
        const verified = await verifyChannelAdminRole(sock, ref.key, 'GUEST');
        return {
          jid: ref.key,
          name: verified.name || ref.key,
          role: verified.role || 'GUEST',
          invite: '',
          rawMatch: ref.rawMatch,
          metaError: err?.message,
        };
      }
      throw err;
    }
  }

  const rawM = unwrapMessage(msg?.message);
  const ctx =
    rawM?.extendedTextMessage?.contextInfo ||
    rawM?.imageMessage?.contextInfo ||
    rawM?.videoMessage?.contextInfo ||
    rawM?.audioMessage?.contextInfo ||
    rawM?.stickerMessage?.contextInfo;
  const qRaw = ctx?.quotedMessage ? unwrapMessage(ctx.quotedMessage) : null;
  const inviteMsg = rawM?.newsletterAdminInviteMessage || qRaw?.newsletterAdminInviteMessage;
  if (inviteMsg?.newsletterJid) {
    const verified = await verifyChannelAdminRole(sock, inviteMsg.newsletterJid, 'GUEST');
    return {
      jid: inviteMsg.newsletterJid,
      name: verified.name || inviteMsg.newsletterName || inviteMsg.newsletterJid,
      role: verified.role || 'GUEST',
      invite: verified.meta?.thread_metadata?.invite || '',
      rawMatch: '',
    };
  }
  return null;
}

async function acceptChannelAdminInvite(sock, channelJid) {
  // WAWebMexAcceptNewsletterAdminInviteJobMutation (query_id: 9580828702035549)
  const result = await sock.query({
    tag: 'iq',
    attrs: {
      id: sock.generateMessageTag(),
      type: 'get',
      to: S_WHATSAPP_NET,
      xmlns: 'w:mex',
    },
    content: [
      {
        tag: 'query',
        attrs: { query_id: '9580828702035549' },
        content: Buffer.from(JSON.stringify({ variables: { newsletter_id: channelJid } }), 'utf-8'),
      },
    ],
  });

  const errNode = getBinaryNodeChild(result, 'error');
  if (errNode || result?.attrs?.type === 'error') {
    throw new Error(errNode?.attrs?.text || `Error ${errNode?.attrs?.code || 'server'} saat ACC admin channel`);
  }

  const child = getBinaryNodeChild(result, 'result');
  let parsedData = null;
  if (child?.content) {
    parsedData = JSON.parse(child.content.toString());
    if (Array.isArray(parsedData?.errors) && parsedData.errors.length > 0) {
      const firstErr = parsedData.errors[0];
      throw new Error(firstErr?.message || 'Undangan admin channel belum tersedia atau sudah kadaluarsa');
    }
  }
  await sock.newsletterFollow(channelJid).catch(() => {});
  return parsedData?.data?.xwa2_newsletter_admin_invite_accept ?? parsedData?.data ?? null;
}

function extractText(msg) {
  const raw = normalizeMessageContent(msg?.message) || msg?.message;
  if (!raw) return '';
  if (raw.conversation) return raw.conversation;
  if (raw.extendedTextMessage?.text) return raw.extendedTextMessage.text;
  if (raw.imageMessage?.caption) return raw.imageMessage.caption;
  if (raw.videoMessage?.caption) return raw.videoMessage.caption;
  if (raw.documentMessage?.caption) return raw.documentMessage.caption;
  if (raw.buttonsResponseMessage?.selectedButtonId) return raw.buttonsResponseMessage.selectedButtonId;
  if (raw.listResponseMessage?.singleSelectReply?.selectedRowId)
    return raw.listResponseMessage.singleSelectReply.selectedRowId;
  return '';
}

function unwrapMessage(m) {
  if (!m) return null;
  return normalizeMessageContent(m) || m;
}

function getTargetUsers(msg, args) {
  const targets = [];
  const rawM = unwrapMessage(msg.message) || msg.message;
  const ctx =
    rawM?.extendedTextMessage?.contextInfo ||
    rawM?.imageMessage?.contextInfo ||
    rawM?.videoMessage?.contextInfo ||
    rawM?.stickerMessage?.contextInfo ||
    msg.message?.extendedTextMessage?.contextInfo ||
    msg.message?.imageMessage?.contextInfo ||
    msg.message?.videoMessage?.contextInfo;

  const lidMentionDigits = new Set();
  if (ctx?.mentionedJid?.length) {
    for (const j of ctx.mentionedJid) {
      const norm = jidNormalizedUser(j);
      targets.push(norm);
      if (norm.endsWith('@lid')) {
        const d = String(norm).split('@')[0].replace(/\D/g, '');
        if (d) lidMentionDigits.add(d);
      }
    }
  }
  if (ctx?.participant) {
    targets.push(jidNormalizedUser(ctx.participant));
  }
  for (const a of args) {
    if (!a || a.endsWith('@g.us')) continue;
    const rawDigits = String(a).replace(/\D/g, '');
    // Hindari mengubah tag @lid (mis. @123456789012345) menjadi nomor PN palsu
    if (String(a).startsWith('@') && (lidMentionDigits.has(rawDigits) || rawDigits.length >= 14)) {
      continue;
    }
    const cleaned = normalizePhone(a);
    if (cleaned.length >= 9 && cleaned.length <= 15 && !lidMentionDigits.has(cleaned)) {
      targets.push(`${cleaned}@s.whatsapp.net`);
    }
  }
  return [...new Set(targets)];
}

async function resolveAllTargetKeys(sock, rawTarget, groupMeta = null) {
  if (!rawTarget) return { primaryKey: '', keys: [], mentionJid: '' };
  const normRaw = jidNormalizedUser(String(rawTarget));
  const keySet = new Set([normRaw]);

  const resolved = await resolveJidAndName(sock, normRaw, groupMeta).catch(() => ({ jid: normRaw }));
  const canonical = jidNormalizedUser(resolved?.jid || normRaw);
  if (canonical) keySet.add(canonical);

  const cand = buildJidCandidates(normRaw, canonical);
  const matched = (groupMeta?.participants || []).find((p) => matchParticipant(p, cand));
  if (matched) {
    if (matched.id) keySet.add(jidNormalizedUser(matched.id));
    if (matched.phoneNumber) keySet.add(jidNormalizedUser(matched.phoneNumber));
    if (matched.lid) keySet.add(jidNormalizedUser(matched.lid));
  }

  for (const k of [...keySet]) {
    if (k.endsWith('@lid')) {
      const pn = await sock.signalRepository?.lidMapping?.getPNForLID(k).catch(() => null);
      if (pn) keySet.add(jidNormalizedUser(pn));
    } else if (k.endsWith('@s.whatsapp.net')) {
      const lid = await sock.signalRepository?.lidMapping?.getLIDForPN(k).catch(() => null);
      if (lid) keySet.add(jidNormalizedUser(lid));
      const digits = k.split('@')[0];
      if (digits && sock.onWhatsApp) {
        const waInfo = await sock.onWhatsApp(digits).catch(() => null);
        const first = Array.isArray(waInfo) ? waInfo[0] : null;
        if (first?.jid) keySet.add(jidNormalizedUser(first.jid));
        if (first?.lid) keySet.add(jidNormalizedUser(first.lid));
      }
    }
  }

  const keys = [...keySet].filter(Boolean);
  const pnKey = keys.find((k) => k.endsWith('@s.whatsapp.net'));
  const primaryKey = pnKey || canonical || keys[0];
  return { primaryKey, keys, mentionJid: primaryKey };
}

function parseMuteDurationMs(token = '1j') {
  const m = String(token).toLowerCase().match(/^(\d+)([jhbmd])$/);
  if (!m) return 3600 * 1000;
  const val = parseInt(m[1], 10);
  const unit = m[2];
  if (unit === 'm') return val * 60 * 1000;
  if (unit === 'j') return val * 3600 * 1000;
  if (unit === 'h' || unit === 'd') return val * 24 * 3600 * 1000;
  if (unit === 'b') return val * 30 * 24 * 3600 * 1000;
  return 3600 * 1000;
}

function extractExpiryToken(args = [], fallback = '30d') {
  const unitRe = /^(s|dtk|detik|m|mnt|menit|j|jam|d|h|hr|hari|w|mgg|minggu|b|bln|bulan)$/i;
  for (let i = 0; i < args.length; i++) {
    const cur = String(args[i] || '').trim();
    if (
      !cur ||
      cur.endsWith('@g.us') ||
      cur.startsWith('@') ||
      /https?:\/\//i.test(cur) ||
      /chat\.whatsapp\.com/i.test(cur)
    ) {
      continue;
    }
    const next = String(args[i + 1] || '').trim();
    if (/^\d{1,5}$/.test(cur) && unitRe.test(next)) {
      return `${cur}${next}`;
    }
    if (/^\d{1,5}(?:s|dtk|detik|m|mnt|menit|j|jam|d|h|hr|hari|w|mgg|minggu|b|bln|bulan)$/i.test(cur)) {
      return cur;
    }
    if (/^\d{1,3}$/.test(cur)) {
      return cur;
    }
  }
  return fallback;
}

function parseExpiryDuration(token = '30d') {
  const clean = String(token || '').toLowerCase().replace(/\s+/g, '');
  const m = clean.match(/^(\d{1,5})(s|dtk|detik|m|mnt|menit|j|jam|d|h|hr|hari|w|mgg|minggu|b|bln|bulan)?$/);
  if (!m) return { ms: 30 * 24 * 3600 * 1000, label: '30 hari' };
  const val = Math.min(86400, Math.max(1, parseInt(m[1], 10)));
  const unit = m[2] || 'd';
  const maxMs = 3650 * 24 * 3600 * 1000;
  if (unit === 's' || unit === 'dtk' || unit === 'detik') {
    return { ms: Math.min(maxMs, val * 1000), label: `${val} detik` };
  }
  if (unit === 'm' || unit === 'mnt' || unit === 'menit') {
    return { ms: Math.min(maxMs, val * 60 * 1000), label: `${val} menit` };
  }
  if (unit === 'j' || unit === 'jam') {
    return { ms: Math.min(maxMs, val * 3600 * 1000), label: `${val} jam` };
  }
  if (unit === 'w' || unit === 'mgg' || unit === 'minggu') {
    return { ms: Math.min(maxMs, val * 7 * 24 * 3600 * 1000), label: `${val} minggu` };
  }
  if (unit === 'b' || unit === 'bln' || unit === 'bulan') {
    return { ms: Math.min(maxMs, val * 30 * 24 * 3600 * 1000), label: `${val} bulan` };
  }
  return { ms: Math.min(maxMs, val * 24 * 3600 * 1000), label: `${val} hari` };
}

function enrichMediaDirectUrl(messageObj) {
  if (!messageObj || typeof messageObj !== 'object') return messageObj;
  const mediaKeys = [
    'imageMessage',
    'videoMessage',
    'ptvMessage',
    'stickerMessage',
    'audioMessage',
    'documentMessage',
  ];
  let cloned = null;
  for (const k of mediaKeys) {
    const inner = messageObj[k];
    if (inner && inner.directPath && (!inner.url || !String(inner.url).trim())) {
      if (!cloned) cloned = { ...messageObj };
      cloned[k] = { ...inner, url: getUrlFromDirectPath(inner.directPath) };
    }
  }
  return cloned || messageObj;
}

async function safeDownloadMedia(sock, msgOrFake) {
  if (!msgOrFake?.message) return null;
  const stanzaId = msgOrFake?.key?.id;
  const cachedEntry = stanzaId ? recentMsgCache.get(stanzaId) : null;
  const candidates = [];

  if (cachedEntry?.msg?.message) {
    candidates.push(cachedEntry.msg);
  }
  const voCached = stanzaId ? viewOnceCache.get(stanzaId) : null;
  if (voCached?.message) {
    candidates.push(voCached);
  }
  candidates.push(msgOrFake);

  for (const rawTarget of candidates) {
    const enrichedMsg = enrichMediaDirectUrl(unwrapMessage(rawTarget.message) || rawTarget.message);
    const target = enrichedMsg !== rawTarget.message ? { ...rawTarget, message: enrichedMsg } : rawTarget;
    try {
      const buf = await downloadMediaMessage(
        target,
        'buffer',
        {},
        {
          logger: silentPino,
          reuploadRequest: sock?.updateMediaMessage,
        }
      );
      if (buf && buf.length > 0) return buf;
    } catch (err) {
      const m = String(err?.message || '');
      if (!/No valid media URL or directPath|empty media key|404|410/i.test(m)) {
        console.warn('[safeDownloadMedia]', m);
      }
    }
  }
  return null;
}

async function getQuotedOrSelfMedia(sock, msg, type = 'image') {
  const rawM = unwrapMessage(msg.message);
  if (type === 'image' && rawM?.imageMessage) {
    return await safeDownloadMedia(sock, msg);
  }
  if (type === 'video' && rawM?.videoMessage) {
    return await safeDownloadMedia(sock, msg);
  }
  if (type === 'sticker' && rawM?.stickerMessage) {
    return await safeDownloadMedia(sock, msg);
  }
  if (type === 'audio' && rawM?.audioMessage) {
    return await safeDownloadMedia(sock, msg);
  }

  const ctx =
    rawM?.extendedTextMessage?.contextInfo ||
    rawM?.imageMessage?.contextInfo ||
    rawM?.videoMessage?.contextInfo;
  if (ctx?.quotedMessage) {
    const qRaw = unwrapMessage(ctx.quotedMessage);
    const hasTarget =
      (type === 'image' && qRaw?.imageMessage) ||
      (type === 'video' && qRaw?.videoMessage) ||
      (type === 'sticker' && qRaw?.stickerMessage) ||
      (type === 'audio' && qRaw?.audioMessage) ||
      type === 'any';
    if (hasTarget) {
      const cached = ctx.stanzaId ? recentMsgCache.get(ctx.stanzaId)?.msg : null;
      const fakeMsg = cached || {
        key: {
          remoteJid: msg.key.remoteJid,
          id: ctx.stanzaId,
          participant: ctx.participant,
        },
        message: ctx.quotedMessage,
      };
      return await safeDownloadMedia(sock, fakeMsg);
    }
  }
  return null;
}

// ==========================================
// BAILEYS WHATSAPP BOT CONNECTION
// ==========================================
let isStarting = false;
let maintenanceRunning = false;

async function runMaintenanceSweep(sock) {
  if (!sock || global.botSock !== sock || global.botStatus !== 'online') return;
  if (maintenanceRunning) return;
  maintenanceRunning = true;
  try {
    const { expiredVipUsers, expiredSewaGroups } = await processExpiriesAndResets();

    for (const u of expiredVipUsers) {
      try {
        await withTimeout(
          sock.sendMessage(u.id, {
            text: `⏰ *MASA VIP BERAKHIR*\n\nHalo, masa aktif *VIP* kamu sudah habis sehingga akun kamu sekarang kembali ke *Member Biasa* (limit harian 30 di chat pribadi & 100 di grup).\n\nKetik *.buyvip* atau hubungi Owner jika ingin memperpanjang VIP ya!`,
          }),
          8000,
          null
        );
        await clearVipExpiryNotif(u.id);
      } catch (err) {
        console.warn('[ExpiryVIP] gagal kirim notif ke', u.id, err?.message || err);
      }
    }

    for (const g of expiredSewaGroups) {
      try {
        await withTimeout(
          sock
            .sendMessage(g.id, {
              text: `⏰ *MASA SEWA GRUP BERAKHIR*\n\nMasa sewa *SPIVER BOT* di grup ini sudah habis. Bot akan keluar otomatis dari grup.\nHubungi Owner untuk memperpanjang sewa grup. Terima kasih! 👋`,
            })
            .catch(() => null),
          8000,
          null
        );
        await new Promise((r) => setTimeout(r, 700));
        await withTimeout(sock.groupLeave(g.id), 10000, null);
        await clearGroupSewaLeave(g.id);
      } catch (err) {
        const msgErr = String(err?.message || '');
        if (/401|404|410|not-authorized|item-not-found|gone/i.test(msgErr)) {
          await clearGroupSewaLeave(g.id);
        } else {
          console.warn('[ExpirySewa] gagal keluar dari grup', g.id, msgErr);
        }
      }
    }
  } catch (err) {
    console.warn('[MaintenanceSweep] error:', err?.message || err);
  } finally {
    maintenanceRunning = false;
  }
}

export async function startBot(overridePhone = '') {
  if (isStarting) return global.botSock;
  isStarting = true;
  startingSince = Date.now();
  socketReadyForPairing = false;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  try {
    if (!fs.existsSync(SESSION_DIR)) {
      fs.mkdirSync(SESSION_DIR, { recursive: true });
    }

    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);

    // Pulihkan kode pairing terakhir agar tetap menempel walaupun server restart hingga tersambung atau minta ulang
    if (!state.creds.registered && !global.pairingCode) {
      const savedCode = await getSetting('savedPairingCode', '');
      const savedPhone = await getSetting('savedPairingPhone', '');
      const savedIssuedAt = Number(await getSetting('savedPairingIssuedAt', '0')) || 0;
      if (savedCode) {
        global.pairingCode = savedCode;
        pairingCodeIssuedAt = savedIssuedAt || Date.now();
        if (savedPhone) global.pairingPhone = savedPhone;
      }
    }

    // Jika ada sisa creds pairing yg belum selesai registrasi, bersihkan creds.me agar pairing baru tidak macet
    if (!state.creds.registered && state.creds.me) {
      state.creds.me = undefined;
      state.creds.pairingCode = undefined;
    }

    let version = cachedWaVersion;
    if (!version) {
      try {
        const fetched = await withTimeout(fetchLatestBaileysVersion(), 4000, null);
        version = fetched?.version || [2, 3000, 1058029178];
        cachedWaVersion = version;
      } catch {
        version = [2, 3000, 1058029178];
      }
    }

    const savedLastTs = Number(await getSetting('lastActiveTs', '0')) || 0;
    offlineResumeCutoffTs = savedLastTs > 0 ? savedLastTs - 300 : Math.floor(Date.now() / 1000) - 300;

    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
    if (maintenanceTimer) {
      clearInterval(maintenanceTimer);
      maintenanceTimer = null;
    }

    global.botStatus = 'connecting';
    global.pairingError = null;
    lastPresenceOkAt = Date.now();
    presenceFailures = 0;

    const sock = makeWASocket({
      version,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      auth: state,
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: true,
      connectTimeoutMs: 30000,
      keepAliveIntervalMs: 15000,
      retryRequestDelayMs: 2000,
      defaultQueryTimeoutMs: 60000,
      syncFullHistory: false,
      getMessage: async (key) => recentMsgCache.get(key?.id)?.msg?.message || undefined,
    });

    // Catat setiap ID pesan yang dikirim oleh bot agar aman jika mendeteksi fromMe
    const rawSendMessage = sock.sendMessage.bind(sock);
    sock.sendMessage = async (...sendArgs) => {
      const sent = await rawSendMessage(...sendArgs);
      if (sent?.key?.id) rememberId(botSentMsgIds, sent.key.id);
      return sent;
    };

    global.botSock = sock;

    if (!watchdogStarted) {
      watchdogStarted = true;
      setInterval(() => {
        try {
          if (isStarting && startingSince > 0 && Date.now() - startingSince > 45000) {
            console.warn('[SPIVER BOT:watchdog] Startup macet >45 detik, mereset koneksi...');
            isStarting = false;
            try { global.botSock?.end?.(undefined); } catch {}
            global.botStatus = 'offline';
          }

          if (
            global.botStatus === 'online' &&
            global.botSock &&
            lastPresenceOkAt > 0 &&
            Date.now() - lastPresenceOkAt > 75000
          ) {
            console.warn('[SPIVER BOT:watchdog] Koneksi diam/beku >75 detik, menyambung ulang...');
            global.botStatus = 'offline';
            try { global.botSock.end(undefined); } catch {}
          }

          const credsFile = path.join(SESSION_DIR, 'creds.json');
          if (
            global.botStatus === 'offline' &&
            !isStarting &&
            !reconnectTimer &&
            !pairingInFlightPromise &&
            fs.existsSync(credsFile)
          ) {
            const rawCreds = JSON.parse(fs.readFileSync(credsFile, 'utf8'));
            if (rawCreds?.registered === true) {
              console.log('[SPIVER BOT:watchdog] Mendeteksi koneksi offline, menyambung ulang...');
              startBot();
            }
          }
        } catch {
          // ignore invalid creds read
        }
      }, 25000);
    }

    // Simpan PHONE_NUMBER env sebagai default tanpa langsung spam requestPairingCode saat server restart
    const envPhone = normalizePhone(overridePhone || process.env.PHONE_NUMBER || '');
    if (!sock.authState.creds.registered && envPhone) {
      global.pairingPhone = envPhone;
    }
    const shouldAutoPair =
      Boolean(overridePhone) || process.env.AUTO_PAIR_ON_BOOT === 'true';
    if (
      !sock.authState.creds.registered &&
      envPhone &&
      shouldAutoPair &&
      (!envAutoPairAttempted || Boolean(overridePhone)) &&
      getPhoneCooldownRemainingSec(envPhone) === 0
    ) {
      envAutoPairAttempted = true;
      waitForPairingReady(15000)
        .then(async () => {
          if (
            !sock.authState.creds.registered &&
            global.botSock === sock &&
            !pairingInFlightPromise &&
            getPhoneCooldownRemainingSec(envPhone) === 0
          ) {
            const code = await sock.requestPairingCode(envPhone);
            console.log('KODE PAIRING KAMU:', formatPairingCode(code));
            global.pairingCode = code;
            pairingCodeIssuedAt = Date.now();
          }
        })
        .catch((e) => {
          if (isRateLimitError(e)) {
            pairingCooldownByPhone.set(envPhone, Date.now() + PAIRING_RATE_LIMIT_COOLDOWN_MS);
            const rem = getPhoneCooldownRemainingSec(envPhone);
            global.pairingError = formatCooldownMessage(rem);
            console.warn('[SPIVER BOT] Auto-pairing terkena rate-limit WhatsApp, jeda', rem, 'detik.');
          } else {
            console.log('Gagal minta pairing code otomatis:', e?.message || e);
            global.pairingError = e?.message || 'Gagal meminta pairing code';
          }
        });
    }

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('contacts.upsert', (contacts) => {
      for (const c of contacts || []) {
        const name = c.notify || c.name || c.verifiedName || '';
        if (c.id) rememberContactName(c.id, name);
        if (c.phoneNumber) rememberContactName(c.phoneNumber, name);
        if (c.lid) rememberContactName(c.lid, name);
      }
    });

    sock.ev.on('contacts.update', (updates) => {
      for (const c of updates || []) {
        const name = c.notify || c.name || c.verifiedName || '';
        if (c.id) rememberContactName(c.id, name);
        if (c.phoneNumber) rememberContactName(c.phoneNumber, name);
        if (c.lid) rememberContactName(c.lid, name);
      }
    });

    sock.ev.on('groups.update', (updates) => {
      for (const u of updates || []) {
        if (u?.id) groupMetaCache.delete(u.id);
      }
    });

    sock.ev.on('connection.update', (update) => {
      if (global.botSock !== sock) return;
      const { connection, lastDisconnect, qr } = update;

      // Baileys memancarkan 'qr' tepat saat Noise handshake dengan server WhatsApp selesai & siap menerima requestPairingCode atau scan QR!
      if (qr) {
        pairingSocketReadyAt = Date.now();
        global.latestQrDataUrl = qrToSvgDataUrl(qr);
        notifyPairingReady();
      }

      if (connection === 'open') {
        isStarting = false;
        startingSince = 0;
        socketReadyForPairing = false;
        pairingSocketReadyAt = 0;
        global.botStatus = 'online';
        if (sock.authState?.creds?.registered) {
          global.pairingCode = null;
          pairingCodeIssuedAt = 0;
          setSetting('savedPairingCode', '').catch(() => {});
          setSetting('savedPairingIssuedAt', '0').catch(() => {});
        }
        global.latestQrDataUrl = null;
        global.pairingError = null;
        pairingCooldownByPhone.clear();
        lastPresenceOkAt = Date.now();
        presenceFailures = 0;
        if (sock.user?.id && sock.user?.name) {
          rememberContactName(sock.user.id, sock.user.name);
        }
        console.log('[SPIVER BOT] Terhubung sebagai:', sock.user?.name || 'SPIVER BOT', sock.user?.id);

        setSetting('lastActiveTs', String(Math.floor(Date.now() / 1000))).catch(() => {});
        runMaintenanceSweep(sock).catch(() => {});

        if (keepAliveTimer) clearInterval(keepAliveTimer);
        keepAliveTimer = setInterval(async () => {
          if (global.botSock !== sock || global.botStatus !== 'online') return;
          const wsIsOpen =
            typeof sock.ws?.isOpen === 'boolean'
              ? sock.ws.isOpen
              : sock.ws?.socket?.readyState === 1;
          if (!wsIsOpen) {
            presenceFailures++;
            if (presenceFailures >= 2) {
              console.warn('[SPIVER BOT:keepAlive] WebSocket tertutup, menyambung ulang...');
              global.botStatus = 'offline';
              try { sock.end(undefined); } catch {}
              if (!reconnectTimer && !isStarting) {
                reconnectTimer = setTimeout(() => {
                  reconnectTimer = null;
                  startBot();
                }, 1000);
              }
            }
            return;
          }
          const res = await withTimeout(
            sock.sendPresenceUpdate('available').then(() => 'ok').catch(() => 'err'),
            8000,
            'timeout'
          );
          if (res === 'ok') {
            lastPresenceOkAt = Date.now();
            presenceFailures = 0;
            setSetting('lastActiveTs', String(Math.floor(Date.now() / 1000))).catch(() => {});
          } else {
            presenceFailures++;
            if (presenceFailures >= 3) {
              console.warn('[SPIVER BOT:keepAlive] Presence gagal 3x berturut-turut, menyambung ulang...');
              global.botStatus = 'offline';
              try { sock.end(undefined); } catch {}
              if (!reconnectTimer && !isStarting) {
                reconnectTimer = setTimeout(() => {
                  reconnectTimer = null;
                  startBot();
                }, 1000);
              }
            }
          }
        }, 20000);

        if (maintenanceTimer) clearInterval(maintenanceTimer);
        maintenanceTimer = setInterval(() => {
          runMaintenanceSweep(sock).catch(() => {});
        }, 5000);
      } else if (connection === 'close') {
        if (keepAliveTimer) {
          clearInterval(keepAliveTimer);
          keepAliveTimer = null;
        }
        if (maintenanceTimer) {
          clearInterval(maintenanceTimer);
          maintenanceTimer = null;
        }
        offlineResumeCutoffTs = Math.floor(Date.now() / 1000) - 300;
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const errMsg = lastDisconnect?.error?.message || 'Koneksi terputus';
        const isRegistered = Boolean(sock.authState?.creds?.registered);
        const isQrTimeout = statusCode === 408 || /QR refs attempts ended/i.test(errMsg);
        const shouldReconnect =
          statusCode !== DisconnectReason.loggedOut &&
          (isRegistered || statusCode === DisconnectReason.restartRequired || !isQrTimeout);
        global.botStatus = 'offline';
        global.latestQrDataUrl = null;
        pairingSocketReadyAt = 0;
        rejectPairingReady(`Koneksi WhatsApp terputus (${errMsg})`);
        console.log('[SPIVER BOT] Koneksi terputus. Kode:', statusCode, 'Reconnect:', shouldReconnect);

        if (shouldReconnect) {
          const delay = statusCode === DisconnectReason.restartRequired ? 500 : isRegistered ? 1500 : 8000;
          if (!reconnectTimer) {
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null;
              isStarting = false;
              startingSince = 0;
              startBot();
            }, delay);
          }
        } else {
          console.log(
            statusCode === DisconnectReason.loggedOut
              ? '[SPIVER BOT] Logged out. Silakan reset session dari Web Dashboard.'
              : '[SPIVER BOT] Menunggu input pairing dari Web Dashboard (kode pairing tetap dipertahankan).'
          );
          if (statusCode === DisconnectReason.loggedOut) {
            global.pairingCode = null;
            pairingCodeIssuedAt = 0;
            setSetting('savedPairingCode', '').catch(() => {});
            setSetting('savedPairingIssuedAt', '0').catch(() => {});
          }
          isStarting = false;
          startingSince = 0;
        }
      }
    });

    // Anti Call Bot
    sock.ev.on('call', async (calls) => {
      try {
        const antiCall = await getSetting('antiCallBot', 'true');
        if (antiCall !== 'true') return;
        for (const call of calls) {
          if (call.status === 'offer') {
            await sock.rejectCall(call.id, call.from).catch(() => {});
            await sock
              .sendMessage(call.from, {
                text: '⚠️ *ANTI CALL BOT*\nMaaf, SPIVER BOT tidak menerima panggilan telepon/video.',
              })
              .catch(() => {});
          }
        }
      } catch (err) {
        console.error('[AntiCall] error:', err?.message || err);
      }
    });

    // Group Participants Update (Welcome, Left, Auto-Kick Banned)
    sock.ev.on('group-participants.update', async (ev) => {
      try {
        const { id: groupId, participants, action } = ev;
        groupMetaCache.delete(groupId);
        const meta = await sock.groupMetadata(groupId).catch(() => null);
        const groupName = meta?.subject || 'Grup ini';
        const group = await getGroup(groupId, groupName);

        const botJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
        const botLid = sock.user?.lid ? jidNormalizedUser(sock.user.lid) : '';
        const botCand = buildJidCandidates(botJid, botLid, sock.authState?.creds?.me?.lid);
        const botAddedNow =
          action === 'add' &&
          (participants || []).some((p) => {
            const j = typeof p === 'string' ? p : p?.phoneNumber || p?.id || p?.lid || '';
            return matchParticipant(
              { id: j, phoneNumber: p?.phoneNumber, lid: p?.lid },
              botCand
            );
          });
        if (botAddedNow && group.sewa_pending_welcome && group.sewa_until) {
          const sewaEnd = new Date(group.sewa_until);
          await saveGroup(groupId, { sewa_pending_welcome: false });
          await sock
            .sendMessage(groupId, {
              text:
                `🏠 *SEWA BOT AKTIF!*\n\n` +
                `Halo semuanya! *SPIVER BOT* resmi bergabung dan aktif di grup *${groupName}*.\n` +
                `⏱️ Durasi Sewa: *${group.sewa_label || 'Aktif'}*\n` +
                `⏳ Berlaku s/d: ${sewaEnd.toLocaleString('id-ID')}\n\n` +
                `Ketik *.menu* untuk melihat semua fitur.\n` +
                `_Jika masa sewa habis, bot akan otomatis keluar dari grup._`,
            })
            .catch(() => {});
        }

        for (const participant of participants) {
          const rawP = typeof participant === 'string' ? participant : participant?.phoneNumber || participant?.id || '';
          if (!rawP) continue;
          const pJid = jidNormalizedUser(rawP);
          const tag = `@${pJid.split('@')[0]}`;

          if (action === 'add') {
            const banned = await isGroupBanned(groupId, pJid);
            if (banned) {
              await sock.groupParticipantsUpdate(groupId, [pJid], 'remove').catch(() => {});
              await sock
                .sendMessage(groupId, {
                  text: `🚫 ${tag} ada di daftar *ban* grup ini dan otomatis dikeluarkan.`,
                  mentions: [pJid],
                })
                .catch(() => {});
              continue;
            }
            if (group.welcome_on) {
              const msgText = (group.welcome_text || 'Selamat datang @user di @group!')
                .replace(/@user/gi, tag)
                .replace(/@group/gi, groupName);
              await sock.sendMessage(groupId, { text: msgText, mentions: [pJid] }).catch(() => {});
            }
          } else if (action === 'remove') {
            if (group.welcome_on) {
              const msgText = (group.left_text || 'Selamat tinggal @user!')
                .replace(/@user/gi, tag)
                .replace(/@group/gi, groupName);
              await sock.sendMessage(groupId, { text: msgText, mentions: [pJid] }).catch(() => {});
            }
          }
        }
      } catch (err) {
        console.error('[GroupParticipants] error:', err?.message || err);
      }
    });

    // Pesan Masuk (diproses non-blocking per-chat agar anti ngelag 24/7)
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify' && type !== 'append') return;

      for (const msg of messages) {
        const qChatId = msg?.key?.remoteJid || 'global';
        enqueueChatTask(qChatId, async () => {
          for (let _msgOnce = 0; _msgOnce < 1; _msgOnce++) {
            let cmdContextText = '';
            let cmdChatId = qChatId;
            try {
              if (!msg.message) continue;
              const msgId = msg.key?.id;
              if (msgId && processedIncomingIds.has(msgId)) continue;

              const chatId = msg.key.remoteJid;
              if (!chatId || chatId === 'status@broadcast') continue;
              cmdChatId = chatId;

              const text = extractText(msg).trim();
              cmdContextText = text;

              // Tangkap View Once & Stiker Audio lebih awal sebelum filter agar tidak pernah terlewat
              if (msgId && isViewOnceMessage(msg.message)) {
                rememberMapItem(viewOnceCache, msgId, msg, 1500);
                rememberMapItem(recentMsgCache, msgId, { msg, pushName: '', senderId: '', rawSenderId: '' }, 2500);
                cacheViewOnceMediaOnArrival(sock, msg).catch(() => {});
              }
              if (msgId && extractStickerMessage(msg.message)?.audioMessage) {
                rememberMapItem(recentMsgCache, msgId, { msg, pushName: '', senderId: '', rawSenderId: '' }, 2500);
                cacheIncomingAudioStickerOnArrival(sock, msg).catch(() => {});
              }

              if (msg.key.fromMe) {
                if (msgId && botSentMsgIds.has(msgId)) continue;
                if (!text.startsWith('.')) continue;
              }

              if (type === 'append') {
                const msgTs = Number(msg.messageTimestamp?.low ?? msg.messageTimestamp ?? 0);
                const nowTs = Math.floor(Date.now() / 1000);
                if (!msgTs || msgTs < offlineResumeCutoffTs || nowTs - msgTs > 24 * 3600) {
                  continue;
                }
                if (!text.startsWith('.')) {
                  continue;
                }
              }

              if (msgId) rememberId(processedIncomingIds, msgId);

              const isGroup = chatId.endsWith('@g.us');
              const {
                senderId: resolvedSenderId,
                rawSenderId,
                altJid,
                senderLid: resolvedSenderLid,
                aliasJids: resolvedAliasJids,
                isOwner: resolvedIsOwner,
              } = await resolveSenderIdentity(sock, msg, chatId, isGroup);
              let senderId = resolvedSenderId;
              const aliasJids = [...(resolvedAliasJids || [])];
              let isOwner = resolvedIsOwner;
              const rawM = unwrapMessage(msg.message);

              if (isReadableContactName(msg.pushName)) {
                rememberContactName(senderId, msg.pushName);
                if (rawSenderId) rememberContactName(rawSenderId, msg.pushName);
                if (altJid) rememberContactName(altJid, msg.pushName);
              }
              if (msgId) {
                rememberMapItem(
                  recentMsgCache,
                  msgId,
                  {
                    msg,
                    pushName: isReadableContactName(msg.pushName) ? msg.pushName.trim() : '',
                    senderId,
                    rawSenderId,
                  },
                  2500
                );
              }

              const resolvedSelf = await resolveJidAndName(sock, senderId, null, msg.pushName || '');
              const pushName = resolvedSelf.displayName || formatLocalNumber(senderId);

              if (rawM?.newsletterAdminInviteMessage?.newsletterJid) {
                const inv = rawM.newsletterAdminInviteMessage;
                pendingChannelInvites.set(inv.newsletterJid, {
                  jid: inv.newsletterJid,
                  name: inv.newsletterName || inv.newsletterJid,
                  receivedAt: Date.now(),
                });
              }

              const ephMsg = msg.message?.ephemeralMessage?.message;
              if (
                msg.message?.viewOnceMessage?.message ||
                msg.message?.viewOnceMessageV2?.message ||
                msg.message?.viewOnceMessageV2Extension?.message ||
                ephMsg?.viewOnceMessage?.message ||
                ephMsg?.viewOnceMessageV2?.message ||
                ephMsg?.viewOnceMessageV2Extension?.message ||
                rawM?.imageMessage?.viewOnce ||
                rawM?.videoMessage?.viewOnce ||
                rawM?.audioMessage?.viewOnce ||
                rawM?.extendedTextMessage?.viewOnce ||
                rawM?.documentMessage?.viewOnce
              ) {
                rememberMapItem(viewOnceCache, msg.key.id, msg, 1500);
              }

              let user = await getUser(senderId, isReadableContactName(msg.pushName) ? msg.pushName.trim() : '', {
                isOwner,
                aliasJids,
              });
              if (user.is_banned && !isOwner) continue;

              let isVipUser = isOwner || isUserVip(user, senderId);
              const isCommand = /^\.[a-z0-9]/i.test(text);

              // Blokir penuh chat pribadi (non-command & command) untuk user biasa saat mode botpribadi aktif
              if (!isGroup && !isVipUser) {
                const onlyPrem = await getSetting('botPribadiOnlyPrem', 'false');
                if (onlyPrem === 'true') {
                  const lowerCmdCheck = text.toLowerCase();
                  const isBuyVipInfo =
                    isCommand &&
                    (lowerCmdCheck === '.buyvip' ||
                      lowerCmdCheck.startsWith('.buyvip ') ||
                      lowerCmdCheck === '.buyprem' ||
                      lowerCmdCheck.startsWith('.buyprem '));

                  if (!isBuyVipInfo) {
                    if (isCommand) {
                      await sock.sendMessage(
                        chatId,
                        {
                          text: '🔒 Bot chat pribadi saat ini khusus *Owner & Member VIP*.\nGunakan bot di dalam grup, atau ketik *.buyvip* untuk info upgrade VIP.',
                        },
                        { quoted: msg }
                      );
                    } else {
                      const nowMs = Date.now();
                      const lastWarn = privateLockWarnCache.get(senderId) || 0;
                      if (nowMs - lastWarn > 10 * 60 * 1000) {
                        privateLockWarnCache.set(senderId, nowMs);
                        await sock.sendMessage(
                          chatId,
                          {
                            text: '🔒 Bot chat pribadi saat ini khusus *Owner & Member VIP*.\nGunakan bot di dalam grup, atau ketik *.buyvip* untuk info upgrade VIP.',
                          },
                          { quoted: msg }
                        );
                      }
                    }
                    continue;
                  }
                }
              }

          // Cek AFK kembali
          if (user.afk_reason) {
            await saveUser(senderId, { afk_reason: null });
            await sock.sendMessage(
              chatId,
              {
                text: `👋 @${senderId.split('@')[0]} sudah kembali dari AFK.`,
                mentions: [senderId],
              },
              { quoted: msg }
            );
          }

          // Cek tag/reply ke user AFK
          const mentioned =
            rawM?.extendedTextMessage?.contextInfo?.mentionedJid ||
            (rawM?.extendedTextMessage?.contextInfo?.participant
              ? [rawM.extendedTextMessage.contextInfo.participant]
              : []);
          for (const mj of mentioned) {
            const normMj = jidNormalizedUser(mj);
            if (normMj !== senderId) {
              const targetUser = await getUser(normMj);
              if (targetUser?.afk_reason) {
                await sock.sendMessage(
                  chatId,
                  {
                    text: `💤 @${normMj.split('@')[0]} lagi AFK: ${targetUser.afk_reason}`,
                    mentions: [normMj],
                  },
                  { quoted: msg }
                );
              }
            }
          }

          let isSenderAdmin = false;
          let isBotAdmin = false;
          let groupMeta = null;
          let groupData = null;

          if (isGroup) {
            groupMessageCounts.set(chatId, (groupMessageCounts.get(chatId) || 0) + 1);
            if (!groupLastActive.has(chatId)) groupLastActive.set(chatId, new Map());
            groupLastActive.get(chatId).set(senderId, Date.now());

            groupMeta = await getGroupMetadataCached(sock, chatId);
            groupData = await getGroup(chatId, groupMeta?.subject || '');
            const botJid = jidNormalizedUser(sock.user?.id || '');
            let botLid = sock.user?.lid ? jidNormalizedUser(sock.user.lid) : '';
            if (!botLid && botJid) {
              botLid = await sock.signalRepository?.lidMapping?.getLIDForPN(botJid).catch(() => '') || '';
            }
            let senderLid = resolvedSenderLid || (String(rawSenderId || '').endsWith('@lid') ? rawSenderId : '');
            if (!senderLid && senderId) {
              senderLid = await sock.signalRepository?.lidMapping?.getLIDForPN(senderId).catch(() => '') || '';
            }

            const botCandidates = buildJidCandidates(botJid, botLid, sock.authState?.creds?.me?.lid);
            const senderCandidates = buildJidCandidates(senderId, rawSenderId, altJid, senderLid);

            const participants = groupMeta?.participants || [];
            const matchedSelf = participants.find((p) => matchParticipant(p, senderCandidates));
            if (matchedSelf) {
              const extraAliases = [matchedSelf.id, matchedSelf.phoneNumber, matchedSelf.lid]
                .filter(Boolean)
                .map((j) => jidNormalizedUser(String(j)))
                .filter((j) => j && j !== senderId && !aliasJids.includes(j));
              if (extraAliases.length) {
                aliasJids.push(...extraAliases);
                user = await getUser(senderId, isReadableContactName(msg.pushName) ? msg.pushName.trim() : '', {
                  isOwner,
                  aliasJids,
                });
                isVipUser = isOwner || isUserVip(user, senderId);
              }
            }
            isSenderAdmin = participants.some(
              (p) => matchParticipant(p, senderCandidates) && isParticipantAdmin(p)
            );
            isBotAdmin = participants.some(
              (p) => matchParticipant(p, botCandidates) && isParticipantAdmin(p)
            );

            // Cek Mute
            const muted = await getActiveMute(chatId, senderId);
            if (muted && !isSenderAdmin && isBotAdmin) {
              await sock.sendMessage(chatId, { delete: msg.key }).catch(() => {});
              continue;
            }

            // Cek Anti Fitur
            if (!isSenderAdmin && !isOwner && isBotAdmin && groupData) {
              let violated = '';
              if (groupData.antilink && /(https?:\/\/|chat\.whatsapp\.com\/)/i.test(text)) {
                violated = 'Antilink aktif! Link tidak diperbolehkan di grup ini.';
              } else if (groupData.antifoto && rawM?.imageMessage) {
                violated = 'Antifoto aktif! Dilarang mengirim foto di grup ini.';
              } else if (groupData.antistiker && rawM?.stickerMessage) {
                violated = 'Antistiker aktif! Dilarang mengirim stiker di grup ini.';
              } else if (groupData.antivideo && rawM?.videoMessage) {
                violated = 'Antivideo aktif! Dilarang mengirim video di grup ini.';
              } else if (
                groupData.antitagsw &&
                (msg.message?.groupStatusMentionMessage ||
                  rawM?.extendedTextMessage?.contextInfo?.remoteJid === 'status@broadcast')
              ) {
                violated = 'Antitagsw aktif! Dilarang mention status WhatsApp di grup ini.';
              } else if (groupData.antibadword && text) {
                const badwords = Array.isArray(groupData.badwords) ? groupData.badwords : [];
                const lower = text.toLowerCase();
                if (badwords.some((bw) => lower.includes(String(bw).toLowerCase()))) {
                  violated = 'Antibadword aktif! Jaga ucapanmu di grup ini.';
                }
              }

              if (violated) {
                await sock.sendMessage(chatId, { delete: msg.key }).catch(() => {});
                await sock.sendMessage(chatId, {
                  text: `⚠️ @${senderId.split('@')[0]} ${violated}`,
                  mentions: [senderId],
                });
                continue;
              }
            }
          }

          // Cek jawaban game aktif
          if (text) {
            const gameRes = await handleGameAnswer({ chatId, senderId, text });
            if (gameRes?.handled) {
              await sock.sendMessage(
                chatId,
                {
                  text: gameRes.text,
                  ...(gameRes.mentions?.length ? { mentions: gameRes.mentions } : {}),
                },
                { quoted: msg }
              );
              continue;
            }
          }

          // Auto-reply jika ada yang ketik "bot" di grup
          if (isGroup && !isCommand && text) {
            const cleanTrigger = text.trim().toLowerCase().replace(/[!?.,]+$/g, '');
            if (cleanTrigger === 'bot') {
              await sock.sendMessage(
                chatId,
                { text: 'bat bot bat bot, lu yang bot' },
                { quoted: msg }
              );
              continue;
            }
          }

          // Cek Anonymous Chat di Private Chat (bener-bener antar user asli secara random, bukan robot)
          if (!isGroup && !isCommand) {
            const anonCandidates = [senderId, rawSenderId, altJid, resolvedSenderLid, ...aliasJids].filter(Boolean);
            const anon = await getAnonymousSession(anonCandidates);
            if (anon && anon.status === 'paired') {
              const isSideA = [anon.user_a, ...(anon.user_a_candidates || [])].some((j) =>
                anonCandidates.includes(j)
              );
              const partnerTargets = isSideA
                ? [anon.user_b, ...(anon.user_b_candidates || [])].filter(Boolean)
                : [anon.user_a, ...(anon.user_a_candidates || [])].filter(Boolean);
              const uniquePartners = [...new Set(partnerTargets)];

              if (uniquePartners.length > 0) {
                let forwarded = false;
                for (const partner of uniquePartners) {
                  try {
                    if (rawM?.imageMessage) {
                      const buf = await safeDownloadMedia(sock, msg);
                      if (buf) {
                        await sock.sendMessage(partner, {
                          image: buf,
                          caption: rawM.imageMessage.caption || '',
                        });
                        forwarded = true;
                        break;
                      }
                    } else if (rawM?.stickerMessage) {
                      const buf = await safeDownloadMedia(sock, msg);
                      if (buf) {
                        await sock.sendMessage(partner, { sticker: buf });
                        forwarded = true;
                        break;
                      }
                    } else if (rawM?.videoMessage) {
                      const buf = await safeDownloadMedia(sock, msg);
                      if (buf) {
                        await sock.sendMessage(partner, {
                          video: buf,
                          caption: rawM.videoMessage.caption || '',
                          gifPlayback: Boolean(rawM.videoMessage.gifPlayback),
                        });
                        forwarded = true;
                        break;
                      }
                    } else if (rawM?.audioMessage) {
                      const buf = await safeDownloadMedia(sock, msg);
                      if (buf) {
                        await sock.sendMessage(partner, {
                          audio: buf,
                          mimetype: rawM.audioMessage.mimetype || 'audio/ogg; codecs=opus',
                          ptt: Boolean(rawM.audioMessage.ptt),
                        });
                        forwarded = true;
                        break;
                      }
                    } else if (rawM?.documentMessage) {
                      const buf = await safeDownloadMedia(sock, msg);
                      if (buf) {
                        await sock.sendMessage(partner, {
                          document: buf,
                          mimetype: rawM.documentMessage.mimetype || 'application/octet-stream',
                          fileName: rawM.documentMessage.fileName || 'file',
                          caption: rawM.documentMessage.caption || '',
                        });
                        forwarded = true;
                        break;
                      }
                    } else if (text) {
                      await sock.sendMessage(partner, { text });
                      forwarded = true;
                      break;
                    }
                  } catch {
                    // coba kandidat JID partner berikutnya
                  }
                }
                if (forwarded) continue;
              }
            } else if (anon && anon.status === 'waiting' && text) {
              await sock.sendMessage(
                chatId,
                {
                  text: '⏳ Masih menunggu user lain yang ikut *.start* secara online...\nSabaran ya, begitu ada user random masuk kalian langsung terhubung! Ketik *.stop* untuk batal.',
                },
                { quoted: msg }
              );
              continue;
            }

            // Balas langsung menfess jika user swipe-reply bubble menfess di chat pribadi (chating 2 arah)
            const replyCtx =
              rawM?.extendedTextMessage?.contextInfo ||
              rawM?.imageMessage?.contextInfo ||
              rawM?.videoMessage?.contextInfo ||
              rawM?.stickerMessage?.contextInfo ||
              rawM?.audioMessage?.contextInfo;
            if (replyCtx?.stanzaId) {
              const menfessTarget = await getMenfessReplyTarget(
                [senderId, rawSenderId, altJid],
                replyCtx.stanzaId
              );
              if (menfessTarget?.primary) {
                const senderCandidates = [senderId, rawSenderId, altJid].filter(Boolean);
                let sentBack = null;
                for (const tJid of menfessTarget.candidates) {
                  try {
                    if (rawM?.imageMessage) {
                      const buf = await safeDownloadMedia(sock, msg);
                      if (buf) {
                        sentBack = await sock.sendMessage(tJid, {
                          image: buf,
                          caption: `💌 *BALASAN MENFESS ANONIM*\n${rawM.imageMessage.caption || ''}\n\n_Swipe reply pesan ini atau ketik .balas (isi pesan) untuk membalas balik._`.trim(),
                        });
                      }
                    } else if (rawM?.videoMessage) {
                      const buf = await safeDownloadMedia(sock, msg);
                      if (buf) {
                        sentBack = await sock.sendMessage(tJid, {
                          video: buf,
                          caption: `💌 *BALASAN MENFESS ANONIM*\n${rawM.videoMessage.caption || ''}\n\n_Swipe reply pesan ini atau ketik .balas (isi pesan) untuk membalas balik._`.trim(),
                        });
                      }
                    } else if (rawM?.stickerMessage) {
                      const buf = await safeDownloadMedia(sock, msg);
                      if (buf) {
                        sentBack = await sock.sendMessage(tJid, { sticker: buf });
                      }
                    } else if (rawM?.audioMessage) {
                      const buf = await safeDownloadMedia(sock, msg);
                      if (buf) {
                        sentBack = await sock.sendMessage(tJid, {
                          audio: buf,
                          mimetype: rawM.audioMessage.mimetype || 'audio/ogg; codecs=opus',
                          ptt: Boolean(rawM.audioMessage.ptt),
                        });
                      }
                    } else if (text) {
                      sentBack = await sock.sendMessage(tJid, {
                        text: `💌 *BALASAN MENFESS ANONIM*\n\nPesan masuk:\n"${text}"\n\n_Swipe reply pesan ini atau ketik *.balas (isi pesan)* untuk membalas balik._`,
                      });
                    }
                    if (sentBack) {
                      await saveMenfessSession(
                        menfessTarget.candidates,
                        senderCandidates,
                        sentBack?.key?.id || ''
                      );
                      await sock.sendMessage(
                        chatId,
                        { text: '✅ Balasan menfess anonim kamu sudah diteruskan!' },
                        { quoted: msg }
                      );
                      break;
                    }
                  } catch {
                    // try next candidate
                  }
                }
                if (sentBack) continue;
              }
            }

            if (songLyricsDrafts.has(senderId) && text) {
              const tema = songLyricsDrafts.get(senderId);
              songLyricsDrafts.delete(senderId);
              await handleAiLagu(sock, chatId, msg, tema, text);
              continue;
            }

            if (!isOwner && !user.channel_verified && !anon && rawM?.imageMessage) {
              const imgBuf = await safeDownloadMedia(sock, msg);
              if (imgBuf) {
                const verRes = await verifyChannelScreenshot(sock, imgBuf);
                if (verRes.ok) {
                  await markUserChannelVerified(true, senderId, rawSenderId, altJid, resolvedSenderLid, aliasJids);
                  await sock.sendMessage(
                    chatId,
                    {
                      text: `✅ *VERIFIKASI SALURAN BERHASIL!*\nTerima kasih sudah masuk ke saluran info SPIVER BOT.\nSekarang semua fitur bot sudah aktif! Ketik *.menu* untuk melihat semua menu.`,
                    },
                    { quoted: msg }
                  );
                } else {
                  await sock.sendMessage(
                    chatId,
                    {
                      text:
                        `❌ *VERIFIKASI SALURAN BELUM BERHASIL*\n${verRes.reason}\n\n` +
                        `Pastikan kamu sudah klik *Ikuti / Follow* pada saluran:\n${OFFICIAL_CHANNEL_URL}\n\n` +
                        `Lalu kirim screenshot halaman saluran yang sudah bertuliskan *Mengikuti / Following*.`,
                    },
                    { quoted: msg }
                  );
                }
                continue;
              }
            }

            if (!anon && text) {
              const activeGame = await getActiveGame(chatId);
              if (!activeGame) {
                await sock.sendMessage(
                  chatId,
                  { text: WELCOME_MANDATORY_TEXT },
                  { quoted: msg }
                );
                continue;
              }
            }
          }

          if (!isCommand) continue;

          const fullBody = text.slice(1).trim();
          const parts = fullBody.split(/\s+/);
          const cmd = (parts[0] || '').toLowerCase();
          const args = parts.slice(1);
          const argStr = fullBody.slice(cmd.length).trim();

          const botName = (process.env.BOT_NAME || 'SPIVER BOT').trim();
          const botNumber = formatLocalNumber(sock.user?.id || global.pairingPhone || '');
          const reply = async (txt, extra = {}) => {
            const sent = await sock.sendMessage(chatId, { text: txt, ...extra }, { quoted: msg });
            if (sent?.key?.id) {
              rememberId(botSentMsgIds, sent.key.id);
              rememberMapItem(recentMsgCache, sent.key.id, { msg: sent, pushName: botName, senderId: sock.user?.id || '' }, 2500);
            }
            return sent;
          };

          // ==========================================
          // 0. VERIFIKASI WAJIB MASUK SALURAN RESMI
          // ==========================================
          if (isOwner && (cmd === 'accuser' || cmd === 'unverif' || (cmd === 'verif' && getTargetUsers(msg, args).length > 0))) {
            const rawTarget = getTargetUsers(msg, args)[0];
            if (!rawTarget) {
              await reply(`Contoh: *.${cmd} @user*`);
              continue;
            }
            const resolvedTarget = await resolveAllTargetKeys(sock, rawTarget, groupMeta);
            const keysToSave = resolvedTarget.keys.length ? resolvedTarget.keys : [rawTarget];
            const primaryTarget = resolvedTarget.primaryKey || rawTarget;
            const setVal = cmd !== 'unverif';
            await markUserChannelVerified(setVal, ...keysToSave);
            await reply(
              setVal
                ? `✅ @${primaryTarget.split('@')[0]} berhasil diverifikasi oleh Owner dan dapat memakai bot.`
                : `🔒 Verifikasi saluran @${primaryTarget.split('@')[0]} dicabut oleh Owner.`,
              { mentions: [primaryTarget] }
            );
            continue;
          }

          if (cmd === 'verif' || cmd === 'ceksaluran' || cmd === 'verify') {
            if (isOwner || user.channel_verified) {
              await reply('✅ Akun kamu sudah terverifikasi masuk saluran resmi SPIVER BOT! Ketik *.menu* untuk menggunakan bot.');
              continue;
            }
            const imgBuf = await getQuotedOrSelfMedia(sock, msg, 'image');
            if (!imgBuf) {
              await reply(
                `📸 Kirim atau reply *screenshot halaman saluran* (yang sudah bertuliskan *Mengikuti / Following*) dengan caption *.verif*\n\nLink saluran:\n${OFFICIAL_CHANNEL_URL}`
              );
              continue;
            }
            await reply('⏳ Sedang memeriksa screenshot keanggotaan saluran...');
            const verRes = await verifyChannelScreenshot(sock, imgBuf);
            if (!verRes.ok) {
              await reply(
                `❌ *VERIFIKASI SALURAN BELUM BERHASIL*\n${verRes.reason}\n\n` +
                  `Pastikan kamu sudah klik *Ikuti / Follow* di saluran:\n${OFFICIAL_CHANNEL_URL}\n\n` +
                  `Lalu kirim screenshot yang sudah bertuliskan *Mengikuti / Following* dengan caption *.verif*.`
              );
              continue;
            }
            await markUserChannelVerified(true, senderId, rawSenderId, altJid, resolvedSenderLid, aliasJids);
            await reply(
              `✅ *VERIFIKASI SALURAN BERHASIL!*\nTerima kasih sudah masuk ke saluran info SPIVER BOT.\nSekarang semua fitur bot sudah aktif! Ketik *.menu* untuk melihat semua menu.`
            );
            continue;
          }

          if (!isOwner && !user.channel_verified) {
            await reply(
              `${WELCOME_MANDATORY_TEXT}\n\n` +
                `🔐 *Cara Verifikasi Otomatis:*\n` +
                `1. Buka link saluran di atas lalu tekan *Ikuti / Follow*\n` +
                `2. Kirim *screenshot halaman saluran* (yang sudah bertuliskan *Mengikuti / Following*) ke chat pribadi bot ini, atau reply screenshot dengan perintah *.verif*`
            );
            continue;
          }

          // ==========================================
          // 1. MENU COMMANDS (BEBAS LIMIT)
          // ==========================================
          if (cmd === 'menu') {
            const sub = (args[0] || '').toLowerCase();
            if (!sub) {
              const currentScopeLimit = isGroup ? (user.limit_count ?? 100) : (user.private_limit_count ?? 30);
              const limitDisplay = isVipUser ? 'Unlimited' : `${currentScopeLimit}`;
              const coinDisplay = isOwner ? 'Unlimited' : user.coin;
              const statusDisplay = isOwner ? 'VIP Owner' : isVipUser ? 'VIP' : 'Member Biasa';
              const userNum = formatLocalNumber(senderId);
              await reply(
                getMainMenu({
                  userName: pushName || userNum,
                  userNumber: userNum,
                  limit: limitDisplay,
                  coin: coinDisplay,
                  status: statusDisplay,
                })
              );
              continue;
            }
            if (sub === 'download') { await reply(getMenuDownload()); continue; }
            if (sub === 'game') { await reply(getMenuGame()); continue; }
            if (sub === 'grup') { await reply(getMenuGrup()); continue; }
            if (sub === 'fun') { await reply(getMenuFun()); continue; }
            if (sub === 'stiker') { await reply(getMenuStiker()); continue; }
            if (sub === 'random') { await reply(getMenuRandom()); continue; }
            if (sub === 'anonymous') { await reply(getMenuAnonymous()); continue; }
            if (sub === 'ai') { await reply(getMenuAi()); continue; }
            if (sub === 'owner') { await reply(getMenuOwner()); continue; }
            if (sub === 'buy') { await reply(getMenuBuy()); continue; }
          }

          if (cmd === 'menudownload') { await reply(getMenuDownload()); continue; }
          if (cmd === 'menugame') { await reply(getMenuGame()); continue; }
          if (cmd === 'menugrup') { await reply(getMenuGrup()); continue; }
          if (cmd === 'menufun') { await reply(getMenuFun()); continue; }
          if (cmd === 'menustiker') { await reply(getMenuStiker()); continue; }
          if (cmd === 'menurandom' || cmd === 'random') { await reply(getMenuRandom()); continue; }
          if (cmd === 'menuanonymous' || cmd === 'anonymous' || cmd === 'anon') {
            if (isGroup) {
              await reply('⚠️ Fitur *.anonymous* hanya bisa digunakan di chat pribadi bot saja, tidak bisa di grup! Silakan chat pribadi bot.');
              continue;
            }
            await reply(getMenuAnonymous());
            continue;
          }
          if (cmd === 'menuai') { await reply(getMenuAi()); continue; }
          if (cmd === 'menuowner' || cmd === 'menuownerfaiz') { await reply(getMenuOwner()); continue; }
          if (cmd === 'menubuy') { await reply(getMenuBuy()); continue; }

          // ==========================================
          // 2. ANONYMOUS CHAT (PRIVATE CHAT ONLY - HUMAN TO HUMAN)
          // ==========================================
          if (cmd === 'start' || cmd === 'leave' || cmd === 'stop' || cmd === 'next') {
            if (isGroup) {
              await reply('⚠️ Fitur anonymous chat cuma bisa dipakai di chat pribadi bot saja, tidak bisa di grup! Chat pribadi bot lalu ketik *.start*.');
              continue;
            }
            const anonCandidates = [senderId, rawSenderId, altJid, resolvedSenderLid, ...aliasJids].filter(Boolean);
            const notifyAnonPartner = async (partnerList, txt) => {
              for (const pJid of partnerList || []) {
                if (!pJid) continue;
                try {
                  await sock.sendMessage(pJid, { text: txt });
                  return true;
                } catch {
                  // coba kandidat berikutnya
                }
              }
              return false;
            };

            if (cmd === 'start') {
              const res = await startAnonymousSession(anonCandidates);
              if (res.status === 'already_in_session') {
                await reply(
                  res.session.status === 'paired'
                    ? '💬 Kamu sudah terhubung dengan pasangan chat random! Langsung ketik pesan untuk ngobrol, atau *.next* untuk cari orang lain.'
                    : '⏳ Kamu masih dalam antrean mencari pasangan chat random yang online. Ketik *.stop* untuk batal.'
                );
              } else if (res.status === 'paired') {
                const pairedMsg =
                  '✅ *PASANGAN RANDOM DITEMUKAN!*\nKamu terhubung dengan pengguna WhatsApp asli secara anonim (identitas dirahasiakan).\n\nKirim teks, foto, video, suara, atau stiker untuk mulai ngobrol!\nKetik *.next* untuk ganti orang | *.stop* / *.leave* untuk akhiri obrolan.';
                await reply(pairedMsg);
                await notifyAnonPartner(res.partnerCandidates || [res.partner], pairedMsg);
              } else {
                await reply(
                  '⏳ *MENCARI PASANGAN RANDOM...*\nKamu masuk antrean anonymous chat (real user-to-user, bukan robot).\nTunggu user lain mengetik *.start*, atau ketik *.stop* untuk membatalkan.'
                );
              }
              continue;
            }
            if (cmd === 'leave' || cmd === 'stop') {
              const left = await leaveAnonymousSession(anonCandidates);
              if (!left) {
                await reply('ℹ️ Kamu sedang tidak berada di sesi anonymous chat. Ketik *.start* untuk mulai.');
              } else {
                await reply('👋 Kamu telah keluar dari anonymous chat.\nKetik *.start* kapan saja kalau mau cari teman ngobrol random lagi.');
                if (left.partner) {
                  await notifyAnonPartner(
                    left.partnerCandidates || [left.partner],
                    '👋 Pasangan ngobrolmu telah meninggalkan obrolan.\nKetik *.start* untuk mencari pasangan random baru.'
                  );
                }
              }
              continue;
            }
            if (cmd === 'next') {
              const left = await leaveAnonymousSession(anonCandidates);
              if (left?.partner) {
                await notifyAnonPartner(
                  left.partnerCandidates || [left.partner],
                  '👋 Pasanganmu mengganti obrolan ke orang lain.\nKetik *.start* untuk mencari pasangan random baru.'
                );
              }
              const res = await startAnonymousSession(anonCandidates, {
                avoidPartners: left?.partnerCandidates || [],
              });
              if (res.status === 'paired') {
                const pairedMsg =
                  '🔄 *PASANGAN RANDOM BARU DITEMUKAN!*\nKamu terhubung dengan orang baru secara anonim.\n\nLangsung ketik pesan untuk mulai ngobrol!\nKetik *.next* untuk ganti lagi | *.stop* untuk keluar.';
                await reply(pairedMsg);
                await notifyAnonPartner(
                  res.partnerCandidates || [res.partner],
                  '✅ *PASANGAN RANDOM DITEMUKAN!*\nKamu terhubung dengan pengguna WhatsApp asli secara anonim.\n\nLangsung ketik pesan untuk mulai ngobrol!\nKetik *.next* untuk ganti orang | *.stop* untuk keluar.'
                );
              } else {
                await reply('🔄 Mengakhiri chat sebelumnya & mencari pasangan random baru...\nTunggu sebentar ya, ketik *.stop* jika ingin batal.');
              }
              continue;
            }
          }

          // ==========================================
          // 3. PROFIL .me, .daily, .vip & MENU BUY
          // ==========================================
          if (cmd === 'me') {
            const currentScopeLimit = isGroup ? (user.limit_count ?? 100) : (user.private_limit_count ?? 30);
            const limitDisplay = isVipUser ? 'Unlimited' : `${currentScopeLimit}`;
            const coinDisplay = isOwner ? 'Unlimited' : `${user.coin}`;
            const statusDisplay = isOwner
              ? 'VIP Owner'
              : isVipUser
              ? user.prem_until
                ? `VIP (s/d ${new Date(user.prem_until).toLocaleDateString('id-ID')})`
                : 'VIP'
              : 'Member Biasa';
            const userNum = formatLocalNumber(senderId);
            const caption = `🕸️ PROFIL BOT\n\n👤 ${pushName || userNum}\n📞 ${userNum}\n🔥 ${limitDisplay} limit\n🪙 ${coinDisplay} coin\n👑 ${statusDisplay}`;

            const ppUrl = await withTimeout(sock.profilePictureUrl(senderId, 'image'), 4000, null);

            if (ppUrl) {
              await sock.sendMessage(chatId, { image: { url: ppUrl }, caption }, { quoted: msg });
            } else {
              await reply(caption);
            }
            continue;
          }

          if (cmd === 'daily') {
            const res = await claimDailyBonus(senderId, { isOwner, aliasJids });
            if (res.already) {
              const remMs = Number(res.remainingMs || 0);
              const remHours = Math.floor(remMs / 3600000);
              const remMins = Math.max(1, Math.ceil((remMs % 3600000) / 60000));
              await reply(
                `⏳ Kamu sudah klaim bonus harian! Tunggu *${remHours} jam ${remMins} menit* lagi untuk reset 24 jam.\nStatus kamu: *${isOwner ? 'VIP Owner' : res.isVip ? 'VIP (+75 coin/hari)' : 'Member Biasa (+15 coin/hari)'}*.`
              );
              continue;
            }
            await reply(
              `🎁 *KLAIM DAILY BERHASIL!*\nStatus: *${isOwner ? 'VIP Owner' : res.isVip ? 'VIP 👑' : 'Member Biasa'}*\nHadiah: *+${res.bonusCoin} coin*${res.isVip ? ' (5x lipat bonus VIP!)' : ''}\nTotal Coin: *${isOwner ? 'Unlimited' : res.user.coin}* (Level ${res.user.level})`
            );
            continue;
          }

          if (cmd === 'buyprem' || cmd === 'buyvip' || cmd === 'vip' || cmd === 'benefit') {
            const statusNow = isOwner ? 'VIP Owner' : isVipUser ? 'VIP' : 'Member Biasa';
            await reply(
              `👑 *PERBEDAAN MEMBER BIASA vs VIP*\nStatus kamu saat ini: *${statusNow}*\n🪙 Coin kamu: *${isOwner ? 'Unlimited' : Number(user.coin || 0).toLocaleString('id-ID')} coin*\n\n` +
                `👤 *Member Biasa:*\n` +
                `• Limit harian: 30 / hari (Chat Pribadi) & 100 / hari (Grup) — reset tiap 24 jam\n` +
                `• Semua fitur (download, stiker, AI, game, fun, dll): 1 limit / perintah\n` +
                `• Hadiah perintah: +1 coin | Menang game: +50 coin\n` +
                `• Bonus .daily: +15 coin / hari\n` +
                `• Telestiker: maks 10 stiker per pack\n` +
                `• Chat pribadi terkunci saat mode botpribadi aktif\n\n` +
                `👑 *Member VIP / Premium:*\n` +
                `• Limit: *UNLIMITED* (bebas semua fitur AI, stiker, & downloader tanpa batas!)\n` +
                `• Hadiah Coin *2x Lipat*: +2 coin/perintah & Menang Game *+100 coin*!\n` +
                `• Bonus .daily *5x Lipat*: *+75 coin / hari*!\n` +
                `• Telestiker kapasitas penuh hingga 20 stiker\n` +
                `• Bebas akses chat pribadi bot kapan saja\n` +
                `• Lencana eksklusif *👑 VIP* di profil & leaderboard\n\n` +
                `🪙 *Tukar Coin Jadi VIP (.tukervip):*\n` +
                `• 5.000 coin = 5 hari VIP\n` +
                `• 10.000 coin = 10 hari VIP\n` +
                `• 15.000 coin = 15 hari VIP\n` +
                `• 20.000 coin = 20 hari VIP\n` +
                `• 25.000 coin = 25 hari VIP\n` +
                `• 30.000 coin = 30 hari VIP (Maksimal 30 hari)\n` +
                `Contoh: ketik *.tukervip 5000*\n\n` +
                `💎 *Harga Upgrade VIP via Owner:*\n` +
                `- 1 bulan: Rp 10.000\n` +
                `- 2 bulan: Rp 20.000\n` +
                `- 3 bulan: Rp 30.000\n` +
                `Hubungi Owner untuk aktivasi VIP.`
            );
            continue;
          }
          if (cmd === 'buylimit') {
            await reply(
              `⚡ *BELI LIMIT SPIVER BOT*\n\nDaftar Harga:\n- 1k = 100 limit\n- 2k = 200 limit\n- 3k = 300 limit\n\nAtau kumpulkan *5.000 coin* lalu ketik *.tukervip 5000* (atau *.buyvip*) untuk dapat Limit Unlimited!`
            );
            continue;
          }
          if (cmd === 'buycoin' || cmd === 'buybalance') {
            await reply(
              `🪙 *BELI COIN SPIVER BOT*\n\nDaftar Harga:\n- 1k = 100 coin\n- 2k = 200 coin\n- 3k = 300 coin\n\nCoin bisa ditransfer (*.tfcoin*) atau ditukar VIP (*.tukervip 5000*).\nHubungi Owner untuk top up coin.`
            );
            continue;
          }

          // ==========================================
          // 4. OWNER COMMANDS
          // ==========================================
          const ownerCmds = new Set([
            'addprem',
            'addvip',
            'deleteprem',
            'delvip',
            'addsewa',
            'delsewa',
            'addcoin',
            'broadcastpribadi',
            'broadcastgrup',
            'anticallbot',
            'accminch',
          ]);
          const isToggleBotPribadi =
            (cmd === 'enable' || cmd === 'disable') &&
            (args[0]?.toLowerCase() === 'botpribadi' ||
              (args[0]?.toLowerCase() === 'bot' && args[1]?.toLowerCase() === 'pribadi'));

          if (ownerCmds.has(cmd) || isToggleBotPribadi) {
            if (!isOwner) {
              await reply('⛔ Perintah ini khusus Owner SPIVER BOT.');
              continue;
            }

            if (cmd === 'addprem' || cmd === 'addvip') {
              const targets = getTargetUsers(msg, args);
              const rawTarget = targets[0];
              if (!rawTarget) {
                await reply('Contoh: *.addvip @user 30d* (bisa 30s / 30m / 1j / 30d / 1b)');
                continue;
              }
              const durToken = extractExpiryToken(args, '30d');
              const { ms, label } = parseExpiryDuration(durToken);
              const startDate = new Date();
              const endDate = new Date(startDate.getTime() + ms);
              const resolvedTarget = await resolveAllTargetKeys(sock, rawTarget, groupMeta);
              const keysToSave = resolvedTarget.keys.length ? resolvedTarget.keys : [rawTarget];
              const primaryTarget = resolvedTarget.primaryKey || rawTarget;
              for (const k of keysToSave) {
                await getUser(k, '', { aliasJids: keysToSave });
                await saveUser(k, {
                  prem: true,
                  vip: true,
                  prem_until: endDate.toISOString(),
                  linked_jid: keysToSave.find((x) => x !== k) || null,
                  vip_expired_pending_notif: false,
                });
              }
              if (ms <= 300000) {
                setTimeout(() => {
                  runMaintenanceSweep(global.botSock || sock).catch(() => {});
                }, ms + 400);
              }
              await reply(
                `👑 *VIP DIAKTIFKAN*\nUser: @${primaryTarget.split('@')[0]}\nStatus: *VIP*\nMulai: ${startDate.toLocaleString('id-ID')}\nSelesai: ${endDate.toLocaleString('id-ID')}\nDurasi: ${label}\n\nSemua benefit VIP (Limit Unlimited, Coin 2x, .daily +75, akses bot pribadi) langsung aktif!`,
                { mentions: [primaryTarget] }
              );
              continue;
            }

            if (cmd === 'deleteprem' || cmd === 'delvip') {
              const rawTarget = getTargetUsers(msg, args)[0];
              if (!rawTarget) {
                await reply('Contoh: *.delvip @user* (atau *.deleteprem @user*)');
                continue;
              }
              const resolvedTarget = await resolveAllTargetKeys(sock, rawTarget, groupMeta);
              const keysToClear = resolvedTarget.keys.length ? resolvedTarget.keys : [rawTarget];
              const primaryTarget = resolvedTarget.primaryKey || rawTarget;
              for (const k of keysToClear) {
                await getUser(k, '', { aliasJids: keysToClear });
                await saveUser(k, {
                  prem: false,
                  vip: false,
                  prem_until: null,
                  vip_expired_pending_notif: false,
                });
              }
              await reply(`✅ Status VIP @${primaryTarget.split('@')[0]} telah dihapus (kembali ke Member Biasa).`, {
                mentions: [primaryTarget],
              });
              continue;
            }

            if (cmd === 'addsewa') {
              const groupIdArg = args.find((a) => a.endsWith('@g.us'));
              const inviteMatch = argStr.match(
                /(?:https?:\/\/)?chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9_-]{8,})/i
              );
              let targetGroupId = groupIdArg || (inviteMatch ? '' : isGroup ? chatId : '');
              let groupSubject = '';
              let justJoined = false;
              let pendingApproval = false;

              if (!targetGroupId && inviteMatch) {
                const inviteCode = inviteMatch[1];
                const inviteInfo = await withTimeout(
                  sock.groupGetInviteInfo(inviteCode).catch(() => null),
                  8000,
                  null
                );
                if (inviteInfo?.id) targetGroupId = inviteInfo.id;
                if (inviteInfo?.subject) groupSubject = inviteInfo.subject;

                try {
                  const acceptedJid = await withTimeout(sock.groupAcceptInvite(inviteCode), 12000, null);
                  if (acceptedJid && String(acceptedJid).endsWith('@g.us')) {
                    targetGroupId = acceptedJid;
                    justJoined = true;
                  }
                } catch (joinErr) {
                  const errMsg = String(joinErr?.message || joinErr || '');
                  if (/409|conflict|already/i.test(errMsg)) {
                    // Bot sudah berada di grup tersebut
                    justJoined = false;
                  } else if (targetGroupId) {
                    const checkMeta = await sock.groupMetadata(targetGroupId).catch(() => null);
                    if (!checkMeta) {
                      pendingApproval = true;
                    }
                  } else {
                    await reply(
                      `❌ Gagal masuk ke grup lewat link undangan tersebut (${errMsg || 'link tidak valid / sudah di-revoke'}).`
                    );
                    continue;
                  }
                }
              }

              if (!targetGroupId || !targetGroupId.endsWith('@g.us')) {
                await reply(
                  'Contoh:\n• Di chat pribadi: *.addsewa 30 hari https://chat.whatsapp.com/XXXX*\n• Di dalam grup: *.addsewa 30 hari* (bisa 10detik / 5menit / 1jam / 30hari)'
                );
                continue;
              }

              const durToken = extractExpiryToken(args, '30d');
              const { ms, label } = parseExpiryDuration(durToken);
              const startDate = new Date();
              const endDate = new Date(startDate.getTime() + ms);

              if (!groupSubject && !pendingApproval) {
                const fetchedMeta = await sock.groupMetadata(targetGroupId).catch(() => null);
                if (fetchedMeta?.subject) groupSubject = fetchedMeta.subject;
              }

              await getGroup(targetGroupId, groupSubject || '');
              await saveGroup(targetGroupId, {
                ...(groupSubject ? { name: groupSubject } : {}),
                sewa_until: endDate.toISOString(),
                sewa_expired_pending_leave: false,
                sewa_label: label,
                sewa_pending_welcome: pendingApproval,
              });
              groupMetaCache.delete(targetGroupId);

              if (ms <= 300000) {
                setTimeout(() => {
                  runMaintenanceSweep(global.botSock || sock).catch(() => {});
                }, ms + 400);
              }

              let groupNoticeSent = false;
              if (!pendingApproval && targetGroupId !== chatId) {
                if (justJoined) {
                  await new Promise((r) => setTimeout(r, 700));
                }
                const sentGroupNotice = await withTimeout(
                  sock
                    .sendMessage(targetGroupId, {
                      text:
                        `🏠 *SEWA BOT AKTIF!*\n\n` +
                        `Halo semuanya! *SPIVER BOT* resmi aktif di grup *${groupSubject || 'ini'}*.\n` +
                        `⏱️ Durasi Sewa: *${label}*\n` +
                        `📅 Mulai: ${startDate.toLocaleString('id-ID')}\n` +
                        `⏳ Berlaku s/d: ${endDate.toLocaleString('id-ID')}\n\n` +
                        `Ketik *.menu* untuk melihat semua fitur.\n` +
                        `_Jika masa sewa habis, bot akan otomatis keluar dari grup._`,
                    })
                    .catch(() => null),
                  10000,
                  null
                );
                groupNoticeSent = Boolean(sentGroupNotice);
                if (groupNoticeSent) {
                  await saveGroup(targetGroupId, { sewa_pending_welcome: false });
                }
              }

              const statusLine = pendingApproval
                ? '⏳ Permintaan masuk grup sudah dikirim (menunggu persetujuan admin grup). Pemberitahuan sewa aktif akan dikirim otomatis begitu bot disetujui masuk!'
                : justJoined
                ? groupNoticeSent
                  ? '✅ Bot berhasil masuk ke grup dan sudah mengirim info masa sewa aktif di grup!'
                  : '✅ Bot berhasil masuk ke grup dan masa sewa sudah aktif!'
                : targetGroupId !== chatId && groupNoticeSent
                ? '✅ Masa sewa aktif dan info sudah dikirim ke grup!'
                : '✅ Masa sewa grup aktif! Jika masa sewa habis, bot akan otomatis keluar dari grup.';

              await reply(
                `🏠 *SEWA GRUP DIAKTIFKAN*\n` +
                  `${groupSubject ? `📛 Grup: *${groupSubject}*\n` : ''}` +
                  `🆔 ID Grup: \`${targetGroupId}\`\n` +
                  `⏱️ Durasi: *${label}*\n` +
                  `📅 Mulai: ${startDate.toLocaleString('id-ID')}\n` +
                  `⏳ Berlaku s/d: ${endDate.toLocaleString('id-ID')}\n\n` +
                  statusLine
              );
              continue;
            }

            if (cmd === 'delsewa') {
              const groupIdArg = args.find((a) => a.endsWith('@g.us'));
              const targetGroupId = groupIdArg || (isGroup ? chatId : '');
              if (!targetGroupId || !targetGroupId.endsWith('@g.us')) {
                await reply('Contoh: *.delsewa* di dalam grup, atau *.delsewa 120363xxxx@g.us*');
                continue;
              }
              await saveGroup(targetGroupId, {
                sewa_until: null,
                sewa_expired_pending_leave: false,
              });
              await reply(`✅ Masa sewa grup \`${targetGroupId}\` telah dihapus / direset.`);
              continue;
            }

            if (cmd === 'addcoin') {
              const targets = getTargetUsers(msg, args);
              const rawTarget = targets[0] || senderId;
              const resolvedTarget = await resolveAllTargetKeys(sock, rawTarget, groupMeta);
              const target = resolvedTarget.primaryKey || rawTarget;
              const amountToken = args.find((a) => /^\d+$/.test(a) && a.length < 8);
              const amount = parseInt(amountToken || '50', 10);
              const updated = await addCoin(target, amount);
              await reply(
                `🪙 Berhasil menambahkan *+${amount} coin* ke @${target.split('@')[0]}.\nTotal coin sekarang: *${updated.coin}* (Level ${updated.level}).`,
                { mentions: [target] }
              );
              continue;
            }

            if (cmd === 'broadcastpribadi') {
              if (!argStr) {
                await reply('Contoh: *.broadcastpribadi Halo semua pengguna SPIVER BOT!*');
                continue;
              }
              const users = await getAllUsers();
              let sent = 0;
              for (const u of users) {
                if (!u.id?.endsWith('@s.whatsapp.net')) continue;
                await sock
                  .sendMessage(u.id, { text: `📢 *BROADCAST SPIVER BOT*\n\n${argStr}` })
                  .then(() => { sent++; })
                  .catch(() => {});
              }
              await reply(`✅ Broadcast pribadi terkirim ke *${sent}* user.`);
              continue;
            }

            if (cmd === 'broadcastgrup') {
              if (!argStr) {
                await reply('Contoh: *.broadcastgrup Pengumuman penting untuk semua grup!*');
                continue;
              }
              const groups = await getAllGroups();
              let sent = 0;
              for (const g of groups) {
                if (!g.id?.endsWith('@g.us')) continue;
                await sock
                  .sendMessage(g.id, { text: `📢 *BROADCAST GRUP SPIVER BOT*\n\n${argStr}` })
                  .then(() => { sent++; })
                  .catch(() => {});
              }
              await reply(`✅ Broadcast grup terkirim ke *${sent}* grup.`);
              continue;
            }

            if (cmd === 'anticallbot') {
              const mode = (args[0] || '').toLowerCase();
              const val = mode === 'off' || mode === 'disable' ? 'false' : 'true';
              await setSetting('antiCallBot', val);
              await reply(`📞 Anti Call Bot sekarang: *${val === 'true' ? 'AKTIF' : 'NONAKTIF'}*`);
              continue;
            }

            if (cmd === 'accminch') {
              try {
                const info = await resolveChannelInfo(sock, argStr, msg);
                if (!info?.jid) {
                  await reply('Contoh: *.accminch https://whatsapp.com/channel/0029VaXXXXXX*\n(Atau reply pesan undangan admin channel dengan *.accminch*)');
                  continue;
                }
                if (info.role === 'ADMIN' || info.role === 'OWNER') {
                  await reply(`✅ Bot sudah berstatus *${info.role}* di channel *${info.name}* (${info.jid}).\nSekarang siap menerima upload lewat *.upch ${argStr || info.jid}*!`);
                  continue;
                }
                await reply(`⏳ Sedang memproses ACC admin otomatis untuk channel *${info.name}*...`);
                await acceptChannelAdminInvite(sock, info.jid);
                await new Promise((r) => setTimeout(r, 700));
                const verified = await verifyChannelAdminRole(sock, info.jid, 'GUEST');
                if (!verified.isAdmin) {
                  await reply(
                    `⚠️ Permintaan ACC sudah diproses, tapi status bot di channel *${verified.name || info.name}* masih *${verified.role}*.\n\nPastikan dari HP Pemilik Channel kamu sudah membuka *Info Saluran > Undang Admin* lalu pilih nomor bot ini (*${botNumber}*), atau teruskan pesan undangan admin channel ke chat bot ini lalu reply dengan *.accminch*.`
                  );
                  continue;
                }
                await reply(
                  `✅ Berhasil! Bot sekarang resmi menjadi *${verified.role}* di channel *${verified.name || info.name}*.\nSekarang siap menerima upload lewat *.upch ${argStr || info.jid}*!`
                );
              } catch (err) {
                console.error('[accminch] error:', err?.message || err);
                await reply(
                  `❌ Gagal ACC admin channel: ${err?.message || 'Undangan admin belum diterima oleh bot.'}\n\nPastikan pemilik channel sudah mengirim undangan admin ke nomor bot ini lewat *Info Saluran > Undang Admin*, lalu ketik lagi *.accminch ${argStr}*`
                );
              }
              continue;
            }

            if (isToggleBotPribadi) {
              const val = cmd === 'enable' ? 'true' : 'false';
              await setSetting('botPribadiOnlyPrem', val);
              privateLockWarnCache.clear();
              await reply(
                val === 'true'
                  ? '🔒 Mode *botpribadi* diaktifkan: hanya Owner & user VIP yang bisa chat pribadi bot.'
                  : '🔓 Mode *botpribadi* dinonaktifkan: semua user bisa chat pribadi bot.'
              );
              continue;
            }
          }

          // ==========================================
          // 5. CEK LIMIT (Member Biasa: 30/hari Pribadi, 100/hari Grup, 1 limit per perintah | VIP Unlimited)
          // ==========================================
          const limitCost = 1;
          const limitCheck = await useLimit(senderId, { isOwner, isGroup, cost: limitCost, aliasJids });
          if (!limitCheck.ok) {
            const scopeLabel = isGroup ? 'grup' : 'chat pribadi';
            const maxLabel = limitCheck.maxDaily || (isGroup ? 100 : 30);
            const resetAt = Number(limitCheck.user?.limit_reset_at || Date.now() + 24 * 3600000);
            const remMs = Math.max(60000, resetAt - Date.now());
            const remH = Math.floor(remMs / 3600000);
            const remM = Math.max(1, Math.ceil((remMs % 3600000) / 60000));
            await reply(
              `⚠️ Limit ${scopeLabel} kamu hari ini sudah habis (*${limitCheck.remaining ?? 0} / ${maxLabel}*)!\nReset otomatis tiap 24 jam (sisa *${remH} jam ${remM} menit* lagi).\nUpgrade ke *VIP* untuk Limit Unlimited + Bonus Coin 2x (ketik *.buyvip*).`
            );
            continue;
          }

          // ==========================================
          // 6. DOWNLOADER COMMANDS
          // ==========================================
          const dlPlatforms = new Set([
            'instagram',
            'tiktok',
            'spotify',
            'youtube',
            'facebook',
            'threads',
            'x',
            'capcut',
            'am',
            'pinterest',
          ]);

          if (dlPlatforms.has(cmd)) {
            const url = extractFirstUrl(argStr);
            if (!url) {
              await reply(`Contoh: *.${cmd} https://...*`);
              continue;
            }
            await reply('⏳ Sedang memproses download tanpa watermark...');
            const res = await downloadMedia(cmd, url);
            if (!res.ok || !res.items?.length) {
              await reply('Gagal download: link tidak ditemukan atau akun bersifat privat.');
              continue;
            }
            let sentCount = 0;
            const totalItems = res.items.length;
            for (let idx = 0; idx < totalItems; idx++) {
              const item = res.items[idx];
              try {
                const { buffer: buf, detectedType } = await fetchMediaWithMeta(item.url, item.fallbackUrl);
                const finalType = detectedType || item.type;
                const cap =
                  totalItems > 1
                    ? `${res.title || 'SPIVER BOT Downloader'} (${idx + 1}/${totalItems})`
                    : res.title || 'SPIVER BOT Downloader';
                if (finalType === 'image') {
                  await sock.sendMessage(chatId, { image: buf, caption: cap }, { quoted: msg });
                } else if (finalType === 'audio') {
                  await sock.sendMessage(
                    chatId,
                    { audio: buf, mimetype: 'audio/mpeg', ptt: false },
                    { quoted: msg }
                  );
                } else {
                  await sock.sendMessage(chatId, { video: buf, caption: cap }, { quoted: msg });
                }
                sentCount++;
                if (totalItems > 1 && idx < totalItems - 1) {
                  await new Promise((r) => setTimeout(r, 250));
                }
              } catch (dlErr) {
                console.warn(`[Downloader:${cmd}] item ${idx + 1} error:`, dlErr?.message || dlErr);
              }
            }
            if (sentCount === 0) {
              await reply('Gagal download media tersebut, coba kirim ulang link atau gunakan link lain.');
            }
            continue;
          }

          if (cmd === 'toaudio') {
            const videoBuf = await getQuotedOrSelfMedia(sock, msg, 'video');
            if (!videoBuf) {
              await reply('Reply video yang masih tersimpan/terunduh dengan perintah *.toaudio*!');
              continue;
            }
            const audioRes = await videoBufferToAudio(videoBuf);
            if (!audioRes.ok) {
              await reply(audioRes.error);
              continue;
            }
            await sock.sendMessage(
              chatId,
              { audio: audioRes.buffer, mimetype: 'audio/mpeg', ptt: false },
              { quoted: msg }
            );
            continue;
          }

          // ==========================================
          // 7. GAME COMMANDS
          // ==========================================
          if (isGameCommand(cmd)) {
            const gameStart = await startGame({
              chatId,
              senderId,
              cmd,
              args,
              onTimeoutMsg: (timeoutText) => {
                sock.sendMessage(chatId, { text: timeoutText }).catch(() => {});
              },
            });
            await reply(gameStart.text, gameStart.mentions ? { mentions: gameStart.mentions } : {});
            continue;
          }

          if (isRichGameCommand(cmd)) {
            const onPrivateMsg = (targetJid, textMsg) => {
              if (!targetJid || targetJid.startsWith('BOT_')) return;
              sock.sendMessage(targetJid, { text: textMsg }).catch(() => {});
            };
            const onBroadcastMsg = (targetChatId, textMsg, mentions = []) => {
              sock
                .sendMessage(targetChatId, {
                  text: textMsg,
                  ...(mentions?.length ? { mentions } : {}),
                })
                .catch(() => {});
            };
            const rgRes = await handleRichGameCommand({
              chatId,
              senderId,
              cmd,
              args,
              onPrivateMsg,
              onBroadcastMsg,
            });
            if (rgRes?.text) {
              await reply(rgRes.text, rgRes.mentions ? { mentions: rgRes.mentions } : {});
            }
            continue;
          }

          // ==========================================
          // 8. STIKER COMMANDS (WM: "SPIVER BOT ON WHATSAPP 085743794723")
          // ==========================================
          const { packName, publisher } = getBotStickerMeta(sock);

          if (cmd === 'stiker' || cmd === 'sticker' || cmd === 's') {
            const imgBuf = await getQuotedOrSelfMedia(sock, msg, 'image');
            if (imgBuf) {
              const webp = await imageToWebpSticker(imgBuf, packName, publisher);
              await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
              continue;
            }
            const vidBuf = await getQuotedOrSelfMedia(sock, msg, 'video');
            if (vidBuf) {
              const webp = await videoToWebpSticker(vidBuf, packName, publisher);
              await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
              continue;
            }
            await reply('Kirim atau reply foto/video pendek dengan caption *.stiker*!');
            continue;
          }

          if (cmd === 'toimage' || cmd === 'toimg') {
            const stickerBuf = await getQuotedOrSelfMedia(sock, msg, 'sticker');
            if (!stickerBuf) {
              await reply('Reply stiker dengan perintah *.toimage*!');
              continue;
            }
            const png = await webpToPng(stickerBuf);
            await sock.sendMessage(chatId, { image: png, caption: '✅ Berhasil diubah ke foto!' }, { quoted: msg });
            continue;
          }

          if (cmd === 'wm') {
            let finalPack = packName;
            let finalAuthor = '';
            if (argStr) {
              if (argStr.includes('|')) {
                const [customPack, customAuthor] = argStr.split('|').map((s) => s.trim());
                finalPack = customPack || packName;
                finalAuthor = customAuthor || '';
              } else {
                // Contoh: ".wm faiz ganteng" -> nama pack murni "faiz ganteng" tanpa SPIVER BOT lagi
                finalPack = argStr.trim();
                finalAuthor = '';
              }
            }

            const ctx =
              rawM?.extendedTextMessage?.contextInfo ||
              rawM?.imageMessage?.contextInfo ||
              rawM?.videoMessage?.contextInfo ||
              rawM?.stickerMessage?.contextInfo;
            const selfStk = extractStickerMessage(msg.message);
            const quotedStk = ctx?.quotedMessage ? extractStickerMessage(ctx.quotedMessage) : null;
            const targetStk = selfStk
              ? {
                  media: selfStk,
                  stanzaId: msg.key?.id,
                  msgObj: { key: msg.key, message: { stickerMessage: selfStk } },
                }
              : quotedStk
              ? {
                  media: quotedStk,
                  stanzaId: ctx?.stanzaId,
                  msgObj: {
                    key: { remoteJid: chatId, id: ctx.stanzaId, participant: ctx.participant },
                    message: { stickerMessage: quotedStk },
                  },
                }
              : null;

            if (targetStk) {
              const diskCached = targetStk.stanzaId ? readCachedSaudio(targetStk.stanzaId) : null;
              let stickerBuf = await safeDownloadMedia(sock, targetStk.msgObj);
              if (!stickerBuf) stickerBuf = await getQuotedOrSelfMedia(sock, msg, 'sticker');
              if (!stickerBuf && diskCached?.webpBuf) stickerBuf = diskCached.webpBuf;

              if (stickerBuf) {
                const cachedStkFull = targetStk.stanzaId
                  ? extractStickerMessage(recentMsgCache.get(targetStk.stanzaId)?.msg?.message)
                  : null;
                const embeddedAudio =
                  targetStk.media?.audioMessage || cachedStkFull?.audioMessage || null;
                const canSendSound = !chatId.endsWith('@newsletter') && chatId !== 'status@broadcast';

                if ((embeddedAudio || diskCached?.audioBuf) && canSendSound) {
                  let audioBuf = diskCached?.audioBuf || null;
                  let audioSeconds = diskCached?.seconds || 5;
                  if (!audioBuf && embeddedAudio) {
                    const rawAudioBuf = await safeDownloadMedia(sock, {
                      key: targetStk.msgObj.key,
                      message: { audioMessage: embeddedAudio },
                    });
                    if (rawAudioBuf?.length) {
                      const audioRes = await mediaBufferToOggOpus(rawAudioBuf);
                      if (audioRes?.buffer?.length) {
                        audioBuf = audioRes.buffer;
                        audioSeconds = audioRes.seconds;
                      }
                    }
                  }

                  if (audioBuf?.length && audioBuf.length <= 980000) {
                    const soundSha256 = crypto.createHash('sha256').update(audioBuf).digest('base64');
                    const updatedWebp = addExifToWebp(stickerBuf, finalPack, finalAuthor, { soundSha256 });
                    const isAnimated = Boolean(
                      updatedWebp.includes(Buffer.from('ANIM')) || targetStk.media?.isAnimated
                    );
                    const preMsgId = generateMessageIDV2(sock.user?.id);
                    rememberId(botSentMsgIds, preMsgId);
                    const sentMsg = await sock.sendMessage(
                      chatId,
                      {
                        sticker: updatedWebp,
                        sound: audioBuf,
                        isAnimated,
                        width: targetStk.media?.width || 512,
                        height: targetStk.media?.height || 512,
                        stickerSentTs: Date.now(),
                        emojis: targetStk.media?.emojis || '✨',
                      },
                      { quoted: msg, messageId: preMsgId }
                    );
                    const sentId = sentMsg?.key?.id || preMsgId;
                    rememberId(botSentMsgIds, sentId);
                    saveSaudioCache(sentId, {
                      webpBuf: updatedWebp,
                      audioBuf,
                      isAnimated,
                      seconds: audioSeconds,
                    });
                    if (sentMsg?.message) {
                      rememberMapItem(
                        recentMsgCache,
                        sentId,
                        {
                          msg: sentMsg,
                          pushName: sock.user?.name || 'SPIVER BOT',
                          senderId: sock.user?.id ? jidNormalizedUser(sock.user.id) : '',
                          rawSenderId: sock.user?.id || '',
                        },
                        2500
                      );
                    }
                    continue;
                  }
                }

                const updatedWebp = addExifToWebp(stickerBuf, finalPack, finalAuthor);
                await sock.sendMessage(chatId, { sticker: updatedWebp }, { quoted: msg });
                continue;
              }
            }

            const imgBuf = await getQuotedOrSelfMedia(sock, msg, 'image');
            if (imgBuf) {
              const webp = await imageToWebpSticker(imgBuf, finalPack, finalAuthor);
              await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
              continue;
            }
            const vidBuf = await getQuotedOrSelfMedia(sock, msg, 'video');
            if (vidBuf) {
              const webp = await videoToWebpSticker(vidBuf, finalPack, finalAuthor);
              await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
              continue;
            }
            await reply(`Reply stiker/foto/video dengan *.wm namawm* (atau *.wm pack | author*)\nDefault WM: ${packName}`);
            continue;
          }

          if (cmd === 'brat') {
            if (!argStr) {
              await reply('Contoh: *.brat halo guys*');
              continue;
            }
            const webp = await createBratSticker({ text: argStr, packName, publisher });
            await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
            continue;
          }

          if (cmd === 'bratvid') {
            if (!argStr) {
              await reply('Contoh: *.bratvid halo semua lagi apa*');
              continue;
            }
            await reply('⏳ Tunggu sedang di proses...');
            const webp = await createBratVidSticker({ text: argStr, packName, publisher });
            await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
            continue;
          }

          if (cmd === 'attp') {
            if (!argStr) {
              await reply('Contoh: *.attp spiver bot*');
              continue;
            }
            const webp = await createAttpSticker({ text: argStr, packName, publisher });
            await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
            continue;
          }

          if (cmd === 'qc') {
            const ctx =
              rawM?.extendedTextMessage?.contextInfo ||
              rawM?.imageMessage?.contextInfo ||
              rawM?.videoMessage?.contextInfo;
            const qRaw = ctx?.quotedMessage ? unwrapMessage(ctx.quotedMessage) : null;
            const quotedText = qRaw
              ? extractText({ message: ctx.quotedMessage }).trim()
              : '';
            const rawTxt = argStr || quotedText;
            if (!rawTxt) {
              await reply('Contoh: *.qc halo dunia* atau reply chat orang lalu ketik *.qc*');
              continue;
            }
            const quotedCtx = qRaw?.extendedTextMessage?.contextInfo || qRaw?.imageMessage?.contextInfo || qRaw?.videoMessage?.contextInfo;
            const allMentionedJids = [
              ...(ctx?.mentionedJid || []),
              ...(quotedCtx?.mentionedJid || []),
            ];
            const txt = await resolveMentionsInText(sock, rawTxt, allMentionedJids, groupMeta);

            const cachedQuoted = ctx?.stanzaId ? recentMsgCache.get(ctx.stanzaId) : null;
            const rawTargetJid = ctx?.participant
              ? jidNormalizedUser(ctx.participant)
              : cachedQuoted?.senderId || senderId;
            const hintName = ctx?.participant
              ? cachedQuoted?.pushName || ''
              : isReadableContactName(msg.pushName)
              ? msg.pushName.trim()
              : pushName;

            const resolvedTarget = await resolveJidAndName(sock, rawTargetJid, groupMeta, hintName);
            const targetJid = resolvedTarget.jid || senderId;
            const targetName = resolvedTarget.displayName || pushName;
            const avatarUrl = await withTimeout(sock.profilePictureUrl(targetJid, 'image'), 4000, null);

            const webp = await createQcSticker({
              text: txt,
              senderName: targetName,
              avatarUrl,
              packName,
              publisher,
            });
            await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
            continue;
          }

          if (cmd === 'stikerip') {
            if (!argStr) {
              await reply('Contoh: *.stikerip 😭* (kirim 1–4 emoji untuk dijadikan stiker iPhone)');
              continue;
            }
            const webp = await createIphoneEmojiSticker({
              emojiText: argStr,
              packName,
              publisher,
            });
            if (!webp) {
              await reply('❌ Pastikan kamu mengirim emoji ya! Contoh: *.stikerip 😭🔥*');
              continue;
            }
            await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
            continue;
          }

          if (cmd === 'ttp') {
            if (!argStr) {
              await reply('Contoh: *.ttp halo dunia*');
              continue;
            }
            const webp = await createTextSticker({
              text: argStr,
              packName,
              publisher,
            });
            await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
            continue;
          }

          if (cmd === 'emojimix') {
            const segs = argStr.split('+').map((s) => s.trim()).filter(Boolean);
            if (segs.length < 2) {
              await reply('Contoh: *.emojimix 😂+😭*');
              continue;
            }
            const pngBuf = await fetchEmojiMix(segs[0], segs[1]);
            if (!pngBuf) {
              await reply('❌ Gagal menggabungkan emoji tersebut. Coba kombinasi emoji lain!');
              continue;
            }
            const webp = await imageToWebpSticker(pngBuf, packName, publisher);
            await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
            continue;
          }

          if (cmd === 'aistiker') {
            if (!argStr) {
              await reply('Contoh: *.aistiker kucing lucu pakai kacamata hitam*');
              continue;
            }
            const ai = getGeminiClient();
            try {
              await reply('⏳ Sedang membuat AI Stiker, tunggu sebentar...');
              const hordePrompt = await enhancePromptWithGeminiText(ai, argStr, 'sticker');
              const imgData = await generateImageWithFallback(
                ai,
                {
                  parts: [
                    {
                      text: `Sticker illustration, clean white outline, isolated center subject, cute vector style: ${argStr}`,
                    },
                  ],
                },
                { hordePrompt }
              );
              if (!imgData) {
                await reply('❌ Gagal membuat AI Stiker.');
                continue;
              }
              const webp = await imageToWebpSticker(imgData, packName, publisher);
              await sock.sendMessage(chatId, { sticker: webp }, { quoted: msg });
            } catch (err) {
              console.error('[aistiker]', err?.message || err);
              await reply(formatAiErrorMessage('❌ Gagal membuat AI Stiker', err));
            }
            continue;
          }

          if (cmd === 'telestiker') {
            if (!argStr) {
              await reply('Contoh: *.telestiker https://t.me/addstickers/Animals*');
              continue;
            }
            const maxPack = isVipUser ? 20 : 10;
            await reply(
              `📦 *TELESTIKER*\nPack: ${argStr}\nWM Pack: *${packName}*\nKapasitas Akun: *${maxPack} stiker* ${isVipUser ? '👑(VIP)' : '(Member Biasa, maks 10 — upgrade VIP untuk 20)'}\n\nTips: Kirim atau reply gambar stiker Telegram lalu ketik *.stiker* untuk konversi instan.`
            );
            continue;
          }

          if (cmd === 'saudio') {
            try {
              if (chatId.endsWith('@newsletter') || chatId === 'status@broadcast') {
                await reply('⚠️ Stiker audio (stiker bersuara) hanya didukung di chat pribadi & grup WhatsApp, tidak bisa dikirim langsung ke Channel/Status.');
                continue;
              }
              const lowerArgs = args.map((a) => String(a || '').toLowerCase());
              const useM4a = lowerArgs.includes('m4a');
              const isFull = lowerArgs.includes('full');
              const isCrop = !isFull;
              const labelText = args
                .filter((a) => !['full', 'crop', 'm4a'].includes(String(a || '').toLowerCase()))
                .join(' ')
                .trim();

              const ctx =
                rawM?.extendedTextMessage?.contextInfo ||
                rawM?.imageMessage?.contextInfo ||
                rawM?.videoMessage?.contextInfo ||
                rawM?.ptvMessage?.contextInfo ||
                rawM?.audioMessage?.contextInfo ||
                rawM?.documentMessage?.contextInfo ||
                rawM?.stickerMessage?.contextInfo;
              const qRaw = ctx?.quotedMessage ? unwrapMessage(ctx.quotedMessage) : null;
              const qSticker = ctx?.quotedMessage ? extractStickerMessage(ctx.quotedMessage) : null;
              const selfSticker = extractStickerMessage(msg.message);
              const qIsMediaDoc = Boolean(
                qRaw?.documentMessage && /^(audio|video)\//i.test(qRaw.documentMessage.mimetype || '')
              );
              const selfIsMediaDoc = Boolean(
                rawM?.documentMessage && /^(audio|video)\//i.test(rawM.documentMessage.mimetype || '')
              );
              const quotedFakeMsg = ctx?.quotedMessage
                ? {
                    key: { remoteJid: chatId, id: ctx.stanzaId, participant: ctx.participant },
                    message: qRaw || ctx.quotedMessage,
                  }
                : null;

              let webpBuf = null;
              let rawAudioSource = null;

              // Kasus 1: kirim foto langsung dengan caption .saudio sambil reply audio/VN/video/ptv
              if (rawM?.imageMessage) {
                const imgBuf = await safeDownloadMedia(sock, msg);
                if (imgBuf) {
                  webpBuf = await imageToWebpSticker(imgBuf, packName, publisher, { crop: isCrop });
                }
                if (qRaw?.audioMessage || qRaw?.videoMessage || qRaw?.ptvMessage || qRaw?.documentMessage) {
                  rawAudioSource = await safeDownloadMedia(sock, quotedFakeMsg);
                }
              } else if (rawM?.videoMessage || rawM?.ptvMessage) {
                // Kasus 2: kirim video / video bulat langsung dengan caption .saudio
                const vidBuf = await safeDownloadMedia(sock, msg);
                if (vidBuf) {
                  webpBuf = await videoToWebpSticker(vidBuf, packName, publisher, { crop: isCrop });
                  rawAudioSource = vidBuf;
                }
              } else if (rawM?.audioMessage && qSticker) {
                // Kasus 3: kirim audio/VN sambil reply stiker
                const stkBuf = await safeDownloadMedia(sock, {
                  key: quotedFakeMsg?.key,
                  message: { stickerMessage: qSticker },
                });
                rawAudioSource = await safeDownloadMedia(sock, msg);
                if (stkBuf) {
                  webpBuf = stkBuf;
                }
              } else if (selfSticker && (qRaw?.audioMessage || qRaw?.videoMessage || qRaw?.ptvMessage || qIsMediaDoc)) {
                const stkBuf = await safeDownloadMedia(sock, {
                  key: msg.key,
                  message: { stickerMessage: selfSticker },
                });
                rawAudioSource = await safeDownloadMedia(sock, quotedFakeMsg);
                if (stkBuf) {
                  webpBuf = stkBuf;
                }
              } else if (qRaw?.videoMessage || qRaw?.ptvMessage) {
                // Kasus 4: reply video / video bulat dengan .saudio
                const vidBuf = await safeDownloadMedia(sock, quotedFakeMsg);
                if (vidBuf) {
                  webpBuf = await videoToWebpSticker(vidBuf, packName, publisher, { crop: isCrop });
                  rawAudioSource = vidBuf;
                }
              } else if (qRaw?.imageMessage) {
                // Kasus 5: reply foto tidak punya suara kecuali digabung audio (beri panduan jelas)
                await reply(
                  '⚠️ Foto tidak punya suara.\nUntuk menggabungkan foto + suara jadi stiker audio: *kirim foto* dengan caption *.saudio* sambil *reply audio / voice note / video*!'
                );
                continue;
              } else if (qRaw?.audioMessage || qIsMediaDoc) {
                // Kasus 6: reply audio/voice note/dokumen audio langsung dengan .saudio
                rawAudioSource = await safeDownloadMedia(sock, quotedFakeMsg);
                if (rawAudioSource) {
                  if (qIsMediaDoc && /^video\//i.test(qRaw.documentMessage.mimetype || '')) {
                    webpBuf = await videoToWebpSticker(rawAudioSource, packName, publisher, { crop: isCrop });
                  } else {
                    webpBuf = await createAudioVisualSticker({
                      label: labelText || pushName || 'SOUND STICKER',
                      packName,
                      publisher,
                    });
                  }
                }
              } else if (rawM?.audioMessage || selfIsMediaDoc) {
                rawAudioSource = await safeDownloadMedia(sock, msg);
                if (rawAudioSource) {
                  if (selfIsMediaDoc && /^video\//i.test(rawM.documentMessage.mimetype || '')) {
                    webpBuf = await videoToWebpSticker(rawAudioSource, packName, publisher, { crop: isCrop });
                  } else {
                    webpBuf = await createAudioVisualSticker({
                      label: labelText || pushName || 'SOUND STICKER',
                      packName,
                      publisher,
                    });
                  }
                }
              }

              if (!webpBuf || !rawAudioSource) {
                await reply(
                  '🔊 *STIKER AUDIO (.saudio)*\n• *.saudio crop* — potong kotak pas 1:1\n• *.saudio full* — ukuran penuh tanpa terpotong\n\nCara pakai:\n1. Kirim/reply *video bersuara* dengan *.saudio crop* atau *.saudio full*\n2. Kirim *foto* caption *.saudio* sambil *reply audio / voice note*\n3. Reply *audio / voice note* langsung dengan *.saudio*\n\n_Hasil berupa stiker bersuara asli WhatsApp — ketuk stikernya untuk memutar suara!_'
                );
                continue;
              }

              await reply('⏳ Sedang membuat stiker audio WhatsApp...');
              const audioRes = useM4a
                ? await mediaBufferToM4aAac(rawAudioSource)
                : await mediaBufferToOggOpus(rawAudioSource);
              if (!audioRes?.buffer?.length) {
                await reply('❌ Tidak ditemukan trek suara pada media tersebut. Pastikan video/audio memiliki suara!');
                continue;
              }
              if (audioRes.buffer.length > 980000) {
                await reply('❌ Ukuran audio melebihi batas 1 MB WhatsApp. Gunakan video/audio yang lebih pendek (maks 10 detik).');
                continue;
              }

              // Wajib sisipkan sound-sha256 (SHA-256 base64 audio asli) ke EXIF WebP agar WhatsApp memverifikasi & memutar audio stiker!
              const soundSha256 = crypto.createHash('sha256').update(audioRes.buffer).digest('base64');
              webpBuf = addExifToWebp(webpBuf, packName, publisher, { soundSha256 });

              const isAnimated = webpBuf.includes(Buffer.from('ANIM'));
              const preMsgId = generateMessageIDV2(sock.user?.id);
              rememberId(botSentMsgIds, preMsgId);
              // Kirim sebagai native WhatsApp Sound Sticker (audioStickerMessage Field 134 via Baileys 7.3.1)
              const sentMsg = await sock.sendMessage(
                chatId,
                {
                  sticker: webpBuf,
                  sound: audioRes.buffer,
                  isAnimated,
                  width: 512,
                  height: 512,
                  stickerSentTs: Date.now(),
                  emojis: '✨',
                },
                { quoted: msg, messageId: preMsgId }
              );
              const sentId = sentMsg?.key?.id || preMsgId;
              rememberId(botSentMsgIds, sentId);
              saveSaudioCache(sentId, {
                webpBuf,
                audioBuf: audioRes.buffer,
                isAnimated,
                seconds: audioRes.seconds,
              });
              if (sentMsg?.message) {
                rememberMapItem(
                  recentMsgCache,
                  sentId,
                  {
                    msg: sentMsg,
                    pushName: sock.user?.name || 'SPIVER BOT',
                    senderId: sock.user?.id ? jidNormalizedUser(sock.user.id) : '',
                    rawSenderId: sock.user?.id || '',
                  },
                  2500
                );
              }
            } catch (err) {
              console.error('[saudio] error:', err?.message || err);
              await reply(`❌ Gagal membuat stiker audio: ${err?.message || 'Coba gunakan video/audio pendek maksimal 10 detik.'}`);
            }
            continue;
          }

          if (cmd === 'upch') {
            try {
              const channelRef = extractChannelRef(argStr);
              if (!channelRef) {
                await reply(
                  '📢 *UPLOAD KE CHANNEL (.upch)*\nContoh:\n• *.upch https://whatsapp.com/channel/... Teks pengumuman*\n• Kirim/reply *foto, video, audio, stiker, atau stiker audio* lalu ketik *.upch https://whatsapp.com/channel/...*\n\n⚠️ Pastikan bot sudah jadi Admin di channel (ketik *.accminch <link ch>* di menu owner).'
                );
                continue;
              }

              const info = await resolveChannelInfo(sock, argStr, msg);
              if (!info?.jid) {
                await reply('❌ Channel tidak ditemukan. Pastikan link channel WhatsApp valid!');
                continue;
              }
              if (info.role !== 'ADMIN' && info.role !== 'OWNER') {
                // Coba ACC otomatis jika ada undangan admin yang masih tertunda lalu verifikasi ulang
                await acceptChannelAdminInvite(sock, info.jid).catch(() => null);
                await new Promise((r) => setTimeout(r, 500));
                const recheck = await verifyChannelAdminRole(sock, info.jid, info.role);
                if (!recheck.isAdmin) {
                  await reply(
                    `⚠️ Bot belum menjadi Admin di channel *${recheck.name || info.name}* (status saat ini: *${recheck.role}*).\nPastikan pemilik channel sudah *Undang Admin* ke nomor bot (*${botNumber}*), lalu Owner ketik *.accminch ${channelRef.rawMatch}*`
                  );
                  continue;
                }
                info.role = recheck.role;
                if (recheck.name) info.name = recheck.name;
              }

              const channelJid = info.jid;
              const postText = argStr.replace(channelRef.rawMatch, '').trim();

              const ctx =
                rawM?.extendedTextMessage?.contextInfo ||
                rawM?.imageMessage?.contextInfo ||
                rawM?.videoMessage?.contextInfo ||
                rawM?.audioMessage?.contextInfo ||
                rawM?.stickerMessage?.contextInfo;
              const qRaw = ctx?.quotedMessage ? unwrapMessage(ctx.quotedMessage) : null;
              const quotedFakeMsg = ctx?.quotedMessage
                ? {
                    key: { remoteJid: chatId, id: ctx.stanzaId, participant: ctx.participant },
                    message: qRaw || ctx.quotedMessage,
                  }
                : null;

              const selfStickerObj = extractStickerMessage(msg.message);
              const quotedStickerObj = ctx?.quotedMessage ? extractStickerMessage(ctx.quotedMessage) : null;
              const targetSticker = selfStickerObj
                ? { msgObj: msg, media: selfStickerObj, stanzaId: msg.key?.id }
                : quotedStickerObj
                ? { msgObj: quotedFakeMsg, media: quotedStickerObj, stanzaId: ctx?.stanzaId }
                : null;
              const targetImage = rawM?.imageMessage
                ? { msgObj: msg, media: rawM.imageMessage }
                : qRaw?.imageMessage
                ? { msgObj: quotedFakeMsg, media: qRaw.imageMessage }
                : null;
              const targetVideo = rawM?.videoMessage
                ? { msgObj: msg, media: rawM.videoMessage }
                : qRaw?.videoMessage
                ? { msgObj: quotedFakeMsg, media: qRaw.videoMessage }
                : null;
              const targetAudio = rawM?.audioMessage
                ? { msgObj: msg, media: rawM.audioMessage }
                : qRaw?.audioMessage
                ? { msgObj: quotedFakeMsg, media: qRaw.audioMessage }
                : null;

              if (targetSticker) {
                const diskCached = targetSticker.stanzaId ? readCachedSaudio(targetSticker.stanzaId) : null;
                let webpBuf = await safeDownloadMedia(sock, targetSticker.msgObj);
                if (!webpBuf && diskCached?.webpBuf) webpBuf = diskCached.webpBuf;
                if (!webpBuf) {
                  await reply('❌ Media stiker tidak tersedia / sudah kedaluwarsa, silakan kirim ulang stikernya.');
                  continue;
                }
                const cachedStickerFull = targetSticker.stanzaId
                  ? extractStickerMessage(recentMsgCache.get(targetSticker.stanzaId)?.msg?.message)
                  : null;
                const embeddedAudio =
                  targetSticker.media?.audioMessage || cachedStickerFull?.audioMessage || null;
                if (embeddedAudio || diskCached?.audioBuf) {
                  // WhatsApp Channel (@newsletter) secara resmi tidak mendukung audio di dalam stiker (WAWebSoundStickerUtils.canCarryStickerAudio).
                  // Upload stiker + audionya terpisah agar suara tetap bisa didengar oleh pengikut channel.
                  let oggBuf = diskCached?.audioBuf || null;
                  let oggSeconds = diskCached?.seconds || 5;
                  if (!oggBuf && embeddedAudio) {
                    const rawAudioBuf = await safeDownloadMedia(sock, {
                      key: targetSticker.msgObj?.key,
                      message: { audioMessage: embeddedAudio },
                    });
                    const audioRes = rawAudioBuf ? await mediaBufferToOggOpus(rawAudioBuf) : null;
                    if (audioRes?.buffer?.length) {
                      oggBuf = audioRes.buffer;
                      oggSeconds = audioRes.seconds;
                    }
                  }
                  await sock.sendMessage(channelJid, { sticker: webpBuf });
                  if (oggBuf) {
                    await sock.sendMessage(channelJid, {
                      audio: oggBuf,
                      mimetype: 'audio/ogg; codecs=opus',
                      ptt: false,
                      seconds: oggSeconds,
                    });
                    await reply(
                      `✅ Stiker dan audionya berhasil di-upload ke channel *${info.name}*!\n\nℹ️ Catatan: WhatsApp Channel memang belum mendukung stiker bersuara (tap untuk bunyi) secara bawaan — fitur stiker audio asli hanya aktif di chat pribadi & grup.`
                    );
                  } else {
                    await reply(
                      `✅ Stiker berhasil di-upload ke channel *${info.name}*, namun audionya sudah kedaluwarsa/tidak terbaca.\nℹ️ WhatsApp Channel sendiri memang belum mendukung stiker bersuara (tap untuk bunyi) secara bawaan.`
                    );
                  }
                  continue;
                }
                await sock.sendMessage(channelJid, { sticker: webpBuf });
                await reply(`✅ Stiker berhasil di-upload ke channel *${info.name}*!`);
                continue;
              }

              if (targetImage) {
                const imgBuf = await safeDownloadMedia(sock, targetImage.msgObj);
                if (!imgBuf) {
                  await reply('❌ Foto tidak tersedia / sudah kedaluwarsa, silakan kirim ulang fotonya.');
                  continue;
                }
                const cap = postText || targetImage.media?.caption || '';
                await sock.sendMessage(channelJid, { image: imgBuf, ...(cap ? { caption: cap } : {}) });
                await reply(`✅ Foto berhasil di-upload ke channel *${info.name}*!`);
                continue;
              }

              if (targetVideo) {
                const vidBuf = await safeDownloadMedia(sock, targetVideo.msgObj);
                if (!vidBuf) {
                  await reply('❌ Video tidak tersedia / sudah kedaluwarsa, silakan kirim ulang videonya.');
                  continue;
                }
                const cap = postText || targetVideo.media?.caption || '';
                await sock.sendMessage(channelJid, { video: vidBuf, ...(cap ? { caption: cap } : {}) });
                await reply(`✅ Video berhasil di-upload ke channel *${info.name}*!`);
                continue;
              }

              if (targetAudio) {
                const audBuf = await safeDownloadMedia(sock, targetAudio.msgObj);
                if (!audBuf) {
                  await reply('❌ Audio tidak tersedia / sudah kedaluwarsa, silakan kirim ulang audionya.');
                  continue;
                }
                const isPtt = Boolean(targetAudio.media?.ptt);
                await sock.sendMessage(channelJid, {
                  audio: audBuf,
                  mimetype: targetAudio.media?.mimetype || (isPtt ? 'audio/ogg; codecs=opus' : 'audio/mpeg'),
                  ptt: isPtt,
                });
                await reply(`✅ Audio berhasil di-upload ke channel *${info.name}*!`);
                continue;
              }

              const quotedText = qRaw ? extractText({ message: ctx.quotedMessage }).trim() : '';
              const finalText = postText || quotedText;
              if (finalText) {
                await sock.sendMessage(channelJid, { text: finalText });
                await reply(`✅ Teks berhasil di-upload ke channel *${info.name}*!`);
                continue;
              }

              await reply(
                '⚠️ Kirim atau reply *foto, video, audio, stiker, stiker audio*, atau tambahkan *teks* setelah link channel!\nContoh: *.upch https://whatsapp.com/channel/... Halo semua!*'
              );
            } catch (err) {
              console.error('[upch] error:', err?.message || err);
              await reply(`❌ Gagal upload ke channel: ${err?.message || 'Pastikan bot masih menjadi admin di channel tersebut.'}`);
            }
            continue;
          }

          // ==========================================
          // 9. AI COMMANDS
          // ==========================================
          if (cmd === 'ngobrolai') {
            if (!argStr) {
              await reply('Contoh: *.ngobrolai jelaskan kenapa langit berwarna biru*');
              continue;
            }
            const ai = getGeminiClient();
            if (!ai) {
              await reply('⚠️ GEMINI_API_KEY belum dikonfigurasi di .env');
              continue;
            }
            try {
              const resp = await generateTextWithFallback(ai, {
                contents: argStr,
                config: {
                  systemInstruction:
                    'Kamu adalah SPIVER AI, asisten WhatsApp yang santai, lucu, ramah, dan membantu dalam Bahasa Indonesia.',
                },
              });
              await reply(resp.text || 'Maaf, aku tidak mendapat jawaban.');
            } catch (err) {
              await reply(formatAiErrorMessage('❌ Error AI', err));
            }
            continue;
          }

          if (cmd === 'buatlagu') {
            if (!argStr) {
              await reply('Contoh: *.buatlagu cinta di sekolah* (atau balas pesan ini dengan lirik kamu sendiri!)');
              continue;
            }
            await handleAiLagu(sock, chatId, msg, argStr, null);
            continue;
          }

          if (cmd === 'aifoto') {
            if (!argStr) {
              await reply('Contoh: *.aifoto logo esports serigala futuristik*');
              continue;
            }
            const ai = getGeminiClient();
            try {
              await reply('⏳ Sedang membuat foto AI, tunggu sebentar (sekitar 15-45 detik)...');
              const hordePrompt = await enhancePromptWithGeminiText(ai, argStr, 'photo');
              const imgData = await generateImageWithFallback(
                ai,
                {
                  parts: [{ text: argStr }],
                },
                { hordePrompt }
              );
              if (!imgData) {
                await reply('❌ Gagal membuat gambar AI. Silakan coba prompt lain.');
                continue;
              }
              await sock.sendMessage(
                chatId,
                { image: imgData, caption: `🎨 *AI FOTO*\nPrompt: ${argStr}` },
                { quoted: msg }
              );
            } catch (err) {
              console.error('[aifoto]', err?.message || err);
              await reply(formatAiErrorMessage('❌ Gagal membuat foto AI', err));
            }
            continue;
          }

          if (cmd === 'toanime') {
            const imgBuf = await getQuotedOrSelfMedia(sock, msg, 'image');
            if (!imgBuf) {
              await reply('Kirim atau reply foto dengan perintah *.toanime*!');
              continue;
            }
            const ai = getGeminiClient();
            try {
              await reply('⏳ Sedang mengubah foto menjadi anime, tunggu sebentar (sekitar 15-45 detik)...');
              const normalizedBuf = await sharp(imgBuf)
                .rotate()
                .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
                .jpeg({ quality: 90 })
                .toBuffer();
              const animePrompt = await describePhotoForAnime(ai, normalizedBuf);
              const outBuf = await generateImageWithFallback(
                ai,
                {
                  parts: [
                    { inlineData: { data: normalizedBuf.toString('base64'), mimeType: 'image/jpeg' } },
                    {
                      text: 'Transform this photo into high-quality Japanese anime illustration style while preserving the person, facial features, pose, outfit, and background.',
                    },
                  ],
                },
                {
                  hordePrompt: animePrompt,
                  sourceImageBuf: normalizedBuf,
                  animeStyle: true,
                }
              );
              if (!outBuf) {
                await reply('❌ Gagal mengubah foto menjadi anime.');
                continue;
              }
              await sock.sendMessage(chatId, { image: outBuf, caption: '✨ *TO ANIME*' }, { quoted: msg });
            } catch (err) {
              console.error('[toanime]', err?.message || err);
              await reply(formatAiErrorMessage('❌ Error ToAnime', err));
            }
            continue;
          }

          // ==========================================
          // 10. FUN COMMANDS
          // ==========================================
          if (cmd === 'cekkhodam') {
            const target = getTargetUsers(msg, args)[0] || senderId;
            const khodams = [
              'Macan Putih Penjaga WiFi',
              'Naga Indosiar',
              'Rawa Rontek Gorengan',
              'Kucing Oren Penguasa Komplek',
              'Tuyul Finansial',
              'Jin Penunggu Charger',
              'Garuda Santuy',
              'Kodok Zuma',
              'Elang Indomaret',
              'Paus Bantal Guling',
            ];
            const pick = khodams[Math.floor(Math.random() * khodams.length)];
            await reply(`🔮 *CEK KHODAM*\nNama: @${target.split('@')[0]}\nKhodam: *${pick}*`, {
              mentions: [target],
            });
            continue;
          }

          if (cmd === 'alay') {
            const target = getTargetUsers(msg, args)[0] || senderId;
            const pct = Math.floor(Math.random() * 101);
            await reply(
              `💅 *TINGKAT KEALAYAN*\nUser: @${target.split('@')[0]}\nKealayan: *${pct}%* ${pct > 75 ? '(Waduh parah banget!)' : pct > 40 ? '(Lumayan alay)' : '(Aman, kalem)'}`,
              { mentions: [target] }
            );
            continue;
          }

          if (cmd === 'santet') {
            const target = getTargetUsers(msg, args)[0];
            if (!target) {
              await reply('Tag orang yang mau disantet: *.santet @user*');
              continue;
            }
            const efek = [
              'kuotanya langsung habis 1 detik sebelum war tiket',
              'sendal jepitnya ketuker sebelah di masjid',
              'sinyalnya jadi E pas lagi push rank',
              'mie instannya patah semua di bungkus',
            ];
            const e = efek[Math.floor(Math.random() * efek.length)];
            await reply(`🪄 *SANTET ONLINE*\nTarget: @${target.split('@')[0]}\nEfek: Semoga ${e}!`, {
              mentions: [target],
            });
            continue;
          }

          if (cmd === 'jadian' || cmd === 'coupletoday') {
            if (!isGroup || !groupMeta?.participants?.length) {
              await reply('Perintah ini hanya bisa dipakai di grup!');
              continue;
            }
            const members = groupMeta.participants.map((p) => getParticipantMentionJid(p));
            if (members.length < 2) {
              await reply('Member grup kurang dari 2.');
              continue;
            }
            const a = members[Math.floor(Math.random() * members.length)];
            let b = members[Math.floor(Math.random() * members.length)];
            if (b === a) b = members[(members.indexOf(a) + 1) % members.length];
            const pct = Math.floor(Math.random() * 51) + 50;
            await reply(
              `💘 *${cmd === 'jadian' ? 'JADIAN RANDOM' : 'COUPLE TODAY'}*\n@${a.split('@')[0]} ❤️ @${b.split('@')[0]}\nKecocokan: *${pct}%*\nCieee!`,
              { mentions: [a, b] }
            );
            continue;
          }

          if (cmd === 'couplegc') {
            if (!isGroup) {
              await reply('Perintah ini khusus di grup!');
              continue;
            }
            const target = getTargetUsers(msg, args)[0];
            if (!target || target === senderId) {
              await reply('Tag pasanganmu di grup: *.couplegc @user*');
              continue;
            }
            await setCouple(chatId, senderId, target);
            await reply(
              `💑 *COUPLE GRUP*\n@${senderId.split('@')[0]} resmi berpasangan dengan @${target.split('@')[0]}!`,
              { mentions: [senderId, target] }
            );
            continue;
          }

          if (cmd === 'listcouplegc') {
            if (!isGroup) {
              await reply('Perintah ini khusus di grup!');
              continue;
            }
            const couples = await getCouples(chatId);
            if (!couples.length) {
              await reply('Belum ada couple terdaftar di grup ini. Ketik *.couplegc @user* untuk daftar!');
              continue;
            }
            const mentions = [];
            const lines = couples.map((c, idx) => {
              mentions.push(c.user_a, c.user_b);
              return `${idx + 1}. @${c.user_a.split('@')[0]} ❤️ @${c.user_b.split('@')[0]}`;
            });
            await reply(`💑 *LIST COUPLE GRUP*\n\n${lines.join('\n')}`, { mentions });
            continue;
          }

          if (cmd === 'tfcoin' || cmd === 'tfbalance') {
            const targets = getTargetUsers(msg, args);
            const rawTarget = targets[0];
            const amtToken = args.find((a) => !a.startsWith('@') && /^\d+$/.test(a.replace(/[._]/g, '')) && a.length < 10);
            const amount = parseInt((amtToken || '0').replace(/[._]/g, ''), 10);
            if (!rawTarget || amount <= 0) {
              await reply('Contoh: *.tfcoin @user 5000* (mengirim coin kamu ke user lain)');
              continue;
            }
            const resolvedTarget = await resolveAllTargetKeys(sock, rawTarget, groupMeta);
            const targetKeys = resolvedTarget.keys.length ? resolvedTarget.keys : [rawTarget];
            const primaryTarget = resolvedTarget.primaryKey || rawTarget;
            if (targetKeys.includes(senderId) || targetKeys.some((k) => aliasJids.includes(k))) {
              await reply('⚠️ Tidak bisa transfer coin ke diri sendiri!');
              continue;
            }
            const freshSender = await getUser(senderId, '', { isOwner, aliasJids });
            if (!isOwner && freshSender.coin < amount) {
              await reply(`❌ Coin kamu tidak cukup! Coin kamu saat ini: *${Number(freshSender.coin || 0).toLocaleString('id-ID')} coin*.`);
              continue;
            }
            if (!isOwner) {
              const senderAll = [senderId, ...aliasJids];
              const nextSenderCoin = Math.max(0, freshSender.coin - amount);
              const nextSenderLevel = Math.max(1, Math.floor(nextSenderCoin / 500) + 1);
              for (const sk of senderAll) {
                await saveUser(sk, { coin: nextSenderCoin, level: nextSenderLevel });
              }
            }
            const receiver = await addCoin(primaryTarget, amount, { aliasJids: targetKeys });
            for (const tk of targetKeys) {
              if (tk !== primaryTarget) {
                await saveUser(tk, { coin: receiver.coin, level: receiver.level, linked_jid: primaryTarget });
              }
            }
            await reply(
              `✅ Berhasil mengirim *${amount.toLocaleString('id-ID')} coin* ke @${primaryTarget.split('@')[0]}!\n🪙 Coin penerima sekarang: *${Number(receiver.coin || 0).toLocaleString('id-ID')} coin*`,
              { mentions: [primaryTarget] }
            );
            continue;
          }

          if (cmd === 'tukervip' || cmd === 'tukarvip' || cmd === 'redeemvip' || cmd === 'reedemvip' || cmd === 'buyvipcoin') {
            if (isOwner) {
              await reply('👑 Kamu adalah *VIP Owner*, status VIP sudah aktif Unlimited selamanya tanpa perlu menukar coin!');
              continue;
            }
            const rawInput = (args[0] || '').toLowerCase().trim();
            if (!rawInput) {
              await reply(
                `👑 *TUKAR COIN JADI VIP*\n🪙 Coin kamu saat ini: *${Number(user.coin || 0).toLocaleString('id-ID')} coin*\n\n` +
                  `Daftar penukaran (kelipatan 5.000 coin, maks 30 hari):\n` +
                  `• 5.000 coin = 5 hari VIP\n` +
                  `• 10.000 coin = 10 hari VIP\n` +
                  `• 15.000 coin = 15 hari VIP\n` +
                  `• 20.000 coin = 20 hari VIP\n` +
                  `• 25.000 coin = 25 hari VIP\n` +
                  `• 30.000 coin = 30 hari VIP (maksimal)\n\n` +
                  `Contoh: *.tukervip 5000*`
              );
              continue;
            }

            let coinCost = 0;
            const kMatch = rawInput.match(/^(\d+)k$/);
            const dayMatch = rawInput.match(/^(\d+)(?:d|h|hari)?$/);
            const cleanedNum = Number(rawInput.replace(/[.,_]/g, ''));

            if (kMatch) {
              coinCost = parseInt(kMatch[1], 10) * 1000;
            } else if (!Number.isNaN(cleanedNum) && cleanedNum >= 100) {
              coinCost = cleanedNum;
            } else if (dayMatch) {
              const requestedDays = parseInt(dayMatch[1], 10);
              coinCost = requestedDays * 1000;
            }

            if (!coinCost || coinCost < 5000 || coinCost % 5000 !== 0) {
              await reply(
                `❌ Penukaran VIP minimal *5.000 coin (5 hari)* dan harus kelipatan *5.000 coin* (contoh: 5000, 10000, 15000, 20000, 25000, 30000).`
              );
              continue;
            }

            const days = Math.floor(coinCost / 1000);
            if (days > 30 || coinCost > 30000) {
              await reply('❌ Penukaran VIP maksimal hanya *30 hari (30.000 coin)*, tidak bisa lebih dari 30 hari!');
              continue;
            }

            const freshUser = await getUser(senderId, '', { isOwner, aliasJids });
            const currentCoin = Number(freshUser.coin || 0);
            if (currentCoin < coinCost) {
              await reply(
                `❌ Coin kamu belum cukup untuk menukar *${days} hari VIP*!\nDibutuhkan: *${coinCost.toLocaleString('id-ID')} coin*\nCoin kamu sekarang: *${currentCoin.toLocaleString('id-ID')} coin* (kurang ${(coinCost - currentCoin).toLocaleString('id-ID')} coin).`
              );
              continue;
            }

            const nowMs = Date.now();
            const curUntilMs = freshUser.prem_until ? new Date(freshUser.prem_until).getTime() : 0;
            const hasActiveTimedVip = (freshUser.prem || freshUser.vip) && curUntilMs > nowMs;
            const remDays = hasActiveTimedVip ? Math.ceil((curUntilMs - nowMs) / (24 * 3600 * 1000)) : 0;
            if ((freshUser.prem || freshUser.vip) && !freshUser.prem_until) {
              await reply('👑 Status VIP kamu saat ini sudah aktif permanen!');
              continue;
            }
            if (remDays + days > 30) {
              await reply(
                `⚠️ Masa aktif VIP hasil tukar coin maksimal hanya *30 hari*, tidak bisa lebih!\nSisa masa VIP aktif kamu saat ini: *${remDays} hari*. Pilih kelipatan 5.000 coin yang totalnya maksimal 30 hari.`
              );
              continue;
            }

            const baseStartMs = hasActiveTimedVip ? curUntilMs : nowMs;
            const newEndDate = new Date(baseStartMs + days * 24 * 3600 * 1000);
            const nextCoin = Math.max(0, currentCoin - coinCost);
            const nextLevel = Math.max(1, Math.floor(nextCoin / 500) + 1);

            const resolvedSelf = await resolveAllTargetKeys(sock, senderId, groupMeta);
            const keysToUpdate = [
              ...new Set([senderId, ...aliasJids, ...(resolvedSelf.keys || [])].filter(Boolean)),
            ];
            for (const k of keysToUpdate) {
              await getUser(k, '', { aliasJids: keysToUpdate });
              await saveUser(k, {
                coin: nextCoin,
                level: nextLevel,
                prem: true,
                vip: true,
                prem_until: newEndDate.toISOString(),
                linked_jid: keysToUpdate.find((x) => x !== k) || null,
                vip_expired_pending_notif: false,
              });
            }

            await reply(
              `👑 *TUKAR COIN KE VIP BERHASIL!*\n` +
                `➕ Tambahan VIP: *+${days} hari*\n` +
                `🪙 Coin ditukar: *-${coinCost.toLocaleString('id-ID')} coin*\n` +
                `💰 Sisa Coin: *${nextCoin.toLocaleString('id-ID')} coin*\n` +
                `⏳ Aktif s/d: ${newEndDate.toLocaleString('id-ID')}\n\n` +
                `Semua benefit VIP langsung aktif!`
            );
            continue;
          }

          if (cmd === 'menfess') {
            if (isGroup) {
              await reply('⚠️ Fitur *.menfess* khusus di chat pribadi bot saja ya! Silakan chat pribadi bot untuk kirim menfess rahasia.');
              continue;
            }
            const num = normalizePhone(args[0] || '');
            const messageText = args.slice(1).join(' ').trim();
            if (!num || num.length < 8 || num.length > 15 || !messageText) {
              await reply('Contoh: *.menfess 6281234567890 Hai aku diam-diam suka sama kamu*');
              continue;
            }
            let targetJid = `${num}@s.whatsapp.net`;
            try {
              const [waInfo] = await withTimeout(sock.onWhatsApp(num), 6000, []);
              if (waInfo && waInfo.exists === false) {
                await reply(`❌ Nomor +${num} tidak terdaftar di WhatsApp.`);
                continue;
              }
              if (waInfo?.jid) targetJid = jidNormalizedUser(waInfo.jid);
            } catch {
              // fallback ke PN jid
            }
            const targetLid = await sock.signalRepository?.lidMapping?.getLIDForPN(targetJid).catch(() => '') || '';
            const senderLid = String(rawSenderId || '').endsWith('@lid')
              ? rawSenderId
              : await sock.signalRepository?.lidMapping?.getLIDForPN(senderId).catch(() => '') || '';

            try {
              const sentMenfess = await sock.sendMessage(targetJid, {
                text: `💌 *MENFESS ANONIM*\n\nAda pesan rahasia buat kamu:\n"${messageText}"\n\nKetik *.balas (isi pesan)* atau *swipe reply* langsung pesan ini untuk membalas seperti chat biasa.\n_Dikirim melalui SPIVER BOT_`,
              });
              await saveMenfessSession(
                [targetJid, targetLid].filter(Boolean),
                [senderId, rawSenderId, altJid, senderLid].filter(Boolean),
                sentMenfess?.key?.id || ''
              );
              await reply('✅ Pesan menfess rahasia kamu sudah terkirim! Kalau dia balas lewat *.balas* atau swipe reply, balasannya langsung masuk ke sini.');
            } catch (err) {
              console.warn('[menfess] error:', err?.message || err);
              await reply('❌ Gagal mengirim menfess ke nomor tersebut. Pastikan nomor aktif di WhatsApp.');
            }
            continue;
          }

          if (cmd === 'balas') {
            if (isGroup) {
              await reply('⚠️ Balas menfess khusus di chat pribadi bot ya! Ketik *.balas <isi pesan>* atau swipe reply pesan menfess di chat pribadi.');
              continue;
            }
            if (!argStr) {
              await reply('Contoh: *.balas Makasih ya, aku juga seneng dapet pesan ini!*');
              continue;
            }
            const ctx = rawM?.extendedTextMessage?.contextInfo;
            const replyTarget = await getMenfessReplyTarget(
              [senderId, rawSenderId, altJid],
              ctx?.stanzaId || ''
            );
            if (!replyTarget?.primary) {
              await reply('⚠️ Belum ada menfess yang ditujukan ke kamu untuk dibalas.');
              continue;
            }
            const senderLid = String(rawSenderId || '').endsWith('@lid')
              ? rawSenderId
              : await sock.signalRepository?.lidMapping?.getLIDForPN(senderId).catch(() => '') || '';
            let sentReply = null;
            for (const candidateJid of replyTarget.candidates) {
              try {
                sentReply = await sock.sendMessage(candidateJid, {
                  text: `💌 *BALASAN MENFESS ANONIM*\n\nPesan masuk:\n"${argStr}"\n\nKetik *.balas (isi pesan)* atau *swipe reply* langsung pesan ini untuk membalas balik.`,
                });
                if (sentReply) break;
              } catch {
                // coba kandidat JID berikutnya
              }
            }
            if (!sentReply) {
              await reply('❌ Gagal meneruskan balasan menfess. Coba kirim ulang sebentar lagi.');
              continue;
            }
            await saveMenfessSession(
              replyTarget.candidates,
              [senderId, rawSenderId, altJid, senderLid].filter(Boolean),
              sentReply?.key?.id || ''
            );
            await reply('✅ Balasan menfess anonim kamu sudah terkirim!');
            continue;
          }

          if (cmd === 'tarot') {
            const majorArcana = [
              { name: 'The Fool', upright: 'awal langkah baru & peluang tak terduga', reversed: 'ragu mengambil risiko atau terlalu gegabah' },
              { name: 'The Magician', upright: 'semua alat dan bakat sudah siap di tanganmu', reversed: 'potensi terpendam yang butuh fokus ekstra' },
              { name: 'The High Priestess', upright: 'intuisi tajam dan jawaban dari hati nurani', reversed: 'mengabaikan firasat sendiri karena bising sekitar' },
              { name: 'The Empress', upright: 'kelimpahan, kehangatan, dan kreativitas mengalir', reversed: 'butuh jeda merawat diri sebelum memberi ke orang lain' },
              { name: 'The Emperor', upright: 'struktur, kendali penuh, dan keputusan tegas', reversed: 'terlalu kaku atau menunda tanggung jawab' },
              { name: 'The Hierophant', upright: 'bimbingan bijak, prinsip kuat, dan belajar hal bermakna', reversed: 'waktunya mendobrak aturan lama yang membatasi' },
              { name: 'The Lovers', upright: 'harmoni hati, pilihan penting, dan koneksi tulus', reversed: 'bimbang memilih dua jalan atau miskomunikasi' },
              { name: 'The Chariot', upright: 'kemenangan lewat tekad bulat dan keberanian maju', reversed: 'arah terasa terpencar, atur ulang prioritas' },
              { name: 'Strength', upright: 'kesabaran lembut yang menaklukkan tantangan besar', reversed: 'kelelahan batin yang butuh istirahat sejenak' },
              { name: 'The Hermit', upright: 'refleksi tenang menemukan pencerahan pribadi', reversed: 'terlalu menarik diri dari orang-orang terdekat' },
              { name: 'Wheel of Fortune', upright: 'perubahan nasib ke arah positif dan momen tepat', reversed: 'fase penyesuaian sementara sebelum roda berputar lagi' },
              { name: 'Justice', upright: 'keputusan adil dan hasil setimpal atas usahamu', reversed: 'mengevaluasi ulang hal yang belum seimbang' },
              { name: 'The Hanged Man', upright: 'sudut pandang baru yang membuka jalan buntu', reversed: 'menahan diri dari keputusan terburu-buru' },
              { name: 'Death', upright: 'akhir fase lama demi kelahiran babak hidup lebih segar', reversed: 'masih berat melepas kebiasaan masa lalu' },
              { name: 'Temperance', upright: 'keseimbangan emosi, sabar, dan proses yang matang', reversed: 'ritme hidup agak terburu-buru, perlambat langkah' },
              { name: 'The Devil', upright: 'ambisi membara sekaligus pengingat agar tidak terjebak obsesi', reversed: 'pelepasan dari beban atau kebiasaan yang mengikat' },
              { name: 'The Tower', upright: 'kejujuran tiba-tiba yang meruntuhkan ilusi demi fondasi kuat', reversed: 'menghindari perubahan besar yang sebenarnya dibutuhkan' },
              { name: 'The Star', upright: 'harapan baru, ketenangan jiwa, dan masa depan cerah', reversed: 'percaya diri sempat meredup padahal jalan sudah dekat' },
              { name: 'The Moon', upright: 'misteri malam yang melatih kepekaan rasa', reversed: 'kabut keraguan perlahan mulai terungkap' },
              { name: 'The Sun', upright: 'kebahagiaan murni, kejelasan, dan semangat penuh', reversed: 'kesuksesan kecil yang patut lebih disyukuri' },
              { name: 'Judgement', upright: 'panggilan baru dan kebangkitan dari pengalaman lama', reversed: 'terlalu keras menilai kesalahan diri sendiri' },
              { name: 'The World', upright: 'pencapaian tuntas, keutuhan, dan siap naik level', reversed: 'tinggal satu langkah penutup sebelum target selesai' },
            ];
            const card = majorArcana[Math.floor(Math.random() * majorArcana.length)];
            const isUpright = Math.random() >= 0.35;
            const posLabel = isUpright ? 'Tegak (Upright)' : 'Terbalik (Reversed)';
            const coreTheme = isUpright ? card.upright : card.reversed;
            let readingText = '';
            const ai = getGeminiClient();
            if (ai) {
              try {
                const topicHint = argStr ? `Topik/pertanyaan penanya: "${argStr}".` : 'Buat pembacaan energi umum (asmara, rezeki/karir, dan saran langkah nyata).';
                const resp = await generateTextWithFallback(ai, {
                  contents: `Penanya bernama ${pushName}. Kartu yang tertarik: ${card.name} posisi ${posLabel} (makna inti: ${coreTheme}). ${topicHint} Buat pembacaan tarot yang unik, natural, hangat, tajam, tidak klise/template, maksimal 130 kata dalam Bahasa Indonesia.`,
                  config: { temperature: 0.95 },
                });
                readingText = (resp?.text || '').trim();
              } catch {
                readingText = '';
              }
            }
            if (!readingText) {
              const loveLines = [
                'Di sisi hati, kejujuran ringan jauh lebih manjur daripada menebak-nebak isi pikiran orang lain.',
                'Urusan perasaan lagi butuh ruang napas agar dua pihak sama-sama nyaman melangkah.',
                'Ada sinyal hangat dari seseorang yang sebelumnya cuma memperhatikan dari jauh.',
                'Jangan memaksakan ritme; hubungan atau pendekatan yang sehat justru tumbuh tanpa drama berlebihan.',
              ];
              const workLines = [
                'Dalam pekerjaan/aktivitas, fokus menyelesaikan satu hal tuntas bakal membuka dua pintu baru.',
                'Rezeki datang lewat relasi atau ide spontan yang sempat kamu anggap sepele.',
                'Waktunya merapikan rencana dan berani berkata tidak pada hal yang menguras tenaga.',
                'Usaha pelan tapi konsisten minggu ini diam-diam sedang diamati orang yang tepat.',
              ];
              const advices = [
                'Langkah terbaik hari ini: ambil keputusan setelah pikiran tenang, bukan saat emosi memuncak.',
                'Saran kartu: percaya pada pola yang sudah terbukti berhasil buatmu selama ini.',
                'Pesan semesta: hal yang tertunda bukan ditolak, tapi sedang disiapkan momen yang pas.',
                'Kunci keberuntunganmu: beranilah memulai versi sederhana tanpa menunggu sempurna.',
              ];
              const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
              readingText = `${argStr ? `🔎 *Topik:* ${argStr}\n\n` : ''}✨ *Energi Kartu:* Menunjukkan ${coreTheme}.\n💘 *Asmara:* ${pick(loveLines)}\n💼 *Karir & Rezeki:* ${pick(workLines)}\n🧭 *Saran:* ${pick(advices)}`;
            }
            await reply(`🔮 *TAROT READING — ${card.name.toUpperCase()}*\nPosisi: *${posLabel}*\n\n${readingText}`);
            continue;
          }

          if (cmd === 'artinama') {
            if (!argStr) {
              await reply('Contoh: *.artinama Faiz*');
              continue;
            }
            let meaningText = '';
            const ai = getGeminiClient();
            if (ai) {
              try {
                const resp = await generateTextWithFallback(ai, {
                  contents: `Analisis dan tafsirkan nama "${argStr}" secara mendalam, segar, dan variatif (bukan kalimat template): jelaskan nuansa makna/akar kata jika ada, pembawaan karakter, aura sosial, bakat menonjol, serta pesan personal yang unik dalam Bahasa Indonesia maksimal 130 kata.`,
                  config: { temperature: 0.95 },
                });
                meaningText = (resp?.text || '').trim();
              } catch {
                meaningText = '';
              }
            }
            if (!meaningText) {
              const cleanName = argStr.trim();
              const vowels = (cleanName.match(/[aiueo]/gi) || []).length;
              const vList = ['hangat dan mudah diterima di lingkungan baru', 'tenang tapi punya pemikiran tajam', 'penuh inisiatif dan cepat membaca situasi', 'kreatif dengan gaya komunikasi yang khas', 'setia pada prinsip dan dipercaya banyak teman'];
              const eList = ['Api Kreatif (energik & spontan)', 'Air Tenang (empatik & adaptif)', 'Angin Cerdas (komunikatif & lincah)', 'Tanah Kokoh (konsisten & dapat diandalkan)'];
              const gList = ['Sering jadi penengah saat suasana lagi tegang.', 'Punya selera humor atau cara pandang yang bikin orang betah ngobrol lama.', 'Diam-diam perfeksionis kalau sudah menyangkut hal yang disukai.', 'Rezekinya sering lancar lewat kebaikan kecil ke orang sekitar.'];
              const seed = [...cleanName].reduce((acc, ch) => acc + ch.charCodeAt(0), 0) + Math.floor(Math.random() * 17);
              const pickIdx = (arr, offset = 0) => arr[(seed + offset) % arr.length];
              meaningText = `✨ *Nuansa Nama:* Nama "${cleanName}" (${cleanName.length} huruf, ${vowels} vokal) memancarkan karakter yang ${pickIdx(vList, 1)}.\n🌟 *Elemen Kepribadian:* ${pickIdx(eList, 2)}\n💎 *Ciri Khas:* ${pickIdx(gList, 3)}\n📌 *Catatan Hoki:* Pertahankan konsistensi dan jangan ragu mengambil peran utama ketika peluang muncul.`;
            }
            await reply(`📖 *ARTI NAMA: ${argStr.toUpperCase()}*\n\n${meaningText}`);
            continue;
          }

          if (cmd === 'siapakahaku') {
            const mentionedTarget = getTargetUsers(msg, args)[0];
            let subjectName = argStr || pushName;
            if (mentionedTarget) {
              const res = await resolveJidAndName(sock, mentionedTarget, groupMeta);
              subjectName = res.displayName || subjectName;
            }
            let funPersona = '';
            const ai = getGeminiClient();
            if (ai) {
              try {
                const resp = await generateTextWithFallback(ai, {
                  contents: `Untuk hiburan Menu Fun WhatsApp (BUKAN tebak-tebakan soal/jawaban), buatkan profil random yang kocak, unik, dan kreatif tentang "Siapakah ${subjectName} sebenarnya?" (misalnya alter ego absurd, kebiasaan rahasia lucu, kekuatan super receh, dan julukan di tongkrongan). Jangan pakai format template berulang, maksimal 110 kata dalam Bahasa Indonesia santai.`,
                  config: { temperature: 1.0 },
                });
                funPersona = (resp?.text || '').trim();
              } catch {
                funPersona = '';
              }
            }
            if (!funPersona) {
              const roles = [
                'Agen Rahasia Divisi Rebahan Nasional',
                'CEO Warkop Cabang Galaksi Bima Sakti',
                'Pawang WiFi yang Sinyalnya Naik Turun Sesuai Mood',
                'Detektif Chat Centang Biru tapi Dibalas Tahun Depan',
                'Pendekar Es Teh Manis Gelas Jumbo',
                'Kolektor Stiker WhatsApp Paling Berbahaya di Grup',
                'Kapten Tim Wacana Nongkrong yang Selalu Batal',
                'Sultan Kuota Tengah Malam',
              ];
              const habits = [
                'sering buka kulkas cuma buat bengong lalu ditutup lagi',
                'bilang "otw" padahal baru mau nyari handuk',
                'ngetik panjang lalu dihapus semua jadi "iya"',
                'suka ketawa duluan sebelum temannya selesai cerita',
                'kalau HP lowbat langsung panik kayak kehilangan kompas',
                'hobi nyimpan meme buat senjata perang stiker jam 2 pagi',
              ];
              const powers = [
                'Bisa tidur lagi dalam 3 detik setelah alarm bunyi',
                'Insting akurat mendeteksi gratisan dalam radius 5 km',
                'Ketikan cepat saat ghibah tapi typo pas chat penting',
                'Tahan begadang demi hal random tapi ngantuk pas rapat',
                'Punya stok alasan paling kreatif se-kecamatan',
              ];
              const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
              const chaosPct = Math.floor(Math.random() * 51) + 50;
              funPersona = `🏷️ *Identitas Rahasia:* ${pick(roles)}\n🤫 *Kebiasaan Tersembunyi:* Ternyata ${subjectName} ${pick(habits)}.\n⚡ *Kekuatan Super:* ${pick(powers)}.\n🔥 *Level Random:* ${chaosPct}%`;
            }
            await reply(`🎭 *SIAPAKAH AKU? — ${subjectName.toUpperCase()}*\n\n${funPersona}`);
            continue;
          }

          if (cmd === 'roasting' || cmd === 'roast') {
            const mentionedTarget = getTargetUsers(msg, args)[0];
            let targetJid = mentionedTarget || '';
            let targetName = '';
            let extraContext = argStr;

            if (targetJid) {
              const res = await resolveJidAndName(sock, targetJid, groupMeta);
              targetName = res.displayName || formatLocalNumber(targetJid);
              extraContext = args.filter((a) => !a.startsWith('@')).join(' ').trim();
            } else if (argStr) {
              targetName = argStr;
            } else {
              targetName = pushName || formatLocalNumber(senderId);
              targetJid = senderId;
            }

            if (!global.__recentRoasts) global.__recentRoasts = new Map();
            const roastCacheKey = `${chatId}:${targetName.toLowerCase()}`;
            const recentList = global.__recentRoasts.get(roastCacheKey) || [];

            const roastAngles = [
              'kebiasaan rebahan dan produktivitas palsu',
              'nasib chat centang biru, gebetan khayalan, dan status jomblo',
              'gaya hidup sok sultan padahal tanggal tua makan mie instan',
              'kelakuan absurd pas lagi gabut di grup WhatsApp',
              'janji "otw" palsu dan tim wacana nongkrong',
              'jam tidur berantakan dan scroll HP sampai jam 3 pagi',
              'skill main game yang sering jadi beban tim tapi paling keras nyalahin sinyal',
              'tingkah sok sibuk padahal kerjaannya cuma buka tutup kulkas',
            ];
            const unusedAngles = roastAngles.filter((a) => !recentList.includes(a));
            const anglePool = unusedAngles.length > 0 ? unusedAngles : roastAngles;
            const chosenAngle = anglePool[Math.floor(Math.random() * anglePool.length)];
            recentList.push(chosenAngle);
            if (recentList.length > 10) recentList.shift();
            global.__recentRoasts.set(roastCacheKey, recentList);

            let roastText = '';
            const ai = getGeminiClient();
            if (ai) {
              try {
                const contextNote = extraContext && extraContext !== targetName ? ` Info tambahan: "${extraContext}".` : '';
                const resp = await generateTextWithFallback(ai, {
                  contents: `Roasting user bernama "${targetName}" dengan gaya stand-up comedy tongkrongan Indonesia yang kocak, pedas-lucu, kreatif, dan SANGAT berbeda dari template biasa. Fokus angle kali ini: ${chosenAngle}.${contextNote} ID variasi acak: ${Date.now()}-${Math.floor(Math.random() * 9999)}. Gunakan 3 sampai 5 kalimat langsung mengena, lucu bikin ngakak (hindari kata kasar SARA/penghinaan fisik berat).`,
                  config: {
                    systemInstruction:
                      'Kamu adalah komika roasting tongkrongan Indonesia paling kocak, spontan, dan kreatif. Setiap roasting harus unik, segar, dan tidak pernah mengulang kalimat template.',
                  },
                });
                roastText = (resp?.text || '').trim();
              } catch {
                roastText = '';
              }
            }

            if (!roastText) {
              const openers = [
                `Eh ${targetName}, jujur aja ya—aura kamu tuh kayak charger HP murahan: panas duluan tapi isinya nggak nambah-nambah.`,
                `${targetName} ini kalau hidupnya dijadiin film, genrenya bukan drama apalagi action... tapi tutorial cara menunda tugas sampai detik terakhir.`,
                `Baru lihat nama ${targetName} aja HP bot langsung hemat baterai sendiri, soalnya energinya keburu kesedot sama kemageran kamu.`,
                `Denger-denger ${targetName} ini sosoknya misterius—bukan karena keren, tapi karena chat orang lain aja baru dibalas pas pergantian musim.`,
                `Hebat banget sih ${targetName}, satu-satunya orang yang bisa capek duluan padahal baru mikirin niat buat olahraga.`,
                `${targetName} kalau lagi ngomong "otw", itu satuannya bukan menit, tapi perkiraan cuaca minggu depan.`,
                `Grup ini tuh butuh ${targetName} banget... buat jadi contoh nyata gimana caranya online 24 jam tapi nggak pernah ngapa-ngapain.`,
                `Lihat gaya ${targetName} tuh kayak notifikasi promo akhir bulan: heboh di awal, pas dicek isinya zonk semua.`,
              ];
              const middles = [
                `Katanya lagi sibuk ngejar mimpi, padahal yang dikejar cuma kuota gratis sama diskon ongkir jam 12 malam.`,
                `Scroll TikTok 4 jam kuat, tapi disuruh baca pesan penting lebih dari 3 baris langsung bilang "tl;dr bang, pusing".`,
                `Di bio sok estetik dan bijak, aslinya jam 2 pagi masih debat di kepala sendiri kenapa dulu salah jawab soal IPS kelas 5 SD.`,
                `Dompet lagi mode hemat ekstrem, tapi gaya ngomongnya masih berani nge-review kopi kekinian kayak investor startup.`,
                `Pas lagi main game paling kenceng teriak "lag nih sinyal!", padahal jarinya aja yang kalah cepat sama bot.`,
                `Setiap kali ada rencana nongkrong selalu paling semangat ketik "gas!", giliran hari-H hilang kayak sinyal di basement.`,
                `Stok stikernya lebih banyak daripada stok alasan masuk akal kenapa belum tidur jam 3 subuh.`,
                `Kopi udah gelas kedua biar kelihatan produktif, ujung-ujungnya cuma merhatiin layar HP sambil bengong.`,
              ];
              const punchlines = [
                `Yang paling kasihan tuh alarm HP kamu—tiap pagi teriak-teriak nggak pernah dianggap ada harga dirinya.`,
                `Bahkan Google Maps aja nyerah kalau disuruh nyari kejelasan masa depan kisah asmara kamu.`,
                `Jangan sedih ya, di dunia ini masih ada yang setia nungguin kamu kok... minimal tukang paket COD kalau udah punya duit.`,
                `Intinya kamu itu unik: kombinasi langka antara percaya diri tinggi dan persiapan yang nol persen.`,
                `Untung orangnya lucu, kalau nggak udah di-kick duluan sama admin sebelum sempat ngetik titik.`,
                `Saran dari bot: kurangin overthinking hal nggak penting, perbanyak sadar diri sebelum tanggal tua datang.`,
                `Kalau kemalasan itu cabang olahraga, kayaknya kamu udah dapet medali emas plus beasiswa luar negeri.`,
                `Minimal bersyukur sih, walaupun hidup lagi nge-lag, selera humor pas ngebadut masih jalan terus.`,
              ];

              const pickFresh = (arr) => {
                const unused = arr.filter((item) => !recentList.includes(item.slice(0, 28)));
                const pool = unused.length > 0 ? unused : arr;
                const chosen = pool[Math.floor(Math.random() * pool.length)];
                recentList.push(chosen.slice(0, 28));
                if (recentList.length > 15) recentList.shift();
                return chosen;
              };
              roastText = `${pickFresh(openers)} ${pickFresh(middles)} ${pickFresh(punchlines)}`;
            }

            await reply(
              `🔥 *ROASTING TIME — ${targetName.toUpperCase()}*\n\n${targetJid ? `@${targetJid.split('@')[0]} ` : ''}${roastText}`,
              targetJid ? { mentions: [targetJid] } : {}
            );
            continue;
          }

          if (cmd === 'ramalancinta' || cmd === 'ramalanjodoh') {
            const pct = Math.floor(Math.random() * 41) + 60;
            await reply(`💞 *${cmd.toUpperCase()}*\n${argStr || pushName}: Tingkat kecocokan *${pct}%* — Saling melengkapi kalau komunikasi dijaga!`);
            continue;
          }

          if (cmd === 'zodiak') {
            if (!argStr) { await reply('Contoh: *.zodiak Leo*'); continue; }
            await reply(`♈ *RAMALAN ZODIAK ${argStr.toUpperCase()}*\nKeberuntungan hari ini: Bagus untuk mencoba hal baru dan jaga fokus.`);
            continue;
          }

          // ==========================================
          // 10B. RANDOM COMMANDS (.view)
          // ==========================================
          if (cmd === 'view') {
            const ctx = findContextInfo(rawM) || findContextInfo(msg.message);
            const quotedId = ctx?.stanzaId;
            if (!quotedId && !ctx?.quotedMessage) {
              await reply('👁️ Reply pesan *foto, video, audio, atau teks sekali liat* dengan perintah *.view*!');
              continue;
            }

            const diskVo = quotedId ? readCachedViewOnceMedia(quotedId) : null;
            if (diskVo) {
              if (diskVo.mediaType === 'image' && diskVo.buffer) {
                const origCap = diskVo.caption ? `\n\nCaption:\n${diskVo.caption}` : '';
                await sock.sendMessage(
                  chatId,
                  { image: diskVo.buffer, caption: `👁️ *VIEW SEKALI LIAT*${origCap}` },
                  { quoted: msg }
                );
                continue;
              }
              if ((diskVo.mediaType === 'video' || diskVo.mediaType === 'ptv') && diskVo.buffer) {
                const origCap = diskVo.caption ? `\n\nCaption:\n${diskVo.caption}` : '';
                await sock.sendMessage(
                  chatId,
                  { video: diskVo.buffer, caption: `👁️ *VIEW SEKALI LIAT*${origCap}` },
                  { quoted: msg }
                );
                continue;
              }
              if (diskVo.mediaType === 'audio' && diskVo.buffer) {
                await sock.sendMessage(
                  chatId,
                  {
                    audio: diskVo.buffer,
                    mimetype: diskVo.mimetype || 'audio/ogg; codecs=opus',
                    ptt: Boolean(diskVo.ptt),
                  },
                  { quoted: msg }
                );
                continue;
              }
              if (diskVo.mediaType === 'document' && diskVo.buffer) {
                await sock.sendMessage(
                  chatId,
                  {
                    document: diskVo.buffer,
                    mimetype: diskVo.mimetype || 'application/octet-stream',
                    fileName: diskVo.fileName || 'file',
                    caption: diskVo.caption ? `👁️ *VIEW SEKALI LIAT*\n\n${diskVo.caption}` : '👁️ *VIEW SEKALI LIAT*',
                  },
                  { quoted: msg }
                );
                continue;
              }
              if (diskVo.mediaType === 'sticker' && diskVo.buffer) {
                await sock.sendMessage(chatId, { sticker: diskVo.buffer }, { quoted: msg });
                continue;
              }
              if (diskVo.text) {
                await reply(`👁️ *VIEW SEKALI LIAT (TEKS)*\n\n${diskVo.text}`);
                continue;
              }
            }

            const cached = quotedId ? viewOnceCache.get(quotedId) : null;
            const recentQuoted = quotedId ? recentMsgCache.get(quotedId)?.msg : null;
            const sourceMsg = cached || recentQuoted || null;
            const qRaw = unwrapMessage(sourceMsg?.message) || unwrapMessage(ctx?.quotedMessage);
            const quotedFallbackMsg = ctx?.quotedMessage
              ? {
                  key: { remoteJid: chatId, id: quotedId, participant: ctx?.participant },
                  message: ctx.quotedMessage,
                }
              : null;
            const targetDownloadMsg = sourceMsg || quotedFallbackMsg;

            if (qRaw?.imageMessage) {
              let buf = await safeDownloadMedia(sock, targetDownloadMsg);
              if (!buf && quotedFallbackMsg && quotedFallbackMsg !== targetDownloadMsg) {
                buf = await safeDownloadMedia(sock, quotedFallbackMsg);
              }
              if (!buf) {
                await reply('❌ Foto sekali liat gagal dibuka (media sudah kedaluwarsa di WhatsApp atau dikirim sebelum bot aktif).');
                continue;
              }
              const origCap = qRaw.imageMessage.caption ? `\n\nCaption:\n${qRaw.imageMessage.caption}` : '';
              await sock.sendMessage(
                chatId,
                { image: buf, caption: `👁️ *VIEW SEKALI LIAT*${origCap}` },
                { quoted: msg }
              );
              continue;
            }
            if (qRaw?.videoMessage || qRaw?.ptvMessage) {
              const vMeta = qRaw.videoMessage || qRaw.ptvMessage;
              let buf = await safeDownloadMedia(sock, targetDownloadMsg);
              if (!buf && quotedFallbackMsg && quotedFallbackMsg !== targetDownloadMsg) {
                buf = await safeDownloadMedia(sock, quotedFallbackMsg);
              }
              if (!buf) {
                await reply('❌ Video sekali liat gagal dibuka (media sudah kedaluwarsa di WhatsApp atau dikirim sebelum bot aktif).');
                continue;
              }
              const origCap = vMeta?.caption ? `\n\nCaption:\n${vMeta.caption}` : '';
              await sock.sendMessage(
                chatId,
                { video: buf, caption: `👁️ *VIEW SEKALI LIAT*${origCap}` },
                { quoted: msg }
              );
              continue;
            }
            if (qRaw?.audioMessage) {
              let buf = await safeDownloadMedia(sock, targetDownloadMsg);
              if (!buf && quotedFallbackMsg && quotedFallbackMsg !== targetDownloadMsg) {
                buf = await safeDownloadMedia(sock, quotedFallbackMsg);
              }
              if (!buf) {
                await reply('❌ Audio sekali liat gagal dibuka (media sudah kedaluwarsa di WhatsApp atau dikirim sebelum bot aktif).');
                continue;
              }
              await sock.sendMessage(
                chatId,
                {
                  audio: buf,
                  mimetype: qRaw.audioMessage.mimetype || 'audio/ogg; codecs=opus',
                  ptt: Boolean(qRaw.audioMessage.ptt),
                },
                { quoted: msg }
              );
              continue;
            }
            if (qRaw?.documentMessage) {
              let buf = await safeDownloadMedia(sock, targetDownloadMsg);
              if (!buf && quotedFallbackMsg && quotedFallbackMsg !== targetDownloadMsg) {
                buf = await safeDownloadMedia(sock, quotedFallbackMsg);
              }
              if (!buf) {
                await reply('❌ Dokumen sekali liat gagal dibuka atau sudah kedaluwarsa.');
                continue;
              }
              await sock.sendMessage(
                chatId,
                {
                  document: buf,
                  mimetype: qRaw.documentMessage.mimetype || 'application/octet-stream',
                  fileName: qRaw.documentMessage.fileName || 'file',
                  caption: qRaw.documentMessage.caption ? `👁️ *VIEW SEKALI LIAT*\n\n${qRaw.documentMessage.caption}` : '👁️ *VIEW SEKALI LIAT*',
                },
                { quoted: msg }
              );
              continue;
            }
            if (qRaw?.stickerMessage) {
              let buf = await safeDownloadMedia(sock, targetDownloadMsg);
              if (!buf && quotedFallbackMsg && quotedFallbackMsg !== targetDownloadMsg) {
                buf = await safeDownloadMedia(sock, quotedFallbackMsg);
              }
              if (!buf) {
                await reply('❌ Stiker gagal dibuka.');
                continue;
              }
              await sock.sendMessage(chatId, { sticker: buf }, { quoted: msg });
              continue;
            }
            const voText = extractText({ message: qRaw || ctx?.quotedMessage }).trim();
            if (voText) {
              await reply(`👁️ *VIEW SEKALI LIAT (TEKS)*\n\n${voText}`);
              continue;
            }
            await reply('❌ Pesan sekali liat tidak terbaca atau medianya sudah kedaluwarsa di WhatsApp.');
            continue;
          }

          // ==========================================
          // 11. GROUP COMMANDS
          // ==========================================
          if (cmd === 'afk') {
            const reason = argStr || 'Tanpa alasan';
            await saveUser(senderId, { afk_reason: reason });
            await reply(`💤 @${senderId.split('@')[0]} sekarang AFK: *${reason}*`, {
              mentions: [senderId],
            });
            continue;
          }

          if (cmd === 'pinchat' || cmd === 'unpinchat') {
            if (isGroup && !isSenderAdmin && !isOwner) {
              await reply(`⛔ Perintah *.${cmd}* di dalam grup hanya bisa digunakan oleh Admin Grup!`);
              continue;
            }
            const isUnpin = cmd === 'unpinchat';
            const ctx = findContextInfo(rawM) || findContextInfo(msg.message);
            const quotedId = ctx?.stanzaId;

            let pinSecs = 604800; // default 7 hari
            let pinLabel = '7 hari';
            const firstToken = (args[0] || '').toLowerCase();
            if (/^24(j|jam|h)?$|^1(d|h|hari)$/.test(firstToken)) {
              pinSecs = 86400;
              pinLabel = '24 jam';
            } else if (/^30(d|h|hari)$|^1(b|bln|bulan)$/.test(firstToken)) {
              pinSecs = 2592000;
              pinLabel = '30 hari';
            }

            try {
              if (quotedId) {
                const cachedQuoted = recentMsgCache.get(quotedId)?.msg;
                const botNormJid = jidNormalizedUser(sock.user?.id || '');
                const botLidNorm = sock.user?.lid ? jidNormalizedUser(sock.user.lid) : '';
                const partNorm = ctx?.participant ? jidNormalizedUser(ctx.participant) : '';
                const isFromMe =
                  Boolean(cachedQuoted?.key?.fromMe) ||
                  botSentMsgIds.has(quotedId) ||
                  (partNorm && (partNorm === botNormJid || (botLidNorm && partNorm === botLidNorm))) ||
                  (!isGroup && !partNorm && /^(3EB0|BAE5)/i.test(quotedId));
                const targetKey = cachedQuoted?.key || {
                  remoteJid: chatId,
                  fromMe: Boolean(isFromMe),
                  id: quotedId,
                  ...(ctx?.participant ? { participant: ctx.participant } : {}),
                };
                await sock.sendMessage(chatId, {
                  pin: targetKey,
                  type: isUnpin ? 2 : 1,
                  time: isUnpin ? 0 : pinSecs,
                });
                if (isUnpin) {
                  lastPinnedMsgMap.delete(chatId);
                } else {
                  lastPinnedMsgMap.set(chatId, targetKey);
                }
                await reply(
                  isUnpin
                    ? '📍 Pin pesan berhasil dilepas.'
                    : `📌 Pesan berhasil di-pin di ${isGroup ? 'chat grup' : 'chat pribadi'} selama *${pinLabel}*!`
                );
              } else if (!isUnpin && argStr && !/^(24j|24jam|7h|7hari|30h|30hari|1b)$/i.test(argStr.trim())) {
                const sentPin = await sock.sendMessage(chatId, {
                  text: `📌 *PESAN TERPIN*\n\n${argStr}`,
                });
                if (sentPin?.key?.id) rememberId(botSentMsgIds, sentPin.key.id);
                await sock.sendMessage(chatId, {
                  pin: sentPin.key,
                  type: 1,
                  time: pinSecs,
                });
                if (sentPin?.key) lastPinnedMsgMap.set(chatId, sentPin.key);
                await reply(`📌 Pesan terkirim dan langsung di-pin selama *${pinLabel}*!`);
              } else {
                const pinChatJids = [
                  ...new Set([chatId, !isGroup ? senderId : '', !isGroup ? rawSenderId : ''].filter(Boolean)),
                ];
                let chatModOk = false;
                let lastModErr = null;
                for (const targetPinJid of pinChatJids) {
                  try {
                    await sock.chatModify({ pin: !isUnpin }, targetPinJid);
                    chatModOk = true;
                  } catch (e) {
                    lastModErr = e;
                  }
                }

                let unpinnedMsgOk = false;
                if (isUnpin && lastPinnedMsgMap.has(chatId)) {
                  const lastPinKey = lastPinnedMsgMap.get(chatId);
                  try {
                    await sock.sendMessage(chatId, {
                      pin: lastPinKey,
                      type: 2,
                      time: 0,
                    });
                    unpinnedMsgOk = true;
                    lastPinnedMsgMap.delete(chatId);
                  } catch {
                    // ignore if message pin already expired
                  }
                }

                if (!chatModOk && !unpinnedMsgOk && lastModErr) {
                  throw lastModErr;
                }

                await reply(
                  isUnpin
                    ? `📍 Pin ${isGroup ? 'chat/pesan grup' : 'chat/pesan pribadi'} berhasil dilepas!\n_Tips: Jika ada pesan terpin tertentu yang masih menempel, reply pesan tersebut dengan *.unpinchat*._`
                    : `📌 ${isGroup ? 'Chat grup' : 'Chat pribadi'} berhasil di-pin!\n_Tips: Reply pesan tertentu dengan *.pinchat* (atau ketik *.pinchat <teks>*) untuk mem-pin pesan di bagian atas chat._`
                );
              }
            } catch (err) {
              console.error(`[${cmd}] error:`, err?.message || err);
              await reply(
                `❌ Gagal ${isUnpin ? 'melepas pin' : 'mem-pin'} chat: ${err?.message || (isGroup ? 'Pastikan bot adalah admin dan fitur pin diizinkan di grup.' : 'Coba reply pesan yang ingin di-pin/unpin.')}`
              );
            }
            continue;
          }

          if (!isGroup) {
            await reply('⚠️ Perintah ini hanya bisa digunakan di dalam grup!');
            continue;
          }

          if (cmd === 'absen') {
            const res = await addAbsen(chatId, senderId);
            await reply(
              res.already
                ? `ℹ️ @${senderId.split('@')[0]} kamu sudah absen hari ini!`
                : `✅ @${senderId.split('@')[0]} berhasil absen hari ini!`,
              { mentions: [senderId] }
            );
            continue;
          }

          if (cmd === 'cekabsen') {
            const list = await getAbsenToday(chatId);
            if (!list.length) {
              await reply('📋 Belum ada yang absen hari ini. Ketik *.absen* untuk absen.');
              continue;
            }
            const mentions = list.map((x) => x.user_id);
            const lines = list.map((x, i) => `${i + 1}. @${x.user_id.split('@')[0]}`);
            await reply(`📋 *DAFTAR ABSEN HARI INI*\n\n${lines.join('\n')}`, { mentions });
            continue;
          }

          if (cmd === 'tagme') {
            await reply(`👋 @${senderId.split('@')[0]}`, { mentions: [senderId] });
            continue;
          }

          if (cmd === 'listadmin') {
            const admins = (groupMeta?.participants || []).filter((p) => isParticipantAdmin(p));
            const mentions = admins.map((a) => getParticipantMentionJid(a));
            const lines = mentions.map((m, i) => `${i + 1}. @${m.split('@')[0]}`);
            await reply(`👑 *DAFTAR ADMIN GRUP*\n\n${lines.join('\n')}`, { mentions });
            continue;
          }

          if (cmd === 'totalmember') {
            await reply(`👥 Total member grup ini: *${groupMeta?.participants?.length || 0}* orang.`);
            continue;
          }

          if (cmd === 'totaladmin') {
            const count = (groupMeta?.participants || []).filter((p) => p.admin).length;
            await reply(`👑 Total admin grup ini: *${count}* orang.`);
            continue;
          }

          if (cmd === 'totalchatgrup') {
            await reply(`💬 Total chat tercatat sejak bot aktif: *${groupMessageCounts.get(chatId) || 0}* pesan.`);
            continue;
          }

          if (cmd === 'cekidgrup') {
            await reply(`🆔 ID Grup ini:\n\`${chatId}\``);
            continue;
          }

          if (cmd === 'ceksewa') {
            const sewaText = groupData?.sewa_until
              ? `Aktif sampai ${new Date(groupData.sewa_until).toLocaleDateString('id-ID')}`
              : 'Gratis / Tidak terbatas';
            await reply(`📅 Status sewa grup ini: *${sewaText}*`);
            continue;
          }

          if (cmd === 'infogrup') {
            await reply(
              `ℹ️ *INFO GRUP*\nNama: ${groupMeta?.subject || '-'}\nID: ${chatId}\nMember: ${groupMeta?.participants?.length || 0}\nWelcome: ${groupData?.welcome_on ? 'ON' : 'OFF'}\nAntilink: ${groupData?.antilink ? 'ON' : 'OFF'}\nAntibadword: ${groupData?.antibadword ? 'ON' : 'OFF'}\nAntifoto: ${groupData?.antifoto ? 'ON' : 'OFF'}\nAntistiker: ${groupData?.antistiker ? 'ON' : 'OFF'}\nAntivideo: ${groupData?.antivideo ? 'ON' : 'OFF'}\nAntitagsw: ${groupData?.antitagsw ? 'ON' : 'OFF'}`
            );
            continue;
          }

          if (cmd === 'listbadword') {
            const bws = groupData?.badwords || [];
            await reply(`🤬 *DAFTAR BADWORD GRUP*\n${bws.join(', ') || 'Kosong'}`);
            continue;
          }

          if (cmd === 'daftarultah') {
            if (!groupBirthdays.has(chatId)) groupBirthdays.set(chatId, []);
            const list = groupBirthdays.get(chatId);
            if (argStr) {
              list.push({ user: senderId, date: argStr });
              await reply(`🎂 Ultah @${senderId.split('@')[0]} dicatat: *${argStr}*`, {
                mentions: [senderId],
              });
            } else {
              const txt = list.length
                ? list.map((b, i) => `${i + 1}. @${b.user.split('@')[0]} — ${b.date}`).join('\n')
                : 'Belum ada daftar ultah. Ketik *.daftarultah 12 Desember*';
              await reply(`🎂 *DAFTAR ULTAH GRUP*\n\n${txt}`, {
                mentions: list.map((b) => b.user),
              });
            }
            continue;
          }

          if (cmd === 'revoke') {
            const ctx = rawM?.extendedTextMessage?.contextInfo;
            const quotedId = ctx?.stanzaId;
            const cached = quotedId ? viewOnceCache.get(quotedId) : null;
            const qRaw = cached ? unwrapMessage(cached.message) : unwrapMessage(ctx?.quotedMessage);
            const isQuotedViewOnce =
              Boolean(cached) ||
              Boolean(ctx?.quotedMessage?.viewOnceMessage) ||
              Boolean(ctx?.quotedMessage?.viewOnceMessageV2) ||
              Boolean(ctx?.quotedMessage?.viewOnceMessageV2Extension) ||
              Boolean(qRaw?.imageMessage?.viewOnce) ||
              Boolean(qRaw?.videoMessage?.viewOnce) ||
              Boolean(qRaw?.audioMessage?.viewOnce);

            if (isQuotedViewOnce && (qRaw?.imageMessage || qRaw?.videoMessage || qRaw?.audioMessage)) {
              const targetDownloadMsg =
                cached ||
                recentMsgCache.get(quotedId)?.msg || {
                  key: { remoteJid: chatId, id: quotedId, participant: ctx?.participant },
                  message: qRaw,
                };
              if (qRaw?.imageMessage) {
                const buf = await safeDownloadMedia(sock, targetDownloadMsg);
                if (!buf) {
                  await reply('❌ Media View Once sudah kedaluwarsa atau belum sempat tersimpan di cache bot.');
                  continue;
                }
                await sock.sendMessage(chatId, { image: buf, caption: '👁️ *REVOKE VIEW ONCE*' }, { quoted: msg });
              } else if (qRaw?.videoMessage) {
                const buf = await safeDownloadMedia(sock, targetDownloadMsg);
                if (!buf) {
                  await reply('❌ Media View Once sudah kedaluwarsa atau belum sempat tersimpan di cache bot.');
                  continue;
                }
                await sock.sendMessage(chatId, { video: buf, caption: '👁️ *REVOKE VIEW ONCE*' }, { quoted: msg });
              } else if (qRaw?.audioMessage) {
                const buf = await safeDownloadMedia(sock, targetDownloadMsg);
                if (!buf) {
                  await reply('❌ Media View Once sudah kedaluwarsa atau belum sempat tersimpan di cache bot.');
                  continue;
                }
                await sock.sendMessage(
                  chatId,
                  { audio: buf, mimetype: qRaw.audioMessage.mimetype || 'audio/ogg; codecs=opus', ptt: Boolean(qRaw.audioMessage.ptt) },
                  { quoted: msg }
                );
              }
              continue;
            }

            if (!isSenderAdmin && !isOwner) {
              await reply('⛔ Perintah *.revoke* link grup khusus Admin Grup (atau reply pesan View Once untuk membukanya).');
              continue;
            }
            if (!isBotAdmin) {
              await reply('⚠️ Bot harus menjadi Admin Grup untuk mereset link grup!');
              continue;
            }
            try {
              const newCode = await sock.groupRevokeInvite(chatId);
              await reply(`🔗 *LINK GRUP DIRESET (REVOKE)*\nLink baru: https://chat.whatsapp.com/${newCode}`);
            } catch (err) {
              await reply('❌ Gagal mereset link grup: ' + (err?.message || 'Pastikan bot masih admin.'));
            }
            continue;
          }

          if (!isSenderAdmin && !isOwner) {
            await reply('⛔ Perintah ini hanya bisa digunakan oleh Admin Grup!');
            continue;
          }

          if (cmd === 'mulaiabsen') {
            await clearAbsenToday(chatId);
            await reply('📋 *ABSEN HARI INI DIMULAI!*\nSilakan ketik *.absen* untuk mencatat kehadiran kalian.');
            continue;
          }

          if (cmd === 'tagall') {
            const members = (groupMeta?.participants || []).map((p) => getParticipantMentionJid(p));
            const txt = `📢 *TAG ALL*\n${argStr ? argStr + '\n\n' : ''}${members.map((m) => `@${m.split('@')[0]}`).join(' ')}`;
            await reply(txt, { mentions: members });
            continue;
          }

          if (cmd === 'hidetag') {
            const members = (groupMeta?.participants || []).map((p) => getParticipantMentionJid(p));
            await sock.sendMessage(chatId, { text: argStr || 'Pengumuman untuk semua member!', mentions: members });
            continue;
          }

          if (cmd === 'tagadmin') {
            const admins = (groupMeta?.participants || [])
              .filter((p) => isParticipantAdmin(p))
              .map((p) => getParticipantMentionJid(p));
            await reply(`👑 *TAG ADMIN*\n${admins.map((a) => `@${a.split('@')[0]}`).join(' ')}`, {
              mentions: admins,
            });
            continue;
          }

          if (cmd === 'sider') {
            const activeMap = groupLastActive.get(chatId) || new Map();
            const siders = (groupMeta?.participants || [])
              .map((p) => getParticipantMentionJid(p))
              .filter((m) => !activeMap.has(m));
            if (!siders.length) {
              await reply('👏 Semua member terlihat aktif!');
            } else {
              await reply(
                `👀 *DETEKSI SIDER (${siders.length})*\n${siders.slice(0, 30).map((s) => `@${s.split('@')[0]}`).join(' ')}`,
                { mentions: siders.slice(0, 30) }
              );
            }
            continue;
          }

          if (cmd === 'setwelcome') {
            await saveGroup(chatId, { welcome_text: argStr || 'Selamat datang @user di @group!' });
            await reply('✅ Teks welcome grup berhasil diperbarui!');
            continue;
          }
          if (cmd === 'setleft') {
            await saveGroup(chatId, { left_text: argStr || 'Selamat tinggal @user!' });
            await reply('✅ Teks left grup berhasil diperbarui!');
            continue;
          }
          if (cmd === 'enable' || cmd === 'disable') {
            const flag = (args[0] || '').toLowerCase();
            const on = cmd === 'enable';
            const validFlags = {
              setwelcome: 'welcome_on',
              antilink: 'antilink',
              antibadword: 'antibadword',
              antifoto: 'antifoto',
              antistiker: 'antistiker',
              antivideo: 'antivideo',
              antitagsw: 'antitagsw',
            };
            if (flag === 'closegc' || flag === 'opengc') {
              await reply('ℹ️ Perintah sudah diubah menjadi *.open* (buka grup) dan *.close* (tutup grup).');
              continue;
            }
            const col = validFlags[flag];
            if (!col) {
              await reply('Fitur tidak dikenali. Contoh: *.enable antilink*');
              continue;
            }
            await saveGroup(chatId, { [col]: on });
            await reply(`✅ Fitur *${flag}* berhasil di-${on ? 'aktifkan' : 'matikan'}.`);
            continue;
          }

          if (cmd === 'antinsfw') {
            await reply('🛡️ Filter Anti-NSFW aktif di grup ini.');
            continue;
          }

          if (cmd === 'upswgc') {
            try {
              const ctx =
                rawM?.extendedTextMessage?.contextInfo ||
                rawM?.imageMessage?.contextInfo ||
                rawM?.videoMessage?.contextInfo ||
                rawM?.audioMessage?.contextInfo;
              const qRaw = ctx?.quotedMessage ? unwrapMessage(ctx.quotedMessage) : null;
              const quotedFakeMsg = ctx?.quotedMessage
                ? {
                    key: { remoteJid: chatId, id: ctx.stanzaId, participant: ctx.participant },
                    message: qRaw || ctx.quotedMessage,
                  }
                : null;

              const targetImage = rawM?.imageMessage
                ? { msgObj: msg, media: rawM.imageMessage }
                : qRaw?.imageMessage
                ? { msgObj: quotedFakeMsg, media: qRaw.imageMessage }
                : null;
              const targetVideo = rawM?.videoMessage
                ? { msgObj: msg, media: rawM.videoMessage }
                : qRaw?.videoMessage
                ? { msgObj: quotedFakeMsg, media: qRaw.videoMessage }
                : null;
              const targetAudio = rawM?.audioMessage
                ? { msgObj: msg, media: rawM.audioMessage }
                : qRaw?.audioMessage
                ? { msgObj: quotedFakeMsg, media: qRaw.audioMessage }
                : null;

              let sentSw = null;
              if (targetImage) {
                const imgBuf = await safeDownloadMedia(sock, targetImage.msgObj);
                if (!imgBuf) {
                  await reply('❌ Foto gagal diambil untuk di-upload ke Story Grup.');
                  continue;
                }
                const cap = argStr || targetImage.media?.caption || '';
                sentSw = await sock.sendMessage(
                  chatId,
                  { image: imgBuf, ...(cap ? { caption: cap } : {}) },
                  { groupStatus: true }
                );
              } else if (targetVideo) {
                const vidBuf = await safeDownloadMedia(sock, targetVideo.msgObj);
                if (!vidBuf) {
                  await reply('❌ Video gagal diambil untuk di-upload ke Story Grup.');
                  continue;
                }
                const cap = argStr || targetVideo.media?.caption || '';
                sentSw = await sock.sendMessage(
                  chatId,
                  { video: vidBuf, ...(cap ? { caption: cap } : {}) },
                  { groupStatus: true }
                );
              } else if (targetAudio) {
                const audBuf = await safeDownloadMedia(sock, targetAudio.msgObj);
                if (!audBuf) {
                  await reply('❌ Audio gagal diambil untuk di-upload ke Story Grup.');
                  continue;
                }
                const isPtt = Boolean(targetAudio.media?.ptt);
                sentSw = await sock.sendMessage(
                  chatId,
                  {
                    audio: audBuf,
                    mimetype: targetAudio.media?.mimetype || (isPtt ? 'audio/ogg; codecs=opus' : 'audio/mpeg'),
                    ptt: isPtt,
                  },
                  { groupStatus: true }
                );
              } else {
                const quotedText = qRaw ? extractText({ message: ctx.quotedMessage }).trim() : '';
                const finalText = argStr || quotedText;
                if (!finalText) {
                  await reply(
                    '📢 *UP STORY GRUP (.upswgc)*\nKirim atau reply *foto, video, audio, atau teks* dengan *.upswgc*!\nContoh: *.upswgc Halo semua member!* atau reply foto dengan *.upswgc*'
                  );
                  continue;
                }
                sentSw = await sock.sendMessage(chatId, { text: finalText }, { groupStatus: true });
              }

              if (sentSw?.key?.id) rememberId(botSentMsgIds, sentSw.key.id);
              await reply('✅ Story / Status Grup (SWGC) berhasil di-upload ke grup ini!');
            } catch (err) {
              console.error('[upswgc] error:', err?.message || err);
              await reply(`❌ Gagal upload Story Grup: ${err?.message || 'Pastikan format media didukung WhatsApp.'}`);
            }
            continue;
          }

          if (!isBotAdmin) {
            await reply('⚠️ Bot harus menjadi Admin Grup untuk menjalankan perintah ini!');
            continue;
          }

          if (cmd === 'open') {
            await sock.groupSettingUpdate(chatId, 'not_announcement');
            await saveGroup(chatId, { open_on: true, close_on: false });
            await reply(groupData?.open_text || '🔓 Grup telah dibuka! Semua member sekarang bisa mengirim pesan.');
            continue;
          }

          if (cmd === 'close') {
            await sock.groupSettingUpdate(chatId, 'announcement');
            await saveGroup(chatId, { close_on: true, open_on: false });
            await reply(groupData?.close_text || '🔒 Grup telah ditutup sementara! Hanya admin yang bisa mengirim pesan.');
            continue;
          }

          if (cmd === 'kick') {
            const targets = getTargetUsers(msg, args);
            if (!targets.length) { await reply('Tag atau reply pesan orang yang mau di-kick!'); continue; }
            await sock.groupParticipantsUpdate(chatId, targets, 'remove');
            await reply(`👢 Berhasil mengeluarkan ${targets.map((t) => `@${t.split('@')[0]}`).join(', ')}`, {
              mentions: targets,
            });
            continue;
          }

          if (cmd === 'ban') {
            const targets = getTargetUsers(msg, args);
            if (!targets.length) { await reply('Tag atau reply pesan orang yang mau di-ban!'); continue; }
            for (const t of targets) {
              await banUser(chatId, t);
            }
            await sock.groupParticipantsUpdate(chatId, targets, 'remove').catch(() => {});
            await reply(`🚫 Berhasil ban & keluarkan ${targets.map((t) => `@${t.split('@')[0]}`).join(', ')}`, {
              mentions: targets,
            });
            continue;
          }

          if (cmd === 'unban') {
            const targets = getTargetUsers(msg, args);
            if (!targets.length) { await reply('Ketik nomor atau tag orang yang mau di-unban!'); continue; }
            for (const t of targets) {
              await unbanUser(chatId, t);
            }
            await reply(`✅ Berhasil unban ${targets.map((t) => `@${t.split('@')[0]}`).join(', ')}`, {
              mentions: targets,
            });
            continue;
          }

          if (cmd === 'mute') {
            const targets = getTargetUsers(msg, args);
            if (!targets.length) {
              await reply('Contoh: *.mute @user 1j* (1j = 1 jam, 1h = 1 hari, 1b = 1 bulan)');
              continue;
            }
            const durToken = args.find((a) => /^\d+[jhbmd]$/i.test(a)) || '1j';
            const ms = parseMuteDurationMs(durToken);
            const until = new Date(Date.now() + ms).toISOString();
            for (const t of targets) {
              await muteUser(chatId, t, until);
            }
            await reply(
              `🔇 ${targets.map((t) => `@${t.split('@')[0]}`).join(', ')} di-mute selama *${durToken}*.`,
              { mentions: targets }
            );
            continue;
          }

          if (cmd === 'unmute') {
            const targets = getTargetUsers(msg, args);
            if (!targets.length) { await reply('Tag atau reply pesan orang yang mau di-unmute!'); continue; }
            for (const t of targets) {
              await unmuteUser(chatId, t);
            }
            await reply(`🔊 ${targets.map((t) => `@${t.split('@')[0]}`).join(', ')} sudah di-unmute!`, {
              mentions: targets,
            });
            continue;
          }

          if (cmd === 'add') {
            const num = normalizePhone(args[0] || '');
            if (!num) { await reply('Contoh: *.add 6281234567890*'); continue; }
            const targetJid = `${num}@s.whatsapp.net`;
            try {
              const res = await sock.groupParticipantsUpdate(chatId, [targetJid], 'add');
              const status = res?.[0]?.status;
              if (status && String(status) !== '200') {
                const code = await sock.groupInviteCode(chatId);
                await sock.sendMessage(targetJid, {
                  text: `📩 Kamu diundang bergabung ke grup *${groupMeta?.subject || 'Grup'}*:\nhttps://chat.whatsapp.com/${code}`,
                });
                await reply(`ℹ️ Tidak bisa langsung memasukkan @${num} (privasi), link undangan grup telah dikirim lewat chat pribadi!`);
              } else {
                await reply(`✅ Berhasil menambahkan +${num} ke grup!`);
              }
            } catch {
              const code = await sock.groupInviteCode(chatId).catch(() => null);
              if (code) {
                await sock
                  .sendMessage(targetJid, {
                    text: `📩 Link undangan grup *${groupMeta?.subject || 'Grup'}*:\nhttps://chat.whatsapp.com/${code}`,
                  })
                  .catch(() => {});
                await reply(`ℹ️ Gagal add langsung, link grup sudah dikirim ke pribadi +${num}!`);
              } else {
                await reply('❌ Gagal menambahkan nomor tersebut.');
              }
            }
            continue;
          }

          if (cmd === 'acc') {
            const num = normalizePhone(args[0] || '');
            if (!num) { await reply('Contoh: *.acc 6281234567890*'); continue; }
            try {
              await sock.groupRequestParticipantsUpdate(chatId, [`${num}@s.whatsapp.net`], 'approve');
              await reply(`✅ Permintaan gabung +${num} disetujui!`);
            } catch {
              await reply('❌ Gagal ACC nomor tersebut (pastikan ada di permintaan anggota).');
            }
            continue;
          }

          if (cmd === 'linkgrup') {
            const code = await sock.groupInviteCode(chatId);
            await reply(`🔗 *LINK GRUP*\nhttps://chat.whatsapp.com/${code}`);
            continue;
          }

          if (cmd === 'setnamagrup') {
            if (!argStr) { await reply('Contoh: *.setnamagrup Grup Santai*'); continue; }
            await sock.groupUpdateSubject(chatId, argStr);
            await reply(`✅ Nama grup diubah menjadi *${argStr}*`);
            continue;
          }

          if (cmd === 'setdeskripsi') {
            if (!argStr) { await reply('Contoh: *.setdeskripsi Peraturan grup...*'); continue; }
            await sock.groupUpdateDescription(chatId, argStr);
            await reply('✅ Deskripsi grup berhasil diubah!');
            continue;
          }

          if (cmd === 'setprofilgrup') {
            const imgBuf = await getQuotedOrSelfMedia(sock, msg, 'image');
            if (!imgBuf) { await reply('Reply foto dengan *.setprofilgrup*!'); continue; }
            await sock.updateProfilePicture(chatId, imgBuf);
            await reply('✅ Foto profil grup berhasil diperbarui!');
            continue;
          }

          if (cmd === 'keluargrup') {
            await reply('👋 Sampai jumpa! SPIVER BOT keluar dari grup.');
            await sock.groupLeave(chatId);
            continue;
          }

          if (cmd === 'clearchatgrup') {
            await sock.chatModify({ clear: true }, chatId).catch(() => {});
            await reply('🧹 Chat grup dibersihkan.');
            continue;
          }

            } catch (err) {
              console.error('[MessageHandler] error:', err?.message || err);
              if (cmdContextText && cmdContextText.startsWith('.') && cmdChatId) {
                await sock
                  .sendMessage(
                    cmdChatId,
                    { text: '⚠️ Maaf, terjadi gangguan sementara saat memproses perintah. Silakan coba lagi.' },
                    { quoted: msg }
                  )
                  .catch(() => {});
              }
            }
          }
        });
      }
    });

    isStarting = false;
    return sock;
  } catch (err) {
    isStarting = false;
    global.botStatus = 'offline';
    global.pairingError = err?.message || 'Gagal memulai bot';
    rejectPairingReady(global.pairingError);
    console.error('[SPIVER BOT] Startup error:', err?.message || err);
    return null;
  }
}

async function handleAiLagu(sock, chatId, msg, tema, customLyrics = null) {
  const ai = getGeminiClient();
  if (!ai) {
    await sock.sendMessage(chatId, { text: '⚠️ GEMINI_API_KEY belum diisi di .env' }, { quoted: msg });
    return;
  }
  try {
    const prompt = customLyrics
      ? `Sempurnakan lirik lagu berikut beserta saran melodi, tempo, dan chord gitarnya:\nTema: ${tema}\nLirik: ${customLyrics}`
      : `Buatkan lirik lagu lengkap (Verse 1, Chorus, Verse 2, Bridge, Outro) beserta saran chord dan mood musiknya dengan tema: "${tema}". Bahasa Indonesia yang puitis dan catchy.`;
    const resp = await generateTextWithFallback(ai, { contents: prompt });
    await sock.sendMessage(
      chatId,
      { text: `🎵 *SPIVER AI SONGWRITER*\n\n${resp.text || 'Gagal membuat lagu.'}` },
      { quoted: msg }
    );
  } catch (err) {
    await sock.sendMessage(
      chatId,
      { text: formatAiErrorMessage('❌ Gagal membuat lagu', err) },
      { quoted: msg }
    );
  }
}

// ==========================================
// MOUNT API ROUTES KE EXPRESS (BISA DIPAKAI RAILWAY & VITE SERVER.TS)
// ==========================================
export function mountBotRoutes(app) {
  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ ok: true, status: global.botStatus, uptime: Math.floor(process.uptime()) });
  });

  app.get('/api/status', async (_req, res) => {
    const stats = await getDashboardStats();
    const sock = global.botSock;
    const botName = (process.env.BOT_NAME || 'SPIVER BOT').trim();
    const botNumber = sock?.user?.id
      ? formatLocalNumber(sock.user.id)
      : global.pairingPhone
      ? formatLocalNumber(global.pairingPhone)
      : '-';

    res.json({
      botName,
      botNumber,
      status: global.botStatus,
      registered: Boolean(sock?.authState?.creds?.registered),
      pairingCode: global.pairingCode ? formatPairingCode(global.pairingCode) : null,
      pairingPhone: global.pairingPhone || null,
      ...stats,
    });
  });

  app.get('/api/pairing', async (_req, res) => {
    const sock = global.botSock;
    const isReg = Boolean(sock?.authState?.creds?.registered);
    if (!isReg && !global.pairingCode) {
      const savedCode = await getSetting('savedPairingCode', '');
      const savedPhone = await getSetting('savedPairingPhone', '');
      const savedIssuedAt = Number(await getSetting('savedPairingIssuedAt', '0')) || 0;
      if (savedCode) {
        global.pairingCode = savedCode;
        pairingCodeIssuedAt = savedIssuedAt || Date.now();
        if (savedPhone) global.pairingPhone = savedPhone;
      }
    }
    const retryAfterSeconds = getLatestPairingCooldownSec(global.pairingPhone);
    const activeError =
      retryAfterSeconds > 0 ? formatCooldownMessage(retryAfterSeconds) : global.pairingError || null;

    res.json({
      code: global.pairingCode || null,
      formattedCode: global.pairingCode ? formatPairingCode(global.pairingCode) : null,
      qrDataUrl: isReg ? null : global.latestQrDataUrl || null,
      phoneNumber: global.pairingPhone || null,
      status: global.botStatus,
      registered: isReg,
      botName: (process.env.BOT_NAME || 'SPIVER BOT').trim(),
      botNumber: sock?.user?.id ? formatLocalNumber(sock.user.id) : null,
      rateLimited: retryAfterSeconds > 0,
      retryAfterSeconds,
      error: activeError,
    });
  });

  app.post('/api/pairing-qr', async (_req, res) => {
    try {
      if (global.botSock?.authState?.creds?.registered && global.botStatus === 'online') {
        return res.json({
          success: true,
          registered: true,
          qrDataUrl: null,
          status: global.botStatus,
        });
      }

      if (!global.botSock || global.botStatus === 'offline' || !global.latestQrDataUrl) {
        const oldSock = global.botSock;
        global.botSock = null;
        if (oldSock) {
          try {
            oldSock.end(undefined);
          } catch {
            // ignore
          }
        }
        if (fs.existsSync(SESSION_DIR)) {
          fs.rmSync(SESSION_DIR, { recursive: true, force: true });
        }
        global.latestQrDataUrl = null;
        isStarting = false;
        await startBot();
        await waitForPairingReady(20000);
      }

      return res.json({
        success: true,
        registered: false,
        qrDataUrl: global.latestQrDataUrl || null,
        status: global.botStatus,
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Gagal memuat QR Code WhatsApp.',
      });
    }
  });

  app.post('/api/pairing', async (req, res) => {
    const cleanNumber = normalizePhone(req.body?.phoneNumber || '');
    if (!cleanNumber || cleanNumber.length < 9 || cleanNumber.length > 15) {
      return res.status(400).json({
        success: false,
        error: 'Masukkan nomor WhatsApp yang valid (contoh: 6285743794723 atau 085743794723).',
      });
    }

    // Jika bot sudah terhubung, langsung infokan ke user
    if (global.botSock?.authState?.creds?.registered && global.botStatus === 'online') {
      return res.json({
        success: true,
        registered: true,
        code: null,
        formattedCode: null,
        qrDataUrl: null,
        phoneNumber: cleanNumber,
        status: global.botStatus,
        message: 'Bot sudah terhubung ke WhatsApp!',
      });
    }

    // Cegah double-klik tidak sengaja (< 10 detik) agar tidak terkena rate-overlimit; setelah 10 detik bisa minta kode baru jika diinginkan
    const isRecentDoubleClick =
      Boolean(global.pairingCode) &&
      global.pairingPhone === cleanNumber &&
      Date.now() - pairingCodeIssuedAt < 10000 &&
      global.botSock &&
      global.botStatus !== 'offline';
    if (isRecentDoubleClick) {
      return res.json({
        success: true,
        registered: false,
        cached: true,
        code: global.pairingCode,
        formattedCode: formatPairingCode(global.pairingCode),
        qrDataUrl: global.latestQrDataUrl || null,
        phoneNumber: cleanNumber,
        status: global.botStatus,
      });
    }

    // Cek masa jeda rate-limit sebelum menyentuh server WhatsApp
    const cooldownSec = getPhoneCooldownRemainingSec(cleanNumber);
    if (cooldownSec > 0) {
      const msg = formatCooldownMessage(cooldownSec);
      global.pairingError = msg;
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfterSeconds: cooldownSec,
        code: global.pairingCode || null,
        formattedCode: global.pairingCode ? formatPairingCode(global.pairingCode) : null,
        qrDataUrl: global.latestQrDataUrl || null,
        error: msg,
      });
    }

    // Deduplikasi klik ganda / permintaan paralel untuk nomor yang sama
    if (pairingInFlightPromise) {
      if (pairingInFlightPhone === cleanNumber) {
        try {
          const result = await pairingInFlightPromise;
          return res.status(result.httpStatus || 200).json(result.body);
        } catch (err) {
          return res.status(500).json({
            success: false,
            error: err?.message || 'Gagal meminta kode pairing',
          });
        }
      }
      await pairingInFlightPromise.catch(() => {});
    }

    pairingInFlightPhone = cleanNumber;
    pairingInFlightPromise = (async () => {
      try {
        global.pairingPhone = cleanNumber;
        global.pairingError = null;

        // Bersihkan socket lama atau session unregistered yang sudah berumur >35 detik agar keypair selalu fresh
        const socketStale = pairingSocketReadyAt > 0 && Date.now() - pairingSocketReadyAt > 35000;
        if (!global.botSock || global.botStatus === 'offline' || (!socketReadyForPairing && !isStarting) || socketStale) {
          const oldSock = global.botSock;
          global.botSock = null;
          if (oldSock) {
            try {
              oldSock.end(undefined);
            } catch {
              // ignore
            }
          }
          if (fs.existsSync(SESSION_DIR)) {
            const credsPath = path.join(SESSION_DIR, 'creds.json');
            let isReg = false;
            try {
              if (fs.existsSync(credsPath)) {
                isReg = JSON.parse(fs.readFileSync(credsPath, 'utf8'))?.registered === true;
              }
            } catch {
              isReg = false;
            }
            if (!isReg) {
              fs.rmSync(SESSION_DIR, { recursive: true, force: true });
            }
          }
          global.latestQrDataUrl = null;
          pairingSocketReadyAt = 0;
          isStarting = false;
          await startBot();
        }

        // Tunggu sampai handshake Noise dengan WhatsApp server selesai (event 'qr')
        await waitForPairingReady(25000);
        await new Promise((r) => setTimeout(r, 350));

        const sock = global.botSock;
        if (!sock) {
          throw new Error('Socket WhatsApp tidak tersedia.');
        }

        const code = await sock.requestPairingCode(cleanNumber);
        const nowIssued = Date.now();
        global.pairingCode = code;
        pairingCodeIssuedAt = nowIssued;
        global.pairingError = null;
        await setSetting('savedPairingCode', code).catch(() => {});
        await setSetting('savedPairingPhone', cleanNumber).catch(() => {});
        await setSetting('savedPairingIssuedAt', String(nowIssued)).catch(() => {});
        const formattedCode = formatPairingCode(code);
        console.log('KODE PAIRING KAMU:', formattedCode, 'untuk nomor:', cleanNumber);

        return {
          httpStatus: 200,
          body: {
            success: true,
            registered: false,
            code,
            formattedCode,
            qrDataUrl: global.latestQrDataUrl || null,
            phoneNumber: cleanNumber,
            status: global.botStatus,
          },
        };
      } catch (err) {
        if (isRateLimitError(err)) {
          pairingCooldownByPhone.set(cleanNumber, Date.now() + PAIRING_RATE_LIMIT_COOLDOWN_MS);
          const retryAfterSeconds = getPhoneCooldownRemainingSec(cleanNumber);
          const msg = formatCooldownMessage(retryAfterSeconds);
          global.pairingError = msg;
          console.warn(
            `[API /pairing] WhatsApp rate limit tercapai untuk ${cleanNumber}, jeda ${retryAfterSeconds} detik.`
          );
          return {
            httpStatus: 429,
            body: {
              success: false,
              rateLimited: true,
              retryAfterSeconds,
              code: global.pairingCode || null,
              formattedCode: global.pairingCode ? formatPairingCode(global.pairingCode) : null,
              qrDataUrl: global.latestQrDataUrl || null,
              error: msg,
            },
          };
        }

        const errMsg = err?.message || 'Gagal meminta kode pairing';
        console.warn('[API /pairing] gagal:', errMsg);
        global.pairingError = errMsg;
        return {
          httpStatus: 500,
          body: {
            success: false,
            code: global.pairingCode || null,
            formattedCode: global.pairingCode ? formatPairingCode(global.pairingCode) : null,
            qrDataUrl: global.latestQrDataUrl || null,
            error: errMsg,
          },
        };
      } finally {
        pairingInFlightPromise = null;
        pairingInFlightPhone = '';
      }
    })();

    const result = await pairingInFlightPromise;
    return res.status(result.httpStatus || 200).json(result.body);
  });

  app.post('/api/reset-session', async (_req, res) => {
    try {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      const oldSock = global.botSock;
      global.botSock = null;
      if (oldSock) {
        await oldSock.logout().catch(() => {});
        try {
          oldSock.end(undefined);
        } catch {
          // ignore
        }
      }
      if (fs.existsSync(SESSION_DIR)) {
        fs.rmSync(SESSION_DIR, { recursive: true, force: true });
      }
      global.pairingCode = null;
      global.latestQrDataUrl = null;
      pairingCodeIssuedAt = 0;
      await setSetting('savedPairingCode', '').catch(() => {});
      await setSetting('savedPairingPhone', '').catch(() => {});
      await setSetting('savedPairingIssuedAt', '0').catch(() => {});
      pairingSocketReadyAt = 0;
      envAutoPairAttempted = false;
      pairingCooldownByPhone.clear();
      global.botStatus = 'offline';
      global.pairingError = null;
      socketReadyForPairing = false;
      isStarting = false;
      await startBot();
      res.json({ success: true, message: 'Session direset. Silakan minta kode pairing baru atau scan QR Code di bawah.' });
    } catch (err) {
      res.status(500).json({ success: false, error: err?.message || 'Gagal reset session' });
    }
  });

  app.get('/qr', (_req, res) => {
    res.redirect('/pairing');
  });
}

// ==========================================
// JALANKAN STANDALONE SAAT `node bot/index.js`
// ==========================================
const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  const app = express();
  app.use(express.static(WEB_DIR));
  mountBotRoutes(app);

  app.get('/pairing', (_req, res) => {
    res.sendFile(path.join(WEB_DIR, 'index.html'));
  });

  app.get('*', (_req, res) => {
    res.sendFile(path.join(WEB_DIR, 'index.html'));
  });

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SPIVER BOT] Web Dashboard & API aktif di http://localhost:${PORT}`);
    startBot();
  });
}
