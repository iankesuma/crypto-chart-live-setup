// chart.js — chart candle canvas + overlay indikator + tangga setup
// Tanpa library. Mendukung crosshair saat disentuh.

const COL = {
  up: '#16c784', down: '#ea3943',
  grid: '#151b26', axis: '#5d6877', text: '#8b97a8',
  ema20: '#f0b90b', ema50: '#3b82f6', ema200: '#a855f7',
  vwap: '#22d3ee', bb: '#64748b', sr: '#94a3b8',
  entry: '#f0b90b', tp: '#16c784', sl: '#ea3943',
};

function fitCanvas(canvas, height) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const w = canvas.parentElement.clientWidth || canvas.clientWidth || 320;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.height = height + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, height);
  return { ctx, w, h: height };
}

function fmtPrice(v, dec) {
  if (v == null || !Number.isFinite(v)) return '—';
  const d = Math.abs(v) >= 1000 && dec > 2 ? 2 : dec;
  return v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function drawChart(canvas, opts) {
  const {
    candles, ind, count = 90, dec = 2, overlays = {}, setup = null,
    height = 250, label = '',
  } = opts;
  if (!candles || !candles.length) return;
  const { ctx, w, h } = fitCanvas(canvas, height);
  let padR = 56;
  const padL = 2, padT = 8, padB = 18;
  const volH = 28;
  const chartH = h - padT - padB - volH - 6;
  const view = candles.slice(-count);
  const n = view.length;

  const hlRange = [];
  view.forEach(c => { hlRange.push(c.h, c.l); });
  const overlaySeries = [
    overlays.ema20 ? ind?.ema20 : null, overlays.ema50 ? ind?.ema50 : null, overlays.ema200 ? ind?.ema200 : null,
    overlays.vwap ? ind?.vwap : null, overlays.bb ? ind?.bb?.upper : null, overlays.bb ? ind?.bb?.lower : null,
  ].filter(Boolean);
  for (const s of overlaySeries) {
    const slice = s.slice(-count);
    slice.forEach(v => { if (v != null && Number.isFinite(v)) hlRange.push(v); });
  }
  if (setup) {
    hlRange.push(setup.entry, setup.sl, setup.tp1, setup.tp2, setup.tp3);
  }
  let min = Math.min(...hlRange), max = Math.max(...hlRange);
  const pad = (max - min) * 0.08 || max * 0.01;
  min -= pad; max += pad;

  // lebar area label harga = lebar teks terpanjang (supaya 59.821,25 tidak terpotong)
  ctx.font = '10px ui-monospace, monospace';
  let lw = 0;
  for (let k = 0; k <= 5; k++) lw = Math.max(lw, ctx.measureText(fmtPrice(min + ((max - min) * k) / 5, dec)).width);
  padR = Math.max(44, Math.min(86, Math.ceil(lw) + 16));

  const plotW = w - padL - padR;
  const cw = plotW / n;
  const y = (p) => padT + chartH - ((p - min) / (max - min)) * chartH;
  const x = (i) => padL + i * cw + cw / 2;

  // grid + label harga
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'left';
  const steps = 5;
  for (let i = 0; i <= steps; i++) {
    const p = min + ((max - min) * i) / steps;
    const yy = y(p);
    ctx.strokeStyle = COL.grid;
    ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR + 4, yy); ctx.stroke();
    ctx.fillStyle = COL.axis;
    ctx.fillText(fmtPrice(p, dec), w - padR + 6, yy + 3);
  }

  // Fibonacci / pivot / S-R level
  const hline = (price, color, text, dash = [3, 3]) => {
    if (!Number.isFinite(price)) return;
    ctx.save();
    ctx.setLineDash(dash);
    ctx.strokeStyle = color; ctx.globalAlpha = .55;
    ctx.beginPath(); ctx.moveTo(padL, y(price)); ctx.lineTo(w - padR, y(price)); ctx.stroke();
    ctx.restore();
    if (text) {
      ctx.fillStyle = color; ctx.globalAlpha = .9;
      ctx.font = '9.5px ui-monospace, monospace';
      ctx.fillText(text, padL + 2, y(price) - 2);
      ctx.globalAlpha = 1;
    }
  };
  if (overlays.pivot && ind?.pivot) {
    const p = ind.pivot;
    hline(p.p, '#94a3b8', 'P');
    hline(p.r1, '#ea3943', 'R1'); hline(p.r2, '#ea3943', 'R2');
    hline(p.s1, '#16c784', 'S1'); hline(p.s2, '#16c784', 'S2');
  }
  if (overlays.fib && ind?.fib) {
    const f = ind.fib;
    [[f.f236, '0.236'], [f.f382, '0.382'], [f.f50, '0.5'], [f.f618, '0.618'], [f.f786, '0.786']].forEach(([p, t]) => hline(p, '#64748b', t, [1, 4]));
  }
  if (overlays.sr && ind?.swing) {
    const highs = [...new Set(ind.swing.highs.map(v => +v.toFixed(dec)))].slice(-3);
    const lows = [...new Set(ind.swing.lows.map(v => +v.toFixed(dec)))].slice(-3);
    highs.forEach(p => hline(p, 'rgba(234,57,67,.6)', '', [2, 6]));
    lows.forEach(p => hline(p, 'rgba(22,199,132,.6)', '', [2, 6]));
  }

  // Ichimoku cloud (opsional)
  if (overlays.ichimoku && ind?.ichi) {
    const sa = ind.ichi.spanA.slice(-count), sb = ind.ichi.spanB.slice(-count);
    ctx.globalAlpha = .12;
    for (let i = 0; i < n; i++) {
      if (sa[i] == null || sb[i] == null) continue;
      ctx.fillStyle = sa[i] >= sb[i] ? '#16c784' : '#ea3943';
      const yy1 = y(Math.max(sa[i], sb[i])), yy2 = y(Math.min(sa[i], sb[i]));
      ctx.fillRect(x(i) - cw / 2, yy1, cw, Math.max(1, yy2 - yy1));
    }
    ctx.globalAlpha = 1;
  }

  // Bollinger bands fill
  if (overlays.bb && ind?.bb) {
    const up = ind.bb.upper.slice(-count), lo = ind.bb.lower.slice(-count);
    ctx.globalAlpha = .07; ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < n; i++) { if (up[i] == null) continue; if (!started) { ctx.moveTo(x(i), y(up[i])); started = true; } else ctx.lineTo(x(i), y(up[i])); }
    for (let i = n - 1; i >= 0; i--) { if (lo[i] == null) continue; ctx.lineTo(x(i), y(lo[i])); }
    ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
  }

  // candle
  const bodyW = Math.max(1, cw * 0.62);
  for (let i = 0; i < n; i++) {
    const c = view[i];
    const up = c.c >= c.o;
    ctx.strokeStyle = up ? COL.up : COL.down;
    ctx.fillStyle = up ? COL.up : COL.down;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x(i), y(c.h)); ctx.lineTo(x(i), y(c.l)); ctx.stroke();
    const top = y(Math.max(c.o, c.c)), bot = y(Math.min(c.o, c.c));
    ctx.fillRect(x(i) - bodyW / 2, top, bodyW, Math.max(1, bot - top));
  }

  // garis overlay
  const line = (s, color, width = 1.2, dash = null) => {
    if (!s) return;
    const slice = s.slice(-count);
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < n; i++) {
      const v = slice[i];
      if (v == null || !Number.isFinite(v)) continue;
      if (!started) { ctx.moveTo(x(i), y(v)); started = true; } else ctx.lineTo(x(i), y(v));
    }
    ctx.stroke(); ctx.restore();
  };
  if (overlays.ema20) line(ind?.ema20, COL.ema20, 1.3);
  if (overlays.ema50) line(ind?.ema50, COL.ema50, 1.3);
  if (overlays.ema200) line(ind?.ema200, COL.ema200, 1.5);
  if (overlays.vwap) line(ind?.vwap, COL.vwap, 1, [4, 3]);
  if (overlays.bb) { line(ind?.bb?.upper, COL.bb, 1, [2, 3]); line(ind?.bb?.lower, COL.bb, 1, [2, 3]); }
  if (overlays.keltner) { line(ind?.kelt?.upper, '#8b5cf6', 1, [2, 4]); line(ind?.kelt?.lower, '#8b5cf6', 1, [2, 4]); }
  if (overlays.donchian) { line(ind?.donch?.upper, '#f97316', 1, [5, 3]); line(ind?.donch?.lower, '#f97316', 1, [5, 3]); }

  // PSAR titik
  if (overlays.psar && ind?.psar) {
    const slice = ind.psar.slice(-count);
    for (let i = 0; i < n; i++) {
      if (slice[i] == null) continue;
      ctx.fillStyle = slice[i] > view[i].c ? COL.down : COL.up;
      ctx.beginPath(); ctx.arc(x(i), y(slice[i]), 1.6, 0, Math.PI * 2); ctx.fill();
    }
  }

  // volume
  const maxV = Math.max(...view.map(c => c.v), 1);
  const volTop = h - padB - volH;
  for (let i = 0; i < n; i++) {
    const c = view[i];
    const bh = (c.v / maxV) * (volH - 4);
    ctx.fillStyle = (c.c >= c.o ? 'rgba(22,199,132,.35)' : 'rgba(234,57,67,.35)');
    ctx.fillRect(x(i) - bodyW / 2, volTop + (volH - 4) - bh, bodyW, bh);
  }

  // tangga setup (panel The Setup) — label dijaga tidak saling menimpa
  if (setup) {
    const zy1 = y(setup.zone.high), zy2 = y(setup.zone.low);
    ctx.fillStyle = 'rgba(240,185,11,.09)';
    ctx.fillRect(padL, zy1, plotW, Math.max(2, zy2 - zy1));

    const lv = [
      { p: setup.tp3, c: COL.tp, t: 'TP3', w: 1 },
      { p: setup.tp2, c: COL.tp, t: 'TP2', w: 1 },
      { p: setup.tp1, c: COL.tp, t: 'TP1', w: 1 },
      { p: setup.entry, c: COL.entry, t: 'ENTRY', w: 2 },
      { p: setup.sl, c: COL.sl, t: 'SL', w: 1.2 },
    ].map(o => ({ ...o, y0: y(o.p), ly: y(o.p) }));

    for (const o of lv) {
      ctx.save();
      ctx.strokeStyle = o.c; ctx.lineWidth = o.w; ctx.globalAlpha = o.t === 'ENTRY' ? 1 : .8;
      ctx.beginPath(); ctx.moveTo(padL, o.y0); ctx.lineTo(w - padR, o.y0); ctx.stroke();
      ctx.restore();
    }

    const gap = 14.5;
    const sorted = [...lv].sort((a, b) => a.ly - b.ly);
    for (let k = 1; k < sorted.length; k++) {
      if (sorted[k].ly - sorted[k - 1].ly < gap) sorted[k].ly = sorted[k - 1].ly + gap;
    }
    const bottomLimit = padT + chartH;
    const spill = sorted[sorted.length - 1].ly - bottomLimit;
    if (spill > 0) for (const o of sorted) o.ly -= spill;

    ctx.font = 'bold 9.5px ui-monospace, monospace';
    for (const o of lv) {
      const txt = `${o.t} ${fmtPrice(o.p, dec)}`;
      const tw = ctx.measureText(txt).width + 8;
      const x0 = w - padR - tw + 2;
      if (Math.abs(o.ly - o.y0) > 0.5) {
        ctx.save();
        ctx.strokeStyle = o.c; ctx.globalAlpha = .55; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(w - padR, o.y0); ctx.lineTo(w - padR + 4, o.y0); ctx.lineTo(w - padR + 4, o.ly); ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = .96;
      ctx.fillStyle = o.c;
      ctx.fillRect(x0, o.ly - 9, tw, 15);
      ctx.fillStyle = '#0b0e13';
      ctx.fillText(txt, x0 + 4, o.ly + 2);
      ctx.globalAlpha = 1;
    }
  }

  // crosshair
  if (canvas._cross != null && canvas._cross >= 0 && canvas._cross < n) {
    const i = Math.round(canvas._cross);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(x(i), padT); ctx.lineTo(x(i), h - padB); ctx.stroke();
    ctx.restore();
    const c = view[i];
    const txt = `${fmtPrice(c.c, dec)}  O ${fmtPrice(c.o, dec)} H ${fmtPrice(c.h, dec)} L ${fmtPrice(c.l, dec)}`;
    ctx.font = '10px ui-monospace, monospace';
    const tw = ctx.measureText(txt).width + 10;
    ctx.fillStyle = 'rgba(20,26,36,.95)';
    ctx.fillRect(padL, padT, tw, 14);
    ctx.fillStyle = '#e8ecf3';
    ctx.fillText(txt, padL + 5, padT + 10);
  }

  // label pair
  if (label) {
    ctx.fillStyle = 'rgba(139,151,168,.75)';
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.fillText(label, padL + 3, padT + (canvas._cross != null ? 26 : 10));
  }

  canvas._view = view;
  canvas._geom = { padL, padT, plotW, cw, n };
  return { min, max };
}

