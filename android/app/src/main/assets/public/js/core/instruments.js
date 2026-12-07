// instruments.js — 40 instrumen (20 kripto + 9 forex + 1 XAUUSD + 10 IDX)
// Sumber data: Binance (kripto, data publik), Yahoo Finance (forex/emas/IDX)

export const CLASSES = {
  crypto: { id: 'crypto', label: 'Kripto', count: 20, engineTF: '1h', source: 'binance', market: '24/7' },
  forex:  { id: 'forex',  label: 'Forex',  count: 9,  engineTF: '1h', source: 'yahoo',   market: 'fx' },
  gold:   { id: 'gold',   label: 'Emas',   count: 1,  engineTF: '1h', source: 'yahoo',   market: 'fx' },
  idx:    { id: 'idx',    label: 'Saham IDX', count: 10, engineTF: '1d', source: 'yahoo', market: 'idx' },
};

// d = jumlah desimal tampilan harga
export const INSTRUMENTS = [
  // ---- Kripto 20 (12 awal + 8 perluasan) ----
  { code: 'BTCUSDT',  name: 'BTC',  cls: 'crypto', src: 'binance', sym: 'BTCUSDT',  d: 2,  base: 'BTC',  quote: 'USDT' },
  { code: 'ETHUSDT',  name: 'ETH',  cls: 'crypto', src: 'binance', sym: 'ETHUSDT',  d: 2,  base: 'ETH',  quote: 'USDT' },
  { code: 'BNBUSDT',  name: 'BNB',  cls: 'crypto', src: 'binance', sym: 'BNBUSDT',  d: 2,  base: 'BNB',  quote: 'USDT' },
  { code: 'SOLUSDT',  name: 'SOL',  cls: 'crypto', src: 'binance', sym: 'SOLUSDT',  d: 3,  base: 'SOL',  quote: 'USDT' },
  { code: 'XRPUSDT',  name: 'XRP',  cls: 'crypto', src: 'binance', sym: 'XRPUSDT',  d: 4,  base: 'XRP',  quote: 'USDT' },
  { code: 'ADAUSDT',  name: 'ADA',  cls: 'crypto', src: 'binance', sym: 'ADAUSDT',  d: 4,  base: 'ADA',  quote: 'USDT' },
  { code: 'DOGEUSDT', name: 'DOGE', cls: 'crypto', src: 'binance', sym: 'DOGEUSDT', d: 5,  base: 'DOGE', quote: 'USDT' },
  { code: 'LTCUSDT',  name: 'LTC',  cls: 'crypto', src: 'binance', sym: 'LTCUSDT',  d: 2,  base: 'LTC',  quote: 'USDT' },
  { code: 'NEARUSDT', name: 'NEAR', cls: 'crypto', src: 'binance', sym: 'NEARUSDT', d: 3,  base: 'NEAR', quote: 'USDT' },
  { code: 'LINKUSDT', name: 'LINK', cls: 'crypto', src: 'binance', sym: 'LINKUSDT', d: 3,  base: 'LINK', quote: 'USDT' },
  { code: 'AVAXUSDT', name: 'AVAX', cls: 'crypto', src: 'binance', sym: 'AVAXUSDT', d: 3,  base: 'AVAX', quote: 'USDT' },
  { code: 'DOTUSDT',  name: 'DOT',  cls: 'crypto', src: 'binance', sym: 'DOTUSDT',  d: 3,  base: 'DOT',  quote: 'USDT' },
  { code: 'TRXUSDT',  name: 'TRX',  cls: 'crypto', src: 'binance', sym: 'TRXUSDT',  d: 5,  base: 'TRX',  quote: 'USDT' },
  { code: 'TONUSDT',  name: 'TON',  cls: 'crypto', src: 'binance', sym: 'TONUSDT',  d: 3,  base: 'TON',  quote: 'USDT' },
  { code: 'SHIBUSDT', name: 'SHIB', cls: 'crypto', src: 'binance', sym: 'SHIBUSDT', d: 8,  base: 'SHIB', quote: 'USDT' },
  { code: 'SUIUSDT',  name: 'SUI',  cls: 'crypto', src: 'binance', sym: 'SUIUSDT',  d: 4,  base: 'SUI',  quote: 'USDT' },
  { code: 'PEPEUSDT', name: 'PEPE', cls: 'crypto', src: 'binance', sym: 'PEPEUSDT', d: 8,  base: 'PEPE', quote: 'USDT' },
  { code: 'ARBUSDT',  name: 'ARB',  cls: 'crypto', src: 'binance', sym: 'ARBUSDT',  d: 4,  base: 'ARB',  quote: 'USDT' },
  { code: 'OPUSDT',   name: 'OP',   cls: 'crypto', src: 'binance', sym: 'OPUSDT',   d: 4,  base: 'OP',   quote: 'USDT' },
  { code: 'INJUSDT',  name: 'INJ',  cls: 'crypto', src: 'binance', sym: 'INJUSDT',  d: 3,  base: 'INJ',  quote: 'USDT' },
  // ---- Forex 9 ----
  { code: 'EURUSD', name: 'EURUSD', cls: 'forex', src: 'yahoo', sym: 'EURUSD=X', d: 5, base: 'EUR', quote: 'USD' },
  { code: 'GBPUSD', name: 'GBPUSD', cls: 'forex', src: 'yahoo', sym: 'GBPUSD=X', d: 5, base: 'GBP', quote: 'USD' },
  { code: 'USDJPY', name: 'USDJPY', cls: 'forex', src: 'yahoo', sym: 'USDJPY=X', d: 3, base: 'USD', quote: 'JPY' },
  { code: 'EURJPY', name: 'EURJPY', cls: 'forex', src: 'yahoo', sym: 'EURJPY=X', d: 3, base: 'EUR', quote: 'JPY' },
  { code: 'GBPJPY', name: 'GBPJPY', cls: 'forex', src: 'yahoo', sym: 'GBPJPY=X', d: 3, base: 'GBP', quote: 'JPY' },
  { code: 'AUDUSD', name: 'AUDUSD', cls: 'forex', src: 'yahoo', sym: 'AUDUSD=X', d: 5, base: 'AUD', quote: 'USD' },
  { code: 'NZDUSD', name: 'NZDUSD', cls: 'forex', src: 'yahoo', sym: 'NZDUSD=X', d: 5, base: 'NZD', quote: 'USD' },
  { code: 'USDCHF', name: 'USDCHF', cls: 'forex', src: 'yahoo', sym: 'USDCHF=X', d: 5, base: 'USD', quote: 'CHF' },
  { code: 'USDCAD', name: 'USDCAD', cls: 'forex', src: 'yahoo', sym: 'USDCAD=X', d: 5, base: 'USD', quote: 'CAD' },
  // ---- Emas ----
  { code: 'XAUUSD', name: 'XAUUSD', cls: 'gold', src: 'yahoo', sym: 'GC=F', d: 2, base: 'XAU', quote: 'USD' },
  // ---- Saham IDX 10 ----
  { code: 'BBCA', name: 'BBCA', cls: 'idx', src: 'yahoo', sym: 'BBCA.JK', d: 0, base: 'BBCA', quote: 'IDR' },
  { code: 'BBRI', name: 'BBRI', cls: 'idx', src: 'yahoo', sym: 'BBRI.JK', d: 0, base: 'BBRI', quote: 'IDR' },
  { code: 'BMRI', name: 'BMRI', cls: 'idx', src: 'yahoo', sym: 'BMRI.JK', d: 0, base: 'BMRI', quote: 'IDR' },
  { code: 'BBNI', name: 'BBNI', cls: 'idx', src: 'yahoo', sym: 'BBNI.JK', d: 0, base: 'BBNI', quote: 'IDR' },
  { code: 'TLKM', name: 'TLKM', cls: 'idx', src: 'yahoo', sym: 'TLKM.JK', d: 0, base: 'TLKM', quote: 'IDR' },
  { code: 'GOTO', name: 'GOTO', cls: 'idx', src: 'yahoo', sym: 'GOTO.JK', d: 0, base: 'GOTO', quote: 'IDR' },
  { code: 'ASII', name: 'ASII', cls: 'idx', src: 'yahoo', sym: 'ASII.JK', d: 0, base: 'ASII', quote: 'IDR' },
  { code: 'AMRT', name: 'AMRT', cls: 'idx', src: 'yahoo', sym: 'AMRT.JK', d: 0, base: 'AMRT', quote: 'IDR' },
  { code: 'UNVR', name: 'UNVR', cls: 'idx', src: 'yahoo', sym: 'UNVR.JK', d: 0, base: 'UNVR', quote: 'IDR' },
  { code: 'ANTM', name: 'ANTM', cls: 'idx', src: 'yahoo', sym: 'ANTM.JK', d: 0, base: 'ANTM', quote: 'IDR' },
];

