# Audit & perbaikan v1.0.2

Audit dilakukan pada bundel web yang sama persis dengan yang dibungkus APK
(`www/` → `assets/public/`), dijalankan di viewport HP 390×844 dan tablet 768×1024,
dengan penyapuan semua aksi (filter kelas, 40 pair, 6 timeframe chart, 6 timeframe verdict,
25 toggle indikator, mesin paper, Own Simulation, modal reset, salin setup) sambil
mengumpulkan error runtime, ukuran target sentuh, ukuran font, dan overflow.

Hasil: **0 error runtime** setelah perbaikan, **0 target sentuh < 30 px**, tidak ada
overflow horizontal halaman. Tujuh belas bug perilaku dan dua belas masalah tampilan
ditemukan dan diperbaiki di bawah ini.

## Bug perilaku (fungsional)

| # | Bug | Dampak | Perbaikan |
|---|---|---|---|
| 1 | Balapan pemuatan: ganti pair cepat → hasil fetch pair lama menimpa pair baru | Panel menampilkan skor pair lain di bawah nama pair baru | Token generasi `loadSeq`; hasil usang dibuang; state direset sebelum menunggu jaringan |
| 2 | Candle pair sebelumnya dipakai ulang saat ganti pair | Verdict pair baru dihitung dari candle pair lama | Cache candle di-key per pair (`candlesPair`) dan direset saat pair berubah |
| 3 | Mesin memakai candle terakhir sebagai fallback walau sudah diproses / terjadi sebelum entry | TP1 "tersentuh" oleh harga sebelum posisi dibuka (phantom fill) | Hanya candle dengan `t > lastChecked`; tidak ada fallback |
| 4 | Candle pembentuk (belum tutup) dipakai menilai SL/TP | Sinyal TP/SL palsu yang bisa berbalik | Candle tertutup untuk riwayat + satu bar sintetis dari harga live (mesin 5 menit) |
| 5 | Mengganti aturan v3→v1 mengubah manajemen posisi lama | BE dan partial close posisi lama diam-diam mati | Posisi memakai `pos.ruleVersion` (aturan saat dibuka) |
| 6 | Own Simulation hanya menutup otomatis pair yang sedang dibuka | Simulasi pair lain menggantung selamanya | Candle semua pair dari hasil pindai dipakai `tickSims` |
| 7 | Verdict LONG/SHORT tidak punya daftar alasan (kosong) | Panel "alasan" kosong pada sinyal paling penting | Alasan positif: skor vs ambang, pendorong terbesar, bias HTF, gate lolos |
| 8 | Screener tidak pernah diperbarui setelah pindai selesai | Tetap "0/40 memindai…" sampai ada aksi lain | `refreshScreener()` tiap 5 pair + render penuh saat selesai |
| 9 | Status berita/kalender "memuat…" selamanya bila gagal | Menyesatkan (seolah masih memuat) | Flag `contextTried` → label "tidak tersedia" |
| 10 | Tidak ada state gagal saat sumber data tidak menjawab | Spinner abadi di Verdict/Setup, chart kosong tanpa pesan | Pesan eksplisit + tombol "Muat ulang" di Verdict, Setup, dan chart |
| 11 | `window.confirm` untuk reset Paper | Dialog JS tidak andal di WebView Android | Modal in-app (fokus, dua tombol, teks konsekuensi) |
| 12 | `navigator.clipboard` tanpa fallback | "Salin setup" gagal di WebView lama | Fallback `execCommand('copy')` |
| 13 | Drawer (indikator/screener/ringkasan) menutup sendiri setiap render | Panel menutup tiap 5 menit saat data diperbarui | Status buka disimpan (`S.drawers` + listener `toggle`) |
| 14 | Ambang mesin 24 pair | Mesin tidak jalan bila sebagian feed gagal | Ambang 20 pair (mode paksa 10) |
| 15 | Posisi lama tidak punya data candle cukup saat aplikasi lama ditutup | SL/TP terlewat | Riwayat candle mesin 72 jam |
| 16 | Riwayat trade tidak menampilkan durasi | Informasi audit hilang | Durasi (menit) ditampilkan per trade |
| 17 | Setup menampilkan tangga penuh saat Verdict TUNGGU tanpa penjelasan | Terlihat seperti perintah entry | Banner "Rencana, bukan perintah — gate N menahan" |

## Masalah tampilan / UX

| # | Temuan | Perbaikan |
|---|---|---|
| 1 | Label sumbu harga terpotong (`57,463…`) karena lebar area label tetap | `padR` dihitung dari lebar teks label terpanjang |
| 2 | Label TP1/TP2/TP3/ENTRY/SL saling menimpa saat level berdekatan | Anti-tumpuk 14,5 px + garis konektor ke level aslinya |
| 3 | Sticky jump-nav menimpa topbar saat scroll (top 55 px vs tinggi 66 px) | `--topbar-h` diukur saat boot & resize |
| 4 | Target sentuh kecil: tfbtn 25 px, fchip 27 px, jbtn 31 px, switch 19 px | tfbtn 40, fchip 34, jbtn 40, switch 44×26, baris indikator jadi tombol 44 px penuh |
| 5 | 189 elemen berfont < 11 px; `--dim` hanya kontras 2,85:1 | Skala font dinaikkan (label ≥ 10 px, isi 12–12,5 px); `--dim` 5,2:1 |
| 6 | Format angka campur (en-US) sementara input mengikuti locale Indonesia | Semua tampilan angka & uang → `id-ID` (1.000,00) |
| 7 | Brand & subtitle pecah 3 baris di 390 px; status pasar "Pasar buka 24 jam" pecah | Brand satu baris, subtitle dipendekkan + ellipsis, status "BUKA 24 JAM" |
| 8 | Zoom halaman dimatikan (`maximum-scale=1`) | Dihapus (aksesibilitas) |
| 9 | Kartu error tinggi dengan ruang kosong besar | Padding & struktur pesan dirapikan |
| 10 | Tidak ada state kosong yang informatif (chart, posisi, riwayat) | Empty state bertulis + tombol aksi |
| 11 | Layout tablet melebar penuh | `max-width: 760px` terpusat untuk ≥ 700 px |
| 12 | Tidak ada penanda fokus keyboard | `:focus-visible` outline aksen |

## Uji regresi yang ditambahkan (tools/test-engine.mjs §9)

1. Candle sebelum entry tidak memicu TP1 (phantom fill).
2. Harga live menyentuh TP1 → partial close 65% + SL→BE (v3).
3. Ganti aturan global tidak mengubah pengelolaan posisi lama.
4. Recovery saat verdict berbalik → hanya leg COUNTER; posisi utama baru ditahan cooldown.
5. Recovery saat verdict searah → COUNTER + RE-ENTRY, total risiko ≈ 1% saldo.
6. Own Simulation menutup otomatis di SL walau pair lain yang dibuka.

Semua uji (8 blok lama + 6 blok regresi, 30+ asersi) lulus pada data live Binance/Yahoo.

## Yang tidak bisa diuji di mesin ini

- Eksekusi APK di perangkat/emulator (tidak ada SDK Android lokal; build terjadi di GitHub Actions).
  Yang diuji adalah bundel web identik yang tertanam di APK, termasuk jalur kode `CapacitorHttp`
  (adapter dibungkus `nativeHttp()`, dengan fallback `fetch` + proxy).
- Perilaku jaringan seluler nyata, notifikasi sistem (belum ada), dan dialog izin Android.
