// test-engine.mjs — uji logika inti terhadap data live + kasus sintetis
import { computeVerdict, familyScores, buildSetup, mtfBias, sessionInfo, marketStatus } from '../www/js/core/analysis.js';
import { computeIndicators } from '../www/js/core/indicators.js';
import { cyclePaper, newPaperState, paperStats, groupHistoryByPair, PAPER } from '../www/js/core/paper.js';
import { ownPreview, ensureOwnState, startSim, tickSims, ownStats } from '../www/js/core/ownsim.js';
import { getInstrument, MTF_SET, htfFor } from '../www/js/core/instruments.js';

const BINANCE = 'https://data-api.binance.vision';
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('  ✗ ' + msg); } else console.log('  ✓ ' + msg); };

async function binance(sym, tf = '1h', limit = 300) {
  const r = await fetch(`${BINANCE}/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${limit}`);
  const d = await r.json();
  return d.map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
}

async function yahoo(sym, interval = '60m', range = '3mo') {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&range=${range}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const d = await r.json();
  const res = d.chart.result[0];
  const q = res.indicators.quote[0];
  const out = [];
  for (let i = 0; i < res.timestamp.length; i++) {
    if (q.close[i] == null) continue;
    out.push({ t: res.timestamp[i] * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0 });
  }
  return out;
}

console.log('\n=== 1. VERDICT LIVE: BTCUSDT 1h ===');
const btc1h = await binance('BTCUSDT', '1h', 400);
const btc15 = await binance('BTCUSDT', '15m', 300);
const btc4h = await binance('BTCUSDT', '4h', 300);
const btc1d = await binance('BTCUSDT', '1d', 300);
console.log(`candle: 1h=${btc1h.length} 15m=${btc15.length} 4h=${btc4h.length} 1d=${btc1d.length}`);
const byTF = { '15m': btc15, '1h': btc1h, '4h': btc4h, '1d': btc1d };
const v = computeVerdict({
  candlesByTF: byTF, tf: '1h', pair: 'BTCUSDT', instrument: getInstrument('BTCUSDT'),
  ctx: { htfTF: '1d', nowMs: Date.now(), funding: 0.0001, oiChangePct: 0.8 },
  mtfSet: MTF_SET['1h'], marketOpen: true,
});
console.log(`  harga ${v.price} | skor ${v.score} | ${v.verdict}${v.waitType ? ' (' + v.waitType + ')' : ''}`);
console.log('  keluarga:', JSON.stringify(v.families));
console.log('  gate:', v.gates.map(g => `${g.n}.${g.blocked ? 'BLOCK' : 'ok'}`).join(' '));
if (v.blockingGates.length) v.blockingGates.forEach(g => console.log(`    → ${g.name}: ${g.detail}`));
const sumFam = Object.values(v.families).reduce((a, b) => a + b, 0);
ok(sumFam === v.score, `rincian keluarga (${sumFam}) == skor utama (${v.score})`);
ok(Math.abs(v.score) <= 100, 'skor dalam −100..+100');
if (v.setup) {
  console.log('  setup:', `entry ${v.setup.entry.toFixed(2)} sl ${v.setup.sl.toFixed(2)} tp1 ${v.setup.tp1.toFixed(2)} tp2 ${v.setup.tp2.toFixed(2)} tp3 ${v.setup.tp3.toFixed(2)} | zona ${v.setup.status} ${v.setup.distToZonePct.toFixed(2)}%`);
  ok(v.setup.dir > 0 ? v.setup.sl < v.setup.entry : v.setup.sl > v.setup.entry, 'SL di sisi rugi yang benar');
  ok(v.setup.dir > 0 ? v.setup.tp3 > v.setup.tp2 && v.setup.tp2 > v.setup.tp1 : v.setup.tp3 < v.setup.tp2 && v.setup.tp2 < v.setup.tp1, 'tangga TP urut');
  ok(Math.abs(Math.abs(v.setup.entry - v.setup.sl) - v.setup.atr) < 1e-6, 'SL v3 = 1×ATR');
}
console.log('  MTF:', v.mtf.map(m => `${m.tf}:${m.bias > 0 ? '↑' : m.bias < 0 ? '↓' : '→'}`).join(' '));

