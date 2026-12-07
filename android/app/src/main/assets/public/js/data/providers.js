// providers.js — lapisan data: Binance (kripto) + Yahoo Finance (forex/emas/IDX)
// + Fear&Greed, kalender ekonomi, berita, funding/OI.
// Di APK memakai CapacitorHttp (bypass CORS); di browser jatuh ke fetch/proxy.

import { TF_MS } from '../core/instruments.js';

const BINANCE_HOSTS = [
  'https://data-api.binance.vision',
  'https://api-gcp.binance.com',
  'https://api.binance.com',
];
const YF_HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const PROXIES = [
  (u) => u,
  (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
];

const cache = new Map();
const CACHE_MS = 45000;
let yahooBlockedUntil = 0; // bila Yahoo tidak terjangkau (CORS/jaringan), berhenti mencoba sementara

function yahooOk() { return Date.now() >= yahooBlockedUntil; }
function yahooFail() { yahooBlockedUntil = Date.now() + 3 * 60000; }

export function cacheGet(key, maxAge = CACHE_MS) {
  const c = cache.get(key);
  if (!c) return null;
  if (Date.now() - c.at > maxAge) return null;
  return c.value;
}
export function cacheSet(key, value) {
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function nativeHttp(url, timeout = 12000) {
  const Cap = typeof window !== 'undefined' ? window.Capacitor : null;
  const P = Cap && (Cap.Plugins?.CapacitorHttp || Cap.CapacitorHttp);
  if (!P || typeof P.get !== 'function') return null;
  // Batas waktu keras: kalau promise native tidak pernah selesai (dulu membuat seluruh
  // pemindaian menggantung → panel tidak pernah diperbarui), kita menyerah lalu pakai fetch.
  let call;
  try {
    call = P.get({ url, headers: { 'User-Agent': 'Mozilla/5.0' }, connectTimeout: timeout, readTimeout: timeout });
  } catch (e) { return null; }
  try {
    const res = await Promise.race([
      call.catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), timeout + 1500)),
    ]);
    if (res && res.status >= 200 && res.status < 400) {
      return typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
    }
    return null;
  } catch (e) { return null; }
}

async function fetchText(url, timeout = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) return null;
    return await r.text();
  } catch (e) { return null; } finally { clearTimeout(t); }
}

export async function httpText(url, { timeout = 10000, retryProxies = true } = {}) {
  const native = await nativeHttp(url, timeout);
  if (native) return native;
  const direct = await fetchText(url, timeout);
  if (direct) return direct;
  if (!retryProxies) return null;
  for (const p of PROXIES.slice(1)) {
    const txt = await fetchText(p(url), timeout);
    if (txt && txt.length > 20) return txt;
  }
  return null;
}

export async function httpJson(url, opts) {
  const txt = await httpText(url, opts);
  if (!txt) return null;
  try { return JSON.parse(txt); } catch (e) { return null; }
}

// ---------------------------------------------------------------------------
// Candle
// ---------------------------------------------------------------------------
function aggregate(candles, factor) {
  const out = [];
  for (let i = 0; i < candles.length; i += factor) {
    const slice = candles.slice(i, i + factor);
    if (!slice.length) break;
    out.push({
      t: slice[0].t,
      o: slice[0].o,
      h: Math.max(...slice.map(c => c.h)),
      l: Math.min(...slice.map(c => c.l)),
      c: slice[slice.length - 1].c,
      v: slice.reduce((a, b) => a + b.v, 0),
    });
  }
  return out;
}

