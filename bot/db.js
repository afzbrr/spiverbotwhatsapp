import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');

const DEFAULT_DB = {
  users: {},
  groups: {},
  group_muted: [],
  group_banned: [],
  absen: [],
  couples: [],
  anonymous_sessions: [],
  game_sessions: [],
  menfess_replies: {},
  settings: {
    botPribadiOnlyPrem: 'false',
    antiCallBot: 'true',
  },
};

function ensureDbFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2), 'utf8');
  }
}

function loadDb() {
  ensureDbFile();
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      users: parsed.users || {},
      groups: parsed.groups || {},
      group_muted: Array.isArray(parsed.group_muted) ? parsed.group_muted : [],
      group_banned: Array.isArray(parsed.group_banned) ? parsed.group_banned : [],
      absen: Array.isArray(parsed.absen) ? parsed.absen : [],
      couples: Array.isArray(parsed.couples) ? parsed.couples : [],
      anonymous_sessions: Array.isArray(parsed.anonymous_sessions) ? parsed.anonymous_sessions : [],
      game_sessions: Array.isArray(parsed.game_sessions) ? parsed.game_sessions : [],
      menfess_replies:
        parsed.menfess_replies && typeof parsed.menfess_replies === 'object' ? parsed.menfess_replies : {},
      settings: { ...DEFAULT_DB.settings, ...(parsed.settings || {}) },
    };
  } catch (err) {
    console.error('[DB] Error reading database.json, resetting default:', err.message);
    return structuredClone(DEFAULT_DB);
  }
}

let db = loadDb();

function persistDb() {
  ensureDbFile();
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

const LIMIT_RESET_INTERVAL_MS = 24 * 60 * 60 * 1000;

function todayDateStr() {
  return new Date().toISOString().slice(0, 10);
}

// ==========================================
// OWNER & USERS (TANPA BALANCE - HANYA COIN & LEVEL)
// ==========================================
export const DEFAULT_OWNER_NUMBERS = ['6285854563721'];

export function normalizeOwnerPhone(raw = '') {
  let digits = String(raw).split('@')[0].split(':')[0].replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  }
  return digits;
}

export function getOwnerNumbers() {
  const envOwners = String(process.env.OWNER_NUMBER || '')
    .split(',')
    .map((n) => normalizeOwnerPhone(n))
    .filter(Boolean);
  return [...new Set([...DEFAULT_OWNER_NUMBERS, ...envOwners])];
}

export function isOwnerNumber(jidOrPhone = '') {
  const num = normalizeOwnerPhone(jidOrPhone);
  if (!num) return false;
  return getOwnerNumbers().includes(num);
}

export function isUserVip(user, jid = '') {
  return isOwnerNumber(jid || user?.id || '') || Boolean(user?.vip) || Boolean(user?.prem);
}

export function lookupUserByJid(jid = '') {
  if (!jid) return null;
  if (db.users[jid]) return db.users[jid];
  if (!String(jid).endsWith('@lid')) {
    const digits = normalizeOwnerPhone(jid);
    if (digits) {
      return db.users[`${digits}@s.whatsapp.net`] || null;
    }
  }
  return null;
}

