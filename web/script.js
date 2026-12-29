const MENUS = {
  utama: `🕸️ WELCOME DI SPIVER BOT

👤 Faiz
☎️ 085854563721
🔥 Unlimited limit
🪙 Unlimited
👑 VIP Owner

DAFTAR MENU SPIVER BOT:
↳ .menu download
↳ .menu game
↳ .menu grup
↳ .menu fun
↳ .menu stiker
↳ .menu random
↳ .menu anonymous
↳ .menu ai
↳ .menu owner`,
  download: `MENU DOWNLOAD
.instagram (link)
.tiktok (link)
.spotify (link)
.youtube (link)
.facebook (link)
.threads (link)
.x (link)
.capcut (link)
.am (link)
.pinterest (link)

Cara pakai: .tiktok <link>
Bisa foto, video, reels, sesuai link yang dikirim.
Tanpa watermark semua.
Untuk video, reply video dengan .toaudio untuk download audionya.`,
  game: `MENU GAME
.uno
.ulartangga
.ww
.family100
.susunkata
.sambungkata
.truthordare
.akinator
.caklontong
.ludo
.abclimadasar
.mejikuhibiniu
.monopoli
.tebakkpop
.tebaklagukpop
.tebaklagu
.tebaknegara
.tebakkota
.tebakanime
.tebakbom
.tebakbendera
.tebakgambar
.tebakhewan
.tebakaktorindo

Menang game = +50 coin
Kalah = +1 coin
Jawab langsung di chat, ketik .nyerah kalau menyerah.`,
  grup: `MENU GRUP
.afk
.kick
.ban
.mute
.setwelcome <teks>
.setleft <teks>
.enable setwelcome
.disable setwelcome
.add
.acc
.absen
.cekabsen
.mulaiabsen
.open
.close
.setdeskripsi
.setprofilgrup
.setnamagrup
.unmute
.unban
.linkgrup
.listadmin
.revoke
.tagall
.tagme
.me
.tagadmin
.upswgc
.totalchatgrup
.totalmember
.totaladmin
.sider
.keluargrup
.infogrup
.enable antitagsw
.disable antitagsw
.enable antilink
.disable antilink
.enable antibadword
.disable antibadword
.enable antifoto
.disable antifoto
.enable antistiker
.disable antistiker
.enable antivideo
.disable antivideo
.antinsfw
.cekidgrup
.ceksewa
.clearchatgrup
.daftarultah
.hidetag
.listbadword
.pinchat
.unpinchat`,
  fun: `MENU FUN
.jadian
.coupletoday
.cekkhodam
.santet
.siapakahaku
.roasting
.alay @user
.couplegc
.listcouplegc
.tarot
.artinama
.ramalancinta
.ramalanjodoh
.zodiak
.vip`,
  stiker: `MENU STIKER
.brat
.bratvid
.qc
.telestiker
.stikerip
.emojimix
.stiker
.aistiker <prompt>
.wm
.toimage
.saudio
.saudio crop
.saudio full
.attp
.ttp`,
  random: `MENU RANDOM
.view
.pinchat
.unpinchat
.tfcoin
.daily
.menfess
.balas
.tukervip
.upch`,
  anonymous: `MENU ANONYMOUS
.start
.leave
.stop
.next

Sistemnya kaya bot anonymous di Telegram.
Khusus chat pribadi bot aja.
Ketik .start untuk cari pasangan, chat kamu diteruskan tanpa nama.
Ketik .leave / .stop untuk berhenti, .next untuk ganti pasangan.`,
  ai: `MENU AI
.toanime
.buatlagu
.ngobrolai
.aifoto <prompt>`,
  owner: `MENU OWNER FAIZ
.addvip @user
.addsewa
.delsewa
.broadcastpribadi
.broadcastgrup
.delvip
.addcoin
.anticallbot
.enable botpribadi
.disable botpribadi
.accminch`,
  buy: `MENU BUY
.buyprem
.buyvip
.tukervip
.buybalance
.buylimit
.buycoin`,
};

const STORAGE_KEY = 'spiver_bot_api_base';
let currentCode = null;
let pairingCooldownSec = 0;
let pairingCooldownTimer = null;

function syncPairingButtonState(isBusy = false) {
  const btn = document.getElementById('btnRequestPairing');
  if (!btn) return;
  if (isBusy) {
    btn.disabled = true;
    btn.textContent = 'Memproses...';
  } else if (pairingCooldownSec > 0) {
    btn.disabled = true;
    btn.textContent = `Tunggu ${pairingCooldownSec}d`;
  } else {
    btn.disabled = false;
    btn.textContent = 'Minta Kode Pairing';
  }
}

function setPairingCooldown(seconds) {
  pairingCooldownSec = Math.max(0, Number(seconds) || 0);
  if (pairingCooldownTimer) {
    clearInterval(pairingCooldownTimer);
    pairingCooldownTimer = null;
  }
  syncPairingButtonState(false);
  if (pairingCooldownSec > 0) {
    pairingCooldownTimer = setInterval(() => {
      pairingCooldownSec = Math.max(0, pairingCooldownSec - 1);
      syncPairingButtonState(false);
      if (pairingCooldownSec <= 0 && pairingCooldownTimer) {
        clearInterval(pairingCooldownTimer);
        pairingCooldownTimer = null;
      }
    }, 1000);
  }
}

