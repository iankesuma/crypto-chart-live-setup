// indicators.js — 25 indikator teknikal, semua fungsi murni (tanpa DOM)
// Format candle: { t, o, h, l, c, v }

export const last = (a, n = 1) => a[a.length - n];

export function sma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let prev = null;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) { sum += values[i]; continue; }
    if (prev === null) {
      sum += values[i];
      prev = sum / period;
      out[i] = prev;
      continue;
    }
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rma(values, period) {
  const out = new Array(values.length).fill(null);
  let prev = null, sum = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] == null ? 0 : values[i];
    if (i < period - 1) { sum += v; continue; }
    if (prev === null) { sum += v; prev = sum / period; out[i] = prev; continue; }
    prev = (prev * (period - 1) + v) / period;
    out[i] = prev;
  }
  return out;
}

export function stdev(values, period) {
  const out = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let mean = 0;
    for (let j = i - period + 1; j <= i; j++) mean += values[j];
    mean /= period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (values[j] - mean) ** 2;
    out[i] = Math.sqrt(sq / period);
  }
  return out;
}

// ---- RSI (Wilder) ----
export function rsiSeries(candles, period = 14) {
  const gains = new Array(candles.length).fill(0);
  const losses = new Array(candles.length).fill(0);
  for (let i = 1; i < candles.length; i++) {
    const ch = candles[i].c - candles[i - 1].c;
    gains[i] = Math.max(0, ch);
    losses[i] = Math.max(0, -ch);
  }
  const ag = rma(gains, period), al = rma(losses, period);
  const out = new Array(candles.length).fill(null);
  for (let i = 0; i < candles.length; i++) {
    if (ag[i] == null || al[i] == null) continue;
    if (al[i] === 0) out[i] = 100;
    else out[i] = 100 - 100 / (1 + ag[i] / al[i]);
  }
  return out;
}

// ---- MACD (12,26,9) ----
export function macdSeries(candles, fast = 12, slow = 26, sig = 9) {
  const closes = candles.map(c => c.c);
  const ef = ema(closes, fast), es = ema(closes, slow);
  const macd = closes.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
  const valid = macd.map(v => (v == null ? 0 : v));
  const signal = ema(valid, sig);
  const hist = macd.map((v, i) => (v != null && signal[i] != null ? v - signal[i] : null));
  // null-kan bagian awal yang belum valid
  const firstValid = macd.findIndex(v => v != null);
  for (let i = 0; i < Math.min(firstValid + sig, signal.length); i++) signal[i] = null;
  return { macd, signal, hist };
}

// ---- Stochastic (14,3,3) ----
export function stochasticSeries(candles, kPeriod = 14, kSmooth = 3, dPeriod = 3) {
  const rawK = new Array(candles.length).fill(null);
  for (let i = kPeriod - 1; i < candles.length; i++) {
    let hh = -Infinity, ll = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) { hh = Math.max(hh, candles[j].h); ll = Math.min(ll, candles[j].l); }
    rawK[i] = hh === ll ? 50 : ((candles[i].c - ll) / (hh - ll)) * 100;
  }
  const k = sma(rawK.map(v => (v == null ? 50 : v)), kSmooth);
  const d = sma(k.map(v => (v == null ? 50 : v)), dPeriod);
  return { k, d, rawK };
}

// ---- Bollinger (20,2) ----
export function bollingerSeries(candles, period = 20, mult = 2) {
  const closes = candles.map(c => c.c);
  const mid = sma(closes, period);
  const sd = stdev(closes, period);
  const upper = mid.map((m, i) => (m != null && sd[i] != null ? m + mult * sd[i] : null));
  const lower = mid.map((m, i) => (m != null && sd[i] != null ? m - mult * sd[i] : null));
  const width = mid.map((m, i) => (m && upper[i] != null ? ((upper[i] - lower[i]) / m) * 100 : null));
  const pctB = closes.map((c, i) => (upper[i] != null && upper[i] !== lower[i] ? ((c - lower[i]) / (upper[i] - lower[i])) * 100 : null));
  return { mid, upper, lower, width, pctB };
}

