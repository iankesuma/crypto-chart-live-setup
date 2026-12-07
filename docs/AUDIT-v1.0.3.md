# Audit v1.0.3 — aplikasi tidak responsif di HP

Laporan pengguna: **"sama sekali tidak responsif, diklik sini-sana tidak berubah, ganti timeframe
di Setup dan Verdict tidak berubah, pencet pair lain tidak berubah, news lambat keluar,
Paper Trading tidak jalan otomatis."**

Semua gejala itu punya satu sebab utama di UI, ditambah tiga sebab pendukung di lapisan data.
Audit v1.0.2 **melewatkan** semuanya karena menguji dengan `element.click()` dari konsol —
klik programatik tidak melewati *hit-testing*, jadi lapisan penutup transparan tidak terdeteksi.

---

## 1. Sebab utama: modal konfirmasi menjadi tameng tak terlihat (KRTIS)

`.modal` diberi `display: flex` untuk memusatkan kotaknya. Atribut `hidden` hanya berlaku lewat
aturan bawaan peramban (`[hidden] { display:none }`), sehingga **kalah oleh aturan kelas**.
Akibatnya modal selalu terpasang penuh layar (`position: fixed; inset: 0`) dengan `opacity: 0`
tetapi `pointer-events: auto` — tidak terlihat, namun menangkap **setiap** sentuhan dan gulir.

Bukti terukur (viewport 390×844, sebelum perbaikan):

```
modalHiddenAttr: true
modalDisplay:    flex      ← seharusnya none
modalOpacity:    0
modalPointerEvents: auto
modalRect:       390×844   ← seluas layar
hit-test #btnRefresh      → #modal   (bukan tombol)
hit-test .fchip           → #modal
hit-test .pchip           → #modal
```

Itulah "diklik sini-sana tidak berubah": handler tidak pernah dipanggil karena tap tidak pernah
sampai ke tombol. Data di latar tetap termuat (karena `setInterval`/promise berjalan), sehingga
tampilan terlihat hidup tetapi beku.

**Perbaikan** (`www/css/app.css`):

```css
.modal { pointer-events: none; }        /* tidak menelan sentuhan saat tersembunyi */
.modal[hidden] { display: none; }       /* atribut hidden harus menang */
.modal.show { opacity: 1; pointer-events: auto; }
```

Verifikasi sesudah: seluruh sapuan hit-test 20 titik × 12 baris mengembalikan elemen target
(`{}` untuk elemen penutup), dan klik nyata pada filter, pair, timeframe chart/verdict,
toggle indikator, Own Simulation, serta navigasi panel semuanya berubah sesuai harapan.

## 2. Modal reset tidak pernah tampil (`.show` tidak pernah terpasang)

`askConfirm()` menambahkan kelas `.show` di dalam `requestAnimationFrame`. Di WebView,
rAF bisa tidak pernah dipanggil (halaman dianggap tidak terlihat), sehingga modal berakhir
`hidden=false` + `show=false` → tak terlihat dan tak bisa dikonfirmasi.

**Perbaikan**: kelas ditambahkan sinkron setelah memaksa reflow (`void m.offsetWidth`).
Diuji: `opacity` naik 0 → 0,64 → 1 dalam 300 ms, tombol Batal/Ya berfungsi.

## 3. Navigasi panel tidak memindahkan layar

`scrollIntoView({ behavior: 'smooth' })` **diabaikan tanpa error** pada WebView/peramban tertentu
(terukur: `scrollY` tetap 3000 setelah 2 detik). Tombol Data/Verdict/Setup/Paper/Own jadi terasa mati.

**Perbaikan**: `scrollToPanel()` menghitung posisi sendiri lalu `window.scrollTo({top, behavior:'smooth'})`
dengan jaring pengaman: bila 280 ms kemudian posisi belum bergerak, lompat langsung (`scrollTo(0, y)`).
Terukur: tiap tombol kini mendarat di panelnya (0 → 227 → 2250 → 4196 → 4406 → 5366).

## 4. Berita/kalender/Fear & Greed lambat muncul

`boot()` menjalankan `await scanAll()` **sebelum** `loadContext()`. Pindai 40 pair butuh 15–40 detik,
jadi berita selalu muncul paling akhir.

**Perbaikan**: `loadContext()` dipanggil paralel sebelum `loadPair()`; pindai tidak lagi menjadi gerbang.

## 5. Paper Trading tidak berjalan otomatis

Mesin hanya jalan bila pindai selesai (`S.scan` ≥ 20 pair). `scanAll()` memakai `Promise.all` dari
5 worker, dan satu permintaan yang menggantung membuat **seluruh** `Promise.all` menggantung
selamanya: `S.scanning` tetap `true`, pindai tidak pernah "selesai", mesin tidak pernah dipanggil.
Pemicunya: `CapacitorHttp` dipanggil tanpa batas waktu keras — bila promise native tidak pernah
selesai, `httpText` tidak pernah jatuh ke `fetch`.

**Perbaikan**:
- `nativeHttp()`: `Promise.race` dengan batas `timeout + 1,5 s` (default 12 s) → selalu menyerah
  lalu memakai `fetch`.
- `scanOne()`: dibungkus `withTimeout(…, 12 s)` → satu pair tidak bisa menahan antrean.
- `scanAll()`: `Promise.race(allWorkers, 40 s)` → pindai **selalu** selesai; mesin dievaluasi
  dengan data yang ada, plus `maybeRunEngine()` dipanggil setelah boot dan tiap 60 detik.
- Panel Paper menampilkan baris **"Data siap untuk mesin N/40 pair"** agar penyebab mesin diam
  terlihat oleh pengguna, bukan ditebak.

## 6. UI terasa beku saat jari menggulir di atas chart

`pointermove` menggambar ulang seluruh chart pada **setiap** event — di layar sentuh, menggulir
halaman memicu puluhan redraw per detik.

**Perbaikan**: redraw hanya bila indeks candle yang disorot berubah, di-throttle dengan
`requestAnimationFrame`, dan `pointermove` bertipe `touch` diabaikan (crosshair hanya dari tap).

## 7. Penjaga baru agar kegagalan tidak lagi tak terlihat

- **Watchdog boot** (skrip klasik di `index.html`): bila modul ES tidak berjalan sama sekali
  (WebView terlalu tua / galat muat), muncul kartu "Aplikasi gagal memulai" + instruksi
  memperbarui Android System WebView — bukan halaman diam tanpa penjelasan.
- **Bar galat di layar** (`#errbar`, `pointer-events: none`): `window.onerror` dan
  `unhandledrejection` ditampilkan, sehingga laporan berikutnya bisa disertai pesan aslinya.

---

## Perubahan uji (agar kelas bug ini tidak lolos lagi)

| Uji lama (v1.0.2) | Uji baru (v1.0.3) |
|---|---|
| `element.click()` dari konsol | **klik nyata** lewat `Input.dispatchMouseEvent` pada koordinat `getBoundingClientRect()` |
| memeriksa DOM setelah aksi | ditambah **hit-test** `document.elementFromPoint()` pada 200+ titik untuk mendeteksi lapisan penutup |
| menganggap scroll berhasil bila handler terpanggil | mengukur `window.scrollY` **setelah** animasi |
| menilai "tidak ada error" | menilai "tidak ada error **dan** state berubah" |

Ringkasan: klik nyata pada 9 kontrol (filter, pair, TF chart, TF verdict, drawer, toggle indikator,
Own Simulation mulai/tutup, navigasi panel) — semuanya mengubah state, 0 error runtime.
`node tools/test-engine.mjs` → SEMUA LULUS (8 blok + 6 blok regresi).