function getApiBase() {
  return (localStorage.getItem(STORAGE_KEY) || '').replace(/\/+$/, '');
}

function apiUrl(path) {
  const base = getApiBase();
  return `${base}${path}`;
}

function showFeedback(msg) {
  const el = document.getElementById('actionFeedback');
  if (el) el.textContent = msg;
}

async function fetchStatusAndPairing() {
  try {
    const [statusRes, pairRes] = await Promise.all([
      fetch(apiUrl('/api/status')),
      fetch(apiUrl('/api/pairing')),
    ]);

    if (statusRes.ok) {
      const s = await statusRes.json();
      const statusEl = document.getElementById('botStatusText');
      if (statusEl) {
        statusEl.textContent = s.status === 'online' ? 'Online' : s.status === 'connecting' ? 'Menghubungkan' : 'Offline';
        statusEl.className = `status-value ${s.status || ''}`;
      }
      document.getElementById('statBotName').textContent = s.botName || 'SPIVER BOT';
      document.getElementById('statBotNumber').textContent = s.botNumber || '-';
      document.getElementById('statTotalUser').textContent = Number(s.totalUser || 0).toLocaleString('id-ID');
      document.getElementById('statTotalGroup').textContent = Number(s.totalGroup || 0).toLocaleString('id-ID');
      document.getElementById('statTotalCoin').textContent = Number(s.totalCoin || 0).toLocaleString('id-ID');
      document.getElementById('botIdentityInline').textContent = `Nama Bot: ${s.botName || 'SPIVER BOT'} · Nomor: ${s.botNumber || '-'}`;

      const tbody = document.getElementById('leaderboardBody');
      if (tbody && Array.isArray(s.topUsers) && s.topUsers.length > 0) {
        tbody.innerHTML = s.topUsers
          .map(
            (u) => `
            <tr>
              <td>${escapeHtml(u.name || u.id)}</td>
              <td>${u.owner ? 'VIP Owner' : u.vip || u.prem ? 'VIP' : 'Member Biasa'}</td>
              <td class="num">${u.level}</td>
              <td class="num">${u.owner ? 'Unlimited' : Number(u.coin || 0).toLocaleString('id-ID')}</td>
            </tr>`
          )
          .join('');
      } else if (tbody) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-row">Belum ada data user tersimpan di database lokal.</td></tr>`;
      }
    }

    if (pairRes.ok) {
      const p = await pairRes.json();
      const codeEl = document.getElementById('pairingCodeDisplay');
      const metaEl = document.getElementById('pairingMeta');
      const copyBtn = document.getElementById('btnCopyCode');
      const qrImg = document.getElementById('pairingQrImg');
      const qrHint = document.getElementById('pairingQrHint');
      const qrWrap = document.getElementById('qrFallbackWrap');

      if (typeof p.retryAfterSeconds === 'number' && p.retryAfterSeconds > 0) {
        setPairingCooldown(p.retryAfterSeconds);
      } else if (!p.rateLimited && pairingCooldownSec > 0) {
        setPairingCooldown(0);
      }

      if (qrWrap && qrImg && qrHint) {
        if (p.registered) {
          qrWrap.classList.add('hidden');
        } else {
          qrWrap.classList.remove('hidden');
          if (p.qrDataUrl) {
            qrImg.src = p.qrDataUrl;
            qrImg.classList.remove('hidden');
            qrHint.textContent = 'Scan QR ini di WhatsApp > Perangkat Tertaut jika kode 8 digit terkena limit.';
          } else {
            qrImg.classList.add('hidden');
            qrHint.textContent = 'Klik "Muat Ulang QR" untuk menampilkan QR Code WhatsApp terbaru.';
          }
        }
      }

      if (p.registered) {
        currentCode = null;
        setPairingCooldown(0);
        codeEl.textContent = 'TERHUBUNG';
        metaEl.textContent = `Perangkat WhatsApp sudah tertaut (${p.botName || 'SPIVER BOT'} · ${p.botNumber || '-'}).`;
        copyBtn.disabled = true;
      } else if (p.formattedCode || p.code) {
        currentCode = p.formattedCode || p.code;
        codeEl.textContent = currentCode;
        metaEl.textContent = `Kode aktif untuk nomor ${p.phoneNumber || '-'}. Segera masukkan di WhatsApp.`;
        copyBtn.disabled = false;
      } else if (p.error) {
        metaEl.textContent = `Kendala: ${p.error}`;
      }
    }
  } catch {
    // Tetap diam saat server bot belum berjalan di origin ini
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.getElementById('pairingForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (pairingCooldownSec > 0) return;

  const input = document.getElementById('phoneInput');
  const codeEl = document.getElementById('pairingCodeDisplay');
  const metaEl = document.getElementById('pairingMeta');
  const copyBtn = document.getElementById('btnCopyCode');

  const phoneNumber = (input.value || '').trim();
  if (!phoneNumber) return;

  syncPairingButtonState(true);
  metaEl.textContent = 'Meminta kode pairing 8 digit dari WhatsApp...';

  try {
    const res = await fetch(apiUrl('/api/pairing'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber }),
    });
    const data = await res.json();

    if (data.qrDataUrl) {
      const qrImg = document.getElementById('pairingQrImg');
      const qrHint = document.getElementById('pairingQrHint');
      if (qrImg) {
        qrImg.src = data.qrDataUrl;
        qrImg.classList.remove('hidden');
      }
      if (qrHint) {
        qrHint.textContent = 'Scan QR ini di WhatsApp > Perangkat Tertaut jika kode 8 digit terkena limit.';
      }
    }

    if (typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0) {
      setPairingCooldown(data.retryAfterSeconds);
    }

    if (!res.ok || !data.success) {
      metaEl.textContent = data.error || 'Gagal mendapatkan kode pairing.';
    } else if (data.registered) {
      setPairingCooldown(0);
      codeEl.textContent = 'TERHUBUNG';
      metaEl.textContent = data.message || 'Bot sudah terhubung ke WhatsApp.';
      copyBtn.disabled = true;
    } else {
      currentCode = data.formattedCode || data.code;
      codeEl.textContent = currentCode;
      metaEl.textContent = data.cached
        ? `Menggunakan kode pairing aktif untuk ${data.phoneNumber}: masukkan di WhatsApp > Perangkat Tertaut.`
        : `KODE PAIRING untuk ${data.phoneNumber}: masukkan di WhatsApp > Perangkat Tertaut.`;
      copyBtn.disabled = false;
    }
  } catch {
    metaEl.textContent = 'Tidak bisa terhubung ke backend bot. Jika membuka dari Vercel, isi URL Railway di bagian bawah.';
  } finally {
    syncPairingButtonState(false);
  }
});