export const BY_CODE = Object.fromEntries(INSTRUMENTS.map(i => [i.code, i]));

export function getInstrument(code) {
  return BY_CODE[code] || INSTRUMENTS[0];
}

export function byClass(cls) {
  return INSTRUMENTS.filter(i => i.cls === cls);
}

export const DEFAULTS = {
  pair: 'BTCUSDT',
  chartTF: '1h',
  verdictTF: '1h',
  // urutan pemilih timeframe Verdict (Bab 6)
  verdictTFs: ['5m', '15m', '1h', '4h', '1d', '1w'],
  chartTFs: ['5m', '15m', '1h', '4h', '1d', '1w'],
  engineTFByClass: { crypto: '1h', forex: '1h', gold: '1h', idx: '1d' },
};

// timeframe -> durasi ms
export const TF_MS = {
  '5m': 5 * 60e3,
  '15m': 15 * 60e3,
  '1h': 60 * 60e3,
  '4h': 4 * 60 * 60e3,
  '1d': 24 * 60 * 60e3,
  '1w': 7 * 24 * 60 * 60e3,
};

// timeframe bias MTF: kecil -> besar (Bab 5, bias multi-timeframe)
export const MTF_SET = {
  '5m': ['5m', '15m'],
  '15m': ['5m', '15m', '1h'],
  '1h': ['15m', '1h', '4h', '1d'],
  '4h': ['1h', '4h', '1d'],
  '1d': ['4h', '1d', '1w'],
  '1w': ['1d', '1w'],
};

export function tfLabel(tf) {
  return { '5m': 'M5', '15m': 'M15', '1h': 'H1', '4h': 'H4', '1d': 'D1', '1w': 'W1' }[tf] || tf;
}

// HTF penentu veto "melawan tren timeframe besar"
export function htfFor(tf) {
  return { '5m': '1h', '15m': '4h', '1h': '1d', '4h': '1d', '1d': '1w', '1w': '1w' }[tf] || '1d';
}
