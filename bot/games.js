import { createGameSession, getActiveGame, deleteGameSession, addCoin } from './db.js';

const BANK_SOAL = {
  tebakhewan: [
    { q: 'Aku hewan bertubuh besar, punya belalai panjang, dan telinga lebar. Siapakah aku?', a: 'gajah' },
    { q: 'Aku hewan pemakan bambu berwarna hitam putih dan berasal dari Tiongkok. Siapakah aku?', a: 'panda' },
    { q: 'Aku bisa mengubah warna kulitku untuk berkamuflase dan punya lidah panjang. Siapakah aku?', a: 'bunglon' },
    { q: 'Aku hewan berkantung yang berasal dari Australia dan suka melompat. Siapakah aku?', a: 'kanguru' },
    { q: 'Aku raja hutan yang punya surai lebat di kepalaku. Siapakah aku?', a: 'singa' },
    { q: 'Aku hewan berleher paling panjang di dunia yang hidup di savana Afrika. Siapakah aku?', a: 'jerapah' },
    { q: 'Aku burung yang tidak bisa terbang tapi bisa berenang sangat cepat di kutub selatan. Siapakah aku?', a: 'penguin' },
    { q: 'Aku mamalia laut terbesar di dunia yang menyemburkan air dari kepalanya. Siapakah aku?', a: 'paus' },
    { q: 'Aku hewan malam yang bisa memutar kepala hampir 270 derajat. Siapakah aku?', a: 'burung hantu' },
    { q: 'Aku hewan belang hitam putih yang mirip kuda dan hidup di Afrika. Siapakah aku?', a: 'zebra' },
    { q: 'Aku reptil purba asli Indonesia yang hidup di Pulau Komodo dan sangat besar. Siapakah aku?', a: 'komodo' },
    { q: 'Aku hewan laut berlengan delapan yang bisa menyemprotkan tinta hitam saat terancam. Siapakah aku?', a: 'gurita' },
    { q: 'Aku hewan darat tercepat di dunia dengan bintik hitam di tubuhku. Siapakah aku?', a: 'cheetah' },
    { q: 'Aku serangga kecil yang hidup berkoloni, rajin mengumpulkan madu dari bunga. Siapakah aku?', a: 'lebah' },
    { q: 'Aku mamalia bersayap yang aktif di malam hari dan tidur bergantung terbalik. Siapakah aku?', a: 'kelelawar' },
  ],
  tebakkota: [
    { q: 'Kota ini dijuluki Kota Pahlawan di Jawa Timur. Kota apakah ini?', a: 'surabaya' },
    { q: 'Kota ini dijuluki Paris van Java dan terkenal dengan Gedung Sate. Kota apakah ini?', a: 'bandung' },
    { q: 'Kota pelajar dengan ikon Tugu dan Jalan Malioboro. Kota apakah ini?', a: 'yogyakarta' },
    { q: 'Kota di Jawa Tengah yang terkenal dengan lumpia dan Lawang Sewu. Kota apakah ini?', a: 'semarang' },
    { q: 'Kota di Sumatera Utara dengan ikon Istana Maimun dan dekat Danau Toba. Kota apakah ini?', a: 'medan' },
    { q: 'Kota paling barat di Indonesia di Provinsi Aceh. Kota apakah ini?', a: 'sabang' },
    { q: 'Kota dengan ikon Jembatan Ampera dan pempeknya yang terkenal. Kota apakah ini?', a: 'palembang' },
    { q: 'Kota di Kalimantan Selatan yang terkenal dengan pasar terapung. Kota apakah ini?', a: 'banjarmasin' },
    { q: 'Kota di Sulawesi Selatan yang terkenal dengan Pantai Losari dan coto. Kota apakah ini?', a: 'makassar' },
    { q: 'Kota hujan yang punya Kebun Raya terkenal di Jawa Barat. Kota apakah ini?', a: 'bogor' },
    { q: 'Kota di Jawa Tengah dengan julukan Kota Batik yang terletak di pantai utara. Kota apakah ini?', a: 'pekalongan' },
    { q: 'Kota di Kalimantan Timur yang terkenal sebagai Kota Minyak di tepi Selat Makassar. Kota apakah ini?', a: 'balikpapan' },
    { q: 'Kota dingin penghasil apel di dekat Malang, Jawa Timur. Kota apakah ini?', a: 'batu' },
    { q: 'Ibu kota Provinsi Bali yang menjadi pintu gerbang wisata Pulau Dewata. Kota apakah ini?', a: 'denpasar' },
  ],
  tebakbendera: [
    { q: 'Bendera: 🇮🇩 (Merah Putih horizontal). Negara apakah ini?', a: 'indonesia' },
    { q: 'Bendera: 🇯🇵 (Lingkaran merah di tengah latar putih). Negara apakah ini?', a: 'jepang' },
    { q: 'Bendera: 🇰🇷 (Taegeuk merah biru dengan 4 trigram hitam). Negara apakah ini?', a: 'korea selatan' },
    { q: 'Bendera: 🇧🇷 (Hijau dengan belah ketupat kuning dan bola biru). Negara apakah ini?', a: 'brasil' },
    { q: 'Bendera: 🇨🇦 (Merah putih merah dengan daun maple di tengah). Negara apakah ini?', a: 'kanada' },
    { q: 'Bendera: 🇸🇬 (Merah putih dengan bulan sabit dan 5 bintang). Negara apakah ini?', a: 'singapura' },
    { q: 'Bendera: 🇬🇧 (Union Jack biru merah putih). Negara apakah ini?', a: 'inggris' },
    { q: 'Bendera: 🇸🇦 (Hijau dengan tulisan syahadat dan pedang putih). Negara apakah ini?', a: 'arab saudi' },
    { q: 'Bendera: 🇹🇷 (Merah dengan bulan sabit dan bintang putih). Negara apakah ini?', a: 'turki' },
    { q: 'Bendera: 🇦🇷 (Biru muda putih biru muda dengan matahari di tengah). Negara apakah ini?', a: 'argentina' },
    { q: 'Bendera: 🇵🇸 (Hitam putih hijau dengan segitiga merah di kiri). Negara apakah ini?', a: 'palestina' },
    { q: 'Bendera: 🇲🇾 (Garis merah putih dengan bulan sabit dan bintang kuning). Negara apakah ini?', a: 'malaysia' },
    { q: 'Bendera: 🇹🇭 (Merah putih biru tua putih merah). Negara apakah ini?', a: 'thailand' },
    { q: 'Bendera: 🇫🇷 (Biru putih merah vertikal). Negara apakah ini?', a: 'prancis' },
  ],
  caklontong: [
    { q: 'Kalau orang makan pakai sendok, kalau orang tidur pakai?', a: 'bantal', desc: 'Biar nyenyak tidurnya!' },
    { q: 'Matahari tenggelam di sebelah?', a: 'barat', desc: 'Arah mata angin barat.' },
    { q: 'Hewan yang paling sering terlambat sekolah?', a: 'kaki seribu', desc: 'Pakai sepatunya aja lama banget!' },
    { q: 'Apa yang selalu datang tapi tidak pernah sampai?', a: 'besok', desc: 'Kalau udah sampai namanya hari ini.' },
    { q: 'Bisa dipegang tapi tidak bisa dilihat?', a: 'janji', desc: 'Jangan diingkari ya!' },
    { q: 'Malam apa yang paling menakutkan buat jomblo?', a: 'malam minggu', desc: 'Apalagi pas hujan.' },
    { q: 'Kunci apa yang bisa bikin orang joget?', a: 'kunci gitar', desc: 'Genjreng terus!' },
    { q: 'Orang yang memimpin sebuah kapal laut disebut?', a: 'nahkoda', desc: 'Bukan supir ya.' },
    { q: 'Apa yang makin dipotong makin tinggi?', a: 'celana', desc: 'Dipendekin malah tambah tinggi!' },
    { q: 'Ayam apa yang paling besar?', a: 'ayam semesta', desc: 'Bukan ayam kampung.' },
    { q: 'Pintu apa yang didorong bersepuluh orang tetap tidak terbuka?', a: 'pintu tarik', desc: 'Kan tulisannya TARIK!' },
    { q: 'Sayur apa yang jago nyanyi?', a: 'kolplay', desc: 'Yellow...!' },
  ],
  susunkata: [
    { q: 'Susun kata berikut: *A - T - N - I - A - P*\nTipe: Tempat Wisata', a: 'pantai' },
    { q: 'Susun kata berikut: *H - A - L - O - K - E - S*\nTipe: Tempat Belajar', a: 'sekolah' },
    { q: 'Susun kata berikut: *N - A - N - A - K - A - M*\nTipe: Kebutuhan Pokok', a: 'makanan' },
    { q: 'Susun kata berikut: *R - E - T - U - P - M - O - K*\nTipe: Elektronik', a: 'komputer' },
    { q: 'Susun kata berikut: *A - I - S - E - N - O - D - N - I*\nTipe: Negara', a: 'indonesia' },
    { q: 'Susun kata berikut: *G - N - I - C - U - K*\nTipe: Hewan Peliharaan', a: 'kucing' },
    { q: 'Susun kata berikut: *G - N - U - N - U - G*\nTipe: Bentang Alam', a: 'gunung' },
    { q: 'Susun kata berikut: *A - R - E - M - A - K*\nTipe: Alat Fotografi', a: 'kamera' },
    { q: 'Susun kata berikut: *R - A - B - M - A - G*\nTipe: Karya Visual', a: 'gambar' },
    { q: 'Susun kata berikut: *N - A - H - U - J*\nTipe: Cuaca', a: 'hujan' },
    { q: 'Susun kata berikut: *G - N - A - T - N - I - B*\nTipe: Benda Langit', a: 'bintang' },
    { q: 'Susun kata berikut: *U - T - A - P - E - S*\nTipe: Alas Kaki', a: 'sepatu' },
  ],
  tebaknegara: [
    { q: 'Negara dengan Menara Eiffel dan terkenal sebagai pusat mode dunia adalah?', a: 'prancis' },
    { q: 'Negara yang terkenal dengan Piramida Giza dan Sungai Nil adalah?', a: 'mesir' },
    { q: 'Negara kincir angin dan bunga tulip di Eropa adalah?', a: 'belanda' },
    { q: 'Negara asal pizza, pasta, dan Menara Pisa adalah?', a: 'italia' },
    { q: 'Negara asal samurai, bunga sakura, dan Gunung Fuji adalah?', a: 'jepang' },
    { q: 'Negara terbesar di dunia berdasarkan luas wilayahnya adalah?', a: 'rusia' },
    { q: 'Negara di Amerika Selatan yang terkenal dengan tarian samba dan sepak bola adalah?', a: 'brasil' },
    { q: 'Negara asal K-Pop, kimchi, dan drama Korea adalah?', a: 'korea selatan' },
    { q: 'Negara dengan bangunan Taj Mahal yang megah adalah?', a: 'india' },
    { q: 'Negara di Asia Tenggara yang dijuluki Negeri Singa adalah?', a: 'singapura' },
    { q: 'Negara asal kanguru dan koala di belahan bumi selatan adalah?', a: 'australia' },
    { q: 'Negara yang terkenal dengan jam tangan mewah, cokelat, dan Pegunungan Alpen adalah?', a: 'swiss' },
  ],
  tebakanime: [
    { q: 'Anime tentang bajak laut bertopi jerami bernama Monkey D. Luffy?', a: 'one piece' },
    { q: 'Anime tentang ninja dari Konoha yang bercita-cita menjadi Hokage?', a: 'naruto' },
    { q: 'Anime tentang pembasmi iblis bernama Tanjiro Kamado?', a: 'demon slayer' },
    { q: 'Anime tentang Eren Yeager melawan para Titan raksasa?', a: 'attack on titan' },
    { q: 'Anime tentang Yuji Itadori memakan jari Sukuna?', a: 'jujutsu kaisen' },
    { q: 'Anime tentang agen mata-mata Loid Forger dan anak pembaca pikiran Anya?', a: 'spy x family' },
    { q: 'Anime tentang Son Goku mencari tujuh bola naga?', a: 'dragon ball' },
    { q: 'Anime tentang Light Yagami yang menemukan buku catatan kematian?', a: 'death note' },
    { q: 'Anime tentang tim voli SMA Karasuno dengan pemain pendek Hinata Shoyo?', a: 'haikyuu' },
    { q: 'Anime tentang pahlawan botak super kuat bernama Saitama yang menang sekali pukul?', a: 'one punch man' },
    { q: 'Anime tentang pemuda Denji yang berubah menjadi manusia gergaji mesin?', a: 'chainsaw man' },
    { q: 'Anime tentang detektif SMA Shinichi Kudo yang tubuhnya mengecil jadi anak kecil?', a: 'detective conan' },
  ],
  tebakkpop: [
    { q: 'Boygroup K-Pop beranggotakan 7 orang dengan lagu "Dynamite" dan "Butter"?', a: 'bts' },
    { q: 'Girlgroup K-Pop beranggotakan 4 orang dari YG Entertainment dengan lagu "DDU-DU DDU-DU"?', a: 'blackpink' },
    { q: 'Girlgroup K-Pop beranggotakan 9 orang dengan lagu "TT" dan "Fancy"?', a: 'twice' },
    { q: 'Boygroup K-Pop beranggotakan 13 orang dengan lagu "Super" dan "Very Nice"?', a: 'seventeen' },
    { q: 'Girlgroup K-Pop beranggotakan 5 orang dengan lagu "Super Shy" dan "OMG"?', a: 'newjeans' },
    { q: 'Boygroup K-Pop dengan lagu "Love Shot", "Growl", dan "Ko Ko Bop"?', a: 'exo' },
    { q: 'Girlgroup K-Pop dari SM Entertainment dengan lagu "Next Level" dan "Supernova"?', a: 'aespa' },
    { q: 'Boygroup K-Pop dengan konsep banyak unit (127, Dream, WayV) dari SM Entertainment?', a: 'nct' },
    { q: 'Boygroup K-Pop beranggotakan 8 orang dari JYP Entertainment dengan lagu "Gods Menu"?', a: 'stray kids' },
    { q: 'Girlgroup K-Pop dari Starship Entertainment dengan lagu "Love Dive" dan "I AM"?', a: 'ive' },
    { q: 'Boygroup K-Pop generasi 4 dengan lagu "Bite Me" dan "Drunk-Dazed"?', a: 'enhypen' },
    { q: 'Girlgroup K-Pop dengan lagu "ANTIFRAGILE" dan "Perfect Night"?', a: 'le sserafim' },
  ],
  tebaklagu: [
    { q: 'Lirik: "Ku menangis membayangkan betapa kejamnya dirimu atas diriku..." Judul lagunya?', a: 'ku menangis' },
    { q: 'Lirik: "Komang... sebab kau terlalu indah dari sekedar kata..." Penyanyinya adalah?', a: 'raim laode' },
    { q: 'Lirik: "Sisa rasa... mengapa masih ada sisa rasa di dada..." Penyanyinya adalah?', a: 'mahalini' },
    { q: 'Lirik: "Tak ingin usai... meski ku tahu kau telah memilihnya..." Penyanyinya adalah?', a: 'keisya levronka' },
    { q: 'Lirik: "Hati-hati di jalan... ku kira kita akan bersama..." Penyanyi pria lagu ini?', a: 'tulus' },
    { q: 'Lirik: "Separuh nafasku... terbang bersama dirimu saat kau tinggalkanku..." Band yang menyanyikannya?', a: 'dewa 19' },
    { q: 'Lirik: "Dan... bukan maksudku, bukan inginku melukaimu..." Band asal Jogja penyanyinya?', a: 'sheila on 7' },
    { q: 'Lirik: "Sial... bagaimana dengan semua janji manis itu..." Penyanyinya adalah?', a: 'mahalini' },
    { q: 'Lirik: "Membasuh... cukup dengan memelukmu saja..." Penyanyi folk lagu ini?', a: 'hindia' },
    { q: 'Lirik: "Pesawat kertas 365 hari... terbanglah tinggi..." Grup idol penyanyinya?', a: 'jkt48' },
  ],
  tebaklagukpop: [
    { q: 'Lirik: "How you like that? You gon like that..." Lagu milik grup?', a: 'blackpink' },
    { q: 'Lirik: "Smooth like butter, like a criminal undercover..." Judul lagunya?', a: 'butter' },
    { q: 'Lirik: "I’m super shy, super shy, but wait a minute..." Grup penyanyinya?', a: 'newjeans' },
    { q: 'Lirik: "Shining through the city with a little funk and soul..." Judul lagu BTS ini?', a: 'dynamite' },
    { q: 'Lirik: "Ooh look what you made me do... Pink Venom!" Grup penyanyinya?', a: 'blackpink' },
    { q: 'Lirik: "Su-su-su-supernova... 사건은 다가와 ah oh ayy..." Grup penyanyinya?', a: 'aespa' },
    { q: 'Lirik: "Baby I’m just trying to play it cool, but I just can’t hide that I want you..." Lagu NewJeans?', a: 'hype boy' },
    { q: 'Lirik: "Darl+ing, Darl+ing, you know without you I’m so lonely..." Grup penyanyinya?', a: 'seventeen' },
    { q: 'Lirik: "You know I got that charm, I’m a mess in distress, I’m a queen..." Judul lagu IVE?', a: 'i am' },
    { q: 'Lirik: "Anti-ti-ti-ti fragile, fragile..." Grup penyanyinya?', a: 'le sserafim' },
  ],
  tebakgambar: [
    { q: 'Clue Gambar: 🏠 + 🔥 + 🚒 = ?', a: 'kebakaran rumah' },
    { q: 'Clue Gambar: ☀️ + 🕶️ + 🏖️ = ?', a: 'liburan pantai' },
    { q: 'Clue Gambar: 🍚 + 🍳 + 🌶️ = ?', a: 'nasi goreng' },
    { q: 'Clue Gambar: 🌧️ + ☂️ + 🌈 = ?', a: 'hujan pelangi' },
    { q: 'Clue Gambar: 🌕 + 🐺 + 🌙 = ?', a: 'manusia serigala' },
    { q: 'Clue Gambar: 📚 + 🎒 + 🏫 = ?', a: 'pergi sekolah' },
    { q: 'Clue Gambar: 🍰 + 🕯️ + 🎁 = ?', a: 'ulang tahun' },
    { q: 'Clue Gambar: ⚽ + 🥅 + 🏆 = ?', a: 'juara bola' },
    { q: 'Clue Gambar: 🚗 + 🚦 + 🛣️ = ?', a: 'jalan raya' },
    { q: 'Clue Gambar: ☕ + 📖 + 🌧️ = ?', a: 'ngopi sore' },
    { q: 'Clue Gambar: 👨‍🚀 + 🚀 + 🌕 = ?', a: 'misi bulan' },
    { q: 'Clue Gambar: 🎬 + 🍿 + 🎟️ = ?', a: 'nonton bioskop' },
  ],
  tebakaktorindo: [
    { q: 'Aktor Indonesia pemeran Dilan dalam film "Dilan 1990" adalah?', a: 'iqbaal ramadhan' },
    { q: 'Aktor Indonesia pemeran utama film "Habibie & Ainun" adalah?', a: 'reza rahadian' },
    { q: 'Aktor laga Indonesia yang membintangi "The Raid" dan "John Wick 3" adalah?', a: 'iko uwais' },
    { q: 'Aktor Indonesia pemeran Rangga dalam film "Ada Apa Dengan Cinta?" adalah?', a: 'nicholas saputra' },
    { q: 'Aktor Indonesia pemeran Gundala dan pembawa acara My Trip My Adventure adalah?', a: 'abimana aryastya' },
    { q: 'Aktor Indonesia pemeran Mas Bian dalam "Wedding Agreement" adalah?', a: 'refal hady' },
    { q: 'Aktris Indonesia pemeran Cinta dalam film "Ada Apa Dengan Cinta?" adalah?', a: 'dian sastro' },
    { q: 'Aktor komedi Indonesia pemeran Dodo di "Miracle in Cell No. 7" adalah?', a: 'vino g bastian' },
    { q: 'Aktor muda Indonesia pemeran Mencuri Raden Saleh dan Pengabdi Setan?', a: 'anggayunanda', alt: ['angga yunanda'] },
    { q: 'Aktor laga Indonesia yang juga membintangi "Fast & Furious 6" adalah?', a: 'joe taslim' },
  ],
  mejikuhibiniu: [
    { q: 'Urutan warna pelangi ME-JI-KU-HI-BI-NI-U. Warna setelah Kuning adalah?', a: 'hijau' },
    { q: 'Dalam MEJIKUHIBINIU, huruf "N" adalah warna?', a: 'nila' },
    { q: 'Warna terakhir pada MEJIKUHIBINIU adalah?', a: 'ungu' },
    { q: 'Warna pertama pada urutan pelangi MEJIKUHIBINIU adalah?', a: 'merah' },
    { q: 'Dalam MEJIKUHIBINIU, huruf "JI" adalah warna?', a: 'jingga' },
    { q: 'Dalam MEJIKUHIBINIU, huruf "BI" adalah warna?', a: 'biru' },
    { q: 'Warna antara Jingga dan Hijau dalam pelangi adalah?', a: 'kuning' },
    { q: 'Total jumlah warna pelangi dalam singkatan MEJIKUHIBINIU ada berapa?', a: '7' },
    { q: 'Warna buah jeruk yang berada di urutan kedua MEJIKUHIBINIU adalah?', a: 'jingga' },
    { q: 'Warna yang berada tepat di antara Hijau dan Nila adalah?', a: 'biru' },
  ],
  abclimadasar: [
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *BUAH* yang berawalan huruf *M*!', a: 'mangga', anyPrefix: 'm' },
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *HEWAN* yang berawalan huruf *K*!', a: 'kucing', anyPrefix: 'k' },
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *NEGARA* yang berawalan huruf *J*!', a: 'jepang', anyPrefix: 'j' },
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *KOTA DI INDONESIA* yang berawalan huruf *B*!', a: 'bandung', anyPrefix: 'b' },
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *HEWAN* yang berawalan huruf *G*!', a: 'gajah', anyPrefix: 'g' },
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *BUAH* yang berawalan huruf *S*!', a: 'semangka', anyPrefix: 's' },
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *MAKANAN* yang berawalan huruf *N*!', a: 'nasi goreng', anyPrefix: 'n' },
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *NEGARA* yang berawalan huruf *I*!', a: 'indonesia', anyPrefix: 'i' },
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *BENDA* yang berawalan huruf *P*!', a: 'pensil', anyPrefix: 'p' },
    { q: 'ABC 5 Dasar! Sebutkan 1 nama *WARNA* yang berawalan huruf *H*!', a: 'hijau', anyPrefix: 'h' },
  ],
};

