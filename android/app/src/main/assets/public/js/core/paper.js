// paper.js — mesin Paper Trading otomatis (Bab 8–10)
// Aturan v1 / v2 / v3. v3 default: BE setelah TP1, COUNTER tutup penuh di TP1,
// rem konsentrasi >70% → risiko 0,5%, recovery split 55/45.

import { GEOMETRY, THRESHOLD } from './analysis.js';

export const PAPER = {
  startBalance: 1000,
  riskPct: 0.01,
  brakeRiskPct: 0.005,
  runMs: 5 * 60e3,
  maxMainPerPair: 1,
  counterSplit: 0.55,
  verdictSplit: 0.45,
  cooldownAfterSL: 30 * 60e3,     // 30 menit (6 run)
  cooldownAfter2SL: 2 * 3600e3,   // 2 jam
  blacklistMs: 12 * 3600e3,       // daftar bergulir 12 jam
  blacklistLossStreak: 3,
  brakeThreshold: 0.70,
};

let seq = 0;
const uid = (p) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

export function newPaperState(ruleVersion = 'v3') {
  return {
    ruleVersion,
    startBalance: PAPER.startBalance,
    balance: PAPER.startBalance,
    equity: PAPER.startBalance,
    positions: [],
    history: [],
    runs: [],
    notifications: [],
    pairMeta: {},
    lastRun: 0,
    createdAt: Date.now(),
    sampleStart: Date.now(),
  };
}

export function ensurePaperState(state, ruleVersion = 'v3') {
  if (!state || typeof state !== 'object') return newPaperState(ruleVersion);
  const base = newPaperState(ruleVersion);
  const merged = { ...base, ...state };
  merged.positions = Array.isArray(merged.positions) ? merged.positions : [];
  merged.history = Array.isArray(merged.history) ? merged.history : [];
  merged.runs = Array.isArray(merged.runs) ? merged.runs : [];
  merged.notifications = Array.isArray(merged.notifications) ? merged.notifications : [];
  merged.pairMeta = merged.pairMeta || {};
  return merged;
}

function meta(state, pair) {
  if (!state.pairMeta[pair]) {
    state.pairMeta[pair] = { consecSL: 0, cooldownUntil: 0, blacklistUntil: 0, results: [], lastVerdict: null, lastScore: null, lastRunAt: 0 };
  }
  return state.pairMeta[pair];
}

export function floatingPnl(state, priceByPair) {
  return state.positions.reduce((acc, p) => {
    const px = priceByPair[p.pair];
    if (px == null) return acc;
    return acc + (px - p.entry) * p.dir * p.qty;
  }, 0);
}

export function equityOf(state, priceByPair) {
  return state.balance + floatingPnl(state, priceByPair);
}

// ---------------------------------------------------------------------------
// Buka posisi (sizing: kuantitas = risiko $ ÷ jarak entry–SL)
// ---------------------------------------------------------------------------
export function openPosition(state, o) {
  const g = GEOMETRY[o.ruleVersion] || GEOMETRY.v3;
  const dir = o.dir >= 0 ? 1 : -1;
  const price = o.price;
  const atr = o.atr;
  const entry = price;
  const sl = entry - dir * g.sl * atr;
  const tps = g.tp.map(m => entry + dir * m * atr);
  const perUnit = Math.abs(entry - sl);
  if (!(perUnit > 0)) return null;
  const riskAmount = o.riskAmount;
  const qty = riskAmount / perUnit;
  const notional = qty * entry;

  const pos = {
    id: uid('p'),
    pair: o.pair,
    dir,
    kind: o.kind || 'main',
    entry, sl, tp1: tps[0], tp2: tps[1], tp3: tps[2],
    atr, qty, qtyOpen: qty, riskAmount, notional,
    openedAt: o.now ?? Date.now(),
    lastChecked: o.now ?? Date.now(),
    ruleVersion: o.ruleVersion || 'v3',
    beMoved: false,
    tp1Hit: false, tp2Hit: false,
    secured: 0,
    realized: 0,
    score: o.score ?? null,
    verdictAtOpen: o.verdict ?? null,
    sessionWIB: o.sessionWIB ?? null,
    parentId: o.parentId ?? null,
    dec: o.dec ?? 4,
    meta: o.meta ?? null,
  };
  state.positions.push(pos);
  state.notifications = [
    { at: pos.openedAt, type: 'open', pair: pos.pair, text: `${dir > 0 ? 'LONG' : 'SHORT'} ${o.kind === 'main' ? '' : o.kind === 'recovery_counter' ? '(recovery COUNTER 55%) ' : '(recovery RE-ENTRY 45%) '}dibuka @ ${entry.toFixed(pos.dec)} · risiko $${riskAmount.toFixed(2)} · skor ${o.score ?? '—'}` },
    ...state.notifications,
  ].slice(0, 80);
  return pos;
}

