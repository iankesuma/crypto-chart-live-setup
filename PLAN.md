# PLAN — Crypto Chart & Live Setup (Android)

Dokumen kerja ini menerjemahkan `dokumentasi-fitur-logika-crypto-chart.docx` (16 bab + 3 lampiran)
menjadi aplikasi Android yang bisa diinstal. Target: **bentuk dan logika sama**, bukan sekadar mirip.
Setiap bab dokumen punya rumah di kode, dan setiap angka yang bisa dihitung di dokumen bisa dihitung
ulang di aplikasi.

---

## 1. Prinsip

1. **Logika murni, UI tipis.** Semua keputusan (skor, gate, geometri, mesin paper) ada di modul
   tanpa DOM (`www/js/core/`). UI hanya membaca hasil. Konsekuensi: logika bisa diuji headless
   dengan node terhadap data live, tanpa membuka aplikasi.
2. **Satu sumber angka.** `computeIndicators()` menghitung 25 indikator sekali; keluarga skor,
   gate, panel RSI, Ringkasan Sinyal, dan chart membaca objek yang sama. Tidak ada dua definisi RSI.
3. **Angka dokumen dijadikan konstanta bernama.** 30/25/15/15/15, ambang 25, 55/45, 70%, 2×ATR,
   1,5×ATR — semua satu tempat (`FAMILY_CAP`, `THRESHOLD`, `PAPER`, `GEOMETRY`).
4. **Jujur pada batas.** Yang tidak bisa 100% sama di perangkat (mesin server 24/7) dikerjakan
   semirip mungkin dan dicatat di §9 dan `DOC-MAPPING.md`.

---

## 2. Keputusan arsitektur

| Keputusan | Pilihan | Alasan |
|---|---|---|
| Bentuk aplikasi | Web mobile-first + **Capacitor 7** → APK | Dokumen aslinya aplikasi web 4 panel; Capacitor mempertahankan bentuk itu 1:1 sambil memberi APK nyata |
| Framework | **Tanpa framework** (ES modules + template string) | Tidak ada build step → `www/` adalah artefak final, mudah diaudit, APK ringan (~5 MB) |
| Chart | **Canvas 2D** buatan sendiri | 25 overlay + tangga Entry/SL/TP tanpa library; kontrol penuh atas label harga desimal (PEPE 8 desimal) |
| Data kripto | Binance public (`data-api.binance.vision`) + 2 host cadangan | Sama seperti dokumen; host vision tetap publik dan tidak diblokir di jaringan ini |
| Data forex/emas/IDX | Yahoo Finance chart API | Sama seperti dokumen. `XAUUSD` di Yahoo tidak ada → memakai `GC=F` (emas berjangka), dicatat di §9 |
| CORS | **CapacitorHttp** (HTTP native) | WebView tidak bisa memanggil Yahoo/ForexFactory langsung; HTTP native melewati CORS tanpa proxy pihak ketiga |
| Penyimpanan | localStorage ber-namespace (`cc.paper.v3`, `cc.own.v3`, …) | Paper Trading dan Own Simulation **tabel berbeda total** seperti Bab 11; reset paper tidak menyentuh own |
| Mesin Paper | **In-app scheduler** (5 menit) + catch-up saat aplikasi dibuka | Dokumen: mesin server. Di APK tidak ada server; kompromi terdekat, lihat §9 |

---

## 3. Peta dokumen → kode

| Bab | Isi | Rumah di kode |
|---|---|---|
| 1 | Dua lapisan, empat sumber data | `providers.js` (sumber), `app.js` (lapisan tampilan + mesin) |
| 2 | 40 instrumen, favorit, gainer/loser, breadth | `instruments.js`, `renderPairBar()`, `renderBreadth()`, `renderGL()` |
| 3 | 4 panel induk + Own Simulation | `index.html` (5 section berurutan), `jumpnav` + scroll-spy |
| 4 | Panel Data: chart, hitung mundur, EMA, 25 toggle, RSI, screener, ringkasan sinyal, berita, kalender, F&G, funding/OI, zona entry | `renderData()`, `chart.js`, `signalSummary()`, `providers.js` |
| 5 | Keluarga indikator, anti-tumpuk, bias MTF, divergensi | `familyScores()`, `mtfBias()`, `biasFromCandles()`, `rsiDivergence()` |
| 6 | Verdict 7 langkah, ambang, 4 jenis TUNGGU, 7 gate, 5 studi kasus | `computeVerdict()`, `evaluateGates()`, `chopScore()`, `marketStatus()` |
| 7 | Geometri ATR, zona entry, R:R | `buildSetup()`, `GEOMETRY`, `drawChart()` (tangga) |
| 8 | Siklus mesin, sizing, rem konsentrasi, cooldown, blacklist, riwayat per pair | `cyclePaper()`, `openPosition()`, `groupHistoryByPair()` |
| 9 | Keputusan TP1/TP2, break-even, recovery 55/45 | `managePosition()`, `closePosition()`, bagian recovery di `cyclePaper()` |
| 10 | v1 / v2 / v3 | `GEOMETRY.v1/.v2/.v3` + selektor aturan di panel Paper |
| 11 | Own Simulation dua mode | `ownsim.js` (`ownPreview`, `startSim`, `tickSims`) |
| 12 | Cache 45 detik, staged loading, label pasar tutup, notifikasi | `providers.js` (cache), `marketStatus()`, `paper.notifications` |
| 13 | Analisa sesi 06–09 / 12–15 / 21–24 WIB | `sessionInfo()` + kartu "Jam entry" di panel Verdict |
| 14 | Alur kerja harian, checklist | urutan 5 panel + footnote per kartu |
| 15 | Batasan & risiko | footnote aplikasi + README |
| 16 | Kronologi perubahan | `DOC-MAPPING.md` |

