# DOC-MAPPING — checklist fitur dokumen → aplikasi

Legenda: **✅ sesuai** (perilaku/angka sama) · **≈ setara** (sama maksud, detail implementasi dipilih) ·
**○ belum** (tidak dipasang, dengan alasan).

## Bab 1 — Arsitektur & sumber data
| Fitur | Status | Bukti di kode |
|---|---|---|
| Lapisan tampilan dihitung ulang saat pair/TF diganti | ✅ | `loadPair()` |
| TF panel Verdict independen dari TF chart | ✅ | `settings.chartTF` vs `settings.verdictTF` |
| Mesin evaluasi semua pair tiap 5 menit | ≈ | `maybeRunEngine()` interval 60 s, `PAPER.runMs = 5 menit`; jalan saat aplikasi terbuka |
| Kripto dari Binance, forex/emas/IDX dari Yahoo | ✅ | `providers.js` |
| IDX verdict gabungan D1/W1/M1 | ≈ | D1 + HTF W1 (M1 bulanan tidak menambah informasi arah di data harian) |

## Bab 2 — 40 instrumen
| Fitur | Status | Bukti |
|---|---|---|
| 20 kripto (12 awal + TRX, TON, SHIB, SUI, PEPE, ARB, OP, INJ) | ✅ | `instruments.js` |
| 9 forex (EURUSD, GBPUSD, USDJPY, EURJPY, GBPJPY, AUDUSD, NZDUSD, USDCHF, USDCAD) | ✅ | idem |
| XAUUSD | ✅ | idem (`GC=F`) |
| 10 saham IDX (BBCA, BBRI, BMRI, BBNI, TLKM, GOTO, ASII, AMRT, UNVR, ANTM) | ✅ | idem |
| Favorit berbintang (tersimpan, tidak memengaruhi skor) | ✅ | `store.toggleFavorite`, tombol pair aktif |
| Top Gainer/Loser 24 jam | ✅ | `renderGL()` |
| Breadth pasar (hitungan + bar proporsi, di luar skor) | ✅ | `renderBreadth()` |

## Bab 3 — 4 panel induk + Own Simulation
| Fitur | Status | Bukti |
|---|---|---|
| Urutan Data → Verdict → The Setup → Paper Trading → Own Simulation dalam satu scroll | ✅ | `index.html` |
| Sub-panel lama bisa dilipat (collapsible) | ✅ | `<details class="sub">` |
| Teks dipangkas, chart diprioritaskan di HP | ✅ | urutan kartu di `renderData()` |

## Bab 4 — Panel Data
| Fitur | Status | Bukti |
|---|---|---|
| Chart candle live + pemilih TF | ✅ | `drawChart()` |
| Hitung mundur penutupan candle (per detik) | ✅ | `tickClock()` → `#cd` |
| Blok EMA 20/50/200 + posisi harga | ✅ | kartu chart + `emalegend` |
| 25 indikator bisa di-toggle | ✅ | `IND_GROUPS` (6+7+7+5 = 25) |
| Panel RSI(14): nilai, label 70/30, arah, mini bar 40 candle | ✅ | `drawRsiMini()` |
| Screener RSI 1 jam urut terendah→tertinggi, klik ganti pair | ✅ | `renderData()` blok screener |
| Ringkasan Sinyal: 10+ penilaian, hitungan, bar, per indikator | ✅ | `signalSummary()` |
| Berita CoinDesk & Cointelegraph | ✅ | `fetchNews()` (RSS) |
| Kalender ekonomi WIB | ✅ | `fetchCalendar()` (ForexFactory) |
| Fear & Greed + riwayat 7 hari | ✅ | `fetchFearGreed()` |
| Funding rate & open interest (kripto) | ✅ | `fetchFundingOI()` + fallback "tidak tersedia" |
| Kartu jarak ke zona entry (%) + status di dalam/atas/bawah | ✅ | panel The Setup |
| Tombol Salin Setup (jarak zona ikut tersalin) | ✅ | `setupText` + clipboard |

## Bab 5 — Skor konfluensi
| Fitur | Status | Bukti |
|---|---|---|
| 5 keluarga (Tren, Momentum/RSI, Volume, Level S/R, Volatilitas) | ✅ | `FAMILY_CAP` 30/25/15/15/15 |
| Satu suara per keluarga (anti-tumpuk) | ✅ | tiap keluarga di-clamp ke kapasitasnya |
| Rincian keluarga berjumlah persis skor utama | ✅ | pembulatan + uji otomatis |
| Pola candlestick maks 10% & bersyarat | ✅ | `PATTERN_WEIGHT`, syarat searah HTF |
| Bias MTF bullish/netral/bearish | ✅ | `biasFromCandles()` |
| Divergensi RSI sebagai bahan momentum | ✅ | `rsiDivergence()` |
| Sentimen (F&G, berita, breadth) di luar skor | ✅ | tidak dipakai di `familyScores()` |

