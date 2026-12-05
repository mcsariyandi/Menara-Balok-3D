# Menara Balok 3D

Game menara balok kayu 3D yang realistis (gaya Jenga) untuk HP & desktop, mode portrait.
Web (Vercel) + APK Android (GitHub Actions), struktur sama seperti Biliar 3D.

## Fitur
- **Fisika sungguhan** (Rapier): balok didorong/ditarik dengan "jari" bertenaga terbatas. Balok longgar mudah keluar, balok yang menahan beban terasa seret dan bisa menggetarkan menara. Menara bisa roboh.
- **Grafis realistis**: tekstur kayu ek asli (diffuse/normal/roughness dari zip Poly Haven), sudut balok membulat, tiap balok memakai potongan serat berbeda, bayangan lembut, pantulan lingkungan.
- **Lawan Komputer**: karier 30 level di 5 tempat. AI "meraba" balok dulu sebelum menarik. Ada modifier: waktu per giliran, balok licin/seret, meja miring, gempa. 3 bintang per level.
- **Online** (tanpa server sendiri, lewat broker MQTT publik seperti Biliar 3D): Main Cepat dengan rating & tier, room 4 kode, ajak teman, emote, main lagi, peringkat musiman.
- **Sosial**: profil (avatar emoji/foto, bio, negara, statistik), cari & tambah teman, status online, undangan main, blokir.
- **Lainnya**: Main Bareng 1 HP (2–4 orang), Latihan (skor tertinggi), Tantangan Harian (menara sama sedunia + papan skor), toko set balok & meja, pencapaian, hadiah login 7 hari, XP & level, pengaturan kualitas grafis.

## Jalankan lokal
```
npm install
npm run dev
```

## Upload ke GitHub → APK otomatis
1. Buat repo baru, misalnya `Menara-Balok-3D` (kalau namanya lain, ganti `REPO` di `src/App.tsx` supaya cek update APK benar).
2. Upload semua isi folder ini (termasuk `.github/` dan `android/`).
3. Setiap push ke `main`, GitHub Actions membangun APK dan menaruhnya di **Releases** (`MenaraBalok3D.apk`). Link tetap: `https://github.com/<user>/<repo>/releases/latest/download/MenaraBalok3D.apk`.
4. APK ditandatangani kunci tetap (`android/app/menarabalok.keystore`), jadi update cukup dipasang di atasnya.

## Vercel
Import repo di Vercel. Setelan sudah ada di `vercel.json` (Vite, output `dist`). Pengunjung web bisa memilih main di browser atau mengunduh APK.

## Struktur
- `src/game/engine.ts` — fisika menara, aturan, tarik/ambil/taruh, deteksi roboh
- `src/game/render.ts` — Three.js: material kayu PBR, kamera, picking
- `src/game/match.ts` — giliran, AI, input sentuh, sinkron online
- `src/game/skins.ts` — varian kayu & meja (dari tekstur asli)
- `src/game/levels.ts` — 30 level karier
- `src/game/net.ts`, `social.ts`, `online.ts` — online, teman, profil, peringkat
- `src/App.tsx`, `src/Game.tsx` — layar menu & HUD
- `android/` — pembungkus WebView portrait

Tekstur: Oak Wood Planks, Poly Haven (CC0).