const FAMILY100_BANK = [
  {
    q: 'Apa yang biasanya dibawa orang saat pergi piknik?',
    answers: ['makanan', 'minuman', 'tikar', 'kamera', 'topi'],
  },
  {
    q: 'Sebutkan benda yang sering ketinggalan atau hilang di rumah!',
    answers: ['kunci', 'remote', 'hp', 'charger', 'kacamata'],
  },
  {
    q: 'Apa yang dilakukan orang kalau lagi mati lampu malam hari?',
    answers: ['tidur', 'nyalakan lilin', 'main hp', 'keluar rumah', 'kipasan'],
  },
  {
    q: 'Sebutkan alasan orang telat datang ke sekolah atau kerja!',
    answers: ['macet', 'kesiangan', 'hujan', 'ban bocor', 'lupa'],
  },
  {
    q: 'Apa yang biasa dilakukan orang sambil nunggu makanan datang di restoran?',
    answers: ['main hp', 'ngobrol', 'minum', 'foto', 'ke toilet'],
  },
  {
    q: 'Sebutkan barang yang wajib dibawa saat liburan ke pantai!',
    answers: ['kacamata', 'sunblock', 'handuk', 'baju ganti', 'kamera'],
  },
  {
    q: 'Apa yang bikin orang langsung melek di pagi hari?',
    answers: ['kopi', 'alarm', 'mandi', 'sarapan', 'telat'],
  },
  {
    q: 'Sebutkan makanan yang enak dimakan saat musim hujan!',
    answers: ['bakso', 'mie rebus', 'soto', 'gorengan', 'seblak'],
  },
];