// ---- ATR (Wilder) ----
export function atrSeries(candles, period = 14) {
  const tr = candles.map((c, i) => {
    if (i === 0) return c.h - c.l;
    const pc = candles[i - 1].c;
    return Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc));
  });
  return rma(tr, period);
}

// ---- ADX (14) ----
export function adxSeries(candles, period = 14) {
  const n = candles.length;
  const plusDM = new Array(n).fill(0);
  const minusDM = new Array(n).fill(0);
  const tr = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const up = candles[i].h - candles[i - 1].h;
    const dn = candles[i - 1].l - candles[i].l;
    plusDM[i] = up > dn && up > 0 ? up : 0;
    minusDM[i] = dn > up && dn > 0 ? dn : 0;
    const pc = candles[i - 1].c;
    tr[i] = Math.max(candles[i].h - candles[i].l, Math.abs(candles[i].h - pc), Math.abs(candles[i].l - pc));
  }
  const atr = rma(tr, period);
  const pdi = rma(plusDM, period).map((v, i) => (v != null && atr[i] ? (100 * v) / atr[i] : null));
  const mdi = rma(minusDM, period).map((v, i) => (v != null && atr[i] ? (100 * v) / atr[i] : null));
  const dx = pdi.map((p, i) => (p != null && mdi[i] != null && p + mdi[i] !== 0 ? (100 * Math.abs(p - mdi[i])) / (p + mdi[i]) : null));
  const adx = rma(dx.map(v => (v == null ? 0 : v)), period);
  const first = dx.findIndex(v => v != null);
  for (let i = 0; i < Math.min(first + period, n); i++) if (adx[i] != null) adx[i] = null;
  return { adx, pdi, mdi };
}

// ---- Ichimoku (9,26,52) ----
export function ichimokuSeries(candles, tenkan = 9, kijun = 26, senkou = 52) {
  const n = candles.length;
  const donch = (p) => {
    const out = new Array(n).fill(null);
    for (let i = p - 1; i < n; i++) {
      let hh = -Infinity, ll = Infinity;
      for (let j = i - p + 1; j <= i; j++) { hh = Math.max(hh, candles[j].h); ll = Math.min(ll, candles[j].l); }
      out[i] = (hh + ll) / 2;
    }
    return out;
  };
  const t = donch(tenkan), k = donch(kijun), s = donch(senkou);
  const spanA = t.map((v, i) => (v != null && k[i] != null ? (v + k[i]) / 2 : null));
  const spanB = s;
  return { tenkan: t, kijun: k, spanA, spanB };
}

// ---- OBV ----
export function obvSeries(candles) {
  const out = new Array(candles.length).fill(0);
  let acc = 0;
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].c > candles[i - 1].c) acc += candles[i].v;
    else if (candles[i].c < candles[i - 1].c) acc -= candles[i].v;
    out[i] = acc;
  }
  return out;
}

// ---- VWAP (sesi = sejak awal data yang dimuat) ----
export function vwapSeries(candles) {
  let pv = 0, vol = 0;
  return candles.map(c => {
    const typical = (c.h + c.l + c.c) / 3;
    pv += typical * c.v;
    vol += c.v;
    return vol ? pv / vol : c.c;
  });
}

// ---- Williams %R (14) ----
export function williamsR(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  for (let i = period - 1; i < candles.length; i++) {
    let hh = -Infinity, ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) { hh = Math.max(hh, candles[j].h); ll = Math.min(ll, candles[j].l); }
    out[i] = hh === ll ? -50 : ((hh - candles[i].c) / (hh - ll)) * -100;
  }
  return out;
}

// ---- CCI (20) ----
export function cciSeries(candles, period = 20) {
  const tp = candles.map(c => (c.h + c.l + c.c) / 3);
  const ma = sma(tp, period);
  const out = new Array(candles.length).fill(null);
  for (let i = period - 1; i < candles.length; i++) {
    let md = 0;
    for (let j = i - period + 1; j <= i; j++) md += Math.abs(tp[j] - ma[i]);
    md /= period;
    out[i] = md === 0 ? 0 : (tp[i] - ma[i]) / (0.015 * md);
  }
  return out;
}