console.log('\n=== 2. GEOMETRI: v1 vs v2 vs v3 vs own ===');
const ind = computeIndicators(btc1h);
for (const ver of ['v1', 'v2', 'v3', 'own']) {
  const s = buildSetup(ind, 1, ver);
  const r1 = Math.abs(s.tp1 - s.entry) / Math.abs(s.entry - s.sl);
  const r3 = Math.abs(s.tp3 - s.entry) / Math.abs(s.entry - s.sl);
  console.log(`  ${ver}: SL ${(Math.abs(s.entry - s.sl) / s.atr).toFixed(2)}×ATR · TP1 ${r1.toFixed(2)}R · TP3 ${r3.toFixed(2)}R`);
}
const v3s = buildSetup(ind, 1, 'v3');
ok(Math.abs((Math.abs(v3s.tp3 - v3s.entry) / Math.abs(v3s.entry - v3s.sl)) - 2.6667) < 0.01, 'v3 TP3 = 2,67R (sesuai contoh XRP)');
const v2s = buildSetup(ind, 1, 'v2');
ok(Math.abs((Math.abs(v2s.tp1 - v2s.entry) / Math.abs(v2s.entry - v2s.sl)) - 0.8) < 0.01, 'v2 TP1 = 0,8R');
const os = buildSetup(ind, 1, 'own');
ok(Math.abs((Math.abs(os.entry - os.sl) / os.atr) - 1.5) < 0.01, 'Own Sim SL = 1,5×ATR');

console.log('\n=== 3. XAUUSD & EURUSD (Yahoo) ===');
for (const [code, sym] of [['XAUUSD', 'GC=F'], ['EURUSD', 'EURUSD=X']]) {
  const c = await yahoo(sym, '60m', '3mo');
  const d1 = await yahoo(sym, '1d', '2y');
  const vx = computeVerdict({
    candlesByTF: { '1h': c, '1d': d1 }, tf: '1h', pair: code, instrument: getInstrument(code),
    ctx: { htfTF: '1d', nowMs: Date.now() }, mtfSet: ['15m', '1h', '4h', '1d'], marketOpen: true,
  });
  console.log(`  ${code}: ${vx.verdict} ${vx.score} · harga ${vx.price} · gate tertahan: ${vx.blockingGates.length}`);
  ok(Number.isFinite(vx.score), `${code} skor numerik`);
}
const st = marketStatus(getInstrument('BBCA'));
console.log(`  status IDX sekarang: ${st.open ? 'buka' : 'TUTUP'} (${st.label})`);

console.log('\n=== 4. MESIN PAPER: sintetis terbuka → TP1 → BE → TP3 ===');
// pair pengisi ber-verdict TUNGGU supaya rem konsentrasi tidak aktif
const filler = (n = 6) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`W${i}USDT`, { price: 50, atr: 1, verdict: 'TUNGGU', score: 3, candles: [{ t: Date.now() - 1000, o: 50, h: 50.2, l: 49.8, c: 50, v: 1 }], dec: 2 }]));
const state = newPaperState('v3');
state.balance = 1000;
const atr = 10;
const mkOpen = {
  BTCUSDT: { price: 1000, atr, verdict: 'LONG', score: 60, candles: [{ t: Date.now() - 1000, o: 995, h: 1005, l: 990, c: 1000, v: 10 }], dec: 2 },
  ...filler(),
};
let rep = cyclePaper(state, mkOpen, { now: 1_000_000 });
ok(rep.opened.length === 1, 'posisi LONG dibuka dari verdict LONG');
const pos = state.positions[0];
ok(Math.abs(pos.qty * (pos.entry - pos.sl) - 10) < 1e-6, `kuantitas = risiko ÷ jarak SL (risiko $${(pos.qty * (pos.entry - pos.sl)).toFixed(2)})`);
console.log(`  entry ${pos.entry} sl ${pos.sl.toFixed(2)} tp1 ${pos.tp1.toFixed(2)} tp2 ${pos.tp2.toFixed(2)} tp3 ${pos.tp3.toFixed(2)} qty ${pos.qty.toFixed(4)}`);