const SAMBUNG_KATA_WORDS = [
  'rumah', 'hujan', 'nanas', 'sepatu', 'ular', 'roti', 'ikan', 'naga', 'apel',
  'lampu', 'udara', 'ayam', 'meja', 'anggur', 'rusa', 'awan', 'nasgor', 'roda',
  'api', 'itik', 'kapal', 'langit', 'tikus', 'sapi', 'intan', 'nasi', 'ibu',
  'buku', 'uang', 'gunung', 'gajah', 'harimau', 'madu', 'obat', 'tangan',
  'elang', 'gelas', 'sendok', 'kucing', 'gitar', 'rambutan', 'nyamuk', 'kelapa',
];

const TRUTH_LIST = [
  'Siapa orang yang paling sering kamu stalk di Instagram atau WhatsApp?',
  'Pernah bohong ke orang tua demi main atau nongkrong? Ceritain!',
  'Hal paling memalukan apa yang pernah terjadi di depan gebetan?',
  'Kalau disuruh pilih satu orang di grup ini buat jadi pasangan sehari, siapa?',
  'Apa ketakutan terbesar kamu yang jarang orang tahu?',
  'Kapan terakhir kali kamu nangis dan gara-gara apa?',
  'Pernah punya rasa sama teman sekelas atau rekan kerja sendiri?',
  'Siapa nama mantan atau gebetan yang paling susah kamu lupain?',
  'Apa kebiasaan aneh kamu saat sendirian di kamar?',
  'Sebutkan 1 hal yang paling sering bikin kamu overthinking jam 2 pagi!',
];

const DARE_LIST = [
  'Kirim voice note nyanyi lagu favorit selama 10 detik ke grup ini!',
  'Ganti nama kontak WhatsApp bot ini jadi "Bos Spiver" selama 1 jam!',
  'Tag 1 orang di grup ini dan bilang "Makasih udah selalu ada buat aku"!',
  'Kirim stiker paling random atau paling aib yang kamu punya sekarang!',
  'Ketik "Aku jomblo bahagia" di chat grup ini tanpa konteks!',
  'Ucapkan "Selamat pagi sayang" ke orang terakhir yang ngechat di grup ini!',
  'Kirim selfie atau foto pose peace sekarang juga (tanpa filter)!',
  'Ganti status/bio WA kamu jadi "Lagi kangen seseorang" selama 30 menit!',
];

// Runtime trackers
const richGames = new Map();
const gameTimers = new Map();
const recentQuestionHistory = new Map();
const wwPlayerToGroup = new Map();

function pickUniqueFromBank(chatId, key, list) {
  const histKey = `${chatId}:${key}`;
  let used = recentQuestionHistory.get(histKey) || [];
  if (used.length >= list.length) {
    used = used.slice(-1); // Sisakan indeks terakhir saja agar siklus berikutnya tidak langsung mengulang
  }
  const availableIdx = [];
  for (let i = 0; i < list.length; i++) {
    if (!used.includes(i)) availableIdx.push(i);
  }
  const pool = availableIdx.length ? availableIdx : list.map((_, i) => i);
  const chosenIdx = pool[Math.floor(Math.random() * pool.length)];
  used.push(chosenIdx);
  recentQuestionHistory.set(histKey, used);
  return list[chosenIdx];
}

function normalizeAnswer(str = '') {
  return String(str)
    .toLowerCase()
    .replace(/[-'’`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clearTimer(chatId) {
  const t = gameTimers.get(chatId);
  if (t) {
    clearTimeout(t);
    gameTimers.delete(chatId);
  }
}

function scheduleQuizTimeout(chatId, answer, onTimeoutMsg) {
  clearTimer(chatId);
  const timer = setTimeout(async () => {
    const active = await getActiveGame(chatId);
    if (active) {
      await deleteGameSession(chatId);
      if (onTimeoutMsg) {
        onTimeoutMsg(`⏰ *WAKTU HABIS!*\n\nJawaban yang benar adalah: *${answer.toUpperCase()}*`);
      }
    }
    richGames.delete(chatId);
    gameTimers.delete(chatId);
  }, 60000);
  gameTimers.set(chatId, timer);
}

function makeHint(word) {
  return word
    .split('')
    .map((ch, idx) => (ch === ' ' ? '  ' : idx === 0 || idx === word.length - 1 || idx % 3 === 0 ? ch.toUpperCase() : '_'))
    .join(' ');
}

function renderFamilyBoard(state) {
  const rows = state.answers.map((ans, idx) => {
    const foundBy = state.found[idx];
    return foundBy
      ? `${idx + 1}. *${ans.toUpperCase()}* ✅ (@${foundBy.split('@')[0]})`
      : `${idx + 1}. ________________`;
  });
  return `🎯 *FAMILY 100*\n\nPertanyaan:\n*${state.q}*\n\n${rows.join('\n')}\n\nJawab langsung di chat! Ketik *.nyerah* untuk menyerah.`;
}

function renderBomBoard(state) {
  const nums = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
  const cells = [];
  for (let i = 1; i <= 9; i++) {
    if (state.exploded === i) cells.push('💥');
    else if (state.opened.includes(i)) cells.push('✅');
    else cells.push(nums[i - 1]);
  }
  return `💣 *TEBAK BOM*\n\n${cells.slice(0, 3).join(' ')}\n${cells.slice(3, 6).join(' ')}\n${cells.slice(6, 9).join(' ')}\n\nPilih angka *1 - 9* di chat! Aman 5 kotak = +50 coin.\nKetik *.nyerah* untuk berhenti.`;
}

// ==========================================
// UNO DECK & HELPERS (STANDAR BOT WA)
// ==========================================
const UNO_COLOR_MAP = {
  merah: { key: 'merah', emoji: '🔴', label: 'Merah' },
  biru: { key: 'biru', emoji: '🔵', label: 'Biru' },
  hijau: { key: 'hijau', emoji: '🟢', label: 'Hijau' },
  kuning: { key: 'kuning', emoji: '🟡', label: 'Kuning' },
};

function createUnoDeck() {
  const colors = ['merah', 'biru', 'hijau', 'kuning'];
  const vals = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'Skip', 'Reverse', '+2'];
  const deck = [];
  for (const color of colors) {
    for (const value of vals) {
      deck.push({ color, value });
      if (value !== '0') deck.push({ color, value });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ color: 'wild', value: 'Wild' });
    deck.push({ color: 'wild', value: 'Wild +4' });
  }
  // Fisher-Yates shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function drawFromUnoDeck(rg, count = 1) {
  const drawn = [];
  for (let i = 0; i < count; i++) {
    if (!rg.data.deck.length) {
      rg.data.deck = createUnoDeck();
    }
    drawn.push(rg.data.deck.pop());
  }
  return drawn;
}

function formatUnoCard(card) {
  if (!card) return '-';
  if (card.color === 'wild') return `🌈 ${card.value}`;
  const info = UNO_COLOR_MAP[card.color] || { emoji: '🃏', label: card.color };
  return `${info.emoji} ${info.label} ${card.value}`;
}

function canPlayUnoCard(card, topCard, activeColor) {
  if (!card) return false;
  if (card.color === 'wild') return true;
  if (card.color === activeColor) return true;
  if (topCard && card.value === topCard.value) return true;
  return false;
}

function playerDisplayTag(jid) {
  if (jid.startsWith('BOT_')) return jid.split('@')[0].replace(/_/g, ' ');
  return `@${jid.split('@')[0]}`;
}

function formatUnoHand(hand) {
  return hand.map((c, i) => `${i + 1}. ${formatUnoCard(c)}`).join('\n');
}

// ==========================================
// WEREWOLF HELPERS (MALAM -> SIANG -> VOTE)
// ==========================================
function formatWwPlayerList(players, aliveList) {
  return players
    .map((p, idx) => {
      const alive = aliveList.includes(p);
      return `${idx + 1}. ${playerDisplayTag(p)} ${alive ? '❤️ Hidup' : '💀 Mati'}`;
    })
    .join('\n');
}

function countWwTeams(rg) {
  const alive = rg.data.alive;
  const wolves = alive.filter((p) => rg.data.roles[p]?.includes('Werewolf'));
  const villagers = alive.filter((p) => !rg.data.roles[p]?.includes('Werewolf'));
  return { wolves, villagers };
}

function clearWwMappings(players = []) {
  for (const p of players) {
    if (!p.startsWith('BOT_')) wwPlayerToGroup.delete(p);
  }
}

async function rewardWwWinners(rg, team) {
  const winners = rg.players.filter((p) => {
    if (p.startsWith('BOT_')) return false;
    const isWolf = rg.data.roles[p]?.includes('Werewolf');
    return team === 'werewolf' ? isWolf : !isWolf;
  });
  for (const w of winners) {
    await addCoin(w, 50, { applyVipBonus: true });
  }
  return winners;
}

async function resolveWwNight(chatId, rg, onPrivateMsg, onBroadcastMsg) {
  clearTimer(chatId);
  if (!richGames.has(chatId) || rg.type !== 'ww' || rg.data.phase !== 'night') return;

  // Fill AI night actions jika AI memegang peran malam
  for (const p of rg.data.alive) {
    if (!p.startsWith('BOT_')) continue;
    const r = rg.data.roles[p];
    if (r.includes('Werewolf') && !rg.data.nightActions.kill) {
      const victims = rg.data.alive.filter((x) => !rg.data.roles[x].includes('Werewolf'));
      if (victims.length) {
        rg.data.nightActions.kill = victims[Math.floor(Math.random() * victims.length)];
      }
    } else if (r.includes('Guardian') && !rg.data.nightActions.protect) {
      rg.data.nightActions.protect = rg.data.alive[Math.floor(Math.random() * rg.data.alive.length)];
    }
  }

  const killTarget = rg.data.nightActions.kill;
  const protectTarget = rg.data.nightActions.protect;
  const cekReq = rg.data.nightActions.cek;

  // Kirim hasil menerawang Seer via DM
  if (cekReq?.seer && cekReq?.target && !cekReq.seer.startsWith('BOT_') && onPrivateMsg) {
    const targetRole = rg.data.roles[cekReq.target] || 'Villager 👨‍🌾';
    onPrivateMsg(
      cekReq.seer,
      `🔮 *HASIL PENERAWANGAN SEER*\nTarget: ${playerDisplayTag(cekReq.target)}\nRole aslinya adalah: *${targetRole}*`
    );
  }

  let morningNews = '🌅 *MATAHARI TERBIT — FASE SIANG*\n\n';
  if (!killTarget) {
    morningNews += '🕊️ Malam tadi berlangsung damai. Tidak ada korban jiwa.';
  } else if (protectTarget && protectTarget === killTarget) {
    morningNews += `🛡️ Werewolf menyerang seseorang malam tadi, tetapi *Guardian* berhasil melindunginya tepat waktu! Tidak ada korban jiwa.`;
  } else {
    rg.data.alive = rg.data.alive.filter((p) => p !== killTarget);
    const deadRole = rg.data.roles[killTarget];
    morningNews += `🩸 *KORBAN DITEMUKAN!*\n${playerDisplayTag(killTarget)} tewas dimangsa Werewolf tadi malam!\nRole korban: *${deadRole}*`;
  }

  const { wolves, villagers } = countWwTeams(rg);
  const realMentions = rg.players.filter((p) => !p.startsWith('BOT_'));

  if (wolves.length === 0) {
    await rewardWwWinners(rg, 'villager');
    clearWwMappings(rg.players);
    richGames.delete(chatId);
    await deleteGameSession(chatId);
    const roleSummary = rg.players.map((p) => `• ${playerDisplayTag(p)}: *${rg.data.roles[p]}*`).join('\n');
    onBroadcastMsg?.(
      chatId,
      `${morningNews}\n\n🎉 *WARGA DESA MENANG!*\nSemua Werewolf sudah tiada.\n\n📋 *Pengungkapan Role:*\n${roleSummary}\n\nTim Warga mendapat *+50 coin*!`,
      realMentions
    );
    return;
  }

  if (wolves.length >= villagers.length) {
    await rewardWwWinners(rg, 'werewolf');
    clearWwMappings(rg.players);
    richGames.delete(chatId);
    await deleteGameSession(chatId);
    const roleSummary = rg.players.map((p) => `• ${playerDisplayTag(p)}: *${rg.data.roles[p]}*`).join('\n');
    onBroadcastMsg?.(
      chatId,
      `${morningNews}\n\n🐺 *WEREWOLF MENANG!*\nJumlah Werewolf sudah menguasai desa.\n\n📋 *Pengungkapan Role:*\n${roleSummary}\n\nTim Werewolf mendapat *+50 coin*!`,
      realMentions
    );
    return;
  }

  // Masuk Fase Siang / Voting
  rg.data.phase = 'day';
  rg.data.round += 1;
  rg.data.votes = {};
  rg.data.nightActions = {};

  const board = formatWwPlayerList(rg.players, rg.data.alive);
  onBroadcastMsg?.(
    chatId,
    `${morningNews}\n\nDaftar Pemain (Hari ${rg.data.round}):\n${board}\n\n⚖️ *WAKTUNYA DISKUSI & VOTING!*\nKetik *.vote <nomor>* (atau *.skipvote*) di grup.\n⏱️ Batas waktu voting: 45 detik.`,
    realMentions
  );

  // Jadwalkan auto resolve vote setelah 45 detik
  const timer = setTimeout(() => {
    resolveWwVote(chatId, rg, onPrivateMsg, onBroadcastMsg).catch(() => {});
  }, 45000);
  gameTimers.set(chatId, timer);
}

