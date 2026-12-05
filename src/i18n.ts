/* Bahasa: 14 bahasa (sama seperti Biliar 3D). Teks Indonesia = acuan; bahasa lain di ./locales/*.json.
   `{nama}` di dalam teks diganti parameter. Nama lawan komputer ikut bahasa yang dipilih. */
import en from "./locales/en.json";
import es from "./locales/es.json";
import pt from "./locales/pt.json";
import fr from "./locales/fr.json";
import de from "./locales/de.json";
import it from "./locales/it.json";
import ru from "./locales/ru.json";
import tr from "./locales/tr.json";
import vi from "./locales/vi.json";
import th from "./locales/th.json";
import zh from "./locales/zh.json";
import ja from "./locales/ja.json";
import ko from "./locales/ko.json";

export type Lang = "id" | "en" | "es" | "pt" | "fr" | "de" | "it" | "ru" | "tr" | "vi" | "th" | "zh" | "ja" | "ko";

export const LANGS: { code: Lang; label: string; en: string }[] = [
  { code: "id", label: "Bahasa Indonesia", en: "Indonesian" },
  { code: "en", label: "English", en: "English" },
  { code: "es", label: "Español", en: "Spanish" },
  { code: "pt", label: "Português (BR)", en: "Portuguese" },
  { code: "fr", label: "Français", en: "French" },
  { code: "de", label: "Deutsch", en: "German" },
  { code: "it", label: "Italiano", en: "Italian" },
  { code: "ru", label: "Русский", en: "Russian" },
  { code: "tr", label: "Türkçe", en: "Turkish" },
  { code: "vi", label: "Tiếng Việt", en: "Vietnamese" },
  { code: "th", label: "ไทย", en: "Thai" },
  { code: "zh", label: "简体中文", en: "Chinese" },
  { code: "ja", label: "日本語", en: "Japanese" },
  { code: "ko", label: "한국어", en: "Korean" },
];

