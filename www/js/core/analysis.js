// analysis.js — jantung logika: keluarga indikator, skor konfluensi, gate/veto,
// Verdict 7 langkah, bias MTF, geometri setup berbasis ATR.
// Semua fungsi murni (tanpa DOM) supaya bisa diuji dengan node & dipakai mesin.

import { computeIndicators, percentileRank, slope, clusterLevels } from './indicators.js';

// ---------------------------------------------------------------------------
// Ambang & bobot keluarga (Bab 5). Total kapasitas = 100 → skor −100..+100.
// ---------------------------------------------------------------------------
export const FAMILY_CAP = { trend: 30, momentum: 25, volume: 15, level: 15, volatility: 15 };
export const FAMILY_LABEL = {
  trend: 'Tren', momentum: 'Momentum/RSI', volume: 'Volume', level: 'Level S/R', volatility: 'Volatilitas',
};
export const THRESHOLD = 25;      // |skor| >= 25 → layak LONG/SHORT (di antara +20 dan +30)
export const WEAK_BAND = 10;      // 10..24 → TUNGGU lemah
export const PATTERN_WEIGHT = 10; // candlestick maks 10% dan bersyarat (v2)

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------------------
// Geometri setup per versi aturan (Bab 7 + Bab 10)
// Angka dalam kelipatan ATR dari entry.
// ---------------------------------------------------------------------------
export const GEOMETRY = {
  v1: { name: 'v1 — asli', sl: 1.0, tp: [1.0, 1.6667, 2.6667], closeMode: 'full', secure: [0, 0], beAfterTp1: false },
  v2: { name: 'v2 — riset', sl: 2.0, tp: [1.6, 3.0, 5.0], closeMode: 'partial', secure: [0.65, 0.5], beAfterTp1: true },
  v3: { name: 'v3 — default', sl: 1.0, tp: [1.0, 1.6667, 2.6667], closeMode: 'partial', secure: [0.65, 0.5], beAfterTp1: true, counterCloseAtTp1: true, concentrationBrake: true },
  own: { name: 'Own Simulation', sl: 1.5, tp: [1.5, 2.5, 4.0], closeMode: 'full', secure: [0, 0], beAfterTp1: false },
};

// ---------------------------------------------------------------------------
// Bias satu timeframe (bullish +1 / netral 0 / bearish −1)
// ---------------------------------------------------------------------------
export function biasFromCandles(candles) {
  if (!candles || candles.length < 55) return { bias: 0, note: 'data kurang' };
  const ind = computeIndicators(candles);
  const { price, ema20Now: e20, ema50Now: e50 } = ind;
  if (e20 == null || e50 == null) return { bias: 0, note: 'data kurang' };
  const ema200 = ind.ema200Now;
  let score = 0;
  if (price > e20) score++; else score--;
  if (e20 > e50) score++; else score--;
  if (ema200 != null) { if (price > ema200) score++; else score--; }
  let bias = 0;
  if (score >= 2) bias = 1;
  else if (score <= -2) bias = -1;
  const mid = ema200 != null ? (e20 + e50 + ema200) / 3 : (e20 + e50) / 2;
  const separ = Math.abs(price - mid) / mid * 100;
  if (separ < 0.08 && Math.abs(score) === 2) bias = 0; // terlalu rapat → netral
  return { bias, note: `skor ${score}/3, jarak ${separ.toFixed(2)}%` };
}