async function resolveWwVote(chatId, rg, onPrivateMsg, onBroadcastMsg) {
  clearTimer(chatId);
  if (!richGames.has(chatId) || rg.type !== 'ww' || rg.data.phase !== 'day') return;

  // Bot AI ikut vote secara acak terhadap pemain selain dirinya
  for (const p of rg.data.alive) {
    if (p.startsWith('BOT_') && !rg.data.votes[p]) {
      const candidates = rg.data.alive.filter((x) => x !== p);
      if (candidates.length && Math.random() < 0.85) {
        rg.data.votes[p] = candidates[Math.floor(Math.random() * candidates.length)];
      } else {
        rg.data.votes[p] = 'SKIP';
      }
    }
  }

  const tally = new Map();
  let skipCount = 0;
  for (const v of Object.values(rg.data.votes)) {
    if (v === 'SKIP') skipCount++;
    else tally.set(v, (tally.get(v) || 0) + 1);
  }

  let topTarget = null;
  let topCount = 0;
  let tie = false;
  for (const [target, cnt] of tally.entries()) {
    if (cnt > topCount) {
      topTarget = target;
      topCount = cnt;
      tie = false;
    } else if (cnt === topCount) {
      tie = true;
    }
  }

  let voteSummary = '⚖️ *HASIL VOTING WARGA*\n\n';
  if (!topTarget || tie || skipCount >= topCount) {
    voteSummary += '🤝 Voting seri atau mayoritas memilih skip. Tidak ada pemain yang dieksekusi hari ini.';
  } else {
    rg.data.alive = rg.data.alive.filter((p) => p !== topTarget);
    const deadRole = rg.data.roles[topTarget];
    voteSummary += `🔥 Warga sepakat mengeksekusi ${playerDisplayTag(topTarget)} (${topCount} suara)!\nRole aslinya adalah: *${deadRole}*`;
  }

  const { wolves, villagers } = countWwTeams(rg);
  const realMentions = rg.players.filter((p) => !p.startsWith('BOT_'));

  if (wolves.length === 0) {
    await rewardWwWinners(rg, 'villager');
    clearWwMappings(rg.players);
    richGames.delete(chatId);
    await deleteGameSession(chatId);
    const roleSummary = rg.players.map((p) => `• ${playerDisplayTag(p)}: *${rg.data.roles[p]}*`).join('\n');
    onBroadcastMsg?.(
      chatId,
      `${voteSummary}\n\n🎉 *WARGA DESA MENANG!*\nSemua Werewolf berhasil dieliminasi!\n\n📋 *Pengungkapan Role:*\n${roleSummary}\n\nTim Warga mendapat *+50 coin*!`,
      realMentions
    );
    return;
  }

  if (wolves.length >= villagers.length) {
    await rewardWwWinners(rg, 'werewolf');
    clearWwMappings(rg.players);
    richGames.delete(chatId);
    await deleteGameSession(chatId);
    const roleSummary = rg.players.map((p) => `• ${playerDisplayTag(p)}: *${rg.data.roles[p]}*`).join('\n');
    onBroadcastMsg?.(
      chatId,
      `${voteSummary}\n\n🐺 *WEREWOLF MENANG!*\nWerewolf berhasil mendominasi desa!\n\n📋 *Pengungkapan Role:*\n${roleSummary}\n\nTim Werewolf mendapat *+50 coin*!`,
      realMentions
    );
    return;
  }

  // Mulai Fase Malam Berikutnya
  await startWwNightPhase(chatId, rg, voteSummary, onPrivateMsg, onBroadcastMsg);
}

async function startWwNightPhase(chatId, rg, prefixMsg, onPrivateMsg, onBroadcastMsg) {
  clearTimer(chatId);
  rg.data.phase = 'night';
  rg.data.nightActions = {};
  rg.data.votes = {};

  const board = formatWwPlayerList(rg.players, rg.data.alive);
  const realMentions = rg.players.filter((p) => !p.startsWith('BOT_'));

  // Kirim instruksi malam via Private DM ke pemilik peran khusus yang masih hidup
  if (onPrivateMsg) {
    for (const p of rg.data.alive) {
      if (p.startsWith('BOT_')) continue;
      const role = rg.data.roles[p];
      if (role.includes('Werewolf')) {
        onPrivateMsg(
          p,
          `🌙 *FASE MALAM WEREWOLF*\nDaftar pemain:\n${board}\n\nKetik *.kill <nomor>* di chat pribadi bot ini untuk memilih mangsamu malam ini!`
        );
      } else if (role.includes('Seer')) {
        onPrivateMsg(
          p,
          `🌙 *FASE MALAM SEER*\nDaftar pemain:\n${board}\n\nKetik *.cek <nomor>* di chat pribadi bot ini untuk menerawang role seseorang!`
        );
      } else if (role.includes('Guardian')) {
        onPrivateMsg(
          p,
          `🌙 *FASE MALAM GUARDIAN*\nDaftar pemain:\n${board}\n\nKetik *.protect <nomor>* di chat pribadi bot ini untuk melindungi 1 pemain malam ini!`
        );
      }
    }
  }

  const nightText = `${prefixMsg ? prefixMsg + '\n\n' : ''}🌙 *MALAM HARI TIBA!*\nWarga desa tertidur lelap...\n• *Werewolf*, *Seer*, dan *Guardian* silakan cek DM dari bot & kirim aksi malam!\n\n⏱️ Fajar tiba dalam 45 detik (atau otomatis begitu semua peran selesai).`;
  if (prefixMsg && onBroadcastMsg) {
    onBroadcastMsg(chatId, nightText, realMentions);
  }

  const timer = setTimeout(() => {
    resolveWwNight(chatId, rg, onPrivateMsg, onBroadcastMsg).catch(() => {});
  }, 45000);
  gameTimers.set(chatId, timer);
  return nightText;
}

function areAllHumanNightActionsDone(rg) {
  const aliveHumans = rg.data.alive.filter((p) => !p.startsWith('BOT_'));
  const hasHumanWolf = aliveHumans.some((p) => rg.data.roles[p]?.includes('Werewolf'));
  const hasHumanSeer = aliveHumans.some((p) => rg.data.roles[p]?.includes('Seer'));
  const hasHumanGuard = aliveHumans.some((p) => rg.data.roles[p]?.includes('Guardian'));
  if (hasHumanWolf && !rg.data.nightActions.kill) return false;
  if (hasHumanSeer && !rg.data.nightActions.cek) return false;
  if (hasHumanGuard && !rg.data.nightActions.protect) return false;
  return true;
}

// ==========================================
// ULAR TANGGA & LUDO HELPERS (STANDAR BOT WA)
// ==========================================
const UT_LADDERS = { 4: 25, 13: 46, 33: 49, 42: 63, 50: 69, 62: 81, 74: 92 };
const UT_SNAKES = { 27: 5, 40: 3, 43: 18, 54: 31, 66: 45, 76: 58, 89: 53, 99: 41 };
const PAWN_ICONS = ['🔴', '🔵', '🟢', '🟡', '🟣', '🟠'];

function renderUlarTanggaStatus(rg) {
  const lines = rg.players.map((p, idx) => {
    const icon = PAWN_ICONS[idx % PAWN_ICONS.length];
    const pos = rg.data.pos[p] || 0;
    const barCount = Math.round((pos / 100) * 10);
    const bar = '🟩'.repeat(barCount) + '⬜'.repeat(10 - barCount);
    return `${icon} ${playerDisplayTag(p)} — Petak *${pos}/100*\n${bar}`;
  });
  return `${lines.join('\n')}\n\n🪜 Tangga: 4→25, 13→46, 33→49, 42→63, 50→69, 62→81, 74→92\n🐍 Ular: 27→5, 40→3, 43→18, 54→31, 66→45, 76→58, 89→53, 99→41`;
}

const LUDO_COLORS = [
  { emoji: '🔴', name: 'Merah', startOffset: 0 },
  { emoji: '🔵', name: 'Biru', startOffset: 13 },
  { emoji: '🟢', name: 'Hijau', startOffset: 26 },
  { emoji: '🟡', name: 'Kuning', startOffset: 39 },
];
const LUDO_SAFE_RINGS = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

function getLudoRingPos(playerIndex, step) {
  if (step <= 0 || step > 51) return null; // Di markas atau jalur home stretch aman
  const startOffset = LUDO_COLORS[playerIndex % LUDO_COLORS.length].startOffset;
  return (startOffset + (step - 1)) % 52;
}

function renderLudoStatus(rg) {
  const lines = rg.players.map((p, idx) => {
    const c = LUDO_COLORS[idx % LUDO_COLORS.length];
    const step = rg.data.step[p] || 0;
    const zone =
      step === 0
        ? '🏠 Markas (Butuh dadu 6 untuk keluar)'
        : step >= 57
        ? '🏆 FINISH!'
        : step >= 52
        ? `🛡️ Jalur Aman Rumah (${step}/57)`
        : `Petak *${step}/57*${LUDO_SAFE_RINGS.has(getLudoRingPos(idx, step)) ? ' ⭐ Aman' : ''}`;
    return `${c.emoji} *${c.name}* (${playerDisplayTag(p)}): ${zone}`;
  });
  return lines.join('\n');
}

// ==========================================
// EXPORTS
// ==========================================
export function isGameCommand(cmd) {
  return (
    cmd in BANK_SOAL ||
    cmd === 'truthordare' ||
    cmd === 'family100' ||
    cmd === 'tebakbom' ||
    cmd === 'sambungkata' ||
    cmd === 'akinator' ||
    cmd === 'uno' ||
    cmd === 'ulartangga' ||
    cmd === 'ludo' ||
    cmd === 'monopoli' ||
    cmd === 'ww'
  );
}

export function isRichGameCommand(cmd) {
  return [
    'hint',
    'join',
    'startgame',
    'lempar',
    'roll',
    'buang',
    'ambil',
    'draw',
    'kartu',
    'hand',
    'vote',
    'skipvote',
    'kill',
    'cek',
    'protect',
  ].includes(cmd);
}