const idDict = {
  home: "Beranda", friends: "Teman", shop: "Toko", profile: "Profil", settings: "Pengaturan",
  dailyReward: "Hadiah Harian", dayN: "H{n}", claimCoins: "Ambil {n} koin", plusCoins: "+{n} koin",
  joiningRoom: "Bergabung ke room {c}…", finishGameFirst: "Selesaikan pertandingan ini dulu", inviteSentTo: "Ajakan terkirim ke {n}",
  isPlaying: "{n} sedang bermain", declined: "{n} menolak ajakan",
  wcTitle: "Mainkan Menara Balok 3D", wcApp: "Pasang aplikasi Android", wcAppDesc: "Layar penuh, lebih lancar, getar, dan dapat pemberitahuan update.",
  wcAppOnly: "File APK khusus untuk HP Android. Di perangkat ini, main lewat web saja.", wcApk: "Download APK",
  wcApkHint: "Setelah unduhan selesai, buka file APK untuk memasang. Jika diminta, izinkan \"instal aplikasi tidak dikenal\".",
  wcWeb: "Main lewat web", wcWebDesc: "Langsung main di browser tanpa memasang apa pun. Progres tersimpan di browser ini.", wcPlay: "Main sekarang",
  wcInstall: "Pasang ke layar utama", wcIos: "Di iPhone: ketuk Bagikan → \"Tambah ke Layar Utama\".", wcRemember: "Jangan tanyakan lagi di perangkat ini",
  invTitle: "{n} mengajakmu main", roomCode: "Room {c}", decline: "Tolak", play: "Main",
  tagline: "Tarik balok, susun di puncak, jangan sampai menaranya roboh.", pickNick: "Pilih nickname", nickPh: "misal: muku",
  min3: "Minimal 3 huruf", nickTaken: "Nickname sudah dipakai pemain lain", checking: "Memeriksa…", start: "Mulai",
  nickNote: "Nickname dipakai untuk mode online & daftar teman. Bisa diganti nanti di Profil.",
  installBanner: "Pasang ke layar utama untuk layar penuh.", install: "Pasang", newVer: "Versi {v} tersedia.", tapUpdate: "Ketuk untuk unduh APK terbaru.",
  homeTitle: "Menara Balok", homeSub: "3D · Kayu Asli", vsAI: "Lawan Komputer", vsAIsub: "Karier 30 level · {s}/90 ⭐ · Berikutnya {id} {opp}",
  online: "Online", onlineSub: "Main cepat · Room kode · Ajak teman · {tier} {r}", local: "Main Bareng", localSub: "1 HP, 2–4 orang",
  daily: "Harian", dailySub: "Menara sama sedunia", practice: "Latihan", recordN: "Rekor {n}", howTo: "Cara main:",
  howToText: "ketuk balok, lalu geser jarimu searah balok untuk mendorong atau menariknya. Balok longgar mudah keluar. Kalau meter \"Seret\" memerah, balok itu sedang menahan beban, jadi lebih baik coba balok lain. Setelah terangkat, ketuk tempat bercahaya di puncak. Yang membuat menara roboh kalah.",
  career: "Karier", oppSkill: "Kecermatan lawan", starsRule: "⭐ Menang · ⭐ Menara capai {g} lapis · ⭐ Semua giliranmu < 20 dtk",
  reward: "Hadiah", firstWin: "×2 menang pertama", levelX: "Level {id} · {w}", lvl: "Level {n}",
  localDesc: "Gantian pakai satu HP. Yang merobohkan menara kalah.", playerN: "Pemain {n}", addPlayer: "+ Tambah pemain",
  dailyTitle: "Tantangan Harian", dailyTower: "Menara #{n}", dailyDesc: "Semua pemain mendapat menara yang sama hari ini. Ambil & susun sebanyak mungkin balok sebelum roboh.",
  dailyBest: "Skor terbaikmu hari ini:", dailyBoard: "Papan Skor Hari Ini", loading: "Memuat…", lostConn: "Koneksi {n} terputus… menunggu", noServer: "Tidak bisa terhubung ke server.",
  noScores: "Belum ada skor. Jadilah yang pertama!",
  connected: "terhubung", offline: "offline", tabPlay: "Main", tabRank: "Peringkat", playersCount: "Jumlah pemain",
  searchingN: "Mencari {n} pemain… ({c}/{n}) · Batal", quickN: "⚡ Main Cepat {n} pemain", connectingServer: "Menghubungkan ke server…",
  withFriends: "Main dengan teman", createRoom: "➕ Buat room (dapat kode)", codePh: "KODE", join: "Gabung",
  roomNote: "Room untuk 2–4 pemain. Tamu menekan Siap, tuan rumah menekan Mulai. Room teman tidak memengaruhi rating.",
  season: "Musim {s} · reset tiap bulan", noRank: "Belum ada pemain di musim ini.", foundN: "{n} pemain ditemukan!", foundOpp: "Lawan ditemukan: {n}",
  code4: "Kode room 4 karakter", copied: "Kode disalin", shareMsg: "Main Menara Balok 3D bareng aku! Kode room: {c}", ratingWL: "Rating {r} · {w}M {l}K",
  roomFull: "Room {c} sudah penuh atau permainan sudah dimulai.", back: "Kembali", hostClosed: "Tuan rumah menutup room.",
  quickMatch: "Main Cepat", roomLbl: "Room", nOfMax: "{n}/{m} pemain", copy: "Salin", share: "Bagikan", youTag: " (kamu)", lostTag: " · terputus",
  host: "👑 Tuan rumah", ready: "✓ Siap", notReady: "Belum siap", connecting: "Menghubungkan…", waitingPlayer: "Menunggu pemain…",
  allReady: "Semua pemain harus siap", waitOthers: "Menunggu pemain lain…", waitReady: "Menunggu {n} siap…", startN: "▶ Mulai ({n} pemain)",
  inviteFriends: "✉️ Ajak teman", connectingRoom: "Menghubungkan ke room…", readyWaiting: "✓ Siap — menunggu tuan rumah mulai (ketuk untuk batal)",
  readyBtn: "Siap", leaveRoom: "Keluar dari room", inviteTitle: "Ajak teman", noFriendsOnline: "Tidak ada teman yang sedang online. Bagikan kode room {c} saja.", invite: "Ajak",
  searchPh: "Cari nickname…", search: "Cari", notFound: "Tidak ditemukan.", friendTag: "Teman", sent: "Terkirim", add: "+ Tambah",
  reqSent: "Permintaan pertemanan terkirim", incoming: "Permintaan masuk", accept: "Terima", nowFriend: "{n} sekarang temanmu", friendsN: "Teman ({n})",
  noFriends: "Belum ada teman. Cari nickname di atas untuk menambah.", playing: "Sedang bermain", offlineCap: "Offline", onlineCap: "Online",
  loadingProfile: "Memuat profil…", st_pw: "Menang online", st_g: "Main", st_pulled: "Balok diambil", st_stars: "Bintang", st_best: "Rekor latihan",
  st_tall: "Menara tertinggi", st_wins: "Menang", st_rate: "% Menang", st_online: "Online", st_coll: "Menara roboh", st_high: "Tertinggi",
  noProfile: "Profil belum tersedia.", invitePlay: "Ajak main", remove: "Hapus", removed: "Teman dihapus", addFriend: "+ Tambah teman",
  reqSent2: "Permintaan terkirim", block: "Blokir", blocked: "Pemain diblokir",
  equipped: "{n} dipakai", noCoins: "Koin belum cukup", bought: "{n} dibeli & dipakai", sets: "Set Balok", tables: "Meja",
  shopNote: "Semua varian kayu dibuat dari foto tekstur kayu asli. Yang kamu lihat di sini sama dengan yang tampil saat bermain.",
  inUse: "Dipakai", use: "Pakai", shopOnlineNote: "Di mode online, menara memakai set balok & meja milik tuan rumah room.",
  rar_Biasa: "Biasa", rar_Langka: "Langka", rar_Epik: "Epik", rar_Legendaris: "Legendaris",
  editProfile: "✏️ Ubah profil", layersN: "{n} lapis", achTitle: "Pencapaian ({a}/{b})",
  nickMin: "Nickname minimal 3 huruf", nickTaken2: "Nickname sudah dipakai", saved: "Profil disimpan", editTitle: "Ubah profil",
  nick: "Nickname", bio: "Bio", country: "Negara", checkingNick: "Memeriksa nickname…", save: "Simpan",
  music: "Musik", noSongs: "Belum ada lagu", off: "Mati", on: "Nyala", m_chill: "Lo-fi", m_lounge: "Jazz", m_acoustic: "Akustik", m_mine: "Laguku",
  mShuffle: "Acak", mRepeatAll: "Ulangi semua", mRepeatOne: "Ulangi lagu ini", mRepeatOff: "Tanpa ulang", mPrev: "Sebelumnya", mNext: "Berikutnya", mPlay: "Putar", mPause: "Jeda",
  songsN: "{n} lagu", tapToPlay: "ketuk judul untuk memutar",
  saving: "Menyimpan…", addSong: "+ Tambah lagu", nextSong: "⏭ Berikutnya", t_chill: "Lo-fi Santai", t_lounge: "Lounge Jazz", t_acoustic: "Akustik Kayu",
  language: "Bahasa", quality: "Kualitas grafis", nextGame: "Berlaku di permainan berikutnya", q_low: "Hemat", q_med: "Sedang", q_high: "Tinggi",
  qualityNote: "Tinggi: tekstur 2K & bayangan tajam. Hemat: untuk HP lama / baterai.", sfxVol: "Volume efek suara",
  vibrate: "Getar", vibrateSub: "Getaran saat memilih balok & menara roboh", camAssist: "Kamera bantu", camAssistSub: "Kamera otomatis menghadap sisi balok yang dipilih",
  hints: "Petunjuk", hintsSub: "Tampilkan petunjuk di bawah layar",
  you: "Kamu", load3dFail: "Gagal memuat 3D: {e}", r_time: "Waktu habis", r_resign: "Menyerah", r_left: "Lawan keluar", r_fall: "Menara roboh",
  nBlocks: "{n} balok", dayRecord: "Rekor harianmu! Skor dikirim ke papan harian.", tryAgainScore: "Coba lagi untuk skor lebih tinggi",
  newRecord: "Rekor baru!", recordColon: "Rekor: {n}", knockedTower: "{n} merobohkan menara!", afterTurns: "{r} setelah {n} giliran",
  youWin: "Kamu Menang!", youLose: "Kamu Kalah", outOfTime: "{n} kehabisan waktu", toppled: "{n} merobohkan menara",
  othersLeft: "Pemain lain keluar dari permainan", oppLeft: "Lawan keluar dari pertandingan", resigned: "{n} menyerah", opponent: "Lawan",
  building: "Menyusun menara…", resetCam: "Atur ulang kamera", secs: "{n} dtk", scoreN: "Skor {n}", layers: "lapis", strain: "Seret",
  turnOf: "Giliran {n}", release: "↩ Lepas", pause: "Jeda", resume: "Lanjut main",
  controlsHelp: "Geser layar untuk memutar kamera & naik-turun, cubit untuk zoom, dua jari naik-turun untuk sudut pandang. Ketuk balok untuk memilih, lalu geser searah balok untuk mendorong/menarik.",
  sound: "Suara: {s}", resign: "Menyerah", endGame: "Akhiri permainan", exitMenu: "Keluar ke menu", rating: "rating", ratingTier: "Rating {r} · {t}",
  levelUp: "Naik ke Level {n}! +100 🪙", achGot: "🏅 Pencapaian: {a}", nextLevel: "Level berikutnya →", backLobby: "Kembali ke lobi",
  tryAgain: "Coba lagi", playAgain: "Main lagi", mainMenu: "Menu utama",
  quake: "Gempa kecil!", quakeSoon: "〰️ Gempa kecil sebentar lagi, hati-hati…", playerLeft: "{n} keluar dari permainan", player: "Pemain", topForbidden: "Balok dari lapis teratas tidak boleh diambil",
  cantTake: "Balok ini tidak bisa diambil", finishPulled: "Selesaikan dulu balok yang sudah tertarik", settling: "Menunggu menara diam…",
  aiThink: "{n} sedang mengamati menara…", aiPull: "{n} menarik balok…", aiPlace: "{n} menaruh balok di puncak…",
  hTap: "Ketuk balok yang ingin kamu ambil", hStuck: "Balok ini seret! Kembalikan dan coba balok lain",
  hDrag: "Geser jarimu searah balok untuk mendorong atau menarik", hLift: "Balok terangkat…", hPlace: "Ketuk tempat bercahaya di puncak menara",
  committed: "Balok sudah keluar ¼, wajib diselesaikan. Tidak bisa ganti balok", hCommit: "Sudah keluar ¼: tarik terus sampai lepas",
  hCommitStuck: "Seret! Tarik pelan-pelan, balok ini wajib diselesaikan", outLbl: "Keluar",
  ruleQuarter: "Balok yang sudah keluar ¼ panjangnya wajib diselesaikan: tidak bisa dikembalikan atau diganti balok lain.",
  rulesTitle: "Aturan", tabGame: "Permainan", onlineNoPause: "Permainan online tetap berjalan saat menu ini terbuka.",
  chatBtn: "Chat", chatPh: "Tulis pesan…", chatSend: "Kirim", chatE2e: "terenkripsi", chatWait: "Kunci chat sedang disiapkan, coba lagi sebentar",
  chatEmpty: "Belum ada pesan. Sapa yang lain!", chatMute: "Bisukan chat", chatUnmute: "Nyalakan chat", chatMuted: "Chat dari pemain lain dibisukan",
  chatQ1: "Halo! 👋", chatQ2: "Semoga beruntung!", chatQ3: "Hampir saja! 😱", chatQ4: "Tarikan mantap!", chatQ5: "Pelan-pelan… 🤞", chatQ6: "GG! Main lagi?",
  n_layers: "Menara {n} lapis", n_timer: "{n} dtk/giliran", n_slip: "Balok licin", n_rough: "Balok seret", n_tilt: "Meja miring {n}°", n_quake: "Gempa kecil", n_tremor: "Tangan gemetar", n_std: "Aturan standar",
  w0: "Teras Rumah", wd0: "Belajar main santai bareng tetangga.", w1: "Warung Kopi", wd1: "Lawan mulai cermat, waktu mulai dibatasi.",
  w2: "Kelas Sekolah", wd2: "Meja miring dan balok licin.", w3: "Kafe Board Game", wd3: "Pemain kafe yang teliti meraba balok.",
  w4: "Turnamen Kota", wd4: "Lawan terbaik, gempa, dan waktu ketat.",
  tier0: "Perunggu", tier1: "Perak", tier2: "Emas", tier3: "Platinum", tier4: "Berlian",
  ach_first_pull: "Tarikan Pertama", achd_first_pull: "Ambil balok pertamamu", ach_first_win: "Menang Pertama", achd_first_win: "Menangkan satu pertandingan",
  ach_pulls100: "Tangan Terampil", achd_pulls100: "Ambil 100 balok", ach_pulls1000: "Ahli Bongkar", achd_pulls1000: "Ambil 1.000 balok",
  ach_tall24: "Pencakar Langit", achd_tall24: "Menara mencapai 24 lapis", ach_tall30: "Menara Babel", achd_tall30: "Menara mencapai 30 lapis",
  ach_solo20: "Fokus Penuh", achd_solo20: "Skor 20 di Latihan/Harian", ach_pvp1: "Duel Pertama", achd_pvp1: "Menang melawan pemain online",
  ach_pvp10: "Penantang", achd_pvp10: "10 kemenangan online", ach_world2: "Pelanggan Tetap", achd_world2: "Buka tempat ke-2 di Karier",
  ach_world5: "Juara Kota", achd_world5: "Selesaikan semua level Karier", ach_stars60: "Bintang Lapangan", achd_stars60: "Kumpulkan 60 bintang",
  ach_gold: "Kelas Emas", achd_gold: "Capai rating Emas", ach_collector: "Kolektor", achd_collector: "Miliki 4 set balok",
  blk_oak: "Ek Alami", blkd_oak: "Kayu ek berminyak, serat hangat.", blk_maple: "Maple Pucat", blkd_maple: "Kayu terang, halus, khas set turnamen.",
  blk_cherry: "Ceri", blkd_cherry: "Kemerahan, dipernis tipis.", blk_white: "Kayu Putih", blkd_white: "Whitewash bergaya Skandinavia.",
  blk_walnut: "Walnut", blkd_walnut: "Cokelat tua yang mewah.", blk_rainbow: "Pelangi", blkd_rainbow: "Setiap balok dicat warna berbeda, serat tetap terlihat.",
  blk_ebony: "Eboni Pernis", blkd_ebony: "Hitam pekat berkilau, serat samar.",
  tbl_walnut: "Meja Walnut", tbld_walnut: "Papan kayu gelap berpernis.", tbl_oak: "Meja Ek", tbld_oak: "Papan ek terang.",
  tbl_felt: "Kain Hijau", tbld_felt: "Kain meja permainan.", tbl_concrete: "Beton", tbld_concrete: "Beton halus gaya industrial.",
  tbl_marble: "Marmer Carrara", tbld_marble: "Marmer putih berurat abu-abu.",
};
export type Key = keyof typeof idDict;