// candle naik menembus TP1 (masih verdict LONG → TAHAN, amankan 65%, SL→BE)
const t1 = 1_000_000 + 300000;
rep = cyclePaper(state, {
  BTCUSDT: { price: 1010, atr, verdict: 'LONG', score: 55, candles: [{ t: t1 - 1000, o: 1000, h: 1012, l: 999, c: 1010, v: 10 }], dec: 2 },
  ...filler(),
}, { now: t1 });
const p1 = state.positions[0];
ok(p1 && p1.tp1Hit, 'TP1 terdeteksi');
ok(p1 && p1.beMoved, 'SL digeser ke break-even setelah TP1 (v3)');
ok(p1 && Math.abs(p1.realized - (10 * 0.65)) < 0.2, `amankan 65% di TP1 (realized $${p1?.realized.toFixed(2)})`);

// harga balik ke BE → tutup sebagai BE
const t2 = t1 + 300000;
rep = cyclePaper(state, {
  BTCUSDT: { price: 1000, atr, verdict: 'LONG', score: 40, candles: [{ t: t2 - 1000, o: 1008, h: 1009, l: 999, c: 1000, v: 10 }], dec: 2 },
  ...filler(),
}, { now: t2 });
const beTrade = state.history.find(h => h.result === 'BE');
ok(!!beTrade, `posisi ditutup sebagai BE (bukan SL) — PnL $${beTrade?.pnl.toFixed(2)}`);

console.log('\n=== 5. RECOVERY 55/45 setelah SL ===');
const s2 = newPaperState('v3');
s2.balance = 1775.91;
const t3 = 2_000_000;
cyclePaper(s2, { BTCUSDT: { price: 1000, atr: 10, verdict: 'LONG', score: 70, candles: [{ t: t3, o: 1000, h: 1001, l: 999, c: 1000, v: 5 }], dec: 2 }, ...filler() }, { now: t3 });
const openPos = s2.positions[0];
console.log(`  posisi dibuka: risiko $${openPos.riskAmount.toFixed(2)} dari saldo $1775.91`);
const t4 = t3 + 300000;
const rep2 = cyclePaper(s2, { BTCUSDT: { price: 985, atr: 10, verdict: 'LONG', score: 45, candles: [{ t: t4 - 1000, o: 1000, h: 1001, l: 984, c: 985, v: 5 }], dec: 2 }, ...filler() }, { now: t4 });
const legs = s2.positions;
const counter = legs.find(p => p.kind === 'recovery_counter');
const reentry = legs.find(p => p.kind === 'recovery_reentry');
ok(!!counter, `leg COUNTER 55% dibuka (risiko $${counter?.riskAmount.toFixed(2)})`);
ok(counter && counter.dir === -1, 'leg COUNTER berlawanan arah posisi yang kena SL');
const expectTotal = s2.balance * PAPER.riskPct;
ok(counter && Math.abs(counter.riskAmount - expectTotal * 0.55) < 0.02, `COUNTER = 55% × risiko 1% ($${(expectTotal * 0.55).toFixed(2)})`);
if (reentry) ok(Math.abs(reentry.riskAmount - expectTotal * 0.45) < 0.02, `RE-ENTRY = 45% ($${(expectTotal * 0.45).toFixed(2)})`);

console.log('\n=== 6. REM KONSENTRASI >70% ===');
const s3 = newPaperState('v3');
const market = {};
for (let i = 0; i < 40; i++) {
  const pair = `P${i}`;
  const verdict = i < 30 ? 'LONG' : 'TUNGGU';
  market[pair] = { price: 100, atr: 1, verdict, score: verdict === 'LONG' ? 50 : 5, candles: [{ t: 1, o: 100, h: 100.2, l: 99.8, c: 100, v: 1 }], dec: 2 };
}
const rep3 = cyclePaper(s3, market, { now: 3_000_000 });
ok(rep3.brake, `rem aktif saat ${(rep3.distribution.share * 100).toFixed(1)}% verdict searah`);
const riskNew = s3.positions[0].riskAmount;
ok(Math.abs(riskNew - s3.startBalance * 0.005) < 1e-6, `risiko posisi baru 0,5% ($${riskNew.toFixed(2)}) bukan 1%`);