// ---------------------------------------------------------------------------
// Tutup (sebagian atau penuh)
// ---------------------------------------------------------------------------
export function closePosition(state, pos, price, result, reason, now = Date.now(), portion = 1) {
  const qtyClose = pos.qtyOpen * portion;
  if (!(qtyClose > 0)) return 0;
  const pnl = (price - pos.entry) * pos.dir * qtyClose;
  pos.realized += pnl;
  pos.qtyOpen -= qtyClose;
  state.balance += pnl;

  const fully = pos.qtyOpen <= pos.qty * 1e-9;
  if (fully) {
    const p = state.positions.indexOf(pos);
    if (p >= 0) state.positions.splice(p, 1);
    const m = meta(state, pos.pair);
    m.results.push({ at: now, pnl, result, kind: pos.kind });
    m.results = m.results.slice(-12);
    if (result === 'SL') {
      m.consecSL = (m.consecSL || 0) + 1;
      m.cooldownUntil = now + (m.consecSL >= 2 ? PAPER.cooldownAfter2SL : PAPER.cooldownAfterSL);
      if (m.consecSL >= PAPER.blacklistLossStreak) m.blacklistUntil = now + PAPER.blacklistMs;
    } else {
      m.consecSL = 0;
    }
    state.history.unshift({
      id: pos.id, pair: pos.pair, dir: pos.dir, kind: pos.kind,
      entry: pos.entry, exit: price, sl: pos.sl, tp1: pos.tp1, tp2: pos.tp2, tp3: pos.tp3,
      qty: pos.qty, riskAmount: pos.riskAmount, notional: pos.notional,
      openedAt: pos.openedAt, closedAt: now,
      durationMs: now - pos.openedAt,
      result, pnl: pos.realized, rMultiple: pos.riskAmount ? pos.realized / pos.riskAmount : 0,
      ruleVersion: pos.ruleVersion, score: pos.score, parentId: pos.parentId, reason,
      dec: pos.dec,
    });
    state.history = state.history.slice(0, 600);
  }
  state.notifications = [
    { at: now, type: fully ? 'close' : 'partial', pair: pos.pair, text: `${fully ? 'Tutup' : `Amankan ${(portion * 100).toFixed(0)}%`} ${pos.dir > 0 ? 'LONG' : 'SHORT'} @ ${price.toFixed(pos.dec)} → ${result} ${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)}${reason ? ' · ' + reason : ''}` },
    ...state.notifications,
  ].slice(0, 80);
  return pnl;
}