## Bab 6 — Verdict
| Fitur | Status | Bukti |
|---|---|---|
| 7 langkah pipeline | ✅ | `computeVerdict()` |
| Skala −100…+100 | ✅ | clamp |
| Ambang antara +20 dan +30 | ✅ | `THRESHOLD = 25` |
| LONG/SHORT hanya bila lolos gate | ✅ | `dir && !blocked` |
| 4 jenis TUNGGU (netral, lemah, tertahan gate, data basi) | ✅ | `waitType` |
| Gate 1 melawan HTF | ✅ | `evaluateGates()` |
| Gate 2 chop | ✅ | `chopScore()` |
| Gate 3 persentil ATR ekstrem/mati | ✅ | `atrPctile` > 92 / < 10 |
| Gate 4 blackout berita ±30 menit | ✅ | `blackoutCheck()` |
| Gate 5 jam sepi UTC | ≈ | 21–23 UTC |
| Gate 6 extended > 2× ATR | ✅ | `distATR` |
| Gate 7 syarat pullback | ✅ | `pullback` |
| Alasan gate ditampilkan terbuka | ✅ | daftar 7 gate di panel Verdict |
| Pemilih TF verdict 5m/15m/1h/4h/1D/1W, default 1h | ✅ | `tfrow` + `DEFAULTS.verdictTF` |
| M5 sebagai tampilan manual, mesin tetap 1h | ✅ | `settings.verdictTF` vs `scanOne()` TF |

## Bab 7 — The Setup
| Fitur | Status | Bukti |
|---|---|---|
| Geometri SL/TP dari ATR (bukan jarak tetap) | ✅ | `buildSetup()` |
| Tangga Entry/SL/TP1–TP3 digambar di chart | ✅ | `drawChart(..., { setup })` |
| R:R per target | ✅ | tabel tangga |
| Zona entry + jarak % | ✅ | `zone`, `distToZonePct` |
| Hitungan XRP v3 (0,8232 / 0,8457 / 0,8007 / 0,7857 / 0,7632) | ✅ | geometri 1× / 1R / 1,67R / 2,67R |
| v1, v2, v3, Own Sim berbeda geometri | ✅ | `GEOMETRY` |

## Bab 8 — Paper Trading
| Fitur | Status | Bukti |
|---|---|---|
| Otomatis, bukan klik-untuk-buka | ✅ | `cyclePaper()` |
| Urutan: kelola posisi lama → buka baru → recovery → catat | ✅ | urutan di `cyclePaper()` |
| Modal $1.000, compounding | ✅ | `PAPER.startBalance` |
| Risiko 1% saldo; 0,5% saat rem konsentrasi | ✅ | `riskPct` / `brakeRiskPct` |
| Kuantitas = risiko ÷ jarak entry–SL | ✅ | `openPosition()` |
| Maks 1 posisi utama per pair | ✅ | `hasMain` check |
| Rem konsentrasi > 70% searah | ✅ | `report.brake` |
| Cooldown pasca-SL & jeda 2 SL beruntun | ✅ | `cooldownAfterSL`, `cooldownAfter2SL` |
| Blacklist bergulir per pair | ≈ | 3 SL beruntun → 12 jam |
| Re-anchoring leg recovery + lewati entry yang sudah melewati SL | ✅ | blok recovery `cyclePaper()` |
| Riwayat dikelompokkan per pair, baris bisa dibuka | ✅ | `groupHistoryByPair()` + akordeon |
| Hasil TP/SL/BE, PnL $, durasi | ✅ | `state.history` |
| Notifikasi peristiwa dicatat | ✅ | `state.notifications` |