export async function startGame({ chatId, senderId, cmd, args, onTimeoutMsg }) {
  // Truth or Dare
  if (cmd === 'truthordare') {
    const mode = (args[0] || '').toLowerCase();
    if (!mode) {
      richGames.set(chatId, { type: 'truthordare_wait', player: senderId });
      return {
        text: `🎲 *TRUTH OR DARE*\n\nPilih salah satu dengan membalas chat:\n• Ketik *truth* (Jujur)\n• Ketik *dare* (Tantangan)`,
      };
    }
    const pickTruth = mode === 'truth';
    if (pickTruth) {
      const t = pickUniqueFromBank(chatId, 'truth', TRUTH_LIST);
      return { text: `🎲 *TRUTH OR DARE (TRUTH)*\n\nPertanyaan:\n"${t}"\n\nJawab jujur ya!` };
    }
    const d = pickUniqueFromBank(chatId, 'dare', DARE_LIST);
    return { text: `🎲 *TRUTH OR DARE (DARE)*\n\nTantangan:\n"${d}"\n\nWajib dilaksanakan!` };
  }

  // Cek apakah masih ada game aktif
  const existing = await getActiveGame(chatId);
  if (existing || richGames.has(chatId)) {
    const rg = richGames.get(chatId);
    const activeName = existing?.game_type || rg?.type || 'game';
    return {
      text: `⚠️ Masih ada *${activeName.toUpperCase()}* yang aktif di chat ini!\nKetik *.nyerah* untuk mengakhiri game sebelumnya.`,
    };
  }

  // 1. FAMILY 100
  if (cmd === 'family100') {
    const pick = pickUniqueFromBank(chatId, 'family100', FAMILY100_BANK);
    const state = {
      type: 'family100',
      q: pick.q,
      answers: pick.answers,
      found: {},
    };
    richGames.set(chatId, state);
    await createGameSession(chatId, senderId, 'family100', pick.q, pick.answers.join(', '));
    return { text: renderFamilyBoard(state) };
  }

  // 2. TEBAK BOM
  if (cmd === 'tebakbom') {
    const bombs = new Set();
    while (bombs.size < 2) {
      bombs.add(Math.floor(Math.random() * 9) + 1);
    }
    const state = {
      type: 'tebakbom',
      bombs: [...bombs],
      opened: [],
      exploded: null,
    };
    richGames.set(chatId, state);
    await createGameSession(chatId, senderId, 'tebakbom', 'Tebak Bom 1-9', state.bombs.join(','));
    return { text: renderBomBoard(state) };
  }

  // 3. SAMBUNG KATA
  if (cmd === 'sambungkata') {
    const word = pickUniqueFromBank(chatId, 'sambungkata', SAMBUNG_KATA_WORDS);
    const lastChar = word[word.length - 1].toUpperCase();
    const state = {
      type: 'sambungkata',
      currentWord: word,
      used: [word],
      rounds: 0,
    };
    richGames.set(chatId, state);
    await createGameSession(chatId, senderId, 'sambungkata', `Sambung kata dari ${word}`, lastChar);
    return {
      text: `🔤 *SAMBUNG KATA*\n\nKata pertama: *${word.toUpperCase()}*\nSambung dengan kata berawalan huruf *${lastChar}*!\nCapai 5 ronde untuk menang *+50 coin*.\nKetik *.nyerah* untuk berhenti.`,
    };
  }

  // 4. AKINATOR
  if (cmd === 'akinator') {
    const state = {
      type: 'akinator',
      step: 0,
      answers: [],
    };
    richGames.set(chatId, state);
    await createGameSession(chatId, senderId, 'akinator', 'Akinator', 'akinator');
    return {
      text: `🧞 *AKINATOR SPIVER*\nPikirkan 1 tokoh/karakter di kepalamu!\n\nPertanyaan 1:\n*Apakah karakter tersebut tokoh fiksi / anime / game?*\n\nBalas: *ya* / *tidak* / *mungkin*`,
    };
  }

  // 5. MULTIPLAYER LOBBY GAMES (.uno, .ulartangga, .ludo, .monopoli, .ww)
  if (['uno', 'ulartangga', 'ludo', 'monopoli', 'ww'].includes(cmd)) {
    const state = {
      type: cmd,
      phase: 'lobby',
      host: senderId,
      players: [senderId],
      turnIndex: 0,
      data: {},
    };
    richGames.set(chatId, state);
    await createGameSession(chatId, senderId, cmd, `Lobby ${cmd}`, cmd);
    const rulesHint =
      cmd === 'uno'
        ? 'Cocokkan warna/angka kartu meja, pakai Skip/Reverse/+2/Wild/+4!'
        : cmd === 'ww'
        ? 'Peran Werewolf, Seer, Guardian & Villager dikirim rahasia lewat DM, fase Malam & Voting Siang!'
        : cmd === 'ulartangga'
        ? 'Dadu 6 jalan lagi! Hati-hati ular & manfaatkan tangga ke petak 100.'
        : cmd === 'ludo'
        ? 'Keluar markas butuh dadu 6! Tabrak pion lawan di petak non-bintang hingga Finish 57.'
        : 'Kumpulkan uang terbanyak hingga $2000!';

    return {
      text: `🎮 *LOBBY ${cmd.toUpperCase()}*\n${rulesHint}\n\nHost: @${senderId.split('@')[0]}\nPemain (1): @${senderId.split('@')[0]}\n\n• Ketik *.join* untuk ikut main\n• Ketik *.startgame* untuk mulai bermain\n• Ketik *.nyerah* untuk membatalkan\n\nHadiah pemenang: *+50 coin*`,
      mentions: [senderId],
    };
  }

  // 6. QUIZ / TEBAK-TEBAKAN KLASIK (Anti-repeat per chat!)
  const bank = BANK_SOAL[cmd];
  if (!bank?.length) return { text: 'Game tidak ditemukan.' };
  const selected = pickUniqueFromBank(chatId, cmd, bank);

  await createGameSession(chatId, senderId, cmd, selected.q, selected.a.toLowerCase());
  richGames.set(chatId, {
    type: 'quiz',
    cmd,
    answer: selected.a.toLowerCase(),
    alt: Array.isArray(selected.alt) ? selected.alt.map((x) => x.toLowerCase()) : [],
    anyPrefix: selected.anyPrefix || null,
    desc: selected.desc || null,
  });

  scheduleQuizTimeout(chatId, selected.a, onTimeoutMsg);

  return {
    text: `🎮 *GAME: ${cmd.toUpperCase()}*\n\n${selected.q}\n\n⏱️ Waktu: 60 detik\n🏆 Hadiah: +50 coin\n💡 Ketik *.hint* untuk bantuan\n🏳️ Ketik *.nyerah* kalau menyerah (+1 coin)`,
  };
}