// ---------------------------------------------------------------------------
// Kelola posisi terbuka terhadap candle sejak pemeriksaan terakhir
// market[pair] = { price, atr, candles: [{t,o,h,l,c,v}], verdict, score }
// ---------------------------------------------------------------------------
export function managePosition(state, pos, mk, ruleVersion, now) {
  // Aturan yang berlaku untuk posisi ini = aturan saat ia dibuka (bukan aturan yang dipilih sekarang),
  // supaya mengganti v3 -> v1 tidak diam-diam mematikan BE/partial close posisi lama.
  const g = GEOMETRY[pos.ruleVersion] || GEOMETRY[ruleVersion] || GEOMETRY.v3;
  const verdictDir = mk.verdict === 'LONG' ? 1 : mk.verdict === 'SHORT' ? -1 : 0;

  // Hanya candle yang benar-benar baru sejak pemeriksaan terakhir (candle pembentuk sudah dibuang oleh pemanggil),
  // lalu satu bar sintetis dari harga live — mesin 5 menit memeriksa sentuhan harga terkini, bukan candle masa depan.
  const bars = (mk.candles || []).filter(c => c.t > pos.lastChecked);
  if (mk.price != null && Number.isFinite(mk.price)) {
    bars.push({ t: now, o: mk.price, h: mk.price, l: mk.price, c: mk.price, synthetic: true });
  }
  if (!bars.length) return; // tidak ada data baru → jangan menebak sentuhan

  const stillSupports = () => verdictDir === pos.dir
    || (mk.score != null && Math.sign(mk.score) === pos.dir && Math.abs(mk.score) >= THRESHOLD);

  const bePrice = pos.entry + pos.dir * 0.1 * pos.atr;

  for (const c of bars) {
    if (state.positions.indexOf(pos) < 0) break;
    const hitSL = pos.dir > 0 ? c.l <= pos.sl : c.h >= pos.sl;
    const hitTp1 = pos.dir > 0 ? c.h >= pos.tp1 : c.l <= pos.tp1;
    const hitTp2 = pos.dir > 0 ? c.h >= pos.tp2 : c.l <= pos.tp2;
    const hitTp3 = pos.dir > 0 ? c.h >= pos.tp3 : c.l <= pos.tp3;

    // SL dicek lebih dulu (konservatif: worst case di dalam satu bar)
    if (hitSL) {
      if (pos.beMoved) closePosition(state, pos, pos.sl, 'BE', 'SL break-even setelah TP1', now);
      else closePosition(state, pos, pos.sl, 'SL', 'kena stop loss', now);
      break;
    }
    if (hitTp3) { closePosition(state, pos, pos.tp3, 'TP3', 'target terjauh', now); break; }

    if (hitTp1 && !pos.tp1Hit) {
      pos.tp1Hit = true;
      if (pos.kind === 'recovery_counter' && g.counterCloseAtTp1) {
        closePosition(state, pos, pos.tp1, 'TP1', 'leg COUNTER ditutup penuh di TP1 (v3)', now);
        break;
      }
      if (!stillSupports()) {
        closePosition(state, pos, pos.tp1, 'TP1', 'verdict melemah/berbalik → amankan', now);
        break;
      }
      const securePct = g.secure[0] || 0;
      if (securePct > 0) closePosition(state, pos, pos.tp1, 'TP1', `amankan ${(securePct * 100).toFixed(0)}% di TP1`, now, securePct);
      if (g.beAfterTp1 && !pos.beMoved) {
        pos.sl = bePrice;
        pos.beMoved = true;
        state.notifications = [{ at: now, type: 'be', pair: pos.pair, text: `SL digeser ke break-even @ ${pos.sl.toFixed(pos.dec)} setelah TP1` }, ...state.notifications].slice(0, 80);
      }
    }

    if (hitTp2 && pos.tp1Hit && !pos.tp2Hit) {
      pos.tp2Hit = true;
      if (!stillSupports()) { closePosition(state, pos, pos.tp2, 'TP2', 'verdict tidak lagi mendukung → amankan sisa', now); break; }
      const securePct = g.secure[1] || 0;
      if (securePct > 0) closePosition(state, pos, pos.tp2, 'TP2', `amankan ${(securePct * 100).toFixed(0)}% sisa di TP2`, now, securePct);
    }
  }
  pos.lastChecked = now;
}