---

## 4. Spesifikasi logika yang dipasang

### 4.1 Skor (−100…+100)
- Kapasitas keluarga: **Tren 30, Momentum/RSI 25, Volume 15, Level S/R 15, Volatilitas 15** → total 100.
- Setiap keluarga dihitung dari banyak indikator lalu **dikunci ke kapasitasnya** (anti-tumpuk).
  Rincian dibulatkan ke bilangan bulat dan **jumlahnya persis sama dengan skor utama** (diuji).
- Pola candlestick: bobot maksimum 10%, hanya pola multi-candle yang **searah bias timeframe besar**;
  pola satu candle melawan tren tidak dihitung (v2).
- Volatilitas bersifat **non-arah**: ekstrem/mati/squeeze mengurangi skor, volatilitas sehat menambah.

### 4.2 Verdict (7 langkah)
1. Ambil candle timeframe terpilih (default 1h; IDX 1d).
2. Hitung indikator → kelompokkan per keluarga.
3. Satu suara per keluarga.
4. Jumlahkan → skor.
5. Cek bias HTF (`htfFor(tf)`: 5m→1h, 15m→4h, 1h→1d, 4h→1d, 1d/1w→1w).
6. Cek 7 gate; satu kena = TUNGGU tertahan gate, **alasan ditampilkan terbuka**.
7. LONG bila skor ≥ +25 dan lolos; SHORT bila ≤ −25 dan lolos; selain itu TUNGGU
   (netral < 10, lemah 10–24, tertahan gate, data basi saat pasar tutup).

### 4.3 Tujuh gate
| # | Gate | Ambang |
|---|---|---|
| 1 | Melawan tren HTF | bias HTF ≠ 0 dan ≠ arah sinyal |
| 2 | Pasar chop | ADX < 20 **dan** lebar BB persentil < 30, atau ≥ 6 silang EMA20 dalam 20 candle |
| 3 | ATR ekstrem/mati | persentil ATR > 92 atau < 10 |
| 4 | Blackout berita | event **High** kalender dalam ±30 menit |
| 5 | Jam sepi UTC | 21:00–23:00 UTC (04:00–06:00 WIB) |
| 6 | Extended | jarak harga–EMA20 > 2× ATR searah sinyal |
| 7 | Syarat pullback | jarak ke EMA20/VWAP > 1× ATR **dan** tidak ada pullback dalam 3 candle |

### 4.4 Geometri (kelipatan ATR dari entry)
| Versi | SL | TP1 | TP2 | TP3 | Exit |
|---|---|---|---|---|---|
| v1 | 1× | 1,00R | 1,67R | 2,67R | tutup penuh di TP/SL |
| v2 | 2× | 0,80R (1,6×ATR) | 1,50R | 2,50R | amankan 65% TP1, 50% TP2, SL→BE |
| v3 | 1× | 1,00R | 1,67R | 2,67R | v2 + **BE wajib setelah TP1** + COUNTER tutup penuh di TP1 + rem konsentrasi |
| Own Sim | 1,5× | 1,00R | 1,67R | 2,67R | tutup penuh (spot 1×) |

v3 memakai tangga 1,00/1,67/2,67R sesuai contoh XRP era v3 yang tercatat di dokumen
(entry 0,8232 → SL 0,8457 → TP1 0,8007 / TP2 0,7857 / TP3 0,7632).
Zona entry: pusat = harga sekarang, atau EMA20 bila harga sudah > 0,6× ATR dari EMA20 (menunggu pullback);
lebar zona ±0,25× ATR.