async function binanceCandles(sym, tf, limit = 320) {
  const iv = { '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '1w' }[tf] || '1h';
  for (const host of BINANCE_HOSTS) {
    const url = `${host}/api/v3/klines?symbol=${sym}&interval=${iv}&limit=${limit}`;
    const data = await httpJson(url, { retryProxies: false });
    if (Array.isArray(data) && data.length > 10) {
      return data.map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
    }
  }
  return null;
}

const YF_TF = {
  '5m': { interval: '5m', range: '5d', factor: 1 },
  '15m': { interval: '15m', range: '1mo', factor: 1 },
  '1h': { interval: '60m', range: '3mo', factor: 1 },
  '4h': { interval: '60m', range: '6mo', factor: 4 },
  '1d': { interval: '1d', range: '2y', factor: 1 },
  '1w': { interval: '1wk', range: '10y', factor: 1 },
};

async function yahooCandles(sym, tf) {
  if (!yahooOk()) return null;
  const cfg = YF_TF[tf] || YF_TF['1h'];
  for (const host of YF_HOSTS) {
    const url = `${host}/v8/finance/chart/${encodeURIComponent(sym)}?interval=${cfg.interval}&range=${cfg.range}&includePrePost=false`;
    const data = await httpJson(url, { timeout: 9000 });
    const r = data?.chart?.result?.[0];
    if (!r || !r.timestamp) continue;
    const q = r.indicators.quote[0];
    const candles = [];
    for (let i = 0; i < r.timestamp.length; i++) {
      const c = q.close[i];
      if (c == null || q.open[i] == null) continue;
      candles.push({ t: r.timestamp[i] * 1000, o: q.open[i], h: q.high[i], l: q.low[i], c, v: q.volume[i] || 0 });
    }
    const meta = r.meta || {};
    const out = cfg.factor > 1 ? aggregate(candles, cfg.factor) : candles;
    return { candles: out, meta };
  }
  yahooFail();
  return null;
}

export async function fetchCandles(instrument, tf) {
  const key = `c:${instrument.code}:${tf}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  let res = null;
  if (instrument.src === 'binance') {
    const c = await binanceCandles(instrument.sym, tf);
    if (c) res = { candles: c, meta: { regularMarketPrice: c[c.length - 1].c } };
  } else {
    res = await yahooCandles(instrument.sym, tf);
  }
  if (res && res.candles.length) {
    if (!res.meta.regularMarketPrice) res.meta.regularMarketPrice = res.candles[res.candles.length - 1].c;
    cacheSet(key, res);
  }
  return res;
}

// ---------------------------------------------------------------------------
// Ticker 24 jam (breadth, ganer/loser)
// ---------------------------------------------------------------------------
export async function fetchTicker(instrument) {
  const key = `t:${instrument.code}`;
  const hit = cacheGet(key, 60000);
  if (hit) return hit;
  let out = null;
  if (instrument.src === 'binance') {
    for (const host of BINANCE_HOSTS) {
      const d = await httpJson(`${host}/api/v3/ticker/24hr?symbol=${instrument.sym}`, { retryProxies: false });
      if (d && d.lastPrice) {
        out = { price: +d.lastPrice, changePct: +d.priceChangePercent, high: +d.highPrice, low: +d.lowPrice, vol: +d.quoteVolume };
        break;
      }
    }
  } else {
    if (!yahooOk()) return null;
    const url = `${YF_HOSTS[0]}/v8/finance/chart/${encodeURIComponent(instrument.sym)}?interval=1d&range=5d`;
    const data = await httpJson(url, { timeout: 9000 });
    const m = data?.chart?.result?.[0]?.meta;
    if (m) {
      const prev = m.chartPreviousClose || m.previousClose;
      out = { price: m.regularMarketPrice, changePct: prev ? ((m.regularMarketPrice - prev) / prev) * 100 : 0, high: m.regularMarketHigh, low: m.regularMarketLow, vol: m.regularMarketVolume };
    }
  }
  if (out) cacheSet(key, out);
  return out;
}

export async function fetchTickerBatch(instruments, onEach) {
  const out = {};
  // Kripto: satu permintaan untuk semua simbol
  const crypto = instruments.filter(i => i.src === 'binance');
  if (crypto.length) {
    const list = encodeURIComponent(JSON.stringify(crypto.map(i => i.sym)));
    for (const host of BINANCE_HOSTS) {
      const d = await httpJson(`${host}/api/v3/ticker/24hr?symbols=${list}`, { retryProxies: false });
      if (Array.isArray(d)) {
        for (const x of d) {
          const ins = crypto.find(i => i.sym === x.symbol);
          if (!ins) continue;
          const t = { price: +x.lastPrice, changePct: +x.priceChangePercent, high: +x.highPrice, low: +x.lowPrice, vol: +x.quoteVolume };
          out[ins.code] = t;
          cacheSet(`t:${ins.code}`, t);
          if (onEach) onEach(ins.code, t);
        }
        break;
      }
    }
  }
  const rest = instruments.filter(i => i.src !== 'binance');
  const CONC = 4;
  let idx = 0;
  async function worker() {
    while (idx < rest.length) {
      const ins = rest[idx++];
      const t = await fetchTicker(ins);
      if (t) { out[ins.code] = t; if (onEach) onEach(ins.code, t); }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONC, instruments.length) }, worker));
  return out;
}

// ---------------------------------------------------------------------------
// Funding rate & open interest (kripto)
// ---------------------------------------------------------------------------
let fundingBlockedUntil = 0;

export async function fetchFundingOI(pair) {
  if (Date.now() < fundingBlockedUntil) return null;
  const key = `f:${pair}`;
  const hit = cacheGet(key, 120000);
  if (hit) return hit;
  const hosts = ['https://fapi.binance.com', 'https://fapi1.binance.com'];
  for (const h of hosts) {
    const p = await httpJson(`${h}/fapi/v1/premiumIndex?symbol=${pair}`, { retryProxies: false });
    if (p && p.lastFundingRate != null) {
      const oi = await httpJson(`${h}/fapi/v1/openInterest?symbol=${pair}`, { retryProxies: false });
      const hist = await httpJson(`${h}/futures/data/openInterestHist?symbol=${pair}&period=1h&limit=8`, { retryProxies: false });
      let oiChangePct = null;
      if (Array.isArray(hist) && hist.length > 1) {
        const first = +hist[0].sumOpenInterest, lastV = +hist[hist.length - 1].sumOpenInterest;
        if (first > 0) oiChangePct = ((lastV - first) / first) * 100;
      }
      const out = {
        funding: +p.lastFundingRate,
        markPrice: +p.markPrice,
        openInterest: oi ? +oi.openInterest : null,
        oiChangePct,
      };
      cacheSet(key, out);
      return out;
    }
  }
  fundingBlockedUntil = Date.now() + 10 * 60000; // host derivatif tidak terjangkau → berhenti mencoba 10 menit
  return null;
}

// ---------------------------------------------------------------------------
// Fear & Greed + kalender + berita
// ---------------------------------------------------------------------------
export async function fetchFearGreed() {
  const key = 'fng';
  const hit = cacheGet(key, 15 * 60000);
  if (hit) return hit;
  const d = await httpJson('https://api.alternative.me/fng/?limit=7&format=json');
  if (!d || !Array.isArray(d.data)) return null;
  const rows = d.data.map(x => ({ value: +x.value, label: x.value_classification, ts: +x.timestamp * 1000 }));
  const out = { now: rows[0], history: rows };
  cacheSet(key, out);
  return out;
}

export async function fetchCalendar() {
  const key = 'cal';
  const hit = cacheGet(key, 15 * 60000);
  if (hit) return hit;
  const d = await httpJson('https://nfs.faireconomy.media/ff_calendar_thisweek.json');
  if (!Array.isArray(d)) return null;
  const events = d.map(e => ({
    title: e.title, country: e.country, impact: e.impact, forecast: e.forecast, previous: e.previous,
    ts: Date.parse(e.date),
  })).filter(e => Number.isFinite(e.ts));
  cacheSet(key, { events });
  return { events };
}

// Event berdampak tinggi dalam ±30 menit → blackout
export function blackoutCheck(calendar, country, nowMs = Date.now(), windowMin = 30) {
  if (!calendar || !calendar.events) return null;
  const rel = { EURUSD: 'EUR', GBPUSD: 'GBP', USDJPY: 'USD', EURJPY: 'EUR', GBPJPY: 'GBP', AUDUSD: 'AUD', NZDUSD: 'NZD', USDCHF: 'USD', USDCAD: 'USD', XAUUSD: 'USD', BTCUSDT: 'USD', ETHUSDT: 'USD' };
  for (const e of calendar.events) {
    if (!/high/i.test(e.impact)) continue;
    if (country && e.country !== country && !(country === 'USD' && ['EUR', 'GBP'].includes(e.country))) continue;
    const diffMin = Math.abs(e.ts - nowMs) / 60000;
    if (diffMin <= windowMin) {
      const d = new Date(e.ts + 7 * 3600e3);
      return {
        title: `${e.title} (${e.country})`, impact: e.impact,
        when: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} WIB, ${diffMin < 1 ? 'sekarang' : (e.ts > nowMs ? `${diffMin.toFixed(0)} menit lagi` : `${diffMin.toFixed(0)} menit lalu`)}`,
      };
    }
  }
  return null;
}

export async function fetchNews() {
  const key = 'news';
  const hit = cacheGet(key, 5 * 60000);
  if (hit) return hit;
  const feeds = [
    { src: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
    { src: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  ];
  const items = [];
  for (const f of feeds) {
    const xml = await httpText(f.url);
    if (!xml || !xml.includes('<item')) continue;
    const blocks = xml.split('<item').slice(1, 9);
    for (const b of blocks) {
      const pick = (tag) => {
        const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
        if (!m) return '';
        return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim();
      };
      const title = pick('title');
      const link = pick('link');
      const date = pick('pubDate');
      if (title) items.push({ src: f.src, title, link, ts: Date.parse(date) || 0 });
    }
  }
  items.sort((a, b) => b.ts - a.ts);
  const out = { items: items.slice(0, 12), at: Date.now() };
  if (items.length) cacheSet(key, out);
  return out;
}

export function dataHealth() {
  return { cache: cache.size, at: Date.now() };
}