// ---------------------------------------------------------------------------
// Satu siklus mesin (dipanggil tiap 5 menit)
// ---------------------------------------------------------------------------
export function cyclePaper(state, market, opts = {}) {
  const now = opts.now ?? Date.now();
  const ruleVersion = opts.ruleVersion || state.ruleVersion || 'v3';
  state.ruleVersion = ruleVersion;
  const pairs = Object.keys(market);
  const report = { at: now, ruleVersion, opened: [], closed: [], recoveries: [], brake: false, skipped: [], verdicts: {} };

  // 1) Distribusi verdict → rem konsentrasi
  let longs = 0, shorts = 0, waits = 0;
  for (const p of pairs) {
    const v = market[p].verdict;
    report.verdicts[p] = { verdict: v, score: market[p].score };
    if (v === 'LONG') longs++; else if (v === 'SHORT') shorts++; else waits++;
  }
  const total = longs + shorts + waits || 1;
  const share = Math.max(longs, shorts) / total;
  const brake = (GEOMETRY[ruleVersion] || {}).concentrationBrake !== false && share > PAPER.brakeThreshold;
  report.brake = brake;
  report.distribution = { longs, shorts, waits, share, total };

  // 2) Kelola posisi terbuka lebih dulu
  const before = state.positions.length;
  for (const pos of [...state.positions]) {
    const mk = market[pos.pair];
    if (!mk) continue;
    managePosition(state, pos, mk, ruleVersion, now);
  }
  report.closed = state.history.filter(h => h.closedAt === now).map(h => ({ pair: h.pair, result: h.result, pnl: h.pnl }));

  // 3) Posisi baru untuk pair kosong
  const riskPct = brake ? PAPER.brakeRiskPct : PAPER.riskPct;
  for (const pair of pairs) {
    const mk = market[pair];
    const m = meta(state, pair);
    m.lastVerdict = mk.verdict; m.lastScore = mk.score; m.lastRunAt = now;
    if (mk.verdict !== 'LONG' && mk.verdict !== 'SHORT') continue;
    const hasMain = state.positions.some(p => p.pair === pair && p.kind === 'main');
    if (hasMain) continue;
    if (m.cooldownUntil > now) { report.skipped.push({ pair, why: 'cooldown pasca-SL' }); continue; }
    if (m.blacklistUntil > now) { report.skipped.push({ pair, why: 'blacklist bergulir' }); continue; }
    const dir = mk.verdict === 'LONG' ? 1 : -1;
    const atr = mk.atr;
    const price = mk.price;
    if (!(atr > 0)) continue;
    const g = GEOMETRY[ruleVersion] || GEOMETRY.v3;
    const sl = price - dir * g.sl * atr;
    if ((dir > 0 && price <= sl) || (dir < 0 && price >= sl)) continue; // entry sudah melewati SL → lewati
    const riskAmount = state.balance * riskPct;
    const pos = openPosition(state, {
      pair, dir, price, atr, riskAmount, ruleVersion, now,
      score: mk.score, verdict: mk.verdict, dec: mk.dec ?? 4, sessionWIB: mk.sessionWIB,
    });
    if (pos) report.opened.push({ pair, dir, entry: price, risk: riskAmount, notional: pos.notional });
  }

  // 4) Recovery split 55/45 untuk posisi yang baru kena SL di run ini
  const closedNow = state.history.filter(h => h.closedAt === now && h.result === 'SL');
  for (const h of closedNow) {
    const pair = h.pair;
    const mk = market[pair];
    if (!mk) continue;
    const m = meta(state, pair);
    const already = state.positions.some(p => p.parentId === h.id) || (m.recoveredFor && m.recoveredFor[h.id]);
    if (already) continue;
    const riskTotal = state.balance * PAPER.riskPct;
    const g = GEOMETRY[ruleVersion] || GEOMETRY.v3;
    const price = mk.price;
    const atr = mk.atr;
    if (!(atr > 0)) continue;

    // Leg COUNTER (55%, wajib, lawan arah posisi yang kena SL) — re-anchor ke harga live
    const cDir = -h.dir;
    const cSl = price - cDir * g.sl * atr;
    if (!((cDir > 0 && price <= cSl) || (cDir < 0 && price >= cSl))) {
      const pos = openPosition(state, {
        pair, dir: cDir, price, atr, riskAmount: riskTotal * PAPER.counterSplit,
        ruleVersion, now, kind: 'recovery_counter', score: mk.score, dec: mk.dec ?? 4, parentId: h.id,
      });
      if (pos) report.recoveries.push({ pair, leg: 'COUNTER', dir: cDir, risk: riskTotal * PAPER.counterSplit });
    }
    // Leg ikut verdict (45%)
    const verdictDir = mk.verdict === 'LONG' ? 1 : mk.verdict === 'SHORT' ? -1 : 0;
    if (verdictDir === h.dir) {
      const rSl = price - verdictDir * g.sl * atr;
      if (!((verdictDir > 0 && price <= rSl) || (verdictDir < 0 && price >= rSl))) {
        const pos = openPosition(state, {
          pair, dir: verdictDir, price, atr, riskAmount: riskTotal * PAPER.verdictSplit,
          ruleVersion, now, kind: 'recovery_reentry', score: mk.score, dec: mk.dec ?? 4, parentId: h.id,
        });
        if (pos) report.recoveries.push({ pair, leg: 'RE-ENTRY', dir: verdictDir, risk: riskTotal * PAPER.verdictSplit });
      }
    }
    m.recoveredFor = { ...(m.recoveredFor || {}), [h.id]: true };
  }

  // 5) Catat
  const priceByPair = Object.fromEntries(pairs.map(p => [p, market[p].price]));
  state.equity = equityOf(state, priceByPair);
  state.lastRun = now;
  state.runs.unshift({
    at: now, ruleVersion, open: state.positions.length, opened: report.opened.length,
    closed: report.closed.length, balance: state.balance, equity: state.equity,
    longs, shorts, waits, brake,
  });
  state.runs = state.runs.slice(0, 120);
  if (report.opened.length || report.closed.length) {
    state.notifications = [{
      at: now, type: 'run',
      text: `Run ${new Date(now).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}: ${longs}L/${shorts}S/${waits}T · buka ${report.opened.length} · tutup ${report.closed.length} · ekuitas $${state.equity.toFixed(2)}${brake ? ' · rem konsentrasi aktif (0,5%)' : ''}`,
    }, ...state.notifications].slice(0, 80);
  }
  return report;
}