export function mtfBias(candlesByTF, tfs) {
  const out = [];
  for (const tf of tfs) {
    const c = candlesByTF[tf];
    if (!c || c.length < 55) { out.push({ tf, bias: 0, note: 'n/a' }); continue; }
    const r = biasFromCandles(c);
    out.push({ tf, bias: r.bias, note: r.note });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Deteksi chop
// ---------------------------------------------------------------------------
export function chopScore(ind) {
  const { candles, ema20Now, adxNow, bbWidthPctile } = ind;
  if (ema20Now == null) return { chop: true, crosses: 0, reason: 'data kurang' };
  let crosses = 0;
  const arr = candles.slice(-20);
  for (let i = 1; i < arr.length; i++) {
    const a = arr[i - 1].c - ema20Now, b = arr[i].c - ema20Now;
    if (a === 0 || b === 0) continue;
    if (Math.sign(a) !== Math.sign(b)) crosses++;
  }
  const thin = (adxNow ?? 0) < 20;
  const narrow = (bbWidthPctile ?? 50) < 30;
  const chop = (thin && narrow) || crosses >= 6;
  let reason = '';
  if (thin && narrow) reason = `ADX ${(adxNow ?? 0).toFixed(1)} < 20 & lebar BB persentil ${(bbWidthPctile ?? 0).toFixed(0)}`;
  else if (crosses >= 6) reason = `harga silang EMA20 ${crosses}× dalam 20 candle`;
  return { chop, crosses, reason };
}

// ---------------------------------------------------------------------------
// Skor per keluarga (satu suara per keluarga — anti-tumpuk)
// ctx: { htfBias, funding, openInterest, oiChangePct, blackout, nowMs, isCrypto }
// ---------------------------------------------------------------------------
export function familyScores(ind, ctx = {}) {
  const { price, ema20Now: e20, ema50Now: e50, ema200Now: e200 } = ind;
  const atr = ind.atrNow || price * 0.01;
  const htf = ctx.htfBias || 0;
  const notes = { trend: [], momentum: [], volume: [], level: [], volatility: [] };

  // ---------------- TREN (cap 30) ----------------
  let trend = 0;
  if (e20 != null && e50 != null) {
    const bull = price > e20 && e20 > e50 && (e200 == null || e50 > e200);
    const bear = price < e20 && e20 < e50 && (e200 == null || e50 < e200);
    if (bull) { trend += 12; notes.trend.push('EMA20>EMA50' + (e200 != null ? '>EMA200' : '') + ', harga di atas → susunan naik rapi'); }
    else if (bear) { trend -= 12; notes.trend.push('EMA20<EMA50' + (e200 != null ? '<EMA200' : '') + ', harga di bawah → susunan turun rapi'); }
    else if (price > e20 && e20 > e50) { trend += 8; notes.trend.push('harga di atas EMA20, EMA20>EMA50'); }
    else if (price < e20 && e20 < e50) { trend -= 8; notes.trend.push('harga di bawah EMA20, EMA20<EMA50'); }
    else if (price > e20) { trend += 4; notes.trend.push('harga hanya di atas EMA20'); }
    else if (price < e20) { trend -= 4; notes.trend.push('harga hanya di bawah EMA20'); }
  }
  // Ichimoku
  const sa = ind.ichi.spanA[ind.i], sb = ind.ichi.spanB[ind.i];
  if (sa != null && sb != null) {
    const top = Math.max(sa, sb), bot = Math.min(sa, sb);
    if (price > top && sa > sb) { trend += 7; notes.trend.push('harga di atas awan Ichimoku, awan naik'); }
    else if (price < bot && sa < sb) { trend -= 7; notes.trend.push('harga di bawah awan, awan turun'); }
    else { notes.trend.push('harga di dalam/tepi awan'); }
  }
  // ADX: hanya menguatkan, tidak menentukan arah
  const adx = ind.adxNow ?? 0;
  const dirFromEma = Math.sign((price - (e20 ?? price)) || 0) || Math.sign(htf) || 0;
  if (adx >= 25) { trend += 5 * dirFromEma; notes.trend.push(`ADX ${adx.toFixed(1)} ≥25 → tren kuat`); }
  else if (adx >= 20) { trend += 3 * dirFromEma; notes.trend.push(`ADX ${adx.toFixed(1)} → tren sedang`); }
  else notes.trend.push(`ADX ${adx.toFixed(1)} <20 → tren lemah`);
  // Bias timeframe besar
  if (htf) { trend += 6 * htf; notes.trend.push(`Bias timeframe besar ${htf > 0 ? 'bullish' : 'bearish'}`); }
  trend = clamp(trend, -FAMILY_CAP.trend, FAMILY_CAP.trend);

  // ---------------- MOMENTUM / RSI (cap 25) ----------------
  let mom = 0;
  const r = ind.rsiNow;
  if (r != null) {
    let s = 0;
    if (r >= 70) { s = 4; notes.momentum.push(`RSI ${r.toFixed(1)} jenuh beli (≥70) — momentum kuat tapi rawan`); }
    else if (r > 60) { s = 7; notes.momentum.push(`RSI ${r.toFixed(1)} > 60 → momentum naik`); }
    else if (r >= 52) { s = 4; }
    else if (r > 45) { s = 0; }
    else if (r >= 38) { s = -4; }
    else if (r > 30) { s = -7; notes.momentum.push(`RSI ${r.toFixed(1)} < 38 → momentum turun`); }
    else { s = -4; notes.momentum.push(`RSI ${r.toFixed(1)} jenuh jual (≤30)`); }
    const rsiSlope = slope(ind.rsi, 5);
    if (s > 0 && rsiSlope > 0.01) s += 1;
    if (s < 0 && rsiSlope < -0.01) s -= 1;
    if (rsiSlope > 0.01 && s === 0) s = 1;
    if (rsiSlope < -0.01 && s === 0) s = -1;
    mom += s;
  }
  // MACD
  const h = ind.histNow, hp = ind.histPrev;
  if (h != null) {
    if (h > 0 && h >= (hp ?? h)) { mom += 8; notes.momentum.push('MACD histogram positif & menguat'); }
    else if (h > 0) { mom += 4; notes.momentum.push('MACD histogram positif tapi mengecil'); }
    else if (h < 0 && h <= (hp ?? h)) { mom -= 8; notes.momentum.push('MACD histogram negatif & melemah'); }
    else { mom -= 4; notes.momentum.push('MACD negatif tapi membaik'); }
  }
  // Stochastic
  const k = ind.kNow, d = ind.dNow;
  if (k != null && d != null) {
    if (k > d && k < 80) { mom += 5; notes.momentum.push(`Stoch %K ${k.toFixed(0)} naik di atas %D`); }
    else if (k > d) { mom += 2; notes.momentum.push(`Stoch %K ${k.toFixed(0)} di zona jenuh beli`); }
    else if (k < d && k > 20) { mom -= 5; notes.momentum.push(`Stoch %K ${k.toFixed(0)} turun di bawah %D`); }
    else { mom -= 2; notes.momentum.push(`Stoch %K ${k.toFixed(0)} di zona jenuh jual`); }
  }
  // Divergensi RSI
  if (ind.div.bullish) { mom += 5; notes.momentum.push('Divergensi bullish: ' + ind.div.note); }
  if (ind.div.bearish) { mom -= 5; notes.momentum.push('Divergensi bearish: ' + ind.div.note); }
  // Pola candlestick — maks 10% (v2), hanya bila searah tren besar & terkonfirmasi multi-candle
  if (ind.pattern && ind.pattern.dir !== 0) {
    const multi = !['Hammer', 'Shooting Star', 'Doji'].includes(ind.pattern.name);
    const aligned = htf === 0 ? true : Math.sign(ind.pattern.dir) === Math.sign(htf);
    if (aligned) {
      const w = multi ? 8 : 3;
      mom += ind.pattern.dir * w;
      notes.momentum.push(`Pola ${ind.pattern.name} ${multi ? '(multi-candle' : '(1 candle'}${aligned ? ', searah tren besar)' : ')'}`);
    } else {
      notes.momentum.push(`Pola ${ind.pattern.name} melawan tren besar → diabaikan`);
    }
  }
  mom = clamp(mom, -FAMILY_CAP.momentum, FAMILY_CAP.momentum);

  // ---------------- VOLUME (cap 15) ----------------
  let vol = 0;
  const priceSlope = slope(ind.closes, 10);
  const obvSlope = slope(ind.obv, 10);
  if (priceSlope !== 0 && obvSlope !== 0) {
    if (Math.sign(priceSlope) === Math.sign(obvSlope)) {
      vol += 6 * Math.sign(priceSlope);
      notes.volume.push(`OBV ${obvSlope > 0 ? 'naik' : 'turun'} searah harga → ${priceSlope > 0 ? 'volume membeli mengonfirmasi' : 'volume jual mengonfirmasi'}`);
    } else {
      notes.volume.push('OBV bertentangan dengan harga → gerakan rapuh');
    }
  }
  const vwap = ind.vwapNow;
  if (vwap) {
    const dv = (price - vwap) / vwap;
    if (Math.abs(dv) < 0.0015) notes.volume.push('Harga di sekitar VWAP → nilai wajar intraday');
    else if (dv > 0) { vol += dv > 0.01 ? 2 : 5; notes.volume.push(`Harga ${(dv * 100).toFixed(2)}% di atas VWAP${dv > 0.01 ? ' (extended)' : ''}`); }
    else { vol += dv < -0.01 ? -2 : -5; notes.volume.push(`Harga ${(dv * 100).toFixed(2)}% di bawah VWAP`); }
  }
  if (ctx.isCrypto && ctx.funding != null) {
    const f = ctx.funding; // desimal, mis. 0.0001
    if (f > 0.0005) { vol -= 3; notes.volume.push(`Funding ${(f * 100).toFixed(4)}% sangat positif → LONG derivatif menumpuk`); }
    else if (f < -0.0005) { vol += 3; notes.volume.push(`Funding ${(f * 100).toFixed(4)}% negatif → SHORT derivatif menumpuk`); }
    else notes.volume.push(`Funding ${(f * 100).toFixed(4)}% netral`);
  }
  if (ctx.isCrypto && ctx.oiChangePct != null) {
    const sign = Math.sign(priceSlope);
    if (ctx.oiChangePct > 1 && sign !== 0) { vol += 2 * sign; notes.volume.push(`OI +${ctx.oiChangePct.toFixed(2)}% bersama arah harga → posisi baru masuk`); }
    else if (ctx.oiChangePct < -1) notes.volume.push(`OI ${ctx.oiChangePct.toFixed(2)}% → posisi ditutup`);
  }
  if (ind.mfiNow != null) {
    if (ind.mfiNow > 60) vol += 2;
    else if (ind.mfiNow < 40) vol -= 2;
  }
  vol = clamp(vol, -FAMILY_CAP.volume, FAMILY_CAP.volume);

  // ---------------- LEVEL S/R (cap 15) ----------------
  let lvl = 0;
  const clusters = clusterLevels([...ind.swing.highs, ...ind.swing.lows], 0.4);
  const above = clusters.filter(c => c.level > price).sort((a, b) => a.level - b.level)[0];
  const below = clusters.filter(c => c.level < price).sort((a, b) => b.level - a.level)[0];
  const res = above ? above.level : price + 2 * atr;
  const sup = below ? below.level : price - 2 * atr;
  const span = Math.max(1e-9, res - sup);
  const pos = clamp((price - sup) / span, 0, 1); // 0 = di support, 1 = di resistance
  lvl += (0.5 - pos) * 16;
  notes.level.push(`Posisi ${(pos * 100).toFixed(0)}% rentang S/R (S ${sup.toFixed(4)} / R ${res.toFixed(4)})`);
  if (ind.pivot) {
    if (price > ind.pivot.p) { lvl += 3; notes.level.push('Harga di atas pivot harian'); }
    else { lvl -= 3; notes.level.push('Harga di bawah pivot harian'); }
  }
  if (ind.fib) {
    const f = ind.fib;
    const inGolden = price <= f.f382 && price >= f.f618;
    const trendUp = (e20 ?? price) > (e50 ?? price);
    if (inGolden) { lvl += trendUp ? 4 : -4; notes.level.push(`Harga di zona emas Fibonacci 0,382–0,618 (${trendUp ? 'dalam tren naik → pijakan' : 'dalam tren turun → penghalang'})`); }
    else if (price > f.f236) { lvl += trendUp ? 1 : -3; notes.level.push('Harga di atas retracement 0,236'); }
    else if (price < f.f786) { lvl += trendUp ? -3 : 3; notes.level.push('Harga di bawah retracement 0,786'); }
  }
  if (sa != null && sb != null) {
    const cloudTop = Math.max(sa, sb), cloudBot = Math.min(sa, sb);
    if (price > cloudTop) lvl += 2;
    else if (price < cloudBot) lvl -= 2;
  }
  lvl = clamp(lvl, -FAMILY_CAP.level, FAMILY_CAP.level);

  // ---------------- VOLATILITAS (cap 15) — kualitas gerakan, bukan arah ----------------
  let vlt = 0;
  const ap = ind.atrPctile ?? 50;
  if (ap > 92) { vlt -= 8; notes.volatility.push(`ATR persentil ${ap.toFixed(0)} → volatilitas ekstrem, SL harus sangat lebar`); }
  else if (ap > 80) { vlt -= 3; notes.volatility.push(`ATR persentil ${ap.toFixed(0)} → liar`); }
  else if (ap < 8) { vlt -= 7; notes.volatility.push(`ATR persentil ${ap.toFixed(0)} → pasar mati, TP sulit tercapai`); }
  else if (ap < 20) { vlt -= 2; notes.volatility.push(`ATR persentil ${ap.toFixed(0)} → sepi`); }
  else if (ap >= 40 && ap <= 80) { vlt += 5; notes.volatility.push(`ATR persentil ${ap.toFixed(0)} → volatilitas sehat untuk diikuti`); }
  else { vlt += 2; notes.volatility.push(`ATR persentil ${ap.toFixed(0)} → volatilitas wajar`); }
  const bwp = ind.bbWidthPctile ?? 50;
  if (bwp < 20) { vlt -= 3; notes.volatility.push(`Lebar Bollinger persentil ${bwp.toFixed(0)} → squeeze, arah belum jelas`); }
  else if (bwp > 90) { vlt -= 2; notes.volatility.push(`Pita Bollinger sangat melebar (persentil ${bwp.toFixed(0)})`); }
  if (ind.pctB != null) {
    if (ind.pctB > 100) { vlt -= 2; notes.volatility.push('Harga di atas pita atas Bollinger → mean reversion risk'); }
    else if (ind.pctB < 0) { vlt -= 2; notes.volatility.push('Harga di bawah pita bawah Bollinger'); }
  }
  if (adx >= 25 && ap >= 40 && ap <= 80) { vlt += 3; notes.volatility.push('Tren kuat + volatilitas sehat → gerakan layak diikuti'); }
  vlt = clamp(vlt, -FAMILY_CAP.volatility, FAMILY_CAP.volatility);

  const parts = {
    trend: Math.round(trend), momentum: Math.round(mom), volume: Math.round(vol),
    level: Math.round(lvl), volatility: Math.round(vlt),
  };
  const total = clamp(Object.values(parts).reduce((a, b) => a + b, 0), -100, 100);
  return { parts, total, notes, levels: { support: sup, resistance: res, posInRange: pos } };
}

// ---------------------------------------------------------------------------
// Tujuh gate / veto entry (Bab 6)
// ---------------------------------------------------------------------------
export function evaluateGates(ind, ctx, score) {
  const dir = Math.sign(score);
  const atr = ind.atrNow || ind.price * 0.01;
  const gates = [];
  const htf = ctx.htfBias || 0;

  gates.push({
    id: 'against_htf', n: 1, name: 'Melawan tren timeframe besar',
    blocked: htf !== 0 && dir !== 0 && htf !== dir,
    detail: `Bias HTF ${htf === 0 ? 'netral' : htf > 0 ? 'bullish' : 'bearish'} vs sinyal ${dir > 0 ? 'LONG' : 'SHORT'}`,
  });

  const chopRes = chopScore(ind);
  gates.push({
    id: 'chop', n: 2, name: 'Pasar chop',
    blocked: chopRes.chop,
    detail: chopRes.reason || 'ADX dan lebar Bollinger masih sehat',
  });

  const ap = ind.atrPctile ?? 50;
  gates.push({
    id: 'atr_extreme', n: 3, name: 'Persentil ATR ekstrem atau mati',
    blocked: ap > 92 || ap < 10,
    detail: `ATR persentil ${ap.toFixed(0)} (batas sehat 10–92)`,
  });

  const bl = ctx.blackout;
  gates.push({
    id: 'news_blackout', n: 4, name: 'Blackout berita berdampak tinggi',
    blocked: !!bl,
    detail: bl ? `${bl.title} (${bl.impact}) ${bl.when}` : 'Tidak ada event tinggi ±30 menit',
  });

  const utcH = new Date(ctx.nowMs ?? Date.now()).getUTCHours();
  gates.push({
    id: 'dead_hours', n: 5, name: 'Jam sepi UTC',
    blocked: utcH >= 21 && utcH < 23,
    detail: `UTC ${String(utcH).padStart(2, '0')}:00 — likuiditas tipis`,
  });

  const distATR = (ind.price - (ind.ema20Now ?? ind.price)) / atr;
  gates.push({
    id: 'extended', n: 6, name: 'Harga extended > 2× ATR dari EMA20',
    blocked: dir !== 0 && Math.abs(distATR) > 2 && Math.sign(distATR) === dir,
    detail: `Jarak harga–EMA20 ${Math.abs(distATR).toFixed(2)}× ATR (batas 2×)`,
  });

  // Syarat pullback: harga harus menyentuh/mendekati EMA20 atau VWAP
  let pullbackOk = true, pbDetail = '';
  if (dir !== 0) {
    const dEma = ((ind.price - (ind.ema20Now ?? ind.price)) / atr) * dir; // + = sudah jauh searah sinyal
    const dVwap = ((ind.price - (ind.vwapNow ?? ind.price)) / atr) * dir;
    const near = Math.min(Math.abs(dEma), Math.abs(dVwap));
    const recent = ind.candles.slice(-3);
    const touched = recent.some(c => dir > 0
      ? c.l <= (ind.ema20Now ?? c.l) + 0.25 * atr
      : c.h >= (ind.ema20Now ?? c.h) - 0.25 * atr);
    pullbackOk = near <= 1.0 || touched;
    pbDetail = `Jarak ke EMA20/VWAP ${near.toFixed(2)}× ATR${touched ? ', sudah pullback dalam 3 candle' : ''} (syarat ≤1×)`;
  } else pbDetail = 'Sinyal netral';
  gates.push({ id: 'pullback', n: 7, name: 'Syarat pullback tidak terpenuhi', blocked: dir !== 0 && !pullbackOk, detail: pbDetail });

  const blocking = gates.filter(g => g.blocked);
  return { gates, blocking, blocked: blocking.length > 0 };
}

// ---------------------------------------------------------------------------
// Geometri setup (Bab 7)
// ---------------------------------------------------------------------------
export function buildSetup(ind, dir, ruleVersion = 'v3', opts = {}) {
  const g = GEOMETRY[ruleVersion] || GEOMETRY.v3;
  const atr = ind.atrNow || ind.price * 0.01;
  const price = ind.price;
  const e20 = ind.ema20Now ?? price;

  // Titik tengah zona entry: harga sekarang, atau EMA20 bila harga sudah jauh (tunggu pullback)
  const distATR = (price - e20) / atr;
  let entry = price;
  let zoneReason = 'Harga sekarang sudah dekat EMA20';
  if (Math.abs(distATR) > 0.6) {
    entry = e20;
    zoneReason = `Harga ${Math.abs(distATR).toFixed(2)}× ATR dari EMA20 → zona dipusatkan di EMA20`;
  }
  const halfZone = 0.25 * atr;
  const zone = { low: entry - halfZone, high: entry + halfZone, center: entry };
  const s = dir >= 0 ? 1 : -1;
  const dec = opts.dec ?? 4;

  const sl = entry - s * g.sl * atr;
  const tps = g.tp.map(m => entry + s * m * atr);
  const risk = Math.abs(entry - sl);

  const levels = [
    { key: 'tp3', label: 'TP3', price: tps[2], atrMult: g.tp[2], rr: g.tp[2] / g.sl },
    { key: 'tp2', label: 'TP2', price: tps[1], atrMult: g.tp[1], rr: g.tp[1] / g.sl },
    { key: 'tp1', label: 'TP1', price: tps[0], atrMult: g.tp[0], rr: g.tp[0] / g.sl },
    { key: 'entry', label: 'ENTRY', price: entry, atrMult: 0, rr: null },
    { key: 'sl', label: 'SL', price: sl, atrMult: g.sl, rr: -1 },
  ];

  const distToZonePct = ((price - entry) / entry) * 100;
  let status;
  if (price >= zone.low && price <= zone.high) status = 'di_dalam';
  else if (price > zone.high) status = 'di_atas';
  else status = 'di_bawah';

  return {
    dir, side: dir >= 0 ? 'LONG' : 'SHORT', version: ruleVersion, versionName: g.name,
    entry, sl, tp1: tps[0], tp2: tps[1], tp3: tps[2], atr, risk,
    zone, levels, zoneReason,
    distToZonePct, status,
    rr: { tp1: g.tp[0] / g.sl, tp2: g.tp[1] / g.sl, tp3: g.tp[2] / g.sl },
    closeMode: g.closeMode, secure: g.secure, beAfterTp1: g.beAfterTp1,
    counterCloseAtTp1: !!g.counterCloseAtTp1,
    price,
    setupText: buildSetupText({ dir, entry, sl, tp1: tps[0], tp2: tps[1], tp3: tps[2], atr, dec, distToZonePct, rr: g.tp, slMult: g.sl }),
  };
}

export function buildSetupText(o) {
  const side = o.dir >= 0 ? 'LONG' : 'SHORT';
  const f = (v) => v.toFixed(o.dec ?? 4);
  return [
    `${side} — zona entry ${f(o.entry)} (jarak ke tengah ${o.distToZonePct >= 0 ? '+' : ''}${o.distToZonePct.toFixed(2)}%)`,
    `Entry ${f(o.entry)} | SL ${f(o.sl)} | TP1 ${f(o.tp1)} | TP2 ${f(o.tp2)} | TP3 ${f(o.tp3)}`,
    `ATR ${f(o.atr)} | SL ${o.slMult}× ATR | TP ${o.rr.map(x => x.toFixed(2) + 'R').join(' / ')}`,
    `R:R TP1 ${(o.rr[0] / o.slMult).toFixed(2)} · TP2 ${(o.rr[1] / o.slMult).toFixed(2)} · TP3 ${(o.rr[2] / o.slMult).toFixed(2)}`,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Verdict 7 langkah (Bab 6)
// candlesByTF: { '5m': [...], ... }
// ---------------------------------------------------------------------------
export function computeVerdict(opts) {
  const {
    candlesByTF, tf, pair, instrument, ctx = {}, ruleVersion = 'v3',
    mtfSet = null, marketOpen = true, staleReason = null,
  } = opts;
  const candles = candlesByTF[tf];
  if (!candles || candles.length < 60) {
    return { ok: false, error: 'Candle tidak cukup', pair, tf };
  }
  const ind = computeIndicators(candles);

  // Bias timeframe besar → veto
  const htfTF = ctx.htfTF;
  const htfCandles = htfTF ? candlesByTF[htfTF] : null;
  const htfRes = htfCandles ? biasFromCandles(htfCandles) : { bias: 0 };
  const context = { ...ctx, htfBias: htfRes.bias, isCrypto: instrument?.cls === 'crypto' };

  const fam = familyScores(ind, context);
  const score = fam.total;
  const absScore = Math.abs(score);
  const dir = score >= THRESHOLD ? 1 : score <= -THRESHOLD ? -1 : 0;
  const gates = evaluateGates(ind, context, score);

  let verdict = 'TUNGGU';
  let waitType = null;
  let reasons = [];
  if (!marketOpen) {
    verdict = 'TUNGGU';
    waitType = 'data_basi';
    reasons.push(staleReason || 'Pasar tutup — verdict memakai data terakhir');
  } else if (dir === 0) {
    waitType = absScore < WEAK_BAND ? 'netral' : 'lemah';
    reasons.push(absScore < WEAK_BAND
      ? `Skor ${score > 0 ? '+' : ''}${score} dekat nol — keluarga saling bertentangan`
      : `Skor ${score > 0 ? '+' : ''}${score} condong ${score > 0 ? 'naik' : 'turun'} tapi di bawah ambang ${THRESHOLD}`);
  } else if (gates.blocked) {
    waitType = 'tertahan_gate';
    reasons.push(`Skor ${score > 0 ? '+' : ''}${score} cukup, tapi ${gates.blocking.length} gate menahan entry`);
    for (const g of gates.blocking) reasons.push(`Gate ${g.n} — ${g.name}: ${g.detail}`);
  } else {
    verdict = score > 0 ? 'LONG' : 'SHORT';
    // alasan positif: tanpa ini panel untuk LONG/SHORT kosong alasan
    const topFams = Object.entries(fam.parts)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
      .slice(0, 2)
      .map(([k, v]) => `${FAMILY_LABEL[k]} ${v > 0 ? '+' : ''}${v}`)
      .join(' · ');
    reasons.push(`Skor ${score > 0 ? '+' : ''}${score} melewati ambang ${THRESHOLD} → arah ${verdict}`);
    reasons.push(`Pendorong terbesar: ${topFams}`);
    reasons.push(htfRes.bias === 0
      ? 'Bias timeframe besar netral — tidak menahan arah'
      : `Bias timeframe besar ${htfRes.bias > 0 ? 'bullish' : 'bearish'}, searah sinyal`);
    reasons.push('Ketujuh gate lolos: tidak ada veto waktu maupun harga entry');
  }

  const setup = dir !== 0 ? buildSetup(ind, score >= 0 ? 1 : -1, ruleVersion, { dec: instrument?.d ?? 4 }) : null;
  const mtf = mtfSet ? mtfBias(candlesByTF, mtfSet) : [];

  return {
    ok: true, pair, tf, ruleVersion, score, verdict, waitType, reasons,
    families: fam.parts, familyNotes: fam.notes, levels: fam.levels,
    gates: gates.gates, blocked: gates.blocked, blockingGates: gates.blocking,
    htfBias: htfRes.bias, htfTF, mtf, setup, ind,
    price: ind.price, atr: ind.atrNow, marketOpen,
    atrPctile: ind.atrPctile, adx: ind.adxNow, rsi: ind.rsiNow,
    dir,
  };
}

// Ringkasan Sinyal: 10 penilaian mentah (bukan per keluarga)
export function signalSummary(ind, ctx = {}) {
  const rows = [];
  const add = (name, dir, note) => rows.push({ name, dir, note });
  const { price, ema20Now: e20, ema50Now: e50, ema200Now: e200 } = ind;
  add('RSI(14)', ind.rsiNow == null ? 0 : ind.rsiNow >= 55 ? 1 : ind.rsiNow <= 45 ? -1 : 0, ind.rsiNow?.toFixed(1));
  add('MACD', ind.histNow > 0 ? 1 : ind.histNow < 0 ? -1 : 0, ind.histNow?.toFixed(4));
  add('Stochastic', ind.kNow > ind.dNow ? 1 : ind.kNow < ind.dNow ? -1 : 0, `${ind.kNow?.toFixed(0)}/${ind.dNow?.toFixed(0)}`);
  const pb = ind.pctB;
  add('Bollinger', pb > 80 ? -1 : pb < 20 ? 1 : 0, `%B ${pb?.toFixed(0)}`);
  add('ADX', (ind.adxNow ?? 0) < 20 ? 0 : (ind.pdiNow ?? 0) > (ind.mdiNow ?? 0) ? 1 : -1, ind.adxNow?.toFixed(1));
  const sa = ind.ichi.spanA[ind.i], sb = ind.ichi.spanB[ind.i];
  add('Ichimoku', sa == null ? 0 : price > Math.max(sa, sb) ? 1 : price < Math.min(sa, sb) ? -1 : 0, sa && sb ? `${sa.toFixed(2)}/${sb.toFixed(2)}` : '—');
  add('EMA20', e20 == null ? 0 : price > e20 ? 1 : -1, e20?.toFixed(2));
  add('EMA50', e50 == null ? 0 : price > e50 ? 1 : -1, e50?.toFixed(2));
  add('EMA200', e200 == null ? 0 : price > e200 ? 1 : -1, e200?.toFixed(2));
  add('OBV', slope(ind.obv, 10) > 0 ? 1 : slope(ind.obv, 10) < 0 ? -1 : 0, '');
  add('VWAP', price > (ind.vwapNow ?? price) ? 1 : -1, ind.vwapNow?.toFixed(2));
  add('Bias MTF', ctx.htfBias ?? 0, ctx.htfBias > 0 ? 'bullish' : ctx.htfBias < 0 ? 'bearish' : 'netral');
  const bull = rows.filter(r => r.dir > 0).length;
  const bear = rows.filter(r => r.dir < 0).length;
  const neutral = rows.length - bull - bear;
  const overall = bull > bear + 2 ? 'BULLISH' : bear > bull + 2 ? 'BEARISH' : 'NETRAL';
  return { rows, bull, bear, neutral, overall, total: rows.length };
}

// Analisa sesi (Bab 13) — WIB
export function sessionInfo(nowMs = Date.now()) {
  const wib = new Date(nowMs + 7 * 3600e3);
  const h = wib.getUTCHours();
  let window = 'neutral', label = 'Di luar jendela khusus', tone = 'muted';
  if (h >= 6 && h < 9) { window = 'golden'; label = 'Jendela emas pagi (06:00–09:00 WIB)'; tone = 'good'; }
  else if (h >= 12 && h < 15) { window = 'second'; label = 'Jendela terbaik kedua (12:00–15:00 WIB)'; tone = 'good'; }
  else if (h >= 21) { window = 'worst'; label = 'Jendela terburuk (21:00–24:00 WIB) — −0,63R/trade'; tone = 'bad'; }
  return { window, label, tone, wibHour: h, wibTime: `${String(h).padStart(2, '0')}:${String(wib.getUTCMinutes()).padStart(2, '0')} WIB` };
}

// Status pasar (Bab 12 label "Pasar tutup")
export function marketStatus(instrument, nowMs = Date.now()) {
  const d = new Date(nowMs);
  const utcDay = d.getUTCDay(); // 0 Min
  const utcH = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (!instrument) return { open: true, label: 'Pasar buka' };
  if (instrument.cls === 'crypto') return { open: true, label: 'Pasar buka 24 jam' };
  if (instrument.cls === 'idx') {
    const idxOpen = utcDay >= 1 && utcDay <= 5 && utcH >= 2 && utcH < 9;
    return { open: idxOpen, label: idxOpen ? 'Bursa buka' : 'Pasar tutup (IDX)' };
  }
  // forex & emas: tutup Jumat 21:00 UTC – Minggu 21:00 UTC
  const closed = (utcDay === 5 && utcH >= 21) || utcDay === 6 || (utcDay === 0 && utcH < 21);
  return { open: !closed, label: closed ? 'Pasar tutup (forex/emas)' : 'Pasar buka' };
}