### 4.5 Mesin Paper Trading
Siklus tiap 5 menit, urutan **sesuai Bab 8**:
1. Ambil candle + verdict semua pair (1h; IDX D1/W1).
2. **Kelola posisi lama lebih dulu** (SL/TP dari high-low candle sejak pemeriksaan terakhir; SL dicek lebih dulu).
3. Buka maksimal **1 posisi utama per pair** untuk pair kosong yang verdict-nya LONG/SHORT dan lolos gate.
4. **Recovery split 55/45** untuk posisi yang baru kena SL, maksimal 1× per SL; entry re-anchor ke harga live,
   entry yang sudah melewati SL dilewati.
5. Catat saldo, ekuitas, PnL, riwayat, notifikasi.

Sizing: `kuantitas = risiko$ ÷ |entry − SL|`, `risiko$ = 1% × saldo` (0,5% bila rem konsentrasi).
Saldo **compounding**; modal awal $1.000.

Rem & jeda: > 70% verdict satu run searah → risiko posisi baru run itu 0,5%; pair kena SL → cooldown
30 menit (2 SL beruntun → 2 jam); 3 SL beruntun → blacklist bergulir 12 jam.

Manajemen posisi: TP1 tersentuh → baca verdict terbaru; masih mendukung = TAHAN (amankan 65%, SL→BE pada v3),
tidak mendukung = tutup; TP2 → amankan 50% sisa bila masih mendukung; TP3 → tutup sisa; SL setelah BE = "BE", bukan SL.

### 4.6 Own Simulation
- Modal tersimpan, pair bebas (dari pair terpilih), entry otomatis/manual, arah default mengikuti verdict.
- **Mode Alokasi %**: `risiko$ = alokasi × jarak SL%`.
- **Mode Risiko %**: `alokasi$ = risiko$ ÷ jarak SL%`, dengan peringatan bila alokasi > modal.
- Badge mode disimpan di setiap simulasi sehingga riwayat selalu terbaca dengan konteksnya.
- PnL spot 1×; tutup otomatis saat SL/TP tersentuh atau manual.

---

## 5. Struktur tampilan (5 panel berurutan)

Urutan mengikuti Bab 3 — Data → Verdict → The Setup → Paper Trading → Own Simulation — dalam satu scroll,
dengan jump-nav sticky dan scroll-spy. Alasannya sama seperti dokumen: mencegah kebiasaan membaca PnL
lebih dulu lalu mencari pembenaran entry.

- **01 Data** — chart candle + pemilih TF + hitung mundur penutupan (per detik), blok EMA20/50/200 + VWAP,
  ATR/ADX/pola candle, drawer **25 indikator** (4 kelompok, toggle), panel RSI(14) dengan mini bar 40 candle,
  Screener RSI 1 jam (klik baris → ganti pair), Ringkasan Sinyal, lalu konteks: funding/OI, Fear & Greed + 7 hari,
  kalender ekonomi WIB, berita.
- **02 Verdict** — badge LONG/SHORT/TUNGGU, skor + gauge −100…+100, jenis TUNGGU, alasan, rincian 5 keluarga
  dengan catatan per indikator, 7 gate (yang menahan disorot), bias MTF, sebaran verdict 40 pair + status rem,
  ringkasan setup, kartu jam entry.
- **03 The Setup** — chart dengan tangga TP3/TP2/TP1/Entry/SL, tabel level + R:R + kelipatan ATR,
  kartu jarak ke zona (di dalam/atas/bawah), tombol **Salin Setup**, teks setup mentah.
- **04 Paper Trading** — selektor aturan v1/v2/v3, saldo/ekuitas/PnL/win rate, status mesin (run terakhir,
  hitung mundur run berikutnya, rem konsentrasi), **Jalankan mesin sekarang**, posisi terbuka dengan progres ke TP1,
  riwayat **dikelompokkan per pair** (akordeon), catatan peristiwa.
- **05 Own Simulation** — modal, pair, entry (auto/manual), arah, mode & %, pratinjau hitungan penuh
  (risiko $, alokasi $, % modal, kuantitas, SL/TP), tombol Mulai, daftar berjalan + tutup manual, total PnL.

---

## 6. Alur data & jadwal

- **Saat pair/TF berubah**: candle untuk TF chart + TF verdict + HTF + set MTF dimuat paralel (cache per pair/TF),
  indikator dihitung, verdict + setup + ringkasan sinyal dirender ulang. Berlaku juga untuk `5m` (M5), yang
  hanya mengubah tampilan — mesin tetap 1h.
- **Cache**: 45 detik per (pair, TF) untuk tampilan; berita/ kalender / F&G 5–15 menit; ticker 60 detik.
- **Pemindaian 40 pair**: 5 worker paralel, hasil muncul bertahap (screener dan sebaran terisi sambil jalan).
- **Mesin**: dicek tiap menit, jalan bila ≥ 5 menit sejak run terakhir dan data ≥ 24 pair tersedia;
  saat aplikasi dibuka kembali, run tertinggal dikejar sekali (bukan backfill penuh).