## Bab 9 — Manajemen posisi
| Fitur | Status | Bukti |
|---|---|---|
| TP1/TP2: TUTUP / TAHAN / geser BE berdasarkan verdict terbaru | ✅ | `managePosition()` |
| Amankan 65% di TP1, 50% di TP2 | ✅ | `g.secure` |
| v3: SL wajib ke break-even setelah TP1 | ✅ | `beAfterTp1` |
| Penutupan di SL yang sudah BE dicatat "BE", bukan SL | ✅ | `result = 'BE'` |
| Recovery split 55/45, COUNTER wajib berlawanan arah | ✅ | blok recovery |
| Total risiko recovery tetap 1%, maks 1× per SL | ✅ | `riskTotal`, `recoveredFor` |
| v3: leg COUNTER tutup penuh di TP1 | ✅ | `counterCloseAtTp1` |
| Dua bentuk tercatat SPLIT_COUNTER+TAHAN / +REENTRY | ✅ | leg RE-ENTRY hanya bila verdict mendukung arah asal |

## Bab 10 — Evolusi aturan
| Fitur | Status | Bukti |
|---|---|---|
| v1 tersimpan sebagai fallback yang bisa dipilih | ✅ | selektor aturan di panel Paper |
| v2: candlestick 10%, gate lengkap, exit pusat TP1 | ✅ | `GEOMETRY.v2` + gate |
| v3 default: BE, COUNTER TP1, rem konsentrasi | ✅ | `GEOMETRY.v3` |

## Bab 11 — Own Simulation
| Fitur | Status | Bukti |
|---|---|---|
| Modal tersimpan | ✅ | `own.capital` |
| Pair bebas, entry auto/manual, arah default ikut verdict | ✅ | form Own Sim |
| Mode Alokasi % dan Risiko % | ✅ | `ownPreview()` |
| `Risiko$ = Alokasi × jarak SL%` | ✅ | idem |
| `Alokasi$ = Risiko$ ÷ jarak SL%` + peringatan > modal | ✅ | idem |
| Badge mode pada setiap simulasi | ✅ | `sim.mode`, `sim.pct` |
| Setup otomatis SL 1,5×ATR, TP 1,5/2,5/4×ATR | ✅ | `GEOMETRY.own` |
| PnL mengambang, tutup otomatis SL/TP, tutup manual | ✅ | `tickSims()`, `closeSim()` |
| Riwayat + total PnL terpisah dari Paper | ✅ | key `cc.own.v3` |

## Bab 12 — Data, cache, notifikasi, pasar tutup
| Fitur | Status | Bukti |
|---|---|---|
| Loading bertahap (bagian siap tampil lebih dulu) | ✅ | render per kartu, scan bertahap |
| Chart tampil lebih dulu di HP | ✅ | kartu chart paling atas |
| Cache 45 detik per pair + prefetch | ✅ | `CACHE_MS`, `loadPair()` paralel |
| Label "Pasar tutup" | ✅ | `marketStatus()` |
| PnL $0 saat pasar tutup | ✅ | harga tidak diperbarui → floating 0 |

## Bab 13 — Analisa sesi
| Fitur | Status | Bukti |
|---|---|---|
| Jendela 06–09, 12–15, 21–24 WIB | ✅ | `sessionInfo()` |
| Filter sesi belum dipasang (mesin 24 jam) | ✅ | tidak ada filter; kartu hanya informasi |

## Bab 14 — Alur kerja
| Fitur | Status | Bukti |
|---|---|---|
| Urutan baca Data → Verdict → Setup → jam → Own Sim → audit Paper | ✅ | urutan panel + jump-nav |
| Laporan WhatsApp 18:00 nonaktif | ✅ | tidak ada |

## Bab 15 — Batasan
| Fitur | Status | Bukti |
|---|---|---|
| Bukan nasihat keuangan; paper = uang virtual, eksekusi ideal | ✅ | footnote aplikasi |
| Tidak mengeksekusi order sungguhan | ✅ | tidak ada integrasi order |
| Data basi saat pasar tutup ditandai | ✅ | label + TUNGGU data basi |
| APK (dokumen: diblokir) | ✅ | APK dibuat atas permintaan pengguna |

## Lampiran B — rumus
| Rumus | Status | Bukti |
|---|---|---|
| Skor = Tren + Momentum + Volume + Level + Volatilitas | ✅ | `familyScores().total` |
| Risiko = 1% × saldo (0,5% rem) | ✅ | `PAPER` |
| Kuantitas = Risiko ÷ \|Entry − SL\| | ✅ | `openPosition()` |
| Recovery 55/45 | ✅ | `counterSplit` / `verdictSplit` |
| Own Sim SL 1,5×ATR, TP 1,5/2,5/4×ATR | ✅ | `GEOMETRY.own` |
| Alokasi = Risiko ÷ jarak SL% (dan kebalikannya) | ✅ | `ownPreview()` |
| Rem konsentrasi > 70% → 0,5% | ✅ | `brakeThreshold` |