/** nama lawan komputer per bahasa (30 level) + cadangan bila sama dengan nama pemain */
const idOpp = {
  opp: ["Pak RT", "Dimas", "Bu Sari", "Raka", "Mbak Lia", "Om Joko", "Bang Ucok", "Teh Euis", "Mas Bayu", "Ci Mei", "Koh Andi", "Pak Darto",
    "Ketua Kelas", "Rini", "Fajar", "Bu Guru Ani", "Pak Satpam", "Kepala Sekolah", "Nadia", "Kevin", "Sinta", "Barista Rio", "Opa Han", "Pemilik Kafe",
    "Si Kilat", "Tangan Dingin", "Sang Arsitek", "Ratu Menara", "Juara Bertahan", "Legenda Kota"],
  oppAlt: ["Pak Budi", "Bu Wati", "Mas Tono", "Mbak Ayu", "Bang Jali", "Kak Rara"],
};

type Dict = Record<string, unknown>;
const DICTS: Record<Lang, Dict> = { id: { ...idDict, ...idOpp }, en, es, pt, fr, de, it, ru, tr, vi, th, zh, ja, ko } as any;

let cur: Lang = "id";
let playerName = "";
export const getLang = () => cur;
export function setLang(l: Lang) { if (DICTS[l]) { cur = l; try { document.documentElement.lang = l; } catch { /* abaikan */ } } }
export function setPlayerName(n: string) { playerName = (n || "").trim().toLowerCase(); }