export async function handleRichGameCommand({
  chatId,
  senderId,
  cmd,
  args,
  onPrivateMsg,
  onBroadcastMsg,
}) {
  // Cek aksi malam Werewolf dari chat pribadi (.kill / .cek / .protect)
  if (['kill', 'cek', 'protect'].includes(cmd)) {
    const targetGroupId = wwPlayerToGroup.get(senderId) || chatId;
    const wwRg = richGames.get(targetGroupId);
    if (!wwRg || wwRg.type !== 'ww' || wwRg.data.phase !== 'night') {
      return { text: '⚠️ Tidak ada fase malam Werewolf yang sedang aktif untukmu saat ini.' };
    }
    if (!wwRg.data.alive.includes(senderId)) {
      return { text: '💀 Kamu sudah gugur dan tidak bisa melakukan aksi malam.' };
    }
    const role = wwRg.data.roles[senderId] || '';
    const idx = parseInt(args[0] || '0', 10) - 1;
    if (idx < 0 || idx >= wwRg.players.length) {
      return { text: `Pilih nomor pemain yang valid (1 - ${wwRg.players.length})!` };
    }
    const target = wwRg.players[idx];
    if (!wwRg.data.alive.includes(target)) {
      return { text: '💀 Pemain tersebut sudah mati! Pilih pemain yang masih hidup.' };
    }

    if (cmd === 'kill') {
      if (!role.includes('Werewolf')) return { text: '⛔ Hanya Werewolf yang bisa memakai *.kill*!' };
      if (target === senderId) return { text: '⚠️ Kamu tidak bisa memangsa dirimu sendiri!' };
      wwRg.data.nightActions.kill = target;
      const done = areAllHumanNightActionsDone(wwRg);
      if (done) {
        await resolveWwNight(targetGroupId, wwRg, onPrivateMsg, onBroadcastMsg);
      }
      return { text: `🐺 Target mangsa dikunci: *${playerDisplayTag(target)}*.` };
    }

    if (cmd === 'cek') {
      if (!role.includes('Seer')) return { text: '⛔ Hanya Seer yang bisa memakai *.cek*!' };
      wwRg.data.nightActions.cek = { seer: senderId, target };
      const done = areAllHumanNightActionsDone(wwRg);
      if (done) {
        await resolveWwNight(targetGroupId, wwRg, onPrivateMsg, onBroadcastMsg);
      }
      return { text: `🔮 Kamu memilih menerawang *${playerDisplayTag(target)}*. Hasilnya dikirim saat malam usai!` };
    }

    if (cmd === 'protect') {
      if (!role.includes('Guardian')) return { text: '⛔ Hanya Guardian yang bisa memakai *.protect*!' };
      wwRg.data.nightActions.protect = target;
      const done = areAllHumanNightActionsDone(wwRg);
      if (done) {
        await resolveWwNight(targetGroupId, wwRg, onPrivateMsg, onBroadcastMsg);
      }
      return { text: `🛡️ Kamu melindungi *${playerDisplayTag(target)}* malam ini!` };
    }
  }

  const rg = richGames.get(chatId);

  if (cmd === 'hint') {
    if (rg?.type === 'quiz') {
      return { text: `💡 *CLUE JAWABAN:*\n\`${makeHint(rg.answer)}\`` };
    }
    const active = await getActiveGame(chatId);
    if (active) {
      return { text: `💡 *CLUE JAWABAN:*\n\`${makeHint(active.answer)}\`` };
    }
    return { text: 'Tidak ada game kuis yang sedang aktif.' };
  }

  if (!rg || !['uno', 'ulartangga', 'ludo', 'monopoli', 'ww'].includes(rg.type)) {
    return { text: 'Tidak ada sesi game multiplayer aktif di chat ini.' };
  }

  if (cmd === 'join') {
    if (rg.phase !== 'lobby') {
      return { text: 'Game sudah dimulai!' };
    }
    if (rg.players.includes(senderId)) {
      return { text: 'Kamu sudah bergabung di lobby!' };
    }
    if (rg.players.length >= 6 && ['ludo', 'ulartangga'].includes(rg.type)) {
      return { text: 'Lobby sudah penuh (maksimal 6 pemain).' };
    }
    rg.players.push(senderId);
    return {
      text: `✅ @${senderId.split('@')[0]} bergabung ke *${rg.type.toUpperCase()}*!\nTotal pemain: ${rg.players.length}\nKetik *.startgame* untuk mulai.`,
      mentions: [senderId],
    };
  }

  if (cmd === 'startgame') {
    if (rg.phase !== 'lobby') {
      return { text: 'Game sudah berjalan!' };
    }

    if (rg.type === 'ww') {
      // Minimal 4 pemain untuk keseimbangan Werewolf
      const botNames = ['BOT_Budi@s.whatsapp.net', 'BOT_Sari@s.whatsapp.net', 'BOT_Riko@s.whatsapp.net', 'BOT_Dina@s.whatsapp.net'];
      let bIdx = 0;
      while (rg.players.length < 4 && bIdx < botNames.length) {
        rg.players.push(botNames[bIdx++]);
      }

      const rolePool = ['Werewolf 🐺', 'Seer 🔮', 'Guardian 🛡️', 'Villager 👨‍🌾'];
      if (rg.players.length >= 6) rolePool.push('Werewolf 🐺');
      while (rolePool.length < rg.players.length) rolePool.push('Villager 👨‍🌾');
      // Acak rolePool
      for (let i = rolePool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rolePool[i], rolePool[j]] = [rolePool[j], rolePool[i]];
      }

      rg.phase = 'playing';
      rg.data.roles = {};
      rg.data.alive = [...rg.players];
      rg.data.round = 1;
      rg.data.nightActions = {};
      rg.data.votes = {};

      rg.players.forEach((p, idx) => {
        rg.data.roles[p] = rolePool[idx];
        if (!p.startsWith('BOT_')) {
          wwPlayerToGroup.set(p, chatId);
        }
      });

      const listStr = formatWwPlayerList(rg.players, rg.data.alive);
      if (onPrivateMsg) {
        for (const p of rg.players) {
          if (p.startsWith('BOT_')) continue;
          const r = rg.data.roles[p];
          onPrivateMsg(p, `🎭 *ROLE WEREWOLF KAMU:*\nKamu mendapatkan peran: *${r}*\nJaga kerahasiaan rolemu!`);
        }
      }
      const nightIntro = await startWwNightPhase(
        chatId,
        rg,
        `🐺 *WEREWOLF DIMULAI!*\nDaftar Pemain (${rg.players.length}):\n${listStr}`,
        onPrivateMsg,
        onBroadcastMsg
      );
      return {
        text: nightIntro,
        mentions: rg.players.filter((p) => !p.startsWith('BOT_')),
      };
    }

    // Jika main sendiri, tambahkan Bot sebagai lawan
    if (rg.players.length === 1) {
      rg.players.push('BOT_SPIVER@s.whatsapp.net');
    }
    rg.phase = 'playing';
    rg.turnIndex = 0;

    if (rg.type === 'uno') {
      rg.data.deck = createUnoDeck();
      rg.data.direction = 1;
      // Cari kartu pembuka bukan Wild
      let topIdx = rg.data.deck.findIndex((c) => c.color !== 'wild' && /^\d+$/.test(c.value));
      if (topIdx === -1) topIdx = 0;
      rg.data.topCard = rg.data.deck.splice(topIdx, 1)[0];
      rg.data.activeColor = rg.data.topCard.color;
      rg.data.hands = {};
      for (const p of rg.players) {
        rg.data.hands[p] = drawFromUnoDeck(rg, 7);
      }

      const humanPlayers = rg.players.filter((p) => !p.startsWith('BOT_'));
      const isSolo = humanPlayers.length === 1;
      if (!isSolo && onPrivateMsg) {
        for (const p of humanPlayers) {
          onPrivateMsg(
            p,
            `🃏 *KARTU UNO KAMU:*\n${formatUnoHand(rg.data.hands[p])}\n\nKetik *.buang <nomor>* di grup saat giliranmu! (atau *.kartu* untuk cek kartu)`
          );
        }
      }

      const p0 = rg.players[0];
      const handSection = isSolo
        ? `\n\nKartu kamu:\n${formatUnoHand(rg.data.hands[p0])}`
        : `\n\n📩 Kartu dibagikan lewat chat pribadi (ketik *.kartu* jika belum masuk).`;

      return {
        text: `🃏 *UNO DIMULAI!*\nKartu di meja: *${formatUnoCard(rg.data.topCard)}*\n\nGiliran: @${p0.split('@')[0]}${handSection}\n\nKetik *.buang <nomor> [warna jika Wild]* atau *.ambil*`,
        mentions: [p0],
      };
    }

    if (rg.type === 'ulartangga') {
      rg.data.pos = {};
      rg.data.consecutiveSix = 0;
      for (const p of rg.players) rg.data.pos[p] = 0;
      const p0 = rg.players[0];
      return {
        text: `🎲 *ULAR TANGGA DIMULAI!*\nCapai tepat petak *100* untuk menang (+50 coin).\nDadu *6* mendapat kesempatan lempar lagi!\n\n${renderUlarTanggaStatus(rg)}\n\nGiliran pertama: @${p0.split('@')[0]}\nKetik *.lempar* atau *.roll*!`,
        mentions: rg.players.filter((p) => !p.startsWith('BOT_')),
      };
    }

    if (rg.type === 'ludo') {
      rg.data.step = {};
      rg.data.consecutiveSix = 0;
      for (const p of rg.players) rg.data.step[p] = 0;
      const p0 = rg.players[0];
      return {
        text: `🎯 *LUDO DIMULAI!*\nAturan: Dadu *6* keluar dari Markas & lempar lagi! Tabrak pion lawan di petak biasa untuk mengembalikannya ke Markas.\n\n${renderLudoStatus(rg)}\n\nGiliran pertama: @${p0.split('@')[0]}\nKetik *.lempar* atau *.roll*!`,
        mentions: rg.players.filter((p) => !p.startsWith('BOT_')),
      };
    }

    if (rg.type === 'monopoli') {
      rg.data.pos = {};
      rg.data.cash = {};
      for (const p of rg.players) {
        rg.data.pos[p] = 0;
        rg.data.cash[p] = 1000;
      }
      const p0 = rg.players[0];
      return {
        text: `🎲 *MONOPOLI DIMULAI!*\nKumpulkan harta hingga *$2000* lebih dulu!\n\nGiliran pertama: @${p0.split('@')[0]}\nKetik *.lempar* atau *.roll* untuk melempar dadu!`,
        mentions: [p0],
      };
    }
  }

  // .kartu / .hand untuk UNO
  if (rg.type === 'uno' && (cmd === 'kartu' || cmd === 'hand')) {
    const hand = rg.data.hands?.[senderId];
    if (!hand) return { text: 'Kamu tidak terdaftar di game UNO ini.' };
    const humanCount = rg.players.filter((p) => !p.startsWith('BOT_')).length;
    if (humanCount > 1 && onPrivateMsg) {
      onPrivateMsg(senderId, `🃏 *KARTU UNO KAMU:*\n${formatUnoHand(hand)}`);
      return { text: `📩 @${senderId.split('@')[0]}, daftar kartumu sudah dikirim via chat pribadi!`, mentions: [senderId] };
    }
    return {
      text: `🃏 *KARTU UNO @${senderId.split('@')[0]}:*\n${formatUnoHand(hand)}`,
      mentions: [senderId],
    };
  }

  // Gameplay turns
  const currentPlayer = rg.players[rg.turnIndex];

  // ==========================================
  // GAMEPLAY: UNO
  // ==========================================
  if (rg.type === 'uno' && ['buang', 'ambil', 'draw'].includes(cmd)) {
    if (senderId !== currentPlayer) {
      return { text: `⏳ Sabar! Sekarang giliran @${currentPlayer.split('@')[0]}.`, mentions: [currentPlayer] };
    }
    const hand = rg.data.hands[senderId];
    let stepAdvance = 1;
    let actionNote = '';
    const direction = rg.data.direction || 1;
    const totalP = rg.players.length;
    const stepNext = (fromIdx, steps = 1) =>
      ((fromIdx + direction * steps) % totalP + totalP) % totalP;

    if (cmd === 'ambil' || cmd === 'draw') {
      const [drawn] = drawFromUnoDeck(rg, 1);
      hand.push(drawn);
      actionNote = `🃏 @${senderId.split('@')[0]} mengambil 1 kartu dari dek.`;
    } else {
      const idx = parseInt(args[0] || '0', 10) - 1;
      if (idx < 0 || idx >= hand.length) {
        return { text: `Pilih nomor kartu yang valid (1 - ${hand.length})! Ketik *.kartu* untuk melihat kartumu.` };
      }
      const chosenCard = hand[idx];
      if (!canPlayUnoCard(chosenCard, rg.data.topCard, rg.data.activeColor)) {
        return {
          text: `❌ Kartu *${formatUnoCard(chosenCard)}* tidak cocok dengan meja (*${formatUnoCard(rg.data.topCard)}* / warna *${UNO_COLOR_MAP[rg.data.activeColor]?.label || rg.data.activeColor}*)!\nPilih kartu lain atau ketik *.ambil*`,
        };
      }

      hand.splice(idx, 1);
      rg.data.topCard = chosenCard;

      if (chosenCard.color === 'wild') {
        const chosenCol = (args[1] || '').toLowerCase();
        const validCol = UNO_COLOR_MAP[chosenCol]?.key || 'merah';
        rg.data.activeColor = validCol;
      } else {
        rg.data.activeColor = chosenCard.color;
      }

      actionNote = `🃏 @${senderId.split('@')[0]} membuang *${formatUnoCard(chosenCard)}*${chosenCard.color === 'wild' ? ` (Warna → *${UNO_COLOR_MAP[rg.data.activeColor].label}*)` : ''}`;

      if (hand.length === 0) {
        richGames.delete(chatId);
        await deleteGameSession(chatId);
        const updated = await addCoin(senderId, 50, { applyVipBonus: true });
        return {
          text: `${actionNote}\n\n🎉 *UNO SELESAI! @${senderId.split('@')[0]} MENANG!*\nKartumu habis duluan!\nHadiah: *+${updated.lastAwarded} coin*${updated.isVipBonus ? ' 👑(VIP 2x)' : ''} (Total coin: ${updated.coin})`,
          mentions: [senderId],
        };
      }
      if (hand.length === 1) {
        actionNote += `\n🔥 *UNO!* Sisa 1 kartu lagi!`;
      }

      // Efek khusus kartu aksi UNO
      if (chosenCard.value === 'Skip') {
        const skipped = rg.players[stepNext(rg.turnIndex, 1)];
        actionNote += `\n🚫 Giliran ${playerDisplayTag(skipped)} di-skip!`;
        stepAdvance = 2;
      } else if (chosenCard.value === 'Reverse') {
        if (totalP === 2) {
          stepAdvance = 2;
          actionNote += `\n🔄 Reverse! Main lagi.`;
        } else {
          rg.data.direction = direction * -1;
          actionNote += `\n🔄 Arah permainan berbalik!`;
        }
      } else if (chosenCard.value === '+2') {
        const victim = rg.players[stepNext(rg.turnIndex, 1)];
        const penalty = drawFromUnoDeck(rg, 2);
        rg.data.hands[victim].push(...penalty);
        actionNote += `\n💥 ${playerDisplayTag(victim)} tarik *+2 kartu* & kena skip!`;
        stepAdvance = 2;
      } else if (chosenCard.value === 'Wild +4') {
        const victim = rg.players[stepNext(rg.turnIndex, 1)];
        const penalty = drawFromUnoDeck(rg, 4);
        rg.data.hands[victim].push(...penalty);
        actionNote += `\n💥 ${playerDisplayTag(victim)} tarik *+4 kartu* & kena skip!`;
        stepAdvance = 2;
      }
    }

    const dirNow = rg.data.direction || 1;
    rg.turnIndex = ((rg.turnIndex + dirNow * stepAdvance) % totalP + totalP) % totalP;
    let nextP = rg.players[rg.turnIndex];

    // Jika giliran Bot AI
    let botLog = '';
    let safety = 0;
    while (nextP === 'BOT_SPIVER@s.whatsapp.net' && safety < 3) {
      safety++;
      const botHand = rg.data.hands[nextP];
      const playableIdx = botHand.findIndex((c) => canPlayUnoCard(c, rg.data.topCard, rg.data.activeColor));
      let botAdvance = 1;
      if (playableIdx !== -1) {
        const botCard = botHand.splice(playableIdx, 1)[0];
        rg.data.topCard = botCard;
        if (botCard.color === 'wild') {
          const cols = ['merah', 'biru', 'hijau', 'kuning'];
          rg.data.activeColor = cols[Math.floor(Math.random() * cols.length)];
        } else {
          rg.data.activeColor = botCard.color;
        }
        botLog += `\n🤖 Bot membuang *${formatUnoCard(botCard)}*${botCard.color === 'wild' ? ` (Warna → *${UNO_COLOR_MAP[rg.data.activeColor].label}*)` : ''} (sisa ${botHand.length} kartu)`;

        if (botHand.length === 0) {
          richGames.delete(chatId);
          await deleteGameSession(chatId);
          const updated = await addCoin(senderId, 1, { applyVipBonus: true });
          return { text: `${actionNote}${botLog}\n\n🤖 *BOT MENANG UNO!* Kamu mendapat +${updated.lastAwarded} coin hiburan.` };
        }
        if (botCard.value === 'Skip' || (botCard.value === 'Reverse' && totalP === 2)) {
          botAdvance = 2;
        } else if (botCard.value === '+2' || botCard.value === 'Wild +4') {
          const cnt = botCard.value === '+2' ? 2 : 4;
          const victim = rg.players[((rg.turnIndex + dirNow) % totalP + totalP) % totalP];
          rg.data.hands[victim].push(...drawFromUnoDeck(rg, cnt));
          botLog += ` 💥 ${playerDisplayTag(victim)} kena *+${cnt} kartu* & skip!`;
          botAdvance = 2;
        }
      } else {
        botHand.push(...drawFromUnoDeck(rg, 1));
        botLog += `\n🤖 Bot tidak punya kartu cocok dan mengambil 1 kartu (sisa ${botHand.length} kartu).`;
      }
      rg.turnIndex = ((rg.turnIndex + dirNow * botAdvance) % totalP + totalP) % totalP;
      nextP = rg.players[rg.turnIndex];
    }

    const humanCount = rg.players.filter((p) => !p.startsWith('BOT_')).length;
    const isSolo = humanCount === 1;
    const activeColInfo = UNO_COLOR_MAP[rg.data.activeColor];
    const tableInfo = `🃏 Meja: *${formatUnoCard(rg.data.topCard)}* (Warna aktif: ${activeColInfo?.emoji || ''} *${activeColInfo?.label || rg.data.activeColor}*)`;
    const handBlock = isSolo
      ? `\n\nKartu kamu:\n${formatUnoHand(rg.data.hands[nextP])}`
      : `\n\nCek kartumu dengan ketik *.kartu*`;

    if (!isSolo && onPrivateMsg && !nextP.startsWith('BOT_')) {
      onPrivateMsg(nextP, `🔔 Giliranmu di *UNO*!\n${tableInfo}\n\nKartu kamu:\n${formatUnoHand(rg.data.hands[nextP])}`);
    }

    return {
      text: `${actionNote}${botLog}\n\n${tableInfo}\nGiliran: @${nextP.split('@')[0]}${handBlock}\n\nKetik *.buang <nomor>* (atau *.buang <nomor> merah* untuk Wild) / *.ambil*`,
      mentions: [senderId, nextP].filter((x) => !x.startsWith('BOT_')),
    };
  }

  // ==========================================
  // GAMEPLAY: ULAR TANGGA, LUDO, MONOPOLI
  // ==========================================
  if (['ulartangga', 'ludo', 'monopoli'].includes(rg.type) && (cmd === 'lempar' || cmd === 'roll')) {
    if (senderId !== currentPlayer) {
      return { text: `⏳ Sekarang giliran @${currentPlayer.split('@')[0]}.`, mentions: [currentPlayer] };
    }
    const dice = Math.floor(Math.random() * 6) + 1;

    if (rg.type === 'ulartangga') {
      const oldPos = rg.data.pos[senderId] || 0;
      let newPos = oldPos + dice;
      let eventMsg = `🎲 @${senderId.split('@')[0]} lempar dadu *${dice}* (${oldPos} → ${newPos})`;

      if (newPos > 100) {
        const bounce = 100 - (newPos - 100);
        eventMsg += ` 🔄 Kelebihan, mundur ke *${bounce}*`;
        newPos = bounce;
      }
      if (UT_LADDERS[newPos]) {
        const dest = UT_LADDERS[newPos];
        eventMsg += ` 🪜 Naik tangga ke *${dest}*!`;
        newPos = dest;
      } else if (UT_SNAKES[newPos]) {
        const dest = UT_SNAKES[newPos];
        eventMsg += ` 🐍 Digigit ular turun ke *${dest}*!`;
        newPos = dest;
      }
      rg.data.pos[senderId] = newPos;

      if (newPos === 100) {
        richGames.delete(chatId);
        await deleteGameSession(chatId);
        const updated = await addCoin(senderId, 50, { applyVipBonus: true });
        return {
          text: `${eventMsg}\n\n${renderUlarTanggaStatus(rg)}\n\n🏆 *@${senderId.split('@')[0]} SAMPAI PETAK 100 & MENANG ULAR TANGGA!*\nHadiah: *+${updated.lastAwarded} coin*${updated.isVipBonus ? ' 👑(VIP 2x)' : ''} (Total: ${updated.coin})`,
          mentions: [senderId],
        };
      }

      if (dice === 6 && (rg.data.consecutiveSix || 0) < 2) {
        rg.data.consecutiveSix = (rg.data.consecutiveSix || 0) + 1;
        return {
          text: `${eventMsg}\n🎯 Dapat angka *6*! Bonus lempar lagi @${senderId.split('@')[0]}!\n\n${renderUlarTanggaStatus(rg)}\n\nKetik *.lempar* lagi!`,
          mentions: [senderId],
        };
      }
      rg.data.consecutiveSix = 0;

      rg.turnIndex = (rg.turnIndex + 1) % rg.players.length;
      let nextP = rg.players[rg.turnIndex];
      let botTurnMsg = '';

      if (nextP === 'BOT_SPIVER@s.whatsapp.net') {
        const bDice = Math.floor(Math.random() * 6) + 1;
        let bPos = (rg.data.pos[nextP] || 0) + bDice;
        if (bPos > 100) bPos = 100 - (bPos - 100);
        if (UT_LADDERS[bPos]) bPos = UT_LADDERS[bPos];
        else if (UT_SNAKES[bPos]) bPos = UT_SNAKES[bPos];
        rg.data.pos[nextP] = bPos;
        botTurnMsg = `\n🤖 Bot lempar dadu *${bDice}* → petak *${bPos}*.`;
        if (bPos === 100) {
          richGames.delete(chatId);
          await deleteGameSession(chatId);
          const updated = await addCoin(senderId, 1, { applyVipBonus: true });
          return {
            text: `${eventMsg}${botTurnMsg}\n\n${renderUlarTanggaStatus(rg)}\n\n🤖 *BOT MENANG ULAR TANGGA!* Kamu mendapat +${updated.lastAwarded} coin hiburan.`,
          };
        }
        rg.turnIndex = (rg.turnIndex + 1) % rg.players.length;
        nextP = rg.players[rg.turnIndex];
      }

      return {
        text: `${eventMsg}${botTurnMsg}\n\n${renderUlarTanggaStatus(rg)}\n\nGiliran: @${nextP.split('@')[0]} (ketik *.lempar*)`,
        mentions: rg.players.filter((p) => !p.startsWith('BOT_')),
      };
    }

    if (rg.type === 'ludo') {
      const pIdx = rg.players.indexOf(senderId);
      const oldStep = rg.data.step[senderId] || 0;
      let newStep = oldStep;
      let bonus = false;
      let eventMsg = `🎲 @${senderId.split('@')[0]} lempar dadu *${dice}*!`;

      if (oldStep === 0) {
        if (dice === 6) {
          newStep = 1;
          bonus = true;
          eventMsg += ` 🚀 Keluar dari Markas ke Start (petak 1)! Bonus lempar lagi!`;
        } else {
          eventMsg += ` 🏠 Masih di Markas (harus dapat dadu *6* untuk keluar).`;
        }
      } else {
        if (oldStep + dice > 57) {
          eventMsg += ` ⚠️ Terlalu besar untuk masuk Finish 57 (tetap di petak *${oldStep}*).`;
        } else {
          newStep = oldStep + dice;
          eventMsg += ` Melangkah ke petak *${newStep}/57*.`;
          // Cek tabrak pion lawan di shared ring (step 1..51)
          const myRing = getLudoRingPos(pIdx, newStep);
          if (myRing !== null && !LUDO_SAFE_RINGS.has(myRing)) {
            for (let oIdx = 0; oIdx < rg.players.length; oIdx++) {
              const other = rg.players[oIdx];
              if (other === senderId) continue;
              const otherStep = rg.data.step[other] || 0;
              const otherRing = getLudoRingPos(oIdx, otherStep);
              if (otherRing !== null && otherRing === myRing) {
                rg.data.step[other] = 0;
                bonus = true;
                eventMsg += `\n💥 Pion ${playerDisplayTag(other)} tertabrak dan pulang ke Markas! Bonus lempar lagi!`;
              }
            }
          }
        }
        if (dice === 6) bonus = true;
      }

      rg.data.step[senderId] = newStep;

      if (newStep >= 57) {
        richGames.delete(chatId);
        await deleteGameSession(chatId);
        const updated = await addCoin(senderId, 50, { applyVipBonus: true });
        return {
          text: `${eventMsg}\n\n${renderLudoStatus(rg)}\n\n🏆 *@${senderId.split('@')[0]} FINISH & MENANG LUDO!*\nHadiah: *+${updated.lastAwarded} coin*${updated.isVipBonus ? ' 👑(VIP 2x)' : ''} (Total: ${updated.coin})`,
          mentions: [senderId],
        };
      }

      if (bonus && (rg.data.consecutiveSix || 0) < 2) {
        rg.data.consecutiveSix = (rg.data.consecutiveSix || 0) + 1;
        return {
          text: `${eventMsg}\n\n${renderLudoStatus(rg)}\n\n🎯 Lempar lagi @${senderId.split('@')[0]}! Ketik *.lempar*`,
          mentions: rg.players.filter((p) => !p.startsWith('BOT_')),
        };
      }
      rg.data.consecutiveSix = 0;

      rg.turnIndex = (rg.turnIndex + 1) % rg.players.length;
      let nextP = rg.players[rg.turnIndex];
      let botTurnMsg = '';

      if (nextP === 'BOT_SPIVER@s.whatsapp.net') {
        const bIdx = rg.players.indexOf(nextP);
        const bDice = Math.floor(Math.random() * 6) + 1;
        const bOld = rg.data.step[nextP] || 0;
        let bNew = bOld;
        if (bOld === 0 && bDice === 6) bNew = 1;
        else if (bOld > 0 && bOld + bDice <= 57) bNew = bOld + bDice;
        rg.data.step[nextP] = bNew;
        botTurnMsg = `\n🤖 Bot lempar dadu *${bDice}* → petak *${bNew}/57*.`;
        const bRing = getLudoRingPos(bIdx, bNew);
        if (bRing !== null && !LUDO_SAFE_RINGS.has(bRing)) {
          for (let oIdx = 0; oIdx < rg.players.length; oIdx++) {
            const other = rg.players[oIdx];
            if (other === nextP) continue;
            if (getLudoRingPos(oIdx, rg.data.step[other] || 0) === bRing) {
              rg.data.step[other] = 0;
              botTurnMsg += ` 💥 Pion ${playerDisplayTag(other)} tertabrak Bot balik ke Markas!`;
            }
          }
        }
        if (bNew >= 57) {
          richGames.delete(chatId);
          await deleteGameSession(chatId);
          const updated = await addCoin(senderId, 1, { applyVipBonus: true });
          return { text: `${eventMsg}${botTurnMsg}\n\n🤖 *BOT MENANG LUDO!* Kamu mendapat +${updated.lastAwarded} coin hiburan.` };
        }
        rg.turnIndex = (rg.turnIndex + 1) % rg.players.length;
        nextP = rg.players[rg.turnIndex];
      }

      return {
        text: `${eventMsg}${botTurnMsg}\n\n${renderLudoStatus(rg)}\n\nGiliran: @${nextP.split('@')[0]} (ketik *.lempar*)`,
        mentions: rg.players.filter((p) => !p.startsWith('BOT_')),
      };
    }

    if (rg.type === 'monopoli') {
      const tiles = ['Start', 'Jakarta', 'Bandung', 'Dana Umum (+200)', 'Penjara (-150)', 'Surabaya', 'Bali', 'Medan'];
      const pos = (rg.data.pos[senderId] || 0) + dice;
      const tileName = tiles[pos % tiles.length];
      let cash = rg.data.cash[senderId] || 1000;
      if (tileName.includes('+200')) cash += 200;
      else if (tileName.includes('-150')) cash -= 150;
      else cash += 150;
      rg.data.pos[senderId] = pos;
      rg.data.cash[senderId] = cash;
      const note = ` mendarat di *${tileName}* (Uang: $${cash})`;
      if (cash >= 2000) {
        richGames.delete(chatId);
        await deleteGameSession(chatId);
        const updated = await addCoin(senderId, 50, { applyVipBonus: true });
        return {
          text: `🎲 Dadu: *${dice}*${note}\n🏆 *@${senderId.split('@')[0]} MENANG MONOPOLI!*\nHadiah: *+${updated.lastAwarded} coin*${updated.isVipBonus ? ' 👑(VIP 2x)' : ''} (Total: ${updated.coin})`,
          mentions: [senderId],
        };
      }
      rg.turnIndex = (rg.turnIndex + 1) % rg.players.length;
      let nextP = rg.players[rg.turnIndex];
      let botTurnMsg = '';
      if (nextP === 'BOT_SPIVER@s.whatsapp.net') {
        const botDice = Math.floor(Math.random() * 6) + 1;
        rg.data.pos[nextP] = (rg.data.pos[nextP] || 0) + botDice;
        botTurnMsg = `\n🤖 Bot melempar dadu *${botDice}* -> posisi ${rg.data.pos[nextP]}.`;
        rg.turnIndex = (rg.turnIndex + 1) % rg.players.length;
        nextP = rg.players[rg.turnIndex];
      }
      return {
        text: `🎲 @${senderId.split('@')[0]} melempar dadu *${dice}* -> posisi *${pos}*${note}${botTurnMsg}\n\nGiliran: @${nextP.split('@')[0]} (ketik *.lempar*)`,
        mentions: [senderId, nextP],
      };
    }
  }

  // ==========================================
  // GAMEPLAY: WEREWOLF VOTING SIANG
  // ==========================================
  if (rg.type === 'ww' && (cmd === 'vote' || cmd === 'skipvote')) {
    if (rg.data.phase !== 'day') {
      return { text: '🌙 Sekarang masih fase Malam! Tunggu matahari terbit untuk voting.' };
    }
    if (!rg.data.alive.includes(senderId)) {
      return { text: '💀 Kamu sudah mati dan tidak memiliki hak suara.' };
    }

    if (cmd === 'skipvote') {
      rg.data.votes[senderId] = 'SKIP';
    } else {
      const idx = parseInt(args[0] || '0', 10) - 1;
      if (idx < 0 || idx >= rg.players.length) {
        return { text: `Ketik *.vote <nomor>* (1 - ${rg.players.length})!` };
      }
      const target = rg.players[idx];
      if (!rg.data.alive.includes(target)) {
        return { text: '💀 Pemain tersebut sudah mati!' };
      }
      rg.data.votes[senderId] = target;
    }

    const aliveHumans = rg.data.alive.filter((p) => !p.startsWith('BOT_'));
    const allHumansVoted = aliveHumans.every((p) => Boolean(rg.data.votes[p]));
    if (allHumansVoted) {
      await resolveWwVote(chatId, rg, onPrivateMsg, onBroadcastMsg);
      return null;
    }

    const votedCount = aliveHumans.filter((p) => rg.data.votes[p]).length;
    return {
      text: `🗳️ Suara @${senderId.split('@')[0]} dicatat! (${votedCount}/${aliveHumans.length} pemain sudah vote).`,
      mentions: [senderId],
    };
  }

  return { text: 'Perintah game tidak valid untuk sesi saat ini.' };
}