// ---- MFI (14) ----
export function mfiSeries(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  for (let i = period; i < candles.length; i++) {
    let pos = 0, neg = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const tp = (candles[j].h + candles[j].l + candles[j].c) / 3;
      const ptp = (candles[j - 1].h + candles[j - 1].l + candles[j - 1].c) / 3;
      const flow = tp * candles[j].v;
      if (tp > ptp) pos += flow; else if (tp < ptp) neg += flow;
    }
    out[i] = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
  }
  return out;
}

// ---- Donchian (20) ----
export function donchianSeries(candles, period = 20) {
  const n = candles.length;
  const upper = new Array(n).fill(null), lower = new Array(n).fill(null), mid = new Array(n).fill(null);
  for (let i = period - 1; i < n; i++) {
    let hh = -Infinity, ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) { hh = Math.max(hh, candles[j].h); ll = Math.min(ll, candles[j].l); }
    upper[i] = hh; lower[i] = ll; mid[i] = (hh + ll) / 2;
  }
  return { upper, lower, mid };
}

// ---- Keltner (20, 2xATR10) ----
export function keltnerSeries(candles, period = 20, mult = 2) {
  const closes = candles.map(c => c.c);
  const mid = ema(closes, period);
  const atr = atrSeries(candles, 10);
  return {
    mid,
    upper: mid.map((m, i) => (m != null && atr[i] != null ? m + mult * atr[i] : null)),
    lower: mid.map((m, i) => (m != null && atr[i] != null ? m - mult * atr[i] : null)),
  };
}

// ---- Parabolic SAR (0.02, 0.2) ----
export function psarSeries(candles, step = 0.02, max = 0.2) {
  const n = candles.length;
  const out = new Array(n).fill(null);
  if (n < 3) return out;
  let up = candles[1].c >= candles[0].c;
  let sar = up ? candles[0].l : candles[0].h;
  let ep = up ? candles[1].h : candles[1].l;
  let af = step;
  out[1] = sar;
  for (let i = 2; i < n; i++) {
    sar = sar + af * (ep - sar);
    if (up) {
      sar = Math.min(sar, candles[i - 1].l, candles[i - 2].l);
      if (candles[i].l < sar) { up = false; sar = ep; ep = candles[i].l; af = step; }
      else if (candles[i].h > ep) { ep = candles[i].h; af = Math.min(max, af + step); }
    } else {
      sar = Math.max(sar, candles[i - 1].h, candles[i - 2].h);
      if (candles[i].h > sar) { up = true; sar = ep; ep = candles[i].h; af = step; }
      else if (candles[i].l < ep) { ep = candles[i].l; af = Math.min(af + step, max); }
    }
    out[i] = sar;
  }
  return out;
}

// ---- Pivot Points klasik (dari periode sebelumnya) ----
export function pivotLevels(candles) {
  if (candles.length < 2) return null;
  const prev = candles[candles.length - 2];
  const p = (prev.h + prev.l + prev.c) / 3;
  const r1 = 2 * p - prev.l, s1 = 2 * p - prev.h;
  const r2 = p + (prev.h - prev.l), s2 = p - (prev.h - prev.l);
  const r3 = prev.h + 2 * (p - prev.l), s3 = prev.l - 2 * (prev.h - p);
  return { p, r1, r2, r3, s1, s2, s3 };
}

// ---- Swing high/low + level S/R ----
export function swingLevels(candles, lookback = 120, strength = 2) {
  const n = candles.length;
  const start = Math.max(strength, n - lookback);
  const highs = [], lows = [];
  for (let i = start; i < n - strength; i++) {
    let isHigh = true, isLow = true;
    for (let j = 1; j <= strength; j++) {
      if (candles[i].h <= candles[i - j].h || candles[i].h <= candles[i + j].h) isHigh = false;
      if (candles[i].l >= candles[i - j].l || candles[i].l >= candles[i + j].l) isLow = false;
    }
    if (isHigh) highs.push(candles[i].h);
    if (isLow) lows.push(candles[i].l);
  }
  return { highs, lows };
}