// ---------------------------------------------------------------------------
// Statistik & audit
// ---------------------------------------------------------------------------
export function paperStats(state) {
  const h = state.history;
  const closed = h.length;
  const wins = h.filter(x => x.pnl > 0).length;
  const realized = h.reduce((a, b) => a + b.pnl, 0);
  const byResult = h.reduce((acc, x) => { acc[x.result] = (acc[x.result] || 0) + 1; return acc; }, {});
  const start = state.startBalance || PAPER.startBalance;
  return {
    closed, wins, losses: closed - wins, winRate: closed ? (wins / closed) * 100 : 0,
    realized, balance: state.balance, equity: state.equity,
    growthPct: ((state.balance - start) / start) * 100,
    byResult,
    avgR: closed ? h.reduce((a, b) => a + (b.rMultiple || 0), 0) / closed : 0,
    open: state.positions.length,
  };
}

export function groupHistoryByPair(state) {
  const map = new Map();
  for (const h of state.history) {
    if (!map.has(h.pair)) map.set(h.pair, { pair: h.pair, trades: [], pnl: 0, wins: 0 });
    const g = map.get(h.pair);
    g.trades.push(h);
    g.pnl += h.pnl;
    if (h.pnl > 0) g.wins++;
  }
  return [...map.values()].sort((a, b) => a.pnl - b.pnl);
}
