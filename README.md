# SPIVER BOT — Bot WhatsApp Grup Iseng

Project lengkap **SPIVER BOT** dalam 1 repository:
- **Bot WhatsApp (`bot/`)**: Baileys Multi-Device dengan **Pairing Code via Web** (tanpa QR code), sistem **Coin & Level**, Game Tebak-tebakan, Downloader tanpa watermark + `.toaudio`, Stiker dengan WM otomatis (`nama bot on whatsapp - nomor bot`), Anonymous Chat, Manajemen Grup, dan Gemini AI.
- **Database Lokal (`data/database.json`)**: Penyimpanan JSON persisten otomatis tanpa perlu setup database eksternal.
- **Web Dashboard (`web/`)**: Dashboard dark mode untuk memasukkan nomor HP bot dan menampilkan **Kode Pairing 8 Digit**, statistik user/grup/coin, serta preview menu — siap deploy di **Vercel** atau diakses langsung dari **Railway**.

---

## Struktur Project

```text
spiver-bot/
├── bot/
│   ├── index.js        # Server Express, Baileys socket, Pairing API & command handler
│   ├── menus.js        # Semua teks menu resmi SPIVER BOT
│   ├── db.js           # Database JSON persisten otomatis (data/database.json)
│   ├── games.js        # Logika game tebak-tebakan (+50 coin menang, +1 coin kalah)
│   ├── downloader.js   # Downloader IG/TikTok/YT/Spotify/dll tanpa watermark + .toaudio
│   └── sticker.js      # Pembuat stiker WebP & injector EXIF WM nama+nomor bot
├── web/
│   ├── index.html      # Halaman dashboard & pairing code via web
│   ├── style.css       # Styling dark mode
│   └── script.js       # Logika request pairing code & polling statistik
├── server.ts           # Full-stack dev server (Express + Baileys + Vite)
├── railway.json        # Konfigurasi startCommand Railway
├── vercel.json         # Konfigurasi rewrite ke folder web/ untuk Vercel
├── .env.example        # Contoh environment variables
├── .gitignore
└── package.json
```

---

## Panduan Instalasi & Deploy Lengkap

### 1. Clone Repository & Install Dependencies
```bash
git clone https://github.com/username/spiver-bot.git
cd spiver-bot
npm install
```

### 2. Konfigurasi `.env`
Duplikat `.env.example` menjadi `.env`, lalu isi sesuai kebutuhan:
- `OWNER_NUMBER=6285854563721` (nomor WhatsApp pemilik bot, default Faiz otomatis VIP & Unlimited)
- `GEMINI_API_KEY=...` (untuk `.ngobrolai`, `.buatlagu`, `.aifoto`, `.toanime`, `.aistiker`)
- `DOWNLOADER_API_KEY=...` (API key untuk downloader)
- `PHONE_NUMBER=` (boleh kosong, pairing code langsung diminta lewat Web Dashboard)
- `PORT=3000`

Database akan dibuat otomatis di `data/database.json` saat bot berjalan — tidak perlu konfigurasi database eksternal!

### 3. Jalankan Secara Lokal
```bash
node bot/index.js
```
Buka `http://localhost:3000/pairing`, masukkan nomor WhatsApp bot, klik **Minta Kode Pairing**, lalu masukkan kode 8 digit yang muncul di bawah ke **WhatsApp > Titik 3 > Perangkat Tertaut > Tautkan dengan Nomor Telepon**.

### 4. Push ke GitHub & Deploy (Railway + Vercel)
1. Push repository ke GitHub.
2. **Deploy Bot ke Railway**: New Project > Deploy from GitHub > masukkan `OWNER_NUMBER`, `GEMINI_API_KEY`, `DOWNLOADER_API_KEY` di tab Variables. Railway otomatis menjalankan `node bot/index.js`.
3. **Deploy Web ke Vercel**: Import repository yang sama ke Vercel (`vercel.json` otomatis mengarahkan ke `web/`). Buka web Vercel dan masukkan URL Railway di panel **Koneksi Railway** agar dashboard terhubung ke bot.