// Klaster level menjadi zona (toleransi %)
export function clusterLevels(values, tolPct = 0.35) {
  if (!values.length) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const clusters = [];
  let cur = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const ref = cur[cur.length - 1];
    if (Math.abs(sorted[i] - ref) / ref * 100 <= tolPct) cur.push(sorted[i]);
    else { clusters.push(cur); cur = [sorted[i]]; }
  }
  clusters.push(cur);
  return clusters.map(c => ({ level: c.reduce((a, b) => a + b, 0) / c.length, touches: c.length }))
    .sort((a, b) => b.touches - a.touches);
}

// ---- Fibonacci retracement dari swing terakhir ----
export function fibonacciLevels(candles, lookback = 100) {
  const slice = candles.slice(-lookback);
  if (slice.length < 10) return null;
  let hi = -Infinity, lo = Infinity;
  for (const c of slice) { hi = Math.max(hi, c.h); lo = Math.min(lo, c.l); }
  const diff = hi - lo;
  return {
    hi, lo, diff,
    f0: hi, f236: hi - 0.236 * diff, f382: hi - 0.382 * diff, f50: hi - 0.5 * diff,
    f618: hi - 0.618 * diff, f786: hi - 0.786 * diff, f100: lo,
  };
}

// ---- Divergensi RSI (puncak/lembah harga vs RSI) ----
export function rsiDivergence(candles, rsiArr, lookback = 60) {
  const n = candles.length;
  const start = Math.max(3, n - lookback);
  const pricePivots = [], rsiPivots = [];
  for (let i = start; i < n - 2; i++) {
    if (candles[i].h > candles[i - 1].h && candles[i].h > candles[i - 2].h && candles[i].h > candles[i + 1].h && candles[i].h > candles[i + 2].h) {
      pricePivots.push({ i, v: candles[i].h });
    }
    if (candles[i].l < candles[i - 1].l && candles[i].l < candles[i - 2].l && candles[i].l < candles[i + 1].l && candles[i].l < candles[i + 2].l) {
      pricePivots.push({ i, v: candles[i].l, low: true });
    }
  }
  for (const p of pricePivots) rsiPivots.push({ ...p, r: rsiArr[p.i] });
  const highs = rsiPivots.filter(p => !p.low && p.r != null).slice(-3);
  const lows = rsiPivots.filter(p => p.low && p.r != null).slice(-3);
  let bearish = false, bullish = false, note = null;
  if (highs.length >= 2) {
    const [a, b] = highs.slice(-2);
    if (b.v > a.v && b.r < a.r - 0.5) { bearish = true; note = `Harga puncak naik, RSI turun (${a.r.toFixed(1)}→${b.r.toFixed(1)})`; }
  }
  if (lows.length >= 2) {
    const [a, b] = lows.slice(-2);
    if (b.v < a.v && b.r > a.r + 0.5) { bullish = true; note = `Harga lembah turun, RSI naik (${a.r.toFixed(1)}→${b.r.toFixed(1)})`; }
  }
  return { bearish, bullish, note };
}

