// scan.mjs — pindai 40 instrumen dari terminal dan cetak verdict (tanpa UI)
// Pemakaian: node tools/scan.mjs [--tf 1h]
import { INSTRUMENTS } from '../www/js/core/instruments.js';
import { computeVerdict, mtfBias } from '../www/js/core/analysis.js';
import { MTF_SET, htfFor, tfLabel } from '../www/js/core/instruments.js';

const argTF = (() => {
  const i = process.argv.indexOf('--tf');
  return i > 0 ? process.argv[i + 1] : '1h';
})();

const BINANCE = ['https://data-api.binance.vision', 'https://api-gcp.binance.com'];
const YF = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const YF_FACTOR = { '5m': ['5m', '5d', 1], '15m': ['15m', '1mo', 1], '1h': ['60m', '3mo', 1], '4h': ['60m', '6mo', 4], '1d': ['1d', '2y', 1], '1w': ['1wk', '10y', 1] };

function agg(candles, f) {
  const out = [];
  for (let i = 0; i < candles.length; i += f) {
    const s = candles.slice(i, i + f);
    if (!s.length) break;
    out.push({ t: s[0].t, o: s[0].o, h: Math.max(...s.map(x => x.h)), l: Math.min(...s.map(x => x.l)), c: s[s.length - 1].c, v: s.reduce((a, b) => a + b.v, 0) });
  }
  return out;
}

async function candles(ins, tf) {
  if (ins.src === 'binance') {
    for (const h of BINANCE) {
      try {
        const r = await fetch(`${h}/api/v3/klines?symbol=${ins.sym}&interval=${tf}&limit=300`);
        if (!r.ok) continue;
        const d = await r.json();
        if (Array.isArray(d) && d.length > 10) return d.map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
      } catch (e) { /* lanjut host berikutnya */ }
    }
    return null;
  }
  const [iv, range, factor] = YF_FACTOR[tf] || YF_FACTOR['1h'];
  for (const h of YF) {
    try {
      const r = await fetch(`${h}/v8/finance/chart/${encodeURIComponent(ins.sym)}?interval=${iv}&range=${range}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!r.ok) continue;
      const d = await r.json();
      const res = d.chart?.result?.[0];
      if (!res) continue;
      const q = res.indicators.quote[0];
      const c = [];
      for (let i = 0; i < res.timestamp.length; i++) {
        if (q.close[i] == null || q.open[i] == null) continue;
        c.push({ t: res.timestamp[i] * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0 });
      }
      return factor > 1 ? agg(c, factor) : c;
    } catch (e) { /* lanjut */ }
  }
  return null;
}

const rows = [];
let i = 0;
async function worker() {
  while (i < INSTRUMENTS.length) {
    const ins = INSTRUMENTS[i++];
    const tf = ins.cls === 'idx' ? '1d' : argTF;
    const htf = ins.cls === 'idx' ? '1w' : htfFor(tf);
    const [a, b] = await Promise.all([candles(ins, tf), candles(ins, htf)]);
    if (!a) { rows.push({ code: ins.code, verdict: 'NA', score: '-', note: 'data gagal' }); continue; }
    const v = computeVerdict({
      candlesByTF: { [tf]: a, [htf]: b }, tf, pair: ins.code, instrument: ins,
      ctx: { htfTF: htf, nowMs: Date.now() }, ruleVersion: 'v3', mtfSet: MTF_SET[tf], marketOpen: true,
    });
    rows.push({
      code: ins.code, cls: ins.cls, verdict: v.ok ? v.verdict : 'ERR', score: v.ok ? v.score : '-',
      price: v.ok ? v.price : null, rsi: v.ok ? v.rsi : null,
      gates: v.ok ? v.blockingGates.map(g => g.n).join(',') : '', wait: v.ok ? v.waitType : '',
    });
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

const order = { LONG: 0, SHORT: 1, TUNGGU: 2, NA: 3, ERR: 4 };
rows.sort((a, b) => (order[a.verdict] ?? 9) - (order[b.verdict] ?? 9) || Math.abs(b.score || 0) - Math.abs(a.score || 0));
console.log(`\nTF ${tfLabel(argTF)} · ${rows.length} instrumen · ${new Date().toLocaleString('id-ID')}`);
console.log('pair'.padEnd(9), 'verdict'.padEnd(8), 'skor'.padStart(5), 'RSI'.padStart(6), ' gate', '  tipe');
for (const r of rows) {
  console.log(
    String(r.code).padEnd(9),
    String(r.verdict).padEnd(8),
    String(r.score).padStart(5),
    r.rsi != null ? r.rsi.toFixed(1).padStart(6) : '     —',
    (' ' + (r.gates || '')).padEnd(12),
    r.wait || '',
  );
}
const dist = rows.reduce((a, r) => { a[r.verdict] = (a[r.verdict] || 0) + 1; return a; }, {});
console.log('\nsebaran:', JSON.stringify(dist), '| rem konsentrasi:', (Math.max(dist.LONG || 0, dist.SHORT || 0) / rows.length * 100).toFixed(1) + '%', (Math.max(dist.LONG || 0, dist.SHORT || 0) / rows.length > 0.7 ? 'AKTIF (0,5%)' : 'tidak aktif'));