console.log('\n=== 7. OWN SIMULATION dua mode (contoh XRP: SL 5,16%) ===');
const os2 = ensureOwnState({ capital: 100, mode: 'alloc', pctAlloc: 10, pctRisk: 1 });
const price = 0.8232, atrX = (0.8232 * 0.0516) / 1.5;
const pa = ownPreview({ capital: 100, mode: 'alloc', pct: 10, price, atr: atrX, dir: -1, dec: 4 });
const pr = ownPreview({ capital: 100, mode: 'risk', pct: 1, price, atr: atrX, dir: -1, dec: 4 });
console.log(`  SL ${pr.sl.toFixed(4)} · jarak ${pr.slDistPct.toFixed(2)}%`);
console.log(`  mode Alokasi 10%: alokasi $${pa.alloc.toFixed(2)} → risiko $${pa.riskAmount.toFixed(2)}`);
console.log(`  mode Risiko 1%: risiko $${pr.riskAmount.toFixed(2)} → alokasi $${pr.alloc.toFixed(2)}`);
ok(Math.abs(pa.alloc - 10) < 0.01, 'mode alokasi mengunci $10,00');
ok(Math.abs(pa.riskAmount - 0.53) < 0.03, 'risiko mode alokasi ≈ $0,53');
ok(Math.abs(pr.alloc - 19.4) < 1.5, `alokasi mode risiko ≈ $${pr.alloc.toFixed(2)} (target 19,40)`);
ok(pr.dir === -1 && pr.sl > pr.entry, 'SHORT: SL di atas entry');

console.log('\n=== 8. SESI (Bab 13) ===');
const s = sessionInfo(Date.parse('2026-12-07T07:30:00+07:00'));
ok(s.window === 'golden', `07:30 WIB → jendela emas (${s.label})`);
const s2b = sessionInfo(Date.parse('2026-12-07T22:00:00+07:00'));
ok(s2b.window === 'worst', `22:00 WIB → jendela terburuk (${s2b.label})`);


console.log('\n=== 9. REGRESI: candle usang, harga live, aturan terkunci, recovery ===');
const filler2 = (n = 6) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`W${i}USDT`, { price: 50, atr: 1, verdict: 'TUNGGU', score: 3, candles: [], dec: 2 }]));
const mk = (over) => ({ ...filler2(), ...over });

// 9a. candle lama (sebelum entry) tidak boleh memicu TP1 — dulu memicu karena ada fallback candle terakhir
{
  const st = newPaperState('v3');
  const t0 = 5_000_000;
  cyclePaper(st, mk({ BTCUSDT: { price: 1000, atr: 10, verdict: 'LONG', score: 60, candles: [{ t: t0 - 60000, o: 1000, h: 1005, l: 995, c: 1000 }], dec: 2 } }), { now: t0 });
  const pos = st.positions[0];
  ok(!!pos, 'posisi dibuka untuk uji candle usang');
  const t1 = t0 + 300000;
  cyclePaper(st, mk({ BTCUSDT: { price: 1000, atr: 10, verdict: 'LONG', score: 60, candles: [{ t: t0 - 3600000, o: 1000, h: 1012, l: 995, c: 1005 }], dec: 2 } }), { now: t1 });
  ok(!pos.tp1Hit, 'candle sebelum entry diabaikan (tidak ada phantom TP1)');
  ok(Math.abs(pos.qtyOpen - pos.qty) < 1e-9, 'kuantitas belum berkurang');
}

// 9b. sentuhan harga live menutup TP1 (mesin 5 menit)
{
  const st = newPaperState('v3');
  const t0 = 6_000_000;
  cyclePaper(st, mk({ BTCUSDT: { price: 1000, atr: 10, verdict: 'LONG', score: 60, candles: [], dec: 2 } }), { now: t0 });
  const pos = st.positions[0];
  const t1 = t0 + 300000;
  cyclePaper(st, mk({ BTCUSDT: { price: 1011, atr: 10, verdict: 'LONG', score: 60, candles: [], dec: 2 } }), { now: t1 });
  ok(pos.tp1Hit, 'harga live 1011 menyentuh TP1 1010');
  ok(pos.beMoved, 'SL pindah ke break-even setelah TP1 (v3)');
  ok(pos.realized > 0, `amankan sebagian di TP1 (realized $${pos.realized.toFixed(2)})`);
}