// ---- Pola candlestick (multi-candle, untuk bobot 10% bersyarat) ----
export function candlePattern(candles) {
  const n = candles.length;
  if (n < 4) return { name: null, dir: 0 };
  const c1 = candles[n - 2], c0 = candles[n - 1];
  const body = Math.abs(c0.c - c0.o);
  const range = Math.max(1e-12, c0.h - c0.l);
  const lowerWick = Math.min(c0.o, c0.c) - c0.l;
  const upperWick = c0.h - Math.max(c0.o, c0.c);

  // Engulfing (2 candle)
  const bullEngulf = c0.c > c0.o && c1.c < c1.o && c0.c >= c1.o && c0.o <= c1.c && body > Math.abs(c1.c - c1.o) * 0.9;
  const bearEngulf = c0.c < c0.o && c1.c > c1.o && c0.c <= c1.o && c0.o >= c1.c && body > Math.abs(c1.c - c1.o) * 0.9;
  if (bullEngulf) return { name: 'Bullish Engulfing', dir: 1 };
  if (bearEngulf) return { name: 'Bearish Engulfing', dir: -1 };

  // Tiga prajurit / tiga gagak (3 candle)
  const c2 = candles[n - 3];
  const threeUp = c2.c > c2.o && c1.c > c1.o && c0.c > c0.o && c1.c > c2.c && c0.c > c1.c;
  const threeDown = c2.c < c2.o && c1.c < c1.o && c0.c < c0.o && c1.c < c2.c && c0.c < c1.c;
  if (threeUp) return { name: 'Three White Soldiers', dir: 1 };
  if (threeDown) return { name: 'Three Black Crows', dir: -1 };

  // Morning / Evening star (3 candle)
  const smallMid = Math.abs(c1.c - c1.o) < Math.abs(c2.c - c2.o) * 0.5;
  if (smallMid && c2.c < c2.o && c0.c > c0.o && c0.c > (c2.o + c2.c) / 2) return { name: 'Morning Star', dir: 1 };
  if (smallMid && c2.c > c2.o && c0.c < c0.o && c0.c < (c2.o + c2.c) / 2) return { name: 'Evening Star', dir: -1 };

  // Pin bar / hammer
  if (lowerWick > body * 2 && upperWick < body) return { name: 'Hammer', dir: 1 };
  if (upperWick > body * 2 && lowerWick < body) return { name: 'Shooting Star', dir: -1 };

  // Doji
  if (body / range < 0.1) return { name: 'Doji', dir: 0 };
  return { name: null, dir: 0 };
}

// Persentil dari sebuah seri (0..100)
export function percentileRank(arr, value) {
  const vals = arr.filter(v => v != null && Number.isFinite(v));
  if (!vals.length) return 50;
  const below = vals.filter(v => v <= value).length;
  return (below / vals.length) * 100;
}

export function slope(arr, lookback = 10) {
  const vals = arr.slice(-lookback).filter(v => v != null);
  if (vals.length < 2) return 0;
  return (vals[vals.length - 1] - vals[0]) / Math.abs(vals[0] || 1);
}

// Hitung seluruh konteks indikator sekali jalan
export function computeIndicators(candles) {
  const closes = candles.map(c => c.c);
  const ema20 = ema(closes, 20), ema50 = ema(closes, 50), ema200 = ema(closes, 200);
  const rsi = rsiSeries(candles, 14);
  const macd = macdSeries(candles);
  const stoch = stochasticSeries(candles);
  const bb = bollingerSeries(candles);
  const atr = atrSeries(candles, 14);
  const adx = adxSeries(candles, 14);
  const ichi = ichimokuSeries(candles);
  const obv = obvSeries(candles);
  const vwap = vwapSeries(candles);
  const willr = williamsR(candles);
  const cci = cciSeries(candles);
  const mfi = mfiSeries(candles);
  const donch = donchianSeries(candles);
  const kelt = keltnerSeries(candles);
  const psar = psarSeries(candles);
  const pivot = pivotLevels(candles);
  const swing = swingLevels(candles);
  const fib = fibonacciLevels(candles);
  const div = rsiDivergence(candles, rsi);
  const pattern = candlePattern(candles);
  const i = candles.length - 1;
  return {
    candles, closes, i,
    ema20, ema50, ema200, rsi, macd, stoch, bb, atr, adx, ichi, obv, vwap,
    willr, cci, mfi, donch, kelt, psar, pivot, swing, fib, div, pattern,
    price: candles[i].c,
    atrNow: atr[i],
    atrSeries: atr,
    rsiNow: rsi[i],
    adxNow: adx.adx[i],
    pdiNow: adx.pdi[i],
    mdiNow: adx.mdi[i],
    bbWidth: bb.width[i],
    pctB: bb.pctB[i],
    ema20Now: ema20[i], ema50Now: ema50[i], ema200Now: ema200[i],
    obvNow: obv[i], vwapNow: vwap[i],
    kNow: stoch.k[i], dNow: stoch.d[i],
    macdNow: macd.macd[i], signalNow: macd.signal[i], histNow: macd.hist[i],
    histPrev: macd.hist[i - 1],
    willrNow: willr[i], cciNow: cci[i], mfiNow: mfi[i],
    psarNow: psar[i],
    atrPctile: percentileRank(atr, atr[i]),
    bbWidthPctile: percentileRank(bb.width, bb.width[i]),
  };
}
