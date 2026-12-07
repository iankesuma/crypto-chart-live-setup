# Crypto Chart & Live Setup — aplikasi Android

Aplikasi mobile-first untuk menganalisa pasar dan menguji keputusan trading secara otomatis:
40 instrumen, 25 indikator, satu keputusan **LONG / SHORT / TUNGGU** dengan skor −100…+100,
zona entry + SL + TP1–TP3 berbasis ATR, mesin Paper Trading yang berjalan tiap 5 menit,
dan Own Simulation dengan modal sendiri.

Dibangun sebagai satu aplikasi web (ES modules, tanpa framework) lalu dibungkus
Capacitor menjadi APK Android. Semua logika ada di `www/js/core/` — murni, tanpa DOM,
bisa diuji dengan `node tools/test-engine.mjs`.

## APK

Rilis: **[Crypto Chart & Live Setup v1.0.3](https://github.com/iankesuma/crypto-chart-live-setup/releases/latest)**
(`crypto-chart-live-setup-v1.0.3.apk`, ±4,1 MB, `applicationId id.almabrur.cryptochart`, minSdk 23 / Android 6+).

### Riwayat versi
- **v1.0.3** — **perbaikan kritis "aplikasi tidak responsif"**: modal transparan seluas layar menelan
  semua sentuhan (`[hidden]` kalah oleh `display:flex`), modal reset tak pernah tampil (rAF),
  navigasi panel mengabaikan `scrollIntoView smooth`, berita menunggu pindai 40 pair, pindai bisa
  menggantung sehingga mesin Paper tidak pernah jalan, dan redraw chart saat jari menggulir.
  Rincian + bukti: [`docs/AUDIT-v1.0.3.md`](docs/AUDIT-v1.0.3.md).
- **v1.0.2** — audit mendalam + 17 perbaikan perilaku & 12 perbaikan tampilan
  (balapan pemuatan pair, phantom fill SL/TP, aturan posisi terkunci, state error,
  label chart bertumpuk, target sentuh 44 px, kontras, format angka `id-ID`, modal konfirmasi).
  Rincian: [`docs/AUDIT-v1.0.2.md`](docs/AUDIT-v1.0.2.md).
- v1.0.1 — lebar kolom skor screener, tombol & filter favorit.
- v1.0.0 — rilis pertama.
Build otomatis oleh GitHub Actions pada setiap push ke `main` (artefak) dan setiap tag `v*` (rilis).

## Struktur

```
www/
  index.html            shell: topbar, pair bar, 5 panel
  css/app.css           tema gelap terminal
  js/core/              LOGIKA (murni, tanpa DOM)
    instruments.js      40 instrumen + kelas + timeframe
    indicators.js       25 indikator (EMA, RSI, MACD, Stoch, BB, ATR, ADX, Ichimoku,
                        OBV, VWAP, PSAR, Donchian, Keltner, CCI, MFI, WillR, pivot,
                        Fibonacci, S/R, divergensi, pola candle)
    analysis.js         keluarga skor, gate/veto, Verdict 7 langkah, geometri setup,
                        bias MTF, sesi, status pasar
    paper.js            mesin Paper Trading v1/v2/v3 (sizing, TP, BE, recovery 55/45,
                        rem konsentrasi, cooldown, blacklist)
    ownsim.js           Own Simulation (mode Alokasi % / Risiko %)
    store.js            penyimpanan lokal ber-namespace (paper & own terpisah)
  js/data/providers.js  Binance, Yahoo, Fear&Greed, kalender, berita, funding/OI + cache
  js/ui/chart.js        chart candle canvas + overlay + tangga setup
  js/ui/app.js          state, pemuatan data, penjadwalan mesin, render 5 panel
android/                proyek Capacitor (appId id.almabrur.cryptochart)
tools/test-engine.mjs   uji logika terhadap data live + kasus sintetis
```

## Menjalankan

```bash
npm install
npx cap sync android          # www -> android/app/src/main/assets/public
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

Pratinjau cepat di desktop: `cd www && python3 -m http.server 8787`.

Pengujian logika:

```bash
node tools/test-engine.mjs    # verdict, geometri v1/v2/v3/own, recovery 55/45, rem, dua mode Own Sim
```

## Sumber data

| Kelas | Sumber | Catatan |
|---|---|---|
| Kripto (20) | `data-api.binance.vision` (publik) | cadangan `api-gcp.binance.com`, `api.binance.com` |
| Forex (9), Emas (1), IDX (10) | Yahoo Finance chart API | IDX memakai verdict mesin D1 + HTF W1 |
| Funding / OI | `fapi.binance.com` | bila jaringan memblokir, panel menampilkan "tidak tersedia" |
| Fear & Greed | `api.alternative.me` | konteks, di luar skor |
| Kalender ekonomi | ForexFactory (`nfs.faireconomy.media`) | sumber blackout gate 4 |
| Berita | Cointelegraph + CoinDesk RSS | konteks, tidak dibaca Verdict |

Di APK semua permintaan lewat `CapacitorHttp` (HTTP native), jadi tidak terkena CORS.
Di browser desktop, Yahoo/CoinDesk/ForexFactory diblokir CORS — itu batasan pratinjau,
bukan aplikasi.

## Aturan yang diterapkan (ringkas)

- **Skor**: 5 keluarga — Tren 30, Momentum/RSI 25, Volume 15, Level S/R 15, Volatilitas 15.
  Satu suara per keluarga; pola candlestick maksimum 10% dan hanya bila searah tren besar.
- **Ambang**: |skor| ≥ 25 → LONG/SHORT; 10–24 TUNGGU lemah; < 10 TUNGGU netral.
- **Gate**: 7 veto (melawan HTF, chop, ATR ekstrem/mati, blackout berita ±30 menit,
  jam sepi UTC, extended > 2×ATR, syarat pullback).
- **Geometri**: v1/v3 = SL 1×ATR, TP 1,00 / 1,67 / 2,67R; v2 = SL 2×ATR, TP1 0,8R;
  Own Sim = SL 1,5×ATR, TP 1,00 / 1,67 / 2,67R.
- **Paper**: saldo awal $1.000, risiko 1% (0,5% saat rem konsentrasi), kuantitas =
  risiko ÷ jarak entry→SL, maks 1 posisi utama per pair, TP1 → amankan 65% + SL ke BE (v3),
  leg COUNTER ditutup penuh di TP1 (v3), recovery 55/45 maksimal 1× per SL.

## Batasan (sama seperti dokumen asal)

Alat bantu analisa dan simulasi, bukan nasihat keuangan. Paper Trading memakai uang virtual
dengan eksekusi ideal (tanpa slippage/spread/biaya). Tidak ada eksekusi order sungguhan.
Win rate ±⅓ adalah normal untuk strategi payoff asimetris.