export async function getUser(jid, pushName = '', options = {}) {
  const now = Date.now();
  const today = todayDateStr();
  const isOwner = Boolean(options?.isOwner) || isOwnerNumber(jid);
  const aliasJids = Array.isArray(options?.aliasJids)
    ? [...new Set(options.aliasJids.filter((a) => a && a !== jid))]
    : [];
  let user = db.users[jid];

  const findLinkedVipAlias = () => {
    for (const aJid of aliasJids) {
      const aUser = db.users[aJid];
      if (!aUser) continue;
      const expiryOk =
        !aUser.prem_until ||
        (!Number.isNaN(new Date(aUser.prem_until).getTime()) &&
          new Date(aUser.prem_until).getTime() > now);
      if ((aUser.prem || aUser.vip) && expiryOk) {
        return aUser;
      }
    }
    for (const u of Object.values(db.users)) {
      if (!u || u.id === jid) continue;
      if (u.linked_jid === jid || (aliasJids.length && aliasJids.includes(u.linked_jid))) {
        const expiryOk =
          !u.prem_until ||
          (!Number.isNaN(new Date(u.prem_until).getTime()) &&
            new Date(u.prem_until).getTime() > now);
        if ((u.prem || u.vip) && expiryOk) {
          return u;
        }
      }
    }
    return null;
  };

  const findLinkedChannelVerified = () => {
    for (const aJid of aliasJids) {
      if (db.users[aJid]?.channel_verified) return true;
    }
    for (const u of Object.values(db.users)) {
      if (!u || u.id === jid || !u.channel_verified) continue;
      if (u.linked_jid === jid || (aliasJids.length && aliasJids.includes(u.linked_jid))) {
        return true;
      }
    }
    return false;
  };

  if (!user) {
    const aliasVip = !isOwner ? findLinkedVipAlias() : null;
    const aliasChannelVerified = isOwner || findLinkedChannelVerified();
    user = {
      id: jid,
      name: pushName || jid.split('@')[0],
      push_name: pushName || '',
      limit_count: isOwner ? 999999 : 100,
      private_limit_count: isOwner ? 999999 : 30,
      last_reset: today,
      limit_reset_at: now + LIMIT_RESET_INTERVAL_MS,
      last_daily: null,
      last_daily_at: null,
      coin: aliasVip ? Math.max(50, aliasVip.coin || 50) : 50,
      level: aliasVip ? Math.max(1, aliasVip.level || 1) : 1,
      prem: isOwner || Boolean(aliasVip),
      vip: isOwner || Boolean(aliasVip),
      prem_until: isOwner ? null : aliasVip?.prem_until || null,
      linked_jid: aliasVip?.id || aliasJids[0] || null,
      vip_expired_pending_notif: false,
      channel_verified: aliasChannelVerified,
      channel_verified_at: isOwner ? new Date().toISOString() : null,
      afk_reason: null,
      is_banned: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    db.users[jid] = user;
    persistDb();
    return user;
  }

  let dirty = false;

  if (isOwner) {
    if (
      !user.prem ||
      !user.vip ||
      user.prem_until !== null ||
      user.is_banned ||
      user.vip_expired_pending_notif ||
      !user.channel_verified
    ) {
      user.prem = true;
      user.vip = true;
      user.prem_until = null;
      user.vip_expired_pending_notif = false;
      user.channel_verified = true;
      user.is_banned = false;
      dirty = true;
    }
  } else {
    if (Boolean(user.prem) !== Boolean(user.vip)) {
      const isVipFlag = Boolean(user.prem || user.vip);
      user.prem = isVipFlag;
      user.vip = isVipFlag;
      dirty = true;
    }
    if (!user.prem && !user.vip) {
      const aliasVip = findLinkedVipAlias();
      if (aliasVip) {
        user.prem = true;
        user.vip = true;
        user.prem_until = aliasVip.prem_until || null;
        user.vip_expired_pending_notif = false;
        user.linked_jid = aliasVip.id;
        dirty = true;
      }
    }
    if (!user.channel_verified && findLinkedChannelVerified()) {
      user.channel_verified = true;
      dirty = true;
    }
  }

  if (user.private_limit_count === undefined || user.private_limit_count === null) {
    user.private_limit_count = isOwner ? 999999 : 30;
    dirty = true;
  }

  const resetAt = Number(user.limit_reset_at || 0);
  if (!resetAt) {
    // Migrasi dari format tanggal lama ke siklus 24 jam penuh
    if (user.last_reset && user.last_reset !== today) {
      user.limit_count = isOwner ? 999999 : 100;
      user.private_limit_count = isOwner ? 999999 : 30;
      user.last_reset = today;
    }
    user.limit_reset_at = now + LIMIT_RESET_INTERVAL_MS;
    dirty = true;
  } else if (now >= resetAt) {
    user.limit_count = isOwner ? 999999 : 100;
    user.private_limit_count = isOwner ? 999999 : 30;
    user.last_reset = today;
    user.limit_reset_at = now + LIMIT_RESET_INTERVAL_MS;
    dirty = true;
  }

  if (!isOwner && (user.prem || user.vip) && user.prem_until) {
    const expiry = new Date(user.prem_until);
    if (!Number.isNaN(expiry.getTime()) && expiry.getTime() <= now) {
      user.prem = false;
      user.vip = false;
      user.prem_until = null;
      user.vip_expired_pending_notif = true;
      dirty = true;
    }
  }

  if (pushName && pushName !== user.push_name) {
    user.push_name = pushName;
    if (!user.name) user.name = pushName;
    dirty = true;
  }

  if (dirty) {
    user.updated_at = new Date().toISOString();
    db.users[jid] = user;
    persistDb();
  }

  return user;
}

export async function saveUser(jid, updates) {
  const user = await getUser(jid);
  const { balance: _ignored, aliasJids: _aliases, ...safeUpdates } = updates || {};
  const isOwner = isOwnerNumber(jid);
  const updated = {
    ...user,
    ...safeUpdates,
    ...(isOwner ? { prem: true, vip: true, prem_until: null, channel_verified: true, is_banned: false } : {}),
    updated_at: new Date().toISOString(),
  };
  db.users[jid] = updated;

  // Sinkronkan status VIP & verifikasi saluran jika user punya pasangan PN/LID di db.users
  const hasVipChange =
    Object.prototype.hasOwnProperty.call(safeUpdates, 'prem') ||
    Object.prototype.hasOwnProperty.call(safeUpdates, 'vip');
  const hasChannelChange = Object.prototype.hasOwnProperty.call(safeUpdates, 'channel_verified');

  if (!isOwner && (hasVipChange || hasChannelChange)) {
    for (const [otherJid, otherUser] of Object.entries(db.users)) {
      if (!otherUser || otherJid === jid) continue;
      if (otherUser.linked_jid === jid || updated.linked_jid === otherJid) {
        db.users[otherJid] = {
          ...otherUser,
          ...(hasVipChange
            ? {
                prem: Boolean(updated.prem),
                vip: Boolean(updated.vip),
                prem_until: updated.prem_until ?? null,
                vip_expired_pending_notif: false,
              }
            : {}),
          ...(hasChannelChange
            ? {
                channel_verified: Boolean(updated.channel_verified),
                channel_verified_at: updated.channel_verified_at ?? otherUser.channel_verified_at ?? null,
              }
            : {}),
          updated_at: updated.updated_at,
        };
      }
    }
  }

  persistDb();
  return updated;
}

export async function useLimit(jid, options = {}) {
  const isOwner = Boolean(options?.isOwner) || isOwnerNumber(jid);
  const isGroup = options?.isGroup !== undefined ? Boolean(options.isGroup) : true;
  const cost = Math.max(1, Number(options?.cost || 1));
  const user = await getUser(jid, '', { isOwner, aliasJids: options?.aliasJids });
  const limitField = isGroup ? 'limit_count' : 'private_limit_count';
  const maxDaily = isGroup ? 100 : 30;

  if (isOwner || user.prem || user.vip) {
    // VIP & Owner mendapatkan limit unlimited serta bonus +2 coin per perintah
    const newCoin = (user.coin || 0) + 2;
    const newLevel = Math.max(user.level || 1, Math.floor(newCoin / 500) + 1);
    const updated = await saveUser(jid, {
      coin: newCoin,
      level: newLevel,
      ...(isOwner ? { prem: true, vip: true, prem_until: null } : {}),
    });
    return { ok: true, unlimited: true, cost: 0, limitField, maxDaily, isGroup, user: updated };
  }

  const currentLimit = Number(user[limitField] ?? maxDaily);
  if (currentLimit < cost) {
    return { ok: false, unlimited: false, needed: cost, remaining: currentLimit, limitField, maxDaily, isGroup, user };
  }

  const nextLimit = currentLimit - cost;
  const nextCoin = (user.coin || 0) + 1;
  const nextLevel = Math.max(user.level || 1, Math.floor(nextCoin / 500) + 1);

  const updated = await saveUser(jid, {
    [limitField]: nextLimit,
    coin: nextCoin,
    level: nextLevel,
  });

  return { ok: true, unlimited: false, cost, remaining: nextLimit, limitField, maxDaily, isGroup, user: updated };
}

export async function addCoin(jid, amount, options = {}) {
  const user = await getUser(jid, '', { aliasJids: options?.aliasJids });
  const isVip = isUserVip(user, jid);
  const baseAmount = Number(amount || 0);
  const awarded = options?.applyVipBonus && isVip && baseAmount > 0 ? baseAmount * 2 : baseAmount;
  const nextCoin = Math.max(0, (user.coin || 0) + awarded);
  const nextLevel = Math.max(user.level || 1, Math.floor(nextCoin / 500) + 1);

  const saved = await saveUser(jid, { coin: nextCoin, level: nextLevel });
  return { ...saved, lastAwarded: awarded, isVipBonus: Boolean(options?.applyVipBonus && isVip) };
}

export async function claimDailyBonus(jid, options = {}) {
  const now = Date.now();
  const today = todayDateStr();
  const isOwner = Boolean(options?.isOwner) || isOwnerNumber(jid);
  const user = await getUser(jid, '', { isOwner, aliasJids: options?.aliasJids });
  const isVip = isOwner || isUserVip(user, jid);

  const lastDailyAt = Number(user.last_daily_at || 0);
  if (lastDailyAt > 0) {
    const elapsed = now - lastDailyAt;
    if (elapsed < LIMIT_RESET_INTERVAL_MS) {
      return { already: true, remainingMs: LIMIT_RESET_INTERVAL_MS - elapsed, isVip, user };
    }
  } else if (user.last_daily === today) {
    return { already: true, remainingMs: LIMIT_RESET_INTERVAL_MS, isVip, user };
  }

  const bonusCoin = isVip ? 75 : 15;
  const nextCoin = (user.coin || 0) + bonusCoin;
  const nextLevel = Math.max(user.level || 1, Math.floor(nextCoin / 500) + 1);

  const updated = await saveUser(jid, {
    last_daily: today,
    last_daily_at: now,
    coin: nextCoin,
    level: nextLevel,
  });
  return { already: false, isVip, bonusCoin, user: updated };
}

export async function getAllUsers() {
  return Object.values(db.users);
}

export async function processExpiriesAndResets() {
  const now = Date.now();
  const today = todayDateStr();
  let dirty = false;
  const expiredVipUsers = [];
  const expiredSewaGroups = [];

  for (const [jid, user] of Object.entries(db.users)) {
    if (!user) continue;
    const isOwner = isOwnerNumber(jid);

    const resetAt = Number(user.limit_reset_at || 0);
    if (!resetAt) {
      user.limit_reset_at = now + LIMIT_RESET_INTERVAL_MS;
      dirty = true;
    } else if (now >= resetAt) {
      user.limit_count = isOwner ? 999999 : 100;
      user.private_limit_count = isOwner ? 999999 : 30;
      user.last_reset = today;
      user.limit_reset_at = now + LIMIT_RESET_INTERVAL_MS;
      user.updated_at = new Date().toISOString();
      dirty = true;
    }

    if (!isOwner && (user.prem || user.vip) && user.prem_until) {
      const expiryMs = new Date(user.prem_until).getTime();
      if (!Number.isNaN(expiryMs) && expiryMs <= now) {
        user.prem = false;
        user.vip = false;
        user.prem_until = null;
        if (!jid.endsWith('@lid') || !user.linked_jid || user.linked_jid.endsWith('@lid')) {
          user.vip_expired_pending_notif = true;
        }
        user.updated_at = new Date().toISOString();
        dirty = true;
      }
    }

    if (!isOwner && user.vip_expired_pending_notif) {
      expiredVipUsers.push({ ...user, id: jid });
    }
  }

  for (const [groupId, group] of Object.entries(db.groups)) {
    if (!group) continue;
    if (group.sewa_until) {
      const sewaExpiryMs = new Date(group.sewa_until).getTime();
      if (!Number.isNaN(sewaExpiryMs) && sewaExpiryMs <= now) {
        group.sewa_until = null;
        group.sewa_expired_pending_leave = true;
        group.updated_at = new Date().toISOString();
        dirty = true;
      }
    }
    if (group.sewa_expired_pending_leave) {
      expiredSewaGroups.push({ ...group, id: groupId });
    }
  }

  if (dirty) {
    persistDb();
  }

  return { expiredVipUsers, expiredSewaGroups };
}

export async function clearVipExpiryNotif(jid) {
  const user = db.users[jid];
  let dirty = false;
  if (user && user.vip_expired_pending_notif) {
    user.vip_expired_pending_notif = false;
    user.updated_at = new Date().toISOString();
    dirty = true;
  }
  for (const [otherJid, otherUser] of Object.entries(db.users)) {
    if (!otherUser || otherJid === jid) continue;
    if ((otherUser.linked_jid === jid || user?.linked_jid === otherJid) && otherUser.vip_expired_pending_notif) {
      otherUser.vip_expired_pending_notif = false;
      otherUser.updated_at = new Date().toISOString();
      dirty = true;
    }
  }
  if (dirty) persistDb();
}

export async function clearGroupSewaLeave(groupId) {
  const group = db.groups[groupId];
  if (group && group.sewa_expired_pending_leave) {
    group.sewa_expired_pending_leave = false;
    group.sewa_until = null;
    group.updated_at = new Date().toISOString();
    persistDb();
  }
}

// ==========================================
// GROUPS
// ==========================================
export async function getGroup(groupId, name = '') {
  let group = db.groups[groupId];

  if (!group) {
    group = {
      id: groupId,
      name: name || '',
      welcome_text: 'Selamat datang @user di grup @group!',
      left_text: 'Selamat tinggal @user, sampai jumpa lagi!',
      welcome_on: false,
      close_on: false,
      open_on: false,
      close_text: 'Grup ditutup sementara oleh admin.',
      open_text: 'Grup telah dibuka kembali oleh admin!',
      antilink: false,
      antibadword: false,
      antifoto: false,
      antistiker: false,
      antivideo: false,
      antitagsw: false,
      badwords: ['anjing', 'babi', 'bangsat', 'kontol', 'memek', 'asu', 'tolol', 'goblok'],
      sewa_until: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    db.groups[groupId] = group;
    persistDb();
    return group;
  }

  if (name && name !== group.name) {
    group.name = name;
    group.updated_at = new Date().toISOString();
    db.groups[groupId] = group;
    persistDb();
  }

  return group;
}

export async function saveGroup(groupId, updates) {
  const group = await getGroup(groupId);
  const updated = {
    ...group,
    ...updates,
    updated_at: new Date().toISOString(),
  };
  db.groups[groupId] = updated;
  persistDb();
  return updated;
}

export async function getAllGroups() {
  return Object.values(db.groups);
}

// ==========================================
// MUTE & BAN GRUP
// ==========================================
export async function getActiveMute(groupId, userId) {
  const now = Date.now();
  return (
    db.group_muted.find(
      (m) => m.group_id === groupId && m.user_id === userId && new Date(m.muted_until).getTime() > now
    ) || null
  );
}

export async function muteUser(groupId, userId, mutedUntilIso) {
  await getGroup(groupId);
  db.group_muted = db.group_muted.filter(
    (m) => !(m.group_id === groupId && m.user_id === userId)
  );
  db.group_muted.push({
    id: crypto.randomUUID(),
    group_id: groupId,
    user_id: userId,
    muted_until: mutedUntilIso,
    created_at: new Date().toISOString(),
  });
  persistDb();
  return true;
}

export async function unmuteUser(groupId, userId) {
  db.group_muted = db.group_muted.filter(
    (m) => !(m.group_id === groupId && m.user_id === userId)
  );
  persistDb();
  return true;
}

export async function isGroupBanned(groupId, userId) {
  return db.group_banned.some((b) => b.group_id === groupId && b.user_id === userId);
}

export async function banUser(groupId, userId) {
  if (await isGroupBanned(groupId, userId)) return true;
  db.group_banned.push({
    id: crypto.randomUUID(),
    group_id: groupId,
    user_id: userId,
    created_at: new Date().toISOString(),
  });
  persistDb();
  return true;
}

export async function unbanUser(groupId, userId) {
  db.group_banned = db.group_banned.filter(
    (b) => !(b.group_id === groupId && b.user_id === userId)
  );
  persistDb();
  return true;
}

// ==========================================
// ABSEN
// ==========================================
export async function addAbsen(groupId, userId) {
  const today = todayDateStr();
  const exists = db.absen.some(
    (a) => a.group_id === groupId && a.user_id === userId && a.tanggal === today
  );
  if (exists) return { already: true };

  db.absen.push({
    id: crypto.randomUUID(),
    group_id: groupId,
    user_id: userId,
    tanggal: today,
    created_at: new Date().toISOString(),
  });
  persistDb();
  return { already: false };
}

export async function getAbsenToday(groupId) {
  const today = todayDateStr();
  return db.absen.filter((a) => a.group_id === groupId && a.tanggal === today);
}

export async function clearAbsenToday(groupId) {
  const today = todayDateStr();
  db.absen = db.absen.filter((a) => !(a.group_id === groupId && a.tanggal === today));
  persistDb();
  return true;
}

// ==========================================
// COUPLES
// ==========================================
export async function setCouple(groupId, userA, userB) {
  db.couples = db.couples.filter(
    (c) =>
      !(
        c.group_id === groupId &&
        (c.user_a === userA || c.user_b === userA || c.user_a === userB || c.user_b === userB)
      )
  );
  db.couples.push({
    id: crypto.randomUUID(),
    group_id: groupId,
    user_a: userA,
    user_b: userB,
    created_at: new Date().toISOString(),
  });
  persistDb();
  return true;
}

export async function getCouples(groupId) {
  return db.couples.filter((c) => c.group_id === groupId);
}

// ==========================================
// ANONYMOUS SESSIONS (REAL RANDOM USER-TO-USER CHAT)
// ==========================================
function normalizeAnonCandidates(userIdOrList) {
  const rawList = Array.isArray(userIdOrList) ? userIdOrList : [userIdOrList];
  const out = [];
  for (const item of rawList) {
    const s = String(item || '').trim();
    if (!s) continue;
    if (!out.includes(s)) out.push(s);
  }
  out.sort((a, b) => {
    const aPn = a.endsWith('@s.whatsapp.net') ? 0 : 1;
    const bPn = b.endsWith('@s.whatsapp.net') ? 0 : 1;
    return aPn - bPn;
  });
  return out;
}

function sessionMatchesCandidates(sidePrimary, sideCandidates, queryCandidates) {
  const sideSet = new Set([sidePrimary, ...(Array.isArray(sideCandidates) ? sideCandidates : [])].filter(Boolean));
  return queryCandidates.some((c) => sideSet.has(c));
}

export async function getAnonymousSession(userIdOrList) {
  const candidates = normalizeAnonCandidates(userIdOrList);
  if (!candidates.length) return null;
  return (
    db.anonymous_sessions.find(
      (s) =>
        sessionMatchesCandidates(s.user_a, s.user_a_candidates, candidates) ||
        sessionMatchesCandidates(s.user_b, s.user_b_candidates, candidates)
    ) || null
  );
}

export async function startAnonymousSession(userIdOrList, options = {}) {
  const candidates = normalizeAnonCandidates(userIdOrList);
  const primaryId = candidates[0];
  if (!primaryId) return { status: 'error' };

  // Bersihkan antrean waiting yang sudah sangat usang (> 24 jam)
  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  const beforeLen = db.anonymous_sessions.length;
  db.anonymous_sessions = db.anonymous_sessions.filter((s) => {
    if (s.status !== 'waiting') return true;
    const ts = new Date(s.updated_at || s.created_at || 0).getTime();
    return Number.isNaN(ts) || ts >= cutoffMs;
  });
  if (db.anonymous_sessions.length !== beforeLen) {
    persistDb();
  }

  const current = await getAnonymousSession(candidates);
  if (current) {
    return { status: 'already_in_session', session: current };
  }

  const waitingPool = db.anonymous_sessions.filter(
    (s) =>
      s.status === 'waiting' &&
      s.user_a &&
      !sessionMatchesCandidates(s.user_a, s.user_a_candidates, candidates)
  );

  const avoidPartners = normalizeAnonCandidates(options?.avoidPartners || []);
  const preferredPool = avoidPartners.length
    ? waitingPool.filter((s) => !sessionMatchesCandidates(s.user_a, s.user_a_candidates, avoidPartners))
    : waitingPool;
  const finalPool = preferredPool.length > 0 ? preferredPool : waitingPool;

  if (finalPool.length > 0) {
    // Pasangkan secara ACAK dari user asli yang sedang antre (bukan robot)
    const chosen = finalPool[Math.floor(Math.random() * finalPool.length)];
    chosen.user_b = primaryId;
    chosen.user_b_candidates = candidates;
    chosen.status = 'paired';
    chosen.updated_at = new Date().toISOString();
    persistDb();
    const partnerCandidates = normalizeAnonCandidates([
      chosen.user_a,
      ...(chosen.user_a_candidates || []),
    ]);
    return {
      status: 'paired',
      session: chosen,
      partner: partnerCandidates[0] || chosen.user_a,
      partnerCandidates,
    };
  }

  const created = {
    id: `anon_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    user_a: primaryId,
    user_a_candidates: candidates,
    user_b: null,
    user_b_candidates: [],
    status: 'waiting',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  db.anonymous_sessions.push(created);
  persistDb();
  return { status: 'waiting', session: created };
}

export async function leaveAnonymousSession(userIdOrList) {
  const candidates = normalizeAnonCandidates(userIdOrList);
  const session = await getAnonymousSession(candidates);
  if (!session) return null;

  const isSideA = sessionMatchesCandidates(session.user_a, session.user_a_candidates, candidates);
  const partnerCandidates = isSideA
    ? normalizeAnonCandidates([session.user_b, ...(session.user_b_candidates || [])])
    : normalizeAnonCandidates([session.user_a, ...(session.user_a_candidates || [])]);
  const partner = partnerCandidates[0] || null;

  db.anonymous_sessions = db.anonymous_sessions.filter((s) => s.id !== session.id);
  persistDb();
  return { session, partner, partnerCandidates, wasPaired: session.status === 'paired' };
}

// ==========================================
// GAME SESSIONS
// ==========================================
export async function getActiveGame(chatId) {
  return db.game_sessions.find((g) => g.chat_id === chatId) || null;
}

export async function createGameSession(chatId, playerId, gameType, question, answer) {
  db.game_sessions = db.game_sessions.filter((g) => g.chat_id !== chatId);
  const created = {
    id: crypto.randomUUID(),
    chat_id: chatId,
    player_id: playerId,
    game_type: gameType,
    question,
    answer,
    created_at: new Date().toISOString(),
  };
  db.game_sessions.push(created);
  persistDb();
  return created;
}

export async function deleteGameSession(chatId) {
  db.game_sessions = db.game_sessions.filter((g) => g.chat_id !== chatId);
  persistDb();
  return true;
}

// ==========================================
// MENFESS REPLIES (.menfess & .balas) - DUKUNG 2-ARAH & LID-SAFE
// ==========================================
function menfessKey(jidOrPhone = '') {
  const str = String(jidOrPhone || '').trim();
  if (!str) return '';
  if (str.endsWith('@lid')) {
    return str.split(':')[0];
  }
  if (str.endsWith('@g.us') || str.endsWith('@newsletter')) {
    return str;
  }
  const norm = normalizeOwnerPhone(str);
  return norm ? `${norm}@s.whatsapp.net` : str;
}

export async function saveMenfessSession(recipientJids, senderJids, botMsgId = '') {
  const rList = Array.isArray(recipientJids) ? recipientJids : [recipientJids];
  const sList = Array.isArray(senderJids) ? senderJids : [senderJids];

  const normRecipients = [...new Set(rList.map(menfessKey).filter(Boolean))];
  const normSenders = [...new Set(sList.map(menfessKey).filter(Boolean))];
  if (!normRecipients.length || !normSenders.length) return false;

  const primarySender =
    normSenders.find((j) => j.endsWith('@s.whatsapp.net')) || normSenders[0];

  if (!db.menfess_replies || typeof db.menfess_replies !== 'object') {
    db.menfess_replies = {};
  }

  const payload = {
    sender: primarySender,
    senderCandidates: normSenders,
    recipientCandidates: normRecipients,
    updated_at: new Date().toISOString(),
  };

  for (const rKey of normRecipients) {
    db.menfess_replies[rKey] = payload;
  }
  if (botMsgId) {
    db.menfess_replies[`msg:${botMsgId}`] = payload;
  }

  // Rapikan entri msg:* lama jika terlalu banyak agar database.json tetap ringan
  const msgKeys = Object.keys(db.menfess_replies).filter((k) => k.startsWith('msg:'));
  if (msgKeys.length > 500) {
    for (const oldKey of msgKeys.slice(0, msgKeys.length - 400)) {
      delete db.menfess_replies[oldKey];
    }
  }

  persistDb();
  return true;
}

export async function getMenfessReplyTarget(recipientJids, quotedMsgId = '') {
  if (!db.menfess_replies || typeof db.menfess_replies !== 'object') return null;

  if (quotedMsgId) {
    const byMsg = db.menfess_replies[`msg:${quotedMsgId}`];
    if (byMsg?.sender) {
      return {
        primary: byMsg.sender,
        candidates: Array.isArray(byMsg.senderCandidates) && byMsg.senderCandidates.length
          ? byMsg.senderCandidates
          : [byMsg.sender],
      };
    }
  }

  const rList = Array.isArray(recipientJids) ? recipientJids : [recipientJids];
  const normList = [...new Set(rList.map(menfessKey).filter(Boolean))];
  for (const rKey of normList) {
    const entry = db.menfess_replies[rKey];
    if (entry?.sender) {
      return {
        primary: entry.sender,
        candidates: Array.isArray(entry.senderCandidates) && entry.senderCandidates.length
          ? entry.senderCandidates
          : [entry.sender],
      };
    }
  }
  return null;
}

export async function getLastMenfessSender(recipientJid) {
  const res = await getMenfessReplyTarget(recipientJid);
  return res?.primary || null;
}

// ==========================================
// SETTINGS
// ==========================================
export async function getSetting(key, defaultValue = '') {
  return db.settings[key] ?? defaultValue;
}

export async function setSetting(key, value) {
  db.settings[key] = String(value);
  persistDb();
  return true;
}

// ==========================================
// DASHBOARD STATS
// ==========================================
export async function getDashboardStats() {
  const usersList = Object.values(db.users);
  const groupsList = Object.values(db.groups);
  const totalCoin = usersList.reduce((acc, u) => acc + (Number(u.coin) || 0), 0);
  const topUsers = [...usersList]
    .sort((a, b) => {
      const aOwn = isOwnerNumber(a.id) ? 1 : 0;
      const bOwn = isOwnerNumber(b.id) ? 1 : 0;
      if (aOwn !== bOwn) return bOwn - aOwn;
      return (b.coin || 0) - (a.coin || 0);
    })
    .slice(0, 8)
    .map((u) => ({
      id: u.id,
      name: u.push_name || u.name || u.id.split('@')[0],
      coin: u.coin || 0,
      level: u.level || 1,
      prem: Boolean(u.prem || u.vip),
      vip: Boolean(u.vip || u.prem),
      owner: isOwnerNumber(u.id),
    }));

  return {
    dbEngine: 'Local JSON (data/database.json)',
    dbReady: true,
    totalUser: usersList.length,
    totalGroup: groupsList.length,
    totalCoin,
    topUsers,
  };
}
