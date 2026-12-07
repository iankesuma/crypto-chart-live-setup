// store.js — penyimpanan lokal (localStorage) dengan namespace terpisah
// Paper Trading dan Own Simulation memakai kunci berbeda total (Bab 11).

const mem = new Map();

function ls() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('__cc_probe', '1');
      localStorage.removeItem('__cc_probe');
      return localStorage;
    }
  } catch (e) { /* fallback */ }
  return null;
}

export function read(key, fallback) {
  const store = ls();
  try {
    const raw = store ? store.getItem(key) : mem.get(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch (e) { return fallback; }
}

export function write(key, value) {
  const store = ls();
  const raw = JSON.stringify(value);
  try {
    if (store) store.setItem(key, raw); else mem.set(key, raw);
    return true;
  } catch (e) {
    // quota penuh: buang riwayat terlama lalu coba lagi
    try {
      if (value && Array.isArray(value.history) && value.history.length > 50) {
        const trimmed = { ...value, history: value.history.slice(-50) };
        if (store) store.setItem(key, JSON.stringify(trimmed)); else mem.set(key, JSON.stringify(trimmed));
      }
      return true;
    } catch (e2) { return false; }
  }
}

export const KEYS = {
  settings: 'cc.settings.v3',
  favorites: 'cc.favorites.v3',
  paper: 'cc.paper.v3',
  own: 'cc.own.v3',
  cache: 'cc.cache.v3',
  notes: 'cc.notes.v3',
  sims: 'cc.sims.v3',
};

export function settings() {
  return read(KEYS.settings, {
    pair: 'BTCUSDT', chartTF: '1h', verdictTF: '1h',
    ruleVersion: 'v3', engineTF: '1h',
    indicators: { ema20: true, ema50: true, ema200: true, ichimoku: false, adx: false, psar: false, rsi: true, macd: false, stoch: false, rsiDiv: false, willr: false, cci: false, bb: false, atr: false, pivot: false, fib: false, sr: true, keltner: false, donchian: false, obv: false, vwap: true, volMa: false, funding: true, oi: true, mfi: false },
    toggles: { drawEMA: true, drawSR: true, drawVWAP: true, drawBB: false, drawFib: false, drawPivot: false },
    lastPanel: 'data',
  });
}

export function saveSettings(patch) {
  const s = { ...settings(), ...patch };
  write(KEYS.settings, s);
  return s;
}

export function favorites() { return read(KEYS.favorites, ['BTCUSDT', 'ETHUSDT', 'XAUUSD']); }
export function toggleFavorite(code) {
  const f = favorites();
  const next = f.includes(code) ? f.filter(x => x !== code) : [...f, code];
  write(KEYS.favorites, next);
  return next;
}

export function pushNotification(list, item, max = 60) {
  const next = [{ ...item, at: item.at || Date.now() }, ...(list || [])];
  return next.slice(0, max);
}