export function t(k: Key | string, p?: Record<string, string | number>): string {
  let s = (DICTS[cur] as any)[k];
  if (typeof s !== "string") s = (DICTS.en as any)[k];
  if (typeof s !== "string") s = (idDict as any)[k];
  if (typeof s !== "string") return k;
  if (p) s = s.replace(/\{(\w+)\}/g, (m: string, x: string) => (p[x] != null ? String(p[x]) : m));
  return s;
}

/** nama lawan komputer level ke-i (bahasa aktif). Kalau sama dengan nama pemain, pakai nama cadangan
    (nama komputer tidak pernah "memakai" nickname: pemain tetap bebas memakai nama apa pun). */
export function aiName(i: number): string {
  const d = DICTS[cur] as any;
  const list: string[] = Array.isArray(d.opp) && d.opp.length >= 30 ? d.opp : idOpp.opp;
  const alt: string[] = Array.isArray(d.oppAlt) && d.oppAlt.length ? d.oppAlt : idOpp.oppAlt;
  const name = list[i] || list[0];
  if (!playerName || name.toLowerCase() !== playerName) return name;
  return alt.find((a) => a.toLowerCase() !== playerName) || name + " (AI)";
}

/** tebak bahasa dari perangkat */
export function detectLang(): Lang {
  try {
    const list = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]).map((l) => (l || "").toLowerCase());
    for (const l of list) {
      const b = l.split("-")[0];
      if (b === "ms") return "id";
      if (b === "zh") return "zh";
      if (LANGS.some((x) => x.code === b)) return b as Lang;
    }
  } catch { /* abaikan */ }
  return "en";
}
export const isLang = (v: unknown): v is Lang => typeof v === "string" && LANGS.some((l) => l.code === v);

/** daftar kunci (untuk pemeriksaan kelengkapan terjemahan) */
export const KEYS = Object.keys(idDict);