export async function handleGameAnswer({ chatId, senderId, text }) {
  const cleanText = normalizeAnswer(text || '');
  if (!cleanText) return null;

  const rg = richGames.get(chatId);

  // Truth or Dare pilihan cepat
  if (rg?.type === 'truthordare_wait' && (cleanText === 'truth' || cleanText === 'dare')) {
    richGames.delete(chatId);
    if (cleanText === 'truth') {
      const t = pickUniqueFromBank(chatId, 'truth', TRUTH_LIST);
      return { handled: true, text: `🎲 *TRUTH*\n"${t}"` };
    }
    const d = pickUniqueFromBank(chatId, 'dare', DARE_LIST);
    return { handled: true, text: `🎲 *DARE*\n"${d}"` };
  }

  const active = await getActiveGame(chatId);
  if (!active && !rg) return null;

  // Menyerah
  if (cleanText === '.nyerah' || cleanText === 'nyerah') {
    clearTimer(chatId);
    const ans = active?.answer || rg?.answer || '-';
    let extraText = `Jawaban yang benar: *${String(ans).toUpperCase()}*`;
    if (rg?.type === 'family100') {
      extraText = `Semua jawaban:\n${rg.answers.map((a, i) => `${i + 1}. ${a.toUpperCase()}`).join('\n')}`;
    } else if (rg?.type === 'tebakbom') {
      extraText = `Posisi bom ada di nomor: *${rg.bombs.join(', ')}*`;
    } else if (rg?.type === 'ww') {
      clearWwMappings(rg.players);
      extraText = `Permainan Werewolf dibatalkan.`;
    } else if (rg && ['uno', 'ulartangga', 'ludo', 'monopoli'].includes(rg.type)) {
      extraText = `Permainan ${rg.type.toUpperCase()} dihentikan.`;
    }
    richGames.delete(chatId);
    await deleteGameSession(chatId);
    const updated = await addCoin(senderId, 1, { applyVipBonus: true });
    return {
      handled: true,
      text: `🏳️ *KAMU MENYERAH / GAME DIHENTIKAN!*\n\n${extraText}\nKamu mendapat +${updated.lastAwarded} coin (Total coin: ${updated.coin}).`,
    };
  }

  // Family 100
  if (rg?.type === 'family100') {
    const idx = rg.answers.findIndex((a, i) => !rg.found[i] && normalizeAnswer(a) === cleanText);
    if (idx !== -1) {
      rg.found[idx] = senderId;
      const totalFound = Object.keys(rg.found).length;
      if (totalFound >= rg.answers.length) {
        richGames.delete(chatId);
        await deleteGameSession(chatId);
        const updated = await addCoin(senderId, 50, { applyVipBonus: true });
        return {
          handled: true,
          text: `${renderFamilyBoard(rg)}\n\n🎉 *SEMUA JAWABAN TERBONGKAR!*\n@${senderId.split('@')[0]} mendapat bonus *+${updated.lastAwarded} coin*${updated.isVipBonus ? ' 👑(VIP 2x)' : ''} (Total: ${updated.coin})!`,
          mentions: [senderId],
        };
      }
      const updated = await addCoin(senderId, 10, { applyVipBonus: true });
      return {
        handled: true,
        text: `${renderFamilyBoard(rg)}\n\n✅ @${senderId.split('@')[0]} benar! (+${updated.lastAwarded} coin, total: ${updated.coin})`,
        mentions: [senderId],
      };
    }
    return null;
  }

  // Tebak Bom
  if (rg?.type === 'tebakbom' && /^[1-9]$/.test(cleanText)) {
    const num = parseInt(cleanText, 10);
    if (rg.opened.includes(num)) {
      return { handled: true, text: `Nomor ${num} sudah dibuka! Pilih angka lain.` };
    }
    if (rg.bombs.includes(num)) {
      rg.exploded = num;
      const board = renderBomBoard(rg);
      richGames.delete(chatId);
      await deleteGameSession(chatId);
      const updated = await addCoin(senderId, 1, { applyVipBonus: true });
      return {
        handled: true,
        text: `${board}\n\n💥 *DUARRR! Nomor ${num} adalah BOM!*\nGame berakhir. Kamu mendapat +${updated.lastAwarded} coin hiburan (Total: ${updated.coin}).`,
      };
    }
    rg.opened.push(num);
    if (rg.opened.length >= 5) {
      const board = renderBomBoard(rg);
      richGames.delete(chatId);
      await deleteGameSession(chatId);
      const updated = await addCoin(senderId, 50, { applyVipBonus: true });
      return {
        handled: true,
        text: `${board}\n\n🎉 *SELAMAT! Kamu berhasil membuka 5 kotak aman tanpa kena bom!*\nHadiah: *+${updated.lastAwarded} coin*${updated.isVipBonus ? ' 👑(VIP 2x)' : ''} (Total: ${updated.coin})`,
      };
    }
    return {
      handled: true,
      text: `${renderBomBoard(rg)}\n\n✅ Kotak ${num} AMAN! (${rg.opened.length}/5 aman)`,
    };
  }

  // Sambung Kata
  if (rg?.type === 'sambungkata' && /^[a-z]{3,}$/i.test(cleanText)) {
    const needStart = rg.currentWord[rg.currentWord.length - 1].toLowerCase();
    if (!cleanText.startsWith(needStart)) return null;
    if (rg.used.includes(cleanText)) {
      return { handled: true, text: `Kata *${cleanText}* sudah dipakai! Coba kata lain berawalan *${needStart.toUpperCase()}*.` };
    }
    rg.used.push(cleanText);
    rg.rounds += 1;

    if (rg.rounds >= 5) {
      richGames.delete(chatId);
      await deleteGameSession(chatId);
      const updated = await addCoin(senderId, 50, { applyVipBonus: true });
      return {
        handled: true,
        text: `🎉 *HEBAT! 5 RONDE SAMBUNG KATA SELESAI!*\n@${senderId.split('@')[0]} menang dan mendapat *+${updated.lastAwarded} coin*${updated.isVipBonus ? ' 👑(VIP 2x)' : ''} (Total: ${updated.coin})!`,
        mentions: [senderId],
      };
    }

    const playerLast = cleanText[cleanText.length - 1];
    const botReply =
      SAMBUNG_KATA_WORDS.find((w) => w.startsWith(playerLast) && !rg.used.includes(w)) ||
      `${playerLast}ama`;
    rg.used.push(botReply);
    rg.currentWord = botReply;
    const nextStart = botReply[botReply.length - 1].toUpperCase();

    return {
      handled: true,
      text: `✅ *${cleanText.toUpperCase()}* diterima! (Ronde ${rg.rounds}/5)\n🤖 Bot menjawab: *${botReply.toUpperCase()}*\n\nGiliranmu: kata berawalan *${nextStart}*!`,
    };
  }

  // Akinator
  if (rg?.type === 'akinator' && ['ya', 'tidak', 'mungkin'].includes(cleanText)) {
    rg.answers.push(cleanText);
    rg.step += 1;
    const questions = [
      'Apakah karakter tersebut berasal dari Indonesia?',
      'Apakah karakter tersebut sering muncul di TV / YouTube / Anime?',
      'Apakah karakter tersebut berjenis kelamin laki-laki?',
    ];
    if (rg.step <= questions.length) {
      return {
        handled: true,
        text: `🧞 *AKINATOR (Pertanyaan ${rg.step + 1})*\n*${questions[rg.step - 1]}*\n\nBalas: *ya* / *tidak* / *mungkin*`,
      };
    }
    const guessPool =
      rg.answers[0] === 'ya'
        ? ['Monkey D. Luffy', 'Naruto Uzumaki', 'Upin & Ipin', 'Gojo Satoru']
        : rg.answers[1] === 'ya'
        ? ['Presiden Prabowo', 'Windah Basudara', 'Raffi Ahmad', 'Raisa']
        : ['Elon Musk', 'Cristiano Ronaldo', 'Albert Einstein', 'Taylor Swift'];
    const guess = guessPool[Math.floor(Math.random() * guessPool.length)];
    richGames.delete(chatId);
    await deleteGameSession(chatId);
    const updated = await addCoin(senderId, 50, { applyVipBonus: true });
    return {
      handled: true,
      text: `🧞 *AKU TAHU!*\nKarakter yang kamu pikirkan pasti mendekati: *${guess}*!\nTerima kasih sudah bermain Akinator (+${updated.lastAwarded} coin${updated.isVipBonus ? ' 👑 VIP 2x' : ''}, Total: ${updated.coin}).`,
    };
  }

  // Kuis klasik
  if (active) {
    const normalizedAnswer = normalizeAnswer(active.answer);
    const altMatches = Array.isArray(rg?.alt) && rg.alt.some((x) => normalizeAnswer(x) === cleanText);
    const prefixMatch =
      rg?.anyPrefix && cleanText.length >= 3 && cleanText.startsWith(rg.anyPrefix) && !cleanText.startsWith('.');

    if (cleanText === normalizedAnswer || altMatches || prefixMatch) {
      clearTimer(chatId);
      const desc = rg?.desc ? `\n_${rg.desc}_` : '';
      richGames.delete(chatId);
      await deleteGameSession(chatId);
      const updated = await addCoin(senderId, 50, { applyVipBonus: true });
      return {
        handled: true,
        text: `🎉 *BENAR SEKALI!*\n\nJawaban: *${cleanText.toUpperCase()}*${desc}\nSelamat! Kamu menang game dan mendapatkan *+${updated.lastAwarded} coin*${updated.isVipBonus ? ' 👑(VIP 2x)' : ''}!\nTotal coin kamu sekarang: *${updated.coin}* (Level ${updated.level}).`,
      };
    }
  }

  return null;
}
