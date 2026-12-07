// ownsim.js — Own Simulation: simulasi manual modal sendiri (Bab 11)
// Geometri: SL 1,5×ATR; TP1 1,5×ATR; TP2 2,5×ATR; TP3 4×ATR. PnL gaya spot 1×.

import { GEOMETRY } from './analysis.js';

export const OWNSIM_DEFAULT = {
  capital: 100,
  mode: 'risk',      // 'risk' | 'alloc'
  pctRisk: 1,
  pctAlloc: 10,
  sims: [],
  history: [],
  createdAt: Date.now(),
};

let seq = 0;
const uid = () => `o-${Date.now().toString(36)}-${(++seq).toString(36)}`;

export function ensureOwnState(s) {
  if (!s || typeof s !== 'object') return { ...OWNSIM_DEFAULT, sims: [], history: [] };
  return {
    ...OWNSIM_DEFAULT, ...s,
    sims: Array.isArray(s.sims) ? s.sims : [],
    history: Array.isArray(s.history) ? s.history : [],
  };
}

// Hitungan penuh kedua mode (Lampiran B)
export function ownPreview({ capital, mode, pct, price, atr, dir, dec = 4 }) {
  const g = GEOMETRY.own;
  const s = dir >= 0 ? 1 : -1;
  const sl = price - s * g.sl * atr;
  const tp = g.tp.map(m => price + s * m * atr);
  const slDistPct = (Math.abs(price - sl) / price) * 100;
  const slDistAbs = Math.abs(price - sl);
  let riskAmount, alloc;
  if (mode === 'risk') {
    riskAmount = (capital * pct) / 100;
    alloc = slDistPct > 0 ? riskAmount / (slDistPct / 100) : 0;
  } else {
    alloc = (capital * pct) / 100;
    riskAmount = (alloc * slDistPct) / 100;
  }
  const qty = price ? alloc / price : 0;
  return {
    dir, side: dir >= 0 ? 'LONG' : 'SHORT', entry: price, sl, tp1: tp[0], tp2: tp[1], tp3: tp[2],
    atr, slDistAbs, slDistPct, riskAmount, alloc, allocPct: capital ? (alloc / capital) * 100 : 0,
    qty, notional: alloc,
    rr: { tp1: g.tp[0] / g.sl, tp2: g.tp[1] / g.sl, tp3: g.tp[2] / g.sl },
    warnOverCapital: alloc > capital * 1.0001,
    warnRatio: capital ? alloc / capital : 0,
    dec,
    mode,
  };
}

export function startSim(state, o) {
  const p = ownPreview({
    capital: state.capital, mode: state.mode, pct: state.mode === 'risk' ? state.pctRisk : state.pctAlloc,
    price: o.entry, atr: o.atr, dir: o.dir, dec: o.dec ?? 4,
  });
  const sim = {
    id: uid(), pair: o.pair, dir: o.dir, entry: p.entry, sl: p.sl, tp1: p.tp1, tp2: p.tp2, tp3: p.tp3,
    atr: p.atr, qty: p.qty, notional: p.notional, riskAmount: p.riskAmount, allocPct: p.allocPct,
    mode: state.mode, pct: state.mode === 'risk' ? state.pctRisk : state.pctAlloc,
    capitalAtStart: state.capital,
    openedAt: Date.now(), status: 'open', dec: o.dec ?? 4, note: o.note || '',
    verdictAtStart: o.verdict || null, score: o.score ?? null,
  };
  state.sims.unshift(sim);
  return sim;
}

export function tickSims(state, prices, candlesByPair = {}) {
  const closed = [];
  for (const sim of [...state.sims]) {
    const px = prices[sim.pair];
    if (px == null) continue;
    sim.price = px;
    sim.floating = (px - sim.entry) * sim.dir * sim.qty;
    // cek sentuhan SL/TP dari candle sejak terakhir
    const candles = (candlesByPair[sim.pair] || []).filter(c => c.t > (sim.lastChecked || sim.openedAt));
    const list = candles.length ? candles : (candlesByPair[sim.pair] || []).slice(-1);
    for (const c of list) {
      const hitSL = sim.dir > 0 ? c.l <= sim.sl : c.h >= sim.sl;
      const hitTp = [
        sim.dir > 0 ? c.h >= sim.tp1 : c.l <= sim.tp1,
        sim.dir > 0 ? c.h >= sim.tp2 : c.l <= sim.tp2,
        sim.dir > 0 ? c.h >= sim.tp3 : c.l <= sim.tp3,
      ];
      if (hitTp[2]) { closeSim(state, sim, sim.tp3, 'TP3'); closed.push(sim); break; }
      if (hitSL) { closeSim(state, sim, sim.sl, 'SL'); closed.push(sim); break; }
      if (hitTp[1]) { closeSim(state, sim, sim.tp2, 'TP2'); closed.push(sim); break; }
      if (hitTp[0]) { closeSim(state, sim, sim.tp1, 'TP1'); closed.push(sim); break; }
    }
    sim.lastChecked = Date.now();
  }
  return closed;
}

export function closeSim(state, sim, price, result) {
  const pnl = (price - sim.entry) * sim.dir * sim.qty;
  sim.status = 'closed';
  sim.exit = price;
  sim.closedAt = Date.now();
  sim.result = result;
  sim.pnl = pnl;
  sim.floating = 0;
  const i = state.sims.indexOf(sim);
  if (i >= 0) state.sims.splice(i, 1);
  state.history.unshift({ ...sim });
  state.history = state.history.slice(0, 300);
  return pnl;
}

export function ownStats(state) {
  const h = state.history;
  const wins = h.filter(x => (x.pnl || 0) > 0).length;
  return {
    closed: h.length, wins, losses: h.length - wins,
    winRate: h.length ? (wins / h.length) * 100 : 0,
    pnl: h.reduce((a, b) => a + (b.pnl || 0), 0),
    open: state.sims.length,
    float: state.sims.reduce((a, b) => a + (b.floating || 0), 0),
  };
}