document.getElementById('btnCopyCode')?.addEventListener('click', async () => {
  if (!currentCode) return;
  await navigator.clipboard.writeText(currentCode.replace(/-/g, ''));
  showFeedback(`Kode pairing ${currentCode} disalin.`);
});

document.getElementById('btnRefreshQr')?.addEventListener('click', async () => {
  const btn = document.getElementById('btnRefreshQr');
  const qrImg = document.getElementById('pairingQrImg');
  const qrHint = document.getElementById('pairingQrHint');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Memuat QR...';
  }
  try {
    const res = await fetch(apiUrl('/api/pairing-qr'), { method: 'POST' });
    const data = await res.json();
    if (data.qrDataUrl && qrImg) {
      qrImg.src = data.qrDataUrl;
      qrImg.classList.remove('hidden');
      if (qrHint) qrHint.textContent = 'QR Code diperbarui. Scan lewat WhatsApp > Perangkat Tertaut.';
    } else if (data.registered) {
      fetchStatusAndPairing();
    }
  } catch {
    if (qrHint) qrHint.textContent = 'Gagal memuat QR Code.';
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Muat Ulang QR';
    }
  }
});

document.getElementById('btnResetSession')?.addEventListener('click', async () => {
  const metaEl = document.getElementById('pairingMeta');
  metaEl.textContent = 'Mereset session bot...';
  try {
    const res = await fetch(apiUrl('/api/reset-session'), { method: 'POST' });
    const data = await res.json();
    setPairingCooldown(0);
    document.getElementById('pairingCodeDisplay').textContent = '---- - ----';
    metaEl.textContent = data.message || 'Session berhasil direset.';
    fetchStatusAndPairing();
  } catch {
    metaEl.textContent = 'Gagal mereset session.';
  }
});

document.getElementById('btnRefresh')?.addEventListener('click', fetchStatusAndPairing);

const apiBaseInput = document.getElementById('apiBaseInput');
if (apiBaseInput) {
  apiBaseInput.value = getApiBase();
}

document.getElementById('btnSaveApiBase')?.addEventListener('click', () => {
  const val = (apiBaseInput?.value || '').trim().replace(/\/+$/, '');
  localStorage.setItem(STORAGE_KEY, val);
  showFeedback(val ? `URL backend disimpan: ${val}` : 'Menggunakan origin saat ini.');
  fetchStatusAndPairing();
});

document.getElementById('btnCopyGithub')?.addEventListener('click', async () => {
  const url = 'https://github.com/username/spiver-bot';
  await navigator.clipboard.writeText(url);
  showFeedback(`Link template GitHub disalin: ${url}`);
});

// Tabs Menu Preview
const menuPre = document.getElementById('menuPreview');
if (menuPre) menuPre.textContent = MENUS.utama;

document.getElementById('menuTabs')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  btn.classList.add('active');
  const key = btn.dataset.menu || 'utama';
  if (menuPre) menuPre.textContent = MENUS[key] || MENUS.utama;
});

fetchStatusAndPairing();
setInterval(fetchStatusAndPairing, 5000);