- **Own Simulation**: PnL mengambang diperbarui tiap 30 detik dan saat pair terkait diperbarui.

---

## 7. Kasus khusus

- **Pasar tutup** (forex/emas/IDX): label "Pasar tutup", verdict jadi TUNGGU **data basi** walau skornya kuat —
  persis Kasus 4 (XAUUSD +90 di akhir pekan). PnL mengambang saham saat bursa tutup = 0 (tidak ada harga baru).
- **IDX**: verdict mesin memakai D1 dengan HTF W1 (bukan 1h).
- **Funding/OI tidak tersedia** (jaringan memblokir derivatif): panel menulis "tidak tersedia",
  keluarga volume tetap dihitung dari OBV/VWAP/MFI. Tidak ada angka karangan.
- **Offline**: aplikasi menampilkan data terakhir yang tersimpan di cache memori + peringatan;
  tidak ada posisi yang dibuka dari data kosong.

---

## 8. Rencana uji

1. **Unit terhadap data live** (`node tools/test-engine.mjs`): 8 blok uji — verdict BTC 1h dengan rincian
   keluarga yang harus berjumlah sama dengan skor, geometri v1/v2/v3/own (2,67R / 0,8R / 1,5×ATR), XAUUSD & EURUSD
   via Yahoo, mesin paper sintetis (buka → TP1 → BE), recovery 55/45 (55% & 45% dari 1% saldo),
   rem konsentrasi (0,5%), dua mode Own Sim (XRP: $10 → risiko $0,52; risiko $1 → alokasi $19,38), sesi WIB.
2. **Uji UI di browser** (Chrome via CDP): tanpa error runtime, chart tergambar, panel terisi, ganti pair
   tidak mencampur candle pair lain (bug yang ditemukan & diperbaiki saat uji), setup tergambar untuk pair bersinyal.
3. **Uji APK**: isi zip (assets/public/index.html, app.js, app.css), izin INTERNET, ukuran wajar;
   lalu uji perangkat: start pertama, harga kripto termuat, forex/emas/IDX termuat (CapacitorHttp),
   mesin jalan setelah 5 menit, ripih per pair bisa dibuka, Own Sim bisa mulai & tutup.

---

## 9. Penyimpangan yang disengaja (dan alasannya)

| Dokumen | Di aplikasi | Alasan |
|---|---|---|
| Mesin Paper berjalan di server walau aplikasi tertutup | Mesin berjalan di perangkat saat aplikasi terbuka + mengejar satu run tertinggal saat dibuka | APK tidak punya server 24/7. Semua aturan (sizing, TP, BE, recovery, rem) identik. Untuk mesin 24/7 perlu backend — di luar lingkup APK |
| 25 indikator "populer" tanpa daftar lengkap | 25 toggle eksplisit: EMA20/50/200, Ichimoku, ADX, PSAR, RSI, MACD, Stochastic, Divergensi RSI, Williams %R, CCI, MFI, Bollinger, ATR, Pivot, Fibonacci, S/R, Keltner, Donchian, OBV, VWAP, Volume MA, Funding, OI (+2 panel agregasi) | Melengkapi nama yang disebut dokumen tanpa mengubah skor (skor tetap per keluarga) |
| "Jam sepi UTC" tanpa jam pasti | 21:00–23:00 UTC (04:00–06:00 WIB) | Pilihan paling konsisten dengan analisa sesi Bab 13 (tidak bertabrakan dengan jendela emas 06–09 & 12–15 WIB) |
| "Blacklist bergulir" tanpa kriteria | 3 SL beruntun pada pair → jeda 12 jam | Heuristik eksplisit, bisa diaudit, bisa diubah satu konstanta |
| XAUUSD | Yahoo `GC=F` (emas berjangka) | `XAUUSD=X` tidak tersedia di Yahoo; perilaku jam pasar sama |
| Laporan WhatsApp harian | tidak ada | Sudah dinonaktifkan di dokumen (6 Des) |
| APK "diblokir" (Bab 15) | APK dibuat | Itu catatan keterbatasan versi Muse; permintaan pengguna sekarang justru APK |

---

## 10. Roadmap

- Notifikasi sistem (Android notification) untuk SL/TP/recovery — kini hanya catatan di panel.
- Filter sesi sebagai sakelar (06–15 WIB saja), seperti yang ditawarkan dokumen tapi belum dipasang.
- Backend opsional (Cloudflare Worker + cron 5 menit) supaya mesin tetap jalan saat aplikasi tertutup.
- Mode tablet / landscape dengan chart lebih tinggi.
- Ekspor riwayat (CSV) untuk audit di luar aplikasi.
