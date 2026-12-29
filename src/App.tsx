import React, { useEffect, useState } from 'react';
import { Copy, ExternalLink, RefreshCw, RotateCcw, Smartphone } from 'lucide-react';

interface TopUser {
  id: string;
  name: string;
  coin: number;
  level: number;
  prem: boolean;
  vip?: boolean;
  owner?: boolean;
}

interface BotStatusResponse {
  botName: string;
  botNumber: string;
  status: string;
  registered: boolean;
  pairingCode: string | null;
  pairingPhone: string | null;
  dbEngine?: string;
  dbReady?: boolean;
  totalUser: number;
  totalGroup: number;
  totalCoin: number;
  topUsers: TopUser[];
}

interface PairingResponse {
  success?: boolean;
  cached?: boolean;
  code: string | null;
  formattedCode: string | null;
  qrDataUrl?: string | null;
  phoneNumber: string | null;
  status: string;
  registered: boolean;
  botName: string;
  botNumber: string | null;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
  error?: string | null;
  message?: string;
}

const MENUS: Record<string, { label: string; content: string }> = {
  utama: {
    label: 'Utama',
    content: `🕸️ WELCOME DI SPIVER BOT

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
  },
  download: {
    label: 'Download',
    content: `MENU DOWNLOAD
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
  },
  game: {
    label: 'Game',
    content: `MENU GAME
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
  },
  grup: {
    label: 'Grup',
    content: `MENU GRUP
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
  },
  fun: {
    label: 'Fun',
    content: `MENU FUN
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
  },
  stiker: {
    label: 'Stiker',
    content: `MENU STIKER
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
  },
  random: {
    label: 'Random',
    content: `MENU RANDOM
.view
.pinchat
.unpinchat
.tfcoin
.daily
.menfess
.balas
.tukervip
.upch`,
  },
  anonymous: {
    label: 'Anonymous',
    content: `MENU ANONYMOUS
.start
.leave
.stop
.next

Sistemnya kaya bot anonymous di Telegram.
Khusus chat pribadi bot aja.
Ketik .start untuk cari pasangan, chat kamu diteruskan tanpa nama.
Ketik .leave / .stop untuk berhenti, .next untuk ganti pasangan.`,
  },
  ai: {
    label: 'AI',
    content: `MENU AI
.toanime
.buatlagu
.ngobrolai
.aifoto <prompt>`,
  },
  owner: {
    label: 'Owner',
    content: `MENU OWNER FAIZ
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
  },
  buy: {
    label: 'Buy',
    content: `MENU BUY
.buyprem
.buyvip
.tukervip
.buybalance
.buylimit
.buycoin`,
  },
};

const STORAGE_KEY = 'spiver_bot_api_base';

export default function App() {
  const [apiBase, setApiBase] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(STORAGE_KEY) || '';
  });
  const [apiInput, setApiInput] = useState<string>(apiBase);
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [isRefreshingQr, setIsRefreshingQr] = useState<boolean>(false);
  const [pairingMeta, setPairingMeta] = useState<string>(
    'Masukkan nomor WhatsApp bot di atas untuk mendapatkan kode pairing 8 digit, atau scan QR Code di bawah.'
  );
  const [isRequesting, setIsRequesting] = useState<boolean>(false);
  const [cooldownSec, setCooldownSec] = useState<number>(0);
  const [botStatus, setBotStatus] = useState<BotStatusResponse>({
    botName: 'SPIVER BOT',
    botNumber: '-',
    status: 'offline',
    registered: false,
    pairingCode: null,
    pairingPhone: null,
    dbEngine: 'Local JSON (data/database.json)',
    dbReady: true,
    totalUser: 0,
    totalGroup: 0,
    totalCoin: 0,
    topUsers: [],
  });
  const [activeMenu, setActiveMenu] = useState<string>('utama');
  const [feedback, setFeedback] = useState<string>('');

  const buildUrl = (endpoint: string) => {
    const cleanBase = apiBase.trim().replace(/\/+$/, '');
    return `${cleanBase}${endpoint}`;
  };

  const fetchDashboardData = async () => {
    try {
      const [statusRes, pairRes] = await Promise.all([
        fetch(buildUrl('/api/status')),
        fetch(buildUrl('/api/pairing')),
      ]);

      if (statusRes.ok) {
        const data: BotStatusResponse = await statusRes.json();
        setBotStatus(data);
      }

      if (pairRes.ok) {
        const pair: PairingResponse = await pairRes.json();
        if (typeof pair.retryAfterSeconds === 'number' && pair.retryAfterSeconds > 0) {
          setCooldownSec(pair.retryAfterSeconds);
        } else if (!pair.rateLimited) {
          setCooldownSec(0);
        }

        if (pair.qrDataUrl) {
          setQrDataUrl(pair.qrDataUrl);
        } else if (pair.registered) {
          setQrDataUrl(null);
        }

        if (pair.registered) {
          setPairingCode('TERHUBUNG');
          setCooldownSec(0);
          setPairingMeta(
            `Perangkat WhatsApp sudah tertaut (${pair.botName || 'SPIVER BOT'} · ${pair.botNumber || '-'}).`
          );
        } else if (pair.formattedCode || pair.code) {
          setPairingCode(pair.formattedCode || pair.code);
          setPairingMeta(
            `Kode aktif untuk nomor ${pair.phoneNumber || '-'}. Segera masukkan di WhatsApp Anda.`
          );
        } else if (pair.error) {
          setPairingMeta(`Kendala: ${pair.error}`);
        }
      }
    } catch {
      // Menunggu koneksi backend Railway/Express
    }
  };

  useEffect(() => {
    fetchDashboardData();
    const timer = setInterval(fetchDashboardData, 5000);
    return () => clearInterval(timer);
  }, [apiBase]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec > 0]);

  const handleRequestPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRequesting || cooldownSec > 0) return;
    const cleaned = phoneInput.trim();
    if (!cleaned) return;

    setIsRequesting(true);
    setPairingMeta('Meminta kode pairing 8 digit dari server bot...');

    try {
      const res = await fetch(buildUrl('/api/pairing'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: cleaned }),
      });
      const data: PairingResponse = await res.json();
      if (data.qrDataUrl) {
        setQrDataUrl(data.qrDataUrl);
      }
      if (typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0) {
        setCooldownSec(data.retryAfterSeconds);
      }
      if (!res.ok || !data.success) {
        setPairingMeta(data.error || 'Gagal meminta kode pairing.');
      } else if (data.registered) {
        setPairingCode('TERHUBUNG');
        setQrDataUrl(null);
        setCooldownSec(0);
        setPairingMeta(data.message || 'Bot sudah terhubung ke WhatsApp.');
      } else {
        setPairingCode(data.formattedCode || data.code);
        setPairingMeta(
          data.cached
            ? `Menggunakan kode pairing aktif untuk ${data.phoneNumber}. Masukkan di WhatsApp > Perangkat Tertaut.`
            : `Kode pairing untuk ${data.phoneNumber} berhasil dibuat. Masukkan di WhatsApp > Perangkat Tertaut.`
        );
      }
    } catch {
      setPairingMeta(
        'Server bot (node bot/index.js) belum terhubung di origin ini. Jalankan bot di Railway lalu masukkan URL Railway di panel bawah.'
      );
    } finally {
      setIsRequesting(false);
    }
  };

  const handleRefreshQr = async () => {
    setIsRefreshingQr(true);
    try {
      const res = await fetch(buildUrl('/api/pairing-qr'), { method: 'POST' });
      const data = await res.json();
      if (data.registered) {
        setPairingCode('TERHUBUNG');
        setQrDataUrl(null);
      } else if (data.qrDataUrl) {
        setQrDataUrl(data.qrDataUrl);
      }
    } catch {
      setPairingMeta('Gagal memuat QR Code baru.');
    } finally {
      setIsRefreshingQr(false);
    }
  };

  const handleCopyCode = async () => {
    if (!pairingCode || pairingCode === 'TERHUBUNG') return;
    await navigator.clipboard.writeText(pairingCode.replace(/-/g, ''));
    setFeedback(`Kode pairing ${pairingCode} disalin ke clipboard.`);
  };

  const handleResetSession = async () => {
    setPairingMeta('Mereset session bot...');
    try {
      const res = await fetch(buildUrl('/api/reset-session'), { method: 'POST' });
      const data = await res.json();
      setPairingCode(null);
      setQrDataUrl(null);
      setCooldownSec(0);
      setPairingMeta(data.message || 'Session direset.');
      fetchDashboardData();
    } catch {
      setPairingMeta('Gagal mereset session. Pastikan server bot aktif.');
    }
  };

  const handleSaveApiBase = () => {
    const clean = apiInput.trim().replace(/\/+$/, '');
    localStorage.setItem(STORAGE_KEY, clean);
    setApiBase(clean);
    setFeedback(clean ? `URL server bot disetel ke ${clean}` : 'Menggunakan origin lokal.');
  };

  const handleCopyGithub = async () => {
    const repoUrl = 'https://github.com/username/spiver-bot';
    await navigator.clipboard.writeText(repoUrl);
    setFeedback(`Link template repository disalin: ${repoUrl}`);
  };

  const statusLabel =
    botStatus.status === 'online'
      ? 'Online'
      : botStatus.status === 'connecting'
      ? 'Menghubungkan'
      : 'Offline';

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100">
      {/* Top Bar Contract: 3 zones */}
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-8 border-b border-slate-800 px-6 py-4">
        <a href="#pairing" className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          SPIVER BOT
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
          <a href="#pairing" className="hover:text-slate-100 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
            Pairing
          </a>
          <a href="#statistik" className="hover:text-slate-100 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
            Statistik
          </a>
          <a href="#menu" className="hover:text-slate-100 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
            Daftar Menu
          </a>
          <a href="#deploy" className="hover:text-slate-100 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
            Deploy
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={fetchDashboardData}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-100 hover:border-slate-500 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Segarkan Data
          </button>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-8">
        {/* Pairing Panel */}
        <section id="pairing" className="rounded-xl border border-slate-800 bg-[#121722] p-6">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div>
              <p className="mb-1 text-xs font-medium text-slate-400">
                Tautkan Perangkat Tanpa QR Code
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-100 text-balance">
                Pairing WhatsApp Bot via Web
              </h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-400">
                Masukkan nomor WhatsApp yang akan dijadikan bot, lalu masukkan kode pairing 8 digit yang muncul di bawah ke menu Perangkat Tertaut di aplikasi WhatsApp Anda.
              </p>
            </div>

            <div className="text-left sm:text-right">
              <div className="text-xs text-slate-400">Status Bot</div>
              <div
                className={`mt-1 font-mono text-base font-bold tabular-nums ${
                  botStatus.status === 'online'
                    ? 'text-emerald-400'
                    : botStatus.status === 'connecting'
                    ? 'text-amber-400'
                    : 'text-rose-400'
                }`}
              >
                {statusLabel}
              </div>
            </div>
          </div>

          <form onSubmit={handleRequestPairing} className="mt-6">
            <label htmlFor="phone-input" className="mb-2 block text-sm font-medium text-slate-200">
              Nomor WhatsApp Bot
            </label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Smartphone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="phone-input"
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="Contoh: 6285743794723 atau 085743794723"
                  required
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0E14] py-2.5 pl-10 pr-4 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={isRequesting || cooldownSec > 0}
                className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {isRequesting
                  ? 'Memproses...'
                  : cooldownSec > 0
                  ? `Tunggu ${cooldownSec}d`
                  : 'Minta Kode Pairing'}
              </button>
            </div>
          </form>

          {/* Kotak Besar Kode Pairing di Bawah Input */}
          <div className="mt-5 rounded-lg border border-slate-800 bg-[#0B0E14] px-6 py-7 text-center">
            <div className="text-xs font-semibold tracking-widest text-slate-400">
              KODE PAIRING
            </div>
            <div className="my-3 font-mono text-4xl font-bold tracking-[0.18em] text-emerald-400 tabular-nums sm:text-5xl">
              {pairingCode || '---- - ----'}
            </div>
            <p className="mx-auto max-w-xl text-sm text-slate-400">{pairingMeta}</p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
              <span>1. Buka WhatsApp</span>
              <span aria-hidden="true">/</span>
              <span>2. Titik 3 &gt; Perangkat Tertaut</span>
              <span aria-hidden="true">/</span>
              <span>3. Tautkan dengan Nomor Telepon</span>
              <span aria-hidden="true">/</span>
              <span>4. Masukkan kode</span>
            </div>

            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={handleCopyCode}
                disabled={!pairingCode || pairingCode === 'TERHUBUNG'}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin Kode
              </button>
              <button
                type="button"
                onClick={handleRefreshQr}
                disabled={isRefreshingQr || pairingCode === 'TERHUBUNG'}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-700/70 px-4 py-2 text-xs font-semibold text-emerald-300 hover:border-emerald-500 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {isRefreshingQr ? 'Memuat QR...' : 'Muat Ulang QR'}
              </button>
              <button
                type="button"
                onClick={handleResetSession}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-900/60 px-4 py-2 text-xs font-semibold text-rose-400 hover:border-rose-700 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Session
              </button>
            </div>

            {pairingCode !== 'TERHUBUNG' && (
              <div className="mt-6 border-t border-slate-800/80 pt-5">
                <div className="text-xs font-semibold tracking-wider text-slate-400">
                  ATAU SCAN QR CODE WHATSAPP LANGSUNG
                </div>
                {qrDataUrl ? (
                  <div className="mt-3 flex flex-col items-center gap-2">
                    <img
                      src={qrDataUrl}
                      alt="QR Code WhatsApp SPIVER BOT"
                      className="h-44 w-44 rounded-lg border border-slate-700 bg-white p-2"
                    />
                    <p className="text-xs text-slate-400">
                      Jika kode 8 digit terkena batas WhatsApp, langsung scan QR ini lewat Perangkat Tertaut.
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">
                    Klik &quot;Muat Ulang QR&quot; di atas untuk memunculkan QR Code WhatsApp terbaru.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Statistik Bot & Database Lokal */}
        <section id="statistik" className="rounded-xl border border-slate-800 bg-[#121722] p-6">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-100">Ringkasan Bot &amp; Database</h2>
            <span className="text-xs text-slate-400">
              {botStatus.botName} · {botStatus.botNumber} · {botStatus.dbEngine || 'Database JSON Lokal'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-lg border border-slate-800 bg-[#0B0E14] p-4">
              <div className="text-xs text-slate-400">Nama Bot</div>
              <div className="mt-1 truncate text-base font-bold text-slate-100">{botStatus.botName}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0B0E14] p-4">
              <div className="text-xs text-slate-400">Nomor Bot</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-100 tabular-nums">
                {botStatus.botNumber}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0B0E14] p-4">
              <div className="text-xs text-slate-400">Total User</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-100 tabular-nums">
                {botStatus.totalUser.toLocaleString('id-ID')}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0B0E14] p-4">
              <div className="text-xs text-slate-400">Total Grup</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-100 tabular-nums">
                {botStatus.totalGroup.toLocaleString('id-ID')}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0B0E14] p-4 col-span-2 sm:col-span-1">
              <div className="text-xs text-slate-400">Total Coin</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-400 tabular-nums">
                {botStatus.totalCoin.toLocaleString('id-ID')}
              </div>
            </div>
          </div>

          <div className="mt-6 overflow-x-auto">
            <h3 className="mb-3 text-sm font-semibold text-slate-300">Peringkat Coin Terbanyak</h3>
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-left text-xs text-slate-400">
                  <th className="py-2.5 pr-4 font-semibold">Pengguna</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Level</th>
                  <th className="py-2.5 pl-4 text-right font-semibold">Coin</th>
                </tr>
              </thead>
              <tbody>
                {botStatus.topUsers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-xs text-slate-500">
                      Belum ada data user tersimpan di database lokal (data/database.json).
                    </td>
                  </tr>
                ) : (
                  botStatus.topUsers.map((u) => (
                    <tr key={u.id} className="border-b border-slate-800/70 hover:bg-slate-900/40">
                      <td className="py-2.5 pr-4 font-medium text-slate-200">{u.name}</td>
                      <td className="py-2.5 px-4 text-slate-400">
                        {u.owner ? 'VIP Owner' : u.vip || u.prem ? 'VIP' : 'Member Biasa'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                        {u.level}
                      </td>
                      <td className="py-2.5 pl-4 text-right font-mono tabular-nums font-semibold text-emerald-400">
                        {u.owner ? 'Unlimited' : u.coin.toLocaleString('id-ID')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Daftar Menu Explorer */}
        <section id="menu" className="rounded-xl border border-slate-800 bg-[#121722] p-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-100">Daftar Menu SPIVER BOT</h2>
            <span className="text-xs text-slate-400">
              Pakai perintah +1 coin · Menang game +50 coin · Kalah +1 coin
            </span>
          </div>

          <div className="mb-4 flex flex-wrap gap-2">
            {Object.entries(MENUS).map(([key, item]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveMenu(key)}
                className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeMenu === key
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-800 bg-[#0B0E14] text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-[#0B0E14] p-4 font-mono text-xs leading-relaxed text-slate-200">
            {MENUS[activeMenu]?.content}
          </pre>
        </section>

        {/* Konfigurasi Railway & Tautan Deploy */}
        <section id="deploy" className="rounded-xl border border-slate-800 bg-[#121722] p-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-100">Koneksi Railway &amp; Tautan Deploy</h2>
            <span className="text-xs text-slate-400">
              Stiker otomatis ber-WM: SPIVER BOT ON WHATSAPP (nomor bot)
            </span>
          </div>

          <div className="mb-5">
            <label htmlFor="api-base-input" className="mb-2 block text-xs font-medium text-slate-300">
              URL Backend Bot Railway (isi jika dashboard di-host di Vercel)
            </label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                id="api-base-input"
                type="url"
                value={apiInput}
                onChange={(e) => setApiInput(e.target.value)}
                placeholder="https://spiver-bot.up.railway.app"
                className="flex-1 rounded-lg border border-slate-700 bg-[#0B0E14] px-4 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveApiBase}
                className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-100 hover:border-slate-500 whitespace-nowrap shrink-0"
              >
                Simpan URL
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleCopyGithub}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-100 hover:border-slate-500 whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Link GitHub
            </button>
            <a
              href="https://railway.app/dashboard"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-100 hover:border-slate-500 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Buka Railway
            </a>
            <a
              href="https://vercel.com/dashboard"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-100 hover:border-slate-500 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Buka Vercel
            </a>
          </div>

          {feedback && <p className="mt-3 text-xs text-emerald-400">{feedback}</p>}
        </section>
      </main>
    </div>
  );
}
