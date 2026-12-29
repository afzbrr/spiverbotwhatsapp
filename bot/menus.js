/**
 * SPIVER BOT - Format Menu Resmi
 * Format menu di bawah ini ditampilkan persis sesuai ketentuan.
 */

export function getMainMenu({ userName, userNumber, limit, coin, status }) {
  return `🕸️ WELCOME DI SPIVER BOT

👤 ${userName}
☎️ ${userNumber}
🔥 ${limit} limit
🪙 ${coin}
👑 ${status}

DAFTAR MENU SPIVER BOT:
↳ .menu download
↳ .menu game
↳ .menu grup
↳ .menu fun
↳ .menu stiker
↳ .menu random
↳ .menu anonymous
↳ .menu ai
↳ .menu owner`;
}

export function getMenuDownload() {
  return `MENU DOWNLOAD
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
Untuk video, reply video dengan .toaudio untuk download audionya.`;
}

export function getMenuGame() {
  return `MENU GAME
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
Jawab langsung di chat, ketik .nyerah kalau menyerah.`;
}

export function getMenuGrup() {
  return `MENU GRUP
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
.unpinchat`;
}

export function getMenuFun() {
  return `MENU FUN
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
.vip`;
}

export function getMenuStiker() {
  return `MENU STIKER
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
.ttp`;
}

export function getMenuRandom() {
  return `MENU RANDOM
.view
.pinchat
.unpinchat
.tfcoin
.daily
.menfess
.balas
.tukervip
.upch`;
}

export function getMenuAnonymous() {
  return `MENU ANONYMOUS
.start
.leave
.stop
.next

Sistemnya kaya bot anonymous di Telegram.
Khusus chat pribadi bot aja.
Ketik .start untuk cari pasangan, chat kamu diteruskan tanpa nama.
Ketik .leave / .stop untuk berhenti, .next untuk ganti pasangan.`;
}

export function getMenuAi() {
  return `MENU AI
.toanime
.buatlagu
.ngobrolai
.aifoto <prompt>`;
}

export function getMenuOwner() {
  return `MENU OWNER FAIZ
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
.accminch`;
}

export function getMenuBuy() {
  return `MENU BUY
.buyprem
.buyvip
.tukervip
.buybalance
.buylimit
.buycoin`;
}