// Mini panel RSI 40 candle
export function drawRsiMini(canvas, rsiArr, height = 56) {
  const { ctx, w, h } = fitCanvas(canvas, height);
  const vals = rsiArr.slice(-40);
  const n = vals.length;
  if (!n) return;
  const pad = 3;
  const y = (v) => pad + (h - pad * 2) * (1 - v / 100);
  // zona 30-70
  ctx.fillStyle = 'rgba(240,185,11,.05)';
  ctx.fillRect(0, y(70), w, y(30) - y(70));
  [30, 70].forEach(lv => {
    ctx.strokeStyle = 'rgba(139,151,168,.35)'; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(0, y(lv)); ctx.lineTo(w, y(lv)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#5d6877'; ctx.font = '9.5px ui-monospace, monospace'; ctx.fillText(String(lv), 1, y(lv) - 2);
  });
  const bw = w / n;
  for (let i = 0; i < n; i++) {
    const v = vals[i];
    if (v == null) continue;
    ctx.fillStyle = v >= 70 ? '#ea3943' : v <= 30 ? '#16c784' : 'rgba(240,185,11,.75)';
    const top = y(Math.max(v, 50)), bot = y(Math.min(v, 50));
    ctx.fillRect(i * bw + bw * 0.2, top, bw * 0.6, Math.max(1, bot - top));
  }
  ctx.strokeStyle = 'rgba(232,236,243,.55)'; ctx.lineWidth = 1;
  ctx.beginPath();
  let started = false;
  vals.forEach((v, i) => {
    if (v == null) return;
    const px = i * bw + bw / 2;
    if (!started) { ctx.moveTo(px, y(v)); started = true; } else ctx.lineTo(px, y(v));
  });
  ctx.stroke();
}

// sparkline generik
export function drawSpark(canvas, values, height = 34, color = '#f0b90b') {
  const { ctx, w, h } = fitCanvas(canvas, height);
  const vals = values.filter(v => v != null).slice(-60);
  if (vals.length < 2) return;
  const min = Math.min(...vals), max = Math.max(...vals);
  const rng = max - min || 1;
  ctx.strokeStyle = color; ctx.lineWidth = 1.4;
  ctx.beginPath();
  vals.forEach((v, i) => {
    const px = (i / (vals.length - 1)) * (w - 2) + 1;
    const py = h - 3 - ((v - min) / rng) * (h - 6);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke();
}