// 9c. mengganti aturan global tidak mengubah pengelolaan posisi lama
{
  const st = newPaperState('v3');
  const t0 = 7_000_000;
  cyclePaper(st, mk({ BTCUSDT: { price: 1000, atr: 10, verdict: 'LONG', score: 60, candles: [], dec: 2 } }), { now: t0, ruleVersion: 'v3' });
  const pos = st.positions[0];
  // pengguna memilih v1 di UI, padahal posisi lahir di v3
  cyclePaper(st, mk({ BTCUSDT: { price: 1012, atr: 10, verdict: 'LONG', score: 60, candles: [], dec: 2 } }), { now: t0 + 300000, ruleVersion: 'v1' });
  ok(pos.beMoved, 'posisi v3 tetap memakai aturan v3 (BE aktif) meski UI pindah ke v1');
  ok(pos.realized > 0, 'partial close 65% tetap terjadi sesuai aturan posisi');
}

// 9d. recovery saat verdict berbalik: hanya leg COUNTER, dan cooldown menahan posisi utama baru
{
  const st = newPaperState('v3');
  const t0 = 8_000_000;
  cyclePaper(st, mk({ BTCUSDT: { price: 1000, atr: 10, verdict: 'LONG', score: 60, candles: [], dec: 2 } }), { now: t0 });
  const t1 = t0 + 300000;
  const rep = cyclePaper(st, mk({ BTCUSDT: { price: 985, atr: 10, verdict: 'SHORT', score: -50, candles: [], dec: 2 } }), { now: t1 });
  const legs = st.positions.map(p => p.kind);
  ok(st.history.some(h => h.result === 'SL'), 'posisi LONG kena SL');
  ok(legs.length === 1 && legs[0] === 'recovery_counter', `hanya COUNTER yang dibuka (legs: ${legs.join(',') || 'kosong'})`);
  ok(rep.skipped.some(x => /cooldown/i.test(x.why)), 'posisi utama baru ditahan cooldown pasca-SL');
}

// 9e. recovery saat verdict masih searah: COUNTER + RE-ENTRY (55/45)
{
  const st = newPaperState('v3');
  const t0 = 9_000_000;
  cyclePaper(st, mk({ BTCUSDT: { price: 1000, atr: 10, verdict: 'LONG', score: 60, candles: [], dec: 2 } }), { now: t0 });
  cyclePaper(st, mk({ BTCUSDT: { price: 985, atr: 10, verdict: 'LONG', score: 45, candles: [], dec: 2 } }), { now: t0 + 300000 });
  const kinds = st.positions.map(p => p.kind).sort();
  ok(kinds.length === 2, `dua leg recovery (${kinds.join('+')})`);
  const total = st.positions.reduce((a, p) => a + p.riskAmount, 0);
  const expect = st.balance * PAPER.riskPct;
  ok(Math.abs(total - expect) < expect * 0.02, `total risiko recovery ≈ 1% saldo ($${total.toFixed(2)} vs $${expect.toFixed(2)})`);
}

// 9f. own sim menutup otomatis pair yang tidak sedang dibuka
{
  const own = ensureOwnState({ capital: 100 });
  startSim(own, { pair: 'ETHUSDT', dir: 1, entry: 100, atr: 2, dec: 2 });
  const sim = own.sims[0];
  const closed = tickSims(own, { ETHUSDT: 94 }, { ETHUSDT: [{ t: Date.now() + 1000, o: 100, h: 100.5, l: 96.5, c: 94 }] });
  ok(closed.length === 1 && closed[0].result === 'SL', 'own sim ETH tertutup otomatis di SL walau pair lain yang dibuka');
  ok(own.sims.length === 0 && own.history.length === 1, 'simulasi pindah ke riwayat');
}

console.log(`\n=== HASIL: ${fails === 0 ? 'SEMUA LULUS' : fails + ' GAGAL'} ===\n`);
process.exit(fails ? 1 : 0);
