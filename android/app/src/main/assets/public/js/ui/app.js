// app.js — shell aplikasi: state, pemuatan data, mesin Paper Trading, dan render 5 panel
import { INSTRUMENTS, BY_CODE, CLASSES, getInstrument, MTF_SET, htfFor, tfLabel, TF_MS, byClass } from '../core/instruments.js';
import { computeVerdict, signalSummary, sessionInfo, marketStatus, THRESHOLD, FAMILY_LABEL, FAMILY_CAP } from '../core/analysis.js';
import { computeIndicators } from '../core/indicators.js';
import { ensurePaperState, cyclePaper, paperStats, groupHistoryByPair, PAPER } from '../core/paper.js';
import { ensureOwnState, ownPreview, startSim, tickSims, closeSim, ownStats } from '../core/ownsim.js';
import * as store from '../core/store.js';
import * as P from '../data/providers.js';
import { drawChart, drawRsiMini } from './chart.js';

// ---------------------------------------------------------------- diagnosa
function showErr(msg) {
  const b = document.getElementById('errbar');
  if (!b) return;
  b.hidden = false;
  b.textContent = '⚠ ' + String(msg).slice(0, 300);
}
window.addEventListener('error', (e) => {
  showErr(`${e.message} @ ${String(e.filename || '').split('/').pop()}:${e.lineno}`);
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e.reason;
  showErr('Promise: ' + (r && (r.stack || r.message) ? (r.message || r.stack) : r));
});
window.__booted = true;

// ---------------------------------------------------------------- util
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LOC = 'id-ID';
const num = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString(LOC, { minimumFractionDigits: d, maximumFractionDigits: d }));
const pct = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${num(v, d)}%`);
const money = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : `${v < 0 ? '−' : ''}$${num(Math.abs(v), d)}`);
const dirCls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
const arrow = (v) => (v > 0 ? '↑' : v < 0 ? '↓' : '→');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); return true; } catch (e) { /* lanjut fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = txt;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}

function askConfirm(title, text, okLabel = 'Ya, lanjut') {
  return new Promise((resolve) => {
    const m = $('#modal');
    if (!m) return resolve(false);
    $('#modalTitle').textContent = title;
    $('#modalText').textContent = text;
    $('#modalOk').textContent = okLabel;
    m.hidden = false;
    void m.offsetWidth; // paksa reflow agar transisi opacity tetap jalan
    m.classList.add('show'); // sinkron: di WebView, rAF bisa tidak pernah terpanggil
    const onClick = (e) => {
      const b = e.target.closest('[data-modal]');
      if (!b) return;
      m.classList.remove('show');
      m.hidden = true;
      m.removeEventListener('click', onClick);
      resolve(b.dataset.modal === 'ok');
    };
    m.addEventListener('click', onClick);
  });
}

const IND_GROUPS = [
  { g: 'Tren', items: [['ema20', 'EMA 20'], ['ema50', 'EMA 50'], ['ema200', 'EMA 200'], ['ichimoku', 'Ichimoku'], ['adx', 'ADX'], ['psar', 'Parabolic SAR']] },
  { g: 'Momentum / osilator', items: [['rsi', 'RSI(14)'], ['macd', 'MACD'], ['stoch', 'Stochastic'], ['rsiDiv', 'Divergensi RSI'], ['willr', 'Williams %R'], ['cci', 'CCI'], ['mfi', 'MFI']] },
  { g: 'Volatilitas & level', items: [['bb', 'Bollinger Bands'], ['atr', 'ATR'], ['pivot', 'Pivot Points'], ['fib', 'Fibonacci'], ['sr', 'Support/Resistance'], ['keltner', 'Keltner'], ['donchian', 'Donchian']] },
  { g: 'Volume', items: [['obv', 'OBV'], ['vwap', 'VWAP'], ['volMa', 'Volume MA'], ['funding', 'Funding Rate'], ['oi', 'Open Interest']] },
];

// ---------------------------------------------------------------- state
const S = {
  settings: store.settings(),
  favorites: store.favorites(),
  paper: ensurePaperState(store.read(store.KEYS.paper, null), store.settings().ruleVersion),
  own: ensureOwnState(store.read(store.KEYS.own, null)),
  scan: {},
  tickers: {},
  funding: {},
  calendar: null,
  fng: null,
  news: null,
  view: null,
  candlesByTF: {},
  candlesPair: null,
  chartInd: null,
  signal: null,
  classFilter: 'all',
  loadingPair: false,
  dataError: null,
  drawers: { ind: false, screener: true, signal: false },
  scanning: false,
  scanAt: 0,
  paperBusy: false,
  openAcc: {},
  ownForm: { dir: null, entry: null, manual: false },
};

const savePaper = () => store.write(store.KEYS.paper, S.paper);
const saveOwn = () => store.write(store.KEYS.own, S.own);
const ins = () => getInstrument(S.settings.pair);

// ---------------------------------------------------------------- clock
function tickClock() {
  const now = Date.now();
  const wib = new Date(now + 7 * 3600e3);
  $('#clock').textContent = `${String(wib.getUTCHours()).padStart(2, '0')}:${String(wib.getUTCMinutes()).padStart(2, '0')}:${String(wib.getUTCSeconds()).padStart(2, '0')} WIB`;
  const i0 = ins();
  const ms = marketStatus(i0, now);
  const el = $('#mktstatus');
  el.textContent = ms.open ? (i0.cls === 'crypto' ? 'BUKA 24 JAM' : 'PASAR BUKA') : 'PASAR TUTUP';
  el.style.color = ms.open ? '#16c784' : '#f0b90b';
  const cd = $('#cd');
  if (cd) {
    const tf = S.settings.chartTF;
    const step = TF_MS[tf] || 3600000;
    const left = step - (now % step);
    const s = Math.floor(left / 1000);
    cd.innerHTML = `<span class="dot"></span> Candle ${tfLabel(tf)} tutup dalam <b>${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}</b>`;
  }
  const nextRun = $('#nextRun');
  if (nextRun) {
    const diff = Math.max(0, (S.paper.lastRun + PAPER.runMs) - now);
    const m = Math.floor(diff / 60000), s2 = Math.floor((diff % 60000) / 1000);
    nextRun.textContent = `${String(m).padStart(2, '0')}:${String(s2).padStart(2, '0')}`;
  }
}

// ---------------------------------------------------------------- pair bar
function renderPairBar() {
  const i0 = ins();
  $('#curPair').textContent = i0.code;
  $('#curClass').textContent = CLASSES[i0.cls].label.toUpperCase();
  const sc = S.scan[i0.code], tk = S.tickers[i0.code];
  const px = S.view?.price ?? sc?.price ?? tk?.price;
  $('#curPrice').textContent = px != null ? num(px, i0.d) : '—';
  const ch = tk?.changePct;
  const chEl = $('#curChange');
  chEl.textContent = ch != null ? `${pct(ch)} · 24j` : (S.loadingPair ? 'memuat…' : '—');
  chEl.className = dirCls(ch);
  const favBtn = $('#btnFav');
  if (favBtn) {
    const on = S.favorites.includes(i0.code);
    favBtn.style.color = on ? '#f0b90b' : '#5d6877';
    favBtn.style.borderColor = on ? 'rgba(240,185,11,.5)' : '';
    favBtn.textContent = on ? '★' : '☆';
  }

  const filters = [['all', 'Semua'], ['fav', '★ Favorit'], ...Object.values(CLASSES).map(c => [c.id, c.label])];
  $('#classFilters').innerHTML = filters.map(([id, label]) =>
    `<button class="fchip ${S.classFilter === id ? 'on' : ''}" data-act="class" data-val="${id}">${label}</button>`).join('');

  const list = S.classFilter === 'all' ? INSTRUMENTS
    : S.classFilter === 'fav' ? INSTRUMENTS.filter(i => S.favorites.includes(i.code))
    : byClass(S.classFilter);
  $('#pairStrip').innerHTML = list.map(i => {
    const c = S.tickers[i.code]?.changePct ?? S.scan[i.code]?.changePct;
    const v = S.scan[i.code]?.verdict;
    return `<button class="pchip ${i.code === S.settings.pair ? 'on' : ''}" data-act="pair" data-val="${i.code}">
      ${S.favorites.includes(i.code) ? '<span class="fav">★</span>' : ''}
      <span>${i.name}</span>
      <small class="${dirCls(c)}">${c != null ? pct(c, 1) : (v ? (v === 'LONG' ? 'L' : v === 'SHORT' ? 'S' : 'T') : '—')}</small>
    </button>`;
  }).join('');

  renderBreadth();
  renderGL();
}

function renderBreadth() {
  const vals = INSTRUMENTS.map(i => S.tickers[i.code]?.changePct).filter(v => v != null);
  const up = vals.filter(v => v > 0).length, down = vals.filter(v => v < 0).length;
  const total = vals.length || 1;
  const mid = total - up - down;
  const tone = up > down * 1.5 ? 'risk-on' : down > up * 1.5 ? 'risk-off' : 'campur';
  $('#breadth').innerHTML = `<div class="lbl">
      <span>Breadth pasar · ${vals.length}/40 instrumen ${vals.length ? `· ${tone}` : ''}</span>
      <span><b class="up">${up} hijau</b> / <b class="down">${down} merah</b></span>
    </div>
    <div class="bar"><i class="g" style="width:${(up / total) * 100}%"></i><i class="n" style="width:${(mid / total) * 100}%"></i><i class="r" style="width:${(down / total) * 100}%"></i></div>`;
}

function renderGL() {
  const rows = INSTRUMENTS.map(i => ({ code: i.code, ch: S.tickers[i.code]?.changePct })).filter(r => r.ch != null)
    .sort((a, b) => b.ch - a.ch);
  if (!rows.length) { $('#glStrip').innerHTML = ''; return; }
  const top = rows.slice(0, 3), bot = rows.slice(-3).reverse();
  $('#glStrip').innerHTML = `<span class="dim tiny">▲ Gainer</span>` +
    top.map(r => `<span>${r.code} <b class="up">${pct(r.ch, 1)}</b></span>`).join('') +
    `<span class="dim tiny">▼ Loser</span>` +
    bot.map(r => `<span>${r.code} <b class="down">${pct(r.ch, 1)}</b></span>`).join('');
}

// ---------------------------------------------------------------- panel 1: Data
function rsiLabel(v) {
  if (v == null) return ['—', 'flat'];
  if (v >= 70) return ['Overbought', 'down'];
  if (v <= 30) return ['Oversold', 'up'];
  return ['Netral', 'flat'];
}

function screenerRowsHtml() {
  const rows = Object.entries(S.scan)
    .filter(([, v]) => v.rsi != null)
    .sort((a, b) => a[1].rsi - b[1].rsi);
  if (!rows.length) return '<div class="loading"><span class="spinner"></span> memindai 40 instrumen…</div>';
  return rows.map(([code, v]) => {
    const col = v.rsi <= 30 ? '#16c784' : v.rsi >= 70 ? '#ea3943' : '#f0b90b';
    const vt = v.verdict === 'LONG' ? 'L' : v.verdict === 'SHORT' ? 'S' : 'T';
    return `<div class="pairrow" data-act="pair" data-val="${code}">
      <span class="code">${code}</span>
      <span class="barwrap"><i style="width:${clamp(v.rsi, 0, 100)}%;background:${col}"></i></span>
      <span class="rsi" style="color:${col}">${v.rsi.toFixed(1)}</span>
      <span class="sc ${v.verdict === 'LONG' ? 'up' : v.verdict === 'SHORT' ? 'down' : 'muted'}">${vt}${v.score != null ? (v.score > 0 ? '+' : '') + v.score : ''}</span>
    </div>`;
  }).join('');
}

function refreshScreener() {
  const box = $('#screenerList');
  if (box) box.innerHTML = screenerRowsHtml();
  const cnt = $('#screenerCount');
  if (cnt) cnt.textContent = `${Object.keys(S.scan).length}/40`;
}

function renderData() {
  const i0 = ins();
  const tf = S.settings.chartTF;
  const ind = S.chartInd;
  const ms = marketStatus(i0);
  const chg = S.tickers[i0.code]?.changePct;
  const verdict = S.view;
  const ovTgl = S.settings.indicators;

  const chartCard = `
  <div class="card">
    <div class="card-h">
      <h3>${i0.code} · chart ${tfLabel(tf)}</h3>
      <span class="tag ${ms.open ? 'g' : ''}">${ms.label}</span>
      <span class="hint">${chg != null ? pct(chg) : ''}</span>
    </div>
    <div class="tfrow">
      ${['5m', '15m', '1h', '4h', '1d', '1w'].map(t => `<button class="tfbtn ${t === tf ? 'on' : ''}" data-act="chartTF" data-val="${t}">${tfLabel(t)}</button>`).join('')}
      <span class="countdown" id="cd"><span class="dot"></span> —</span>
    </div>
    <div class="chartwrap">
      <canvas id="chart"></canvas>
      ${ind ? '' : `<div class="chart-empty">${S.loadingPair
        ? '<span class="spinner"></span> memuat candle…'
        : `<b>Chart tidak tersedia</b><div class="tiny dim" style="margin:4px 0 8px">${esc(S.dataError || 'Data candle belum termuat')}</div><button class="btn sm" data-act="retryPair">Muat ulang</button>`}</div>`}
    </div>
    <div class="emalegend">
      <span><i style="background:#f0b90b"></i>EMA20 ${ind ? num(ind.ema20Now, i0.d) : '—'}</span>
      <span><i style="background:#3b82f6"></i>EMA50 ${ind ? num(ind.ema50Now, i0.d) : '—'}</span>
      <span><i style="background:#a855f7"></i>EMA200 ${ind ? num(ind.ema200Now, i0.d) : '—'}</span>
      <span><i style="background:#22d3ee"></i>VWAP ${ind ? num(ind.vwapNow, i0.d) : '—'}</span>
    </div>
    <div class="sep"></div>
    <div class="row"><span class="k">Harga vs EMA20</span><span class="v ${ind ? dirCls(ind.price - (ind.ema20Now || ind.price)) : ''}">${ind && ind.ema20Now ? (ind.price > ind.ema20Now ? 'di atas' : 'di bawah') + ` (${pct(((ind.price - ind.ema20Now) / ind.ema20Now) * 100)})` : '—'}</span></div>
    <div class="row"><span class="k">ATR(14) · persentil</span><span class="v">${ind ? num(ind.atrNow, i0.d) + ' · p' + Math.round(ind.atrPctile) : '—'}</span></div>
    <div class="row"><span class="k">ADX(14) · +DI/−DI</span><span class="v">${ind ? `${num(ind.adxNow, 1)} · ${num(ind.pdiNow, 1)}/${num(ind.mdiNow, 1)}` : '—'}</span></div>
    <div class="row"><span class="k">Pola candle</span><span class="v">${ind?.pattern?.name ? esc(ind.pattern.name) : 'tidak ada pola jelas'}</span></div>
  </div>

  <details class="sub" data-drawer="ind" ${S.drawers.ind ? 'open' : ''} id="indDrawer">
    <summary>25 indikator <span class="tag m">toggle</span><span class="chev">▶</span></summary>
    <div class="body">
      <p class="footnote" style="margin-top:0">Toggle adalah soal keterbacaan chart — yang menentukan skor Verdict adalah penilaian per keluarga, bukan berapa indikator menyala.</p>
      ${IND_GROUPS.map(grp => `
        <div class="hrlabel">${grp.g}</div>
        ${grp.items.map(([key, label]) => `
          <button class="tog" data-act="toggleInd" data-val="${key}" aria-pressed="${ovTgl[key] ? 'true' : 'false'}">
            <span>${label}${['rsi', 'macd', 'stoch', 'rsiDiv', 'willr', 'cci', 'mfi', 'atr', 'adx', 'obv', 'vwap', 'volMa', 'funding', 'oi'].includes(key) ? ' <span class="dim tiny">panel</span>' : ''}</span>
            <span class="sw ${ovTgl[key] ? 'on' : ''}"></span>
          </button>`).join('')}`).join('')}
    </div>
  </details>`;

  const [rlab, rtone] = rsiLabel(ind?.rsiNow);
  const rsiSlope = ind ? ind.rsiNow - (ind.rsi[ind.i - 1] ?? ind.rsiNow) : 0;
  const rsiCard = `
  <div class="card">
    <div class="card-h"><h3>RSI(14)</h3><span class="tag ${rtone === 'down' ? 'r' : rtone === 'up' ? 'g' : 'm'}">${rlab}</span>
      <span class="hint">${tfLabel(tf)} · ${ind ? (rsiSlope > 0.2 ? '↑ menanjak' : rsiSlope < -0.2 ? '↓ menurun' : '→ datar') : ''}</span></div>
    <div style="display:flex;align-items:baseline;gap:10px">
      <b class="mono" style="font-size:26px">${ind ? num(ind.rsiNow, 1) : '—'}</b>
      <span class="small muted">${ind ? (ind.rsiNow >= 70 ? 'jenuh beli — bukan perintah SHORT' : ind.rsiNow <= 30 ? 'jenuh jual — bukan perintah LONG' : 'di zona netral') : ''}</span>
    </div>
    <div class="chartwrap" style="margin-top:6px"><canvas id="rsiMini"></canvas></div>
    <p class="footnote">Baca tiga hal: nilai, label, dan arah perjalanan. RSI 58 yang naik dari 35 bercerita berbeda dengan RSI 58 yang turun dari 78.</p>
  </div>`;

  const scrHtml = screenerRowsHtml();
  const screener = `
  <details class="sub" data-drawer="screener" ${S.drawers.screener ? 'open' : ''}>
    <summary>Screener RSI 1 jam <span class="tag m" id="screenerCount">${Object.keys(S.scan).length}/40</span><span class="chev">▶</span></summary>
    <div class="body">
      <p class="footnote" style="margin-top:0">Urut terendah → tertinggi. Ekstrem di screener adalah undangan menyelidiki, bukan sinyal entry.</p>
      <div class="scrollbox" id="screenerList">${scrHtml}</div>
    </div>
  </details>`;

  const sig = S.signal;
  const signalCard = sig ? `
  <details class="sub" data-drawer="signal" ${S.drawers.signal ? 'open' : ''}>
    <summary>Ringkasan sinyal <span class="tag ${sig.overall === 'BULLISH' ? 'g' : sig.overall === 'BEARISH' ? 'r' : 'm'}">${sig.overall}</span><span class="chev">▶</span></summary>
    <div class="body">
      <div class="grid3" style="margin-bottom:8px">
        <div class="stat"><div class="l">Bullish</div><div class="n up">${sig.bull}</div></div>
        <div class="stat"><div class="l">Bearish</div><div class="n down">${sig.bear}</div></div>
        <div class="stat"><div class="l">Netral</div><div class="n muted">${sig.neutral}</div></div>
      </div>
      <div class="bar" style="height:7px"><i class="g" style="width:${(sig.bull / sig.total) * 100}%"></i><i class="n" style="width:${(sig.neutral / sig.total) * 100}%"></i><i class="r" style="width:${(sig.bear / sig.total) * 100}%"></i></div>
      <div class="sep"></div>
      ${sig.rows.map(r => `<div class="row"><span class="k">${r.name}</span><span class="v ${r.dir > 0 ? 'up' : r.dir < 0 ? 'down' : 'muted'}">${arrow(r.dir)} ${r.note ? esc(r.note) : (r.dir > 0 ? 'bullish' : r.dir < 0 ? 'bearish' : 'netral')}</span></div>`).join('')}
      <p class="footnote">Ringkasan ini menghitung per indikator; Verdict menghitung per keluarga. Yang berlaku untuk membuka posisi adalah Verdict.</p>
    </div>
  </details>` : '';

  // konteks
  const fng = S.fng;
  const fngCard = fng ? (() => {
    const v = fng.now.value;
    const col = v < 25 ? '#ea3943' : v < 45 ? '#f97316' : v < 55 ? '#f0b90b' : v < 75 ? '#84cc16' : '#16c784';
    return `<div class="card">
      <div class="card-h"><h3>Fear &amp; Greed</h3><span class="tag m">di luar skor</span></div>
      <div class="fng">
        <div class="fngdial" style="border-color:${col};color:${col}">${v}</div>
        <div style="flex:1">
          <b style="font-size:13px">${esc(fng.now.label)}</b>
          <div class="tiny dim">7 hari terakhir</div>
          <div class="fnghist">${fng.history.slice().reverse().map(h => {
            const hh = 6 + (h.value / 100) * 18;
            return `<i style="height:${hh}px;background:${h.value < 25 ? '#ea3943' : h.value < 45 ? '#f97316' : h.value < 55 ? '#f0b90b' : h.value < 75 ? '#84cc16' : '#16c784'}" title="${h.value}"></i>`;
          }).join('')}</div>
        </div>
      </div>
      <p class="footnote">Termometer ruangan, bukan tombol entry. Sentimen ekstrem bisa bertahan lama.</p>
    </div>`;
  })() : '';

  const fo = S.fundingDataset;
  const fCard = (i0.cls === 'crypto') ? `<div class="card">
    <div class="card-h"><h3>Funding rate &amp; open interest</h3><span class="tag m">derivatif</span></div>
    ${fo ? `
      <div class="row"><span class="k">Funding rate</span><span class="v ${fo.funding > 0 ? 'down' : 'up'}">${(fo.funding * 100).toFixed(4)}%</span></div>
      <div class="row"><span class="k">Open interest</span><span class="v">${fo.openInterest != null ? num(fo.openInterest, 0) : '—'}</span></div>
      <div class="row"><span class="k">Perubahan OI 8 jam</span><span class="v ${dirCls(fo.oiChangePct)}">${fo.oiChangePct != null ? pct(fo.oiChangePct) : '—'}</span></div>
      <p class="footnote">Funding sangat positif = LONG derivatif menumpuk &amp; membayar mahal → kerumunan rawan dibanting.</p>
    ` : `<div class="empty">Data derivatif tidak tersedia dari jaringan ini.<br>Keluarga volume tetap dihitung dari OBV/VWAP/MFI.</div>`}
  </div>` : '';

  const news = S.news;
  const newsCard = `<div class="card">
    <div class="card-h"><h3>Berita kripto</h3><span class="hint">${news?.items?.length ? news.items.length + ' judul' : (S.contextTried ? 'tidak tersedia' : 'memuat…')}</span></div>
    <div class="news">
      ${news?.items?.length ? news.items.slice(0, 8).map(n => `<div class="newsitem">
        <span class="src">${esc(n.src).slice(0, 11)}</span>
        <a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a>
      </div>`).join('') : '<div class="empty">Berita tidak tersedia (jaringan). Verdict tidak membaca berita.</div>'}
    </div>
    <p class="footnote">Berita adalah konteks kualitatif untuk manusia. Verdict tidak membacanya — itu justru gunanya ditampilkan berdampingan.</p>
  </div>`;

  const cal = S.calendar;
  const todayWIB = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const evs = (cal?.events || []).filter(e => new Date(e.ts + 7 * 3600e3).toISOString().slice(0, 10) === todayWIB)
    .sort((a, b) => a.ts - b.ts).slice(0, 10);
  const calCard = `<div class="card">
    <div class="card-h"><h3>Kalender ekonomi</h3><span class="hint">hari ini · WIB</span></div>
    <div class="cal">
      ${evs.length ? evs.map(e => {
        const d = new Date(e.ts + 7 * 3600e3);
        const imp = /high/i.test(e.impact) ? 'high' : /medium/i.test(e.impact) ? 'medium' : 'low';
        return `<div class="calitem">
          <span class="t">${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}</span>
          <span class="imp ${imp}"></span>
          <span class="ttl">${esc(e.title)}</span>
          <span class="cc">${esc(e.country)}</span>
        </div>`;
      }).join('') : '<div class="empty">Tidak ada event hari ini / kalender tidak terjangkau.</div>'}
    </div>
    <p class="footnote">Event berdampak tinggi memicu blackout ±30 menit pada logika Verdict (gate 4).</p>
  </div>`;

  $('#dataBody').innerHTML = chartCard + rsiCard + screener + signalCard +
    `<div class="hrlabel">Konteks di luar chart</div>` + fCard + fngCard + calCard + newsCard;

  // draw
  const cv = $('#chart');
  if (cv && ind) {
    cv._opts = {
      candles: S.candlesByTF[tf], ind, count: 90, dec: i0.d,
      overlays: {
        ema20: S.settings.indicators.ema20, ema50: S.settings.indicators.ema50, ema200: S.settings.indicators.ema200,
        vwap: S.settings.indicators.vwap, bb: S.settings.indicators.bb, ichimoku: S.settings.indicators.ichimoku,
        pivot: S.settings.indicators.pivot, fib: S.settings.indicators.fib, sr: S.settings.indicators.sr,
        psar: S.settings.indicators.psar, keltner: S.settings.indicators.keltner, donchian: S.settings.indicators.donchian,
      },
      height: 252, label: `${i0.code} ${tfLabel(tf)}`,
    };
    drawChart(cv, cv._opts);
    bindCrosshair(cv);
  }
  const rc = $('#rsiMini');
  if (rc && ind) drawRsiMini(rc, ind.rsi, 56);
}

// ---------------------------------------------------------------- panel 2: Verdict
function verdictClass(v) { return v === 'LONG' ? 'long' : v === 'SHORT' ? 'short' : 'wait'; }

function renderVerdict() {
  const i0 = ins();
  const v = S.view;
  const tf = S.settings.verdictTF;
  const sess = sessionInfo();
  const dist = Object.values(S.scan).reduce((acc, s) => { acc[s.verdict] = (acc[s.verdict] || 0) + 1; return acc; }, {});
  const nScan = Object.keys(S.scan).length;
  const longs = dist.LONG || 0, shorts = dist.SHORT || 0, waits = dist.TUNGGU || 0;
  const share = nScan ? Math.max(longs, shorts) / nScan : 0;
  const brake = share > PAPER.brakeThreshold;

  if (!v) {
    const body = S.dataError
      ? `<div class="empty"><b style="color:var(--short)">Data tidak tersedia</b><br>${esc(S.dataError)}<br><br><button class="btn sm" data-act="retryPair">Muat ulang</button></div>`
      : `<div class="loading"><span class="spinner"></span> menghitung verdict ${i0.code}…</div>`;
    $('#verdictBody').innerHTML = `<div class="card">${body}</div>`;
    return;
  }

  const famRows = Object.keys(FAMILY_LABEL).map(k => {
    const val = v.families[k];
    const cap = FAMILY_CAP[k];
    const w = (Math.abs(val) / cap) * 50;
    const left = val >= 0 ? 50 : 50 - w;
    const notes = (v.familyNotes?.[k] || []).slice(0, 4);
    return `<div class="famrow">
      <div class="famtop"><span>${FAMILY_LABEL[k]}</span><span class="n ${val > 0 ? 'up' : val < 0 ? 'down' : 'muted'}">${val > 0 ? '+' : ''}${val}<span class="dim tiny"> / ${cap}</span></span></div>
      <div class="fambar"><i style="left:${left}%;width:${Math.max(w, 1.5)}%;background:${val > 0 ? '#16c784' : val < 0 ? '#ea3943' : '#5d6877'}"></i><i style="left:50%;width:1px;background:#3a4554"></i></div>
      <div class="famnote">${notes.map(n => `<div>· ${esc(n)}</div>`).join('')}</div>
    </div>`;
  }).join('');

  const gateRows = v.gates.map(g => `<div class="gate ${g.blocked ? 'block' : ''}">
    <span class="num">${g.n}</span>
    <span class="txt"><b>${esc(g.name)}${g.blocked ? ' — MENAHAN' : ''}</b><span>${esc(g.detail)}</span></span>
  </div>`).join('');

  const mtf = v.mtf?.length ? `<div class="mtf">${v.mtf.map(m => `<div class="mtfchip">
      <span>${tfLabel(m.tf)}</span>
      <b class="${m.bias > 0 ? 'up' : m.bias < 0 ? 'down' : 'muted'}">${arrow(m.bias)}</b>
    </div>`).join('')}</div>` : '';

  const waitTypes = {
    netral: ['TUNGGU netral', 'Skor dekat 0 — keluarga saling bertentangan. Pasar belum punya arah.', 'm'],
    lemah: ['TUNGGU lemah', 'Arah mulai terbentuk tapi bukti belum cukup. Pantau run berikutnya.', 'm'],
    tertahan_gate: ['TUNGGU tertahan gate', 'Arah dan kekuatan ada; waktu/harga entry belum layak. Ini TUNGGU paling dekat menjadi LONG/SHORT.', 'r'],
    data_basi: ['TUNGGU data basi', 'Pasar tutup — verdict berasal dari data terakhir. Abaikan sampai pasar buka.', 'r'],
  };
  const wt = v.verdict === 'TUNGGU' ? waitTypes[v.waitType || 'netral'] : null;

  const head = `
  <div class="card">
    <div class="tfrow">
      ${['5m', '15m', '1h', '4h', '1d', '1w'].map(t => `<button class="tfbtn ${t === tf ? 'on' : ''}" data-act="verdictTF" data-val="${t}">${tfLabel(t)}</button>`).join('')}
      <span class="countdown">${tfLabel(tf)} · ${i0.code}</span>
    </div>
    <div class="vhead">
      <div class="vbadge ${verdictClass(v.verdict)}">${v.verdict}</div>
      <div class="vscore"><b class="${v.score > 0 ? 'up' : v.score < 0 ? 'down' : 'muted'}">${v.score > 0 ? '+' : ''}${v.score}</b><span>SKOR −100…+100</span></div>
    </div>
    <div class="gauge"><i style="left:${((v.score + 100) / 200) * 100}%"></i></div>
    <div class="gscale"><span>−100 SHORT</span><span>0</span><span>+100 LONG</span></div>
    ${wt ? `<div class="warn ${wt[2] === 'r' ? 'r' : ''}" style="margin-top:10px"><span>${wt[0]}</span><span class="muted">${wt[1]}</span></div>` : ''}
    <div class="reasons">
      ${v.reasons.map((r, idx) => `<div class="reason ${v.verdict === 'LONG' && idx === 0 ? 'g' : v.verdict === 'SHORT' && idx === 0 ? 'r' : ''}">${esc(r)}</div>`).join('')}
    </div>
    <div class="sep"></div>
    <div class="grid3">
      <div class="stat"><div class="l">Harga</div><div class="n">${num(v.price, i0.d)}</div><div class="s">${pct(S.tickers[i0.code]?.changePct)}</div></div>
      <div class="stat"><div class="l">ATR · persentil</div><div class="n">${num(v.atr, i0.d)}</div><div class="s">p${Math.round(v.atrPctile)}</div></div>
      <div class="stat"><div class="l">ADX · RSI</div><div class="n">${num(v.adx, 0)}/${num(v.rsi, 0)}</div><div class="s">${sess.wibTime}</div></div>
    </div>
    <div class="warn" style="margin-top:8px;color:${sess.tone === 'bad' ? '#ea3943' : sess.tone === 'good' ? '#16c784' : '#8b97a8'};border-color:${sess.tone === 'bad' ? 'rgba(234,57,67,.3)' : 'var(--border)'};background:var(--card2)">
      <span>Jam entry:</span><span>${sess.label}</span>
    </div>
  </div>`;

  const families = `<div class="card">
    <div class="card-h"><h3>Rincian skor konfluensi</h3><span class="tag ${Math.abs(v.score) >= THRESHOLD ? 'g' : 'm'}">Σ ${v.score}</span></div>
    <p class="footnote" style="margin-top:0">Satu suara per keluarga — indikator sejenis yang sepakat memperkuat, bukan menggandakan. Rincian ini berjumlah persis skor utama.</p>
    ${famRows}
  </div>`;

  const gates = `<div class="card">
    <div class="card-h"><h3>Tujuh gate / veto entry</h3><span class="tag ${v.blocked ? 'r' : 'g'}">${v.blocked ? `${v.blockingGates.length} menahan` : 'semua lolos'}</span></div>
    ${gateRows}
    <p class="footnote">Tidak satu pun gate membantah arah analisa — semuanya membantah waktu dan harga entry. LONG yang ditahan gate bukan LONG yang salah; ia LONG yang belum waktunya.</p>
  </div>`;

  const mtfCard = `<div class="card">
    <div class="card-h"><h3>Bias multi-timeframe</h3><span class="hint">HTF: ${tfLabel(v.htfTF || '1d')} ${v.htfBias > 0 ? 'bullish' : v.htfBias < 0 ? 'bearish' : 'netral'}</span></div>
    ${mtf || '<div class="empty">Data MTF belum cukup.</div>'}
    <p class="footnote">Timeframe besar adalah arus sungai, timeframe kecil riak di permukaannya.</p>
  </div>`;

  const setupSummary = v.setup ? `<div class="card">
    <div class="card-h"><h3>The Setup (ringkas)</h3><span class="tag">${v.setup.versionName}</span></div>
    <div class="grid3">
      <div class="stat"><div class="l">Entry</div><div class="n">${num(v.setup.entry, i0.d)}</div><div class="s">${v.setup.status.replace('_', ' ')}</div></div>
      <div class="stat"><div class="l">SL</div><div class="n down">${num(v.setup.sl, i0.d)}</div><div class="s">1R = ${num(v.setup.risk, i0.d)}</div></div>
      <div class="stat"><div class="l">TP3</div><div class="n up">${num(v.setup.tp3, i0.d)}</div><div class="s">${v.setup.rr.tp3.toFixed(2)}R</div></div>
    </div>
    <button class="btn block sm" data-act="goSetup" style="margin-top:8px">Lihat tangga lengkap di The Setup →</button>
  </div>` : '';

  const distCard = `<div class="card">
    <div class="card-h"><h3>Sebaran verdict satu run</h3><span class="hint">${nScan}/40 pair</span></div>
    <div class="grid3" style="margin-bottom:8px">
      <div class="stat"><div class="l">LONG</div><div class="n up">${longs}</div></div>
      <div class="stat"><div class="l">SHORT</div><div class="n down">${shorts}</div></div>
      <div class="stat"><div class="l">TUNGGU</div><div class="n muted">${waits}</div></div>
    </div>
    <div class="bar" style="height:7px"><i class="g" style="width:${nScan ? (longs / nScan) * 100 : 0}%"></i><i class="n" style="width:${nScan ? (waits / nScan) * 100 : 0}%"></i><i class="r" style="width:${nScan ? (shorts / nScan) * 100 : 0}%"></i></div>
    <div class="row" style="margin-top:8px"><span class="k">Satu arah</span><span class="v ${brake ? 'down' : ''}">${(share * 100).toFixed(1)}% ${brake ? '· rem konsentrasi AKTIF (0,5%)' : '· di bawah 70%'}</span></div>
    <p class="footnote">Bila lebih dari 70% verdict satu run searah, posisi BARU di run itu dibuka dengan risiko 0,5% — bukan 1%.</p>
  </div>`;

  $('#verdictBody').innerHTML = head + families + gates + mtfCard + distCard + setupSummary;
}

// ---------------------------------------------------------------- panel 3: The Setup
function renderSetup() {
  const i0 = ins();
  const v = S.view;
  if (!v || !v.setup) {
    const emptyMsg = S.dataError
      ? `Data tidak tersedia — ${esc(S.dataError)}`
      : (v ? 'Verdict TUNGGU — belum ada tangga setup. Level baru digambar setelah arah diputuskan (skor ≥ ' + THRESHOLD + ' dan lolos gate).' : 'menghitung…');
    $('#setupBody').innerHTML = `<div class="card"><div class="empty">${emptyMsg}${S.dataError ? '<br><br><button class="btn sm" data-act="retryPair">Muat ulang</button>' : ''}</div>
      ${v && v.score != null ? `<p class="footnote">Skor sekarang ${v.score > 0 ? '+' : ''}${v.score}. ${v.blocked ? 'Gate masih menahan; tangga akan muncul setelah gate lepas.' : `Butuh |skor| ≥ ${THRESHOLD} untuk LONG/SHORT.`}</p>` : ''}</div>`;
    return;
  }
  const s = v.setup;
  const statusMap = {
    di_dalam: ['Di dalam zona', 'g', 'Entry sesuai rencana — R:R masih berlaku'],
    di_atas: ['Di atas zona', 'r', `Harga sudah ${Math.abs(s.distToZonePct).toFixed(2)}% di atas zona — mengejar untuk LONG`],
    di_bawah: ['Di bawah zona', 'm', `Harga ${Math.abs(s.distToZonePct).toFixed(2)}% di bawah zona — pullback lebih dalam`],
  };
  const [stTxt, stTone, stNote] = statusMap[s.status];

  const tentative = v.verdict === 'TUNGGU';
  const banner = tentative ? `<div class="warn" style="margin-bottom:10px">
      <span>Rencana, bukan perintah</span>
      <span>Verdict masih TUNGGU${v.waitType === 'tertahan_gate' ? ` — gate ${v.blockingGates.map(g => g.n).join(', ')} menahan` : ''}.
      Tangga ini adalah titik di mana setup berlaku bila arah dan gate terpenuhi; jangan dieksekusi sebelum badge Verdict berubah.</span>
    </div>` : '';

  const card = `
  <div class="card">
    ${banner}
    <div class="card-h"><h3>${i0.code} · ${s.side} tangga setup</h3><span class="tag ${s.side === 'LONG' ? 'g' : 'r'}">${s.versionName}</span></div>
    <div class="chartwrap"><canvas id="setupChart"></canvas></div>
    <div class="emalegend">
      <span><i style="background:#f0b90b"></i>Entry</span>
      <span><i style="background:#16c784"></i>TP1–TP3</span>
      <span><i style="background:#ea3943"></i>SL</span>
      <span class="dim">ATR ${num(s.atr, i0.d)}</span>
    </div>
  </div>

  <div class="card">
    <div class="card-h"><h3>Tangga harga</h3><span class="hint">R = jarak entry→SL</span></div>
    <div class="lvl tp"><span class="name">TP3</span><span class="px">${num(s.tp3, i0.d)}</span><span class="rr">+${s.rr.tp3.toFixed(2)}R · ${s.levels[0].atrMult.toFixed(1)}× ATR</span></div>
    <div class="lvl tp"><span class="name">TP2</span><span class="px">${num(s.tp2, i0.d)}</span><span class="rr">+${s.rr.tp2.toFixed(2)}R · ${s.levels[1].atrMult.toFixed(1)}× ATR</span></div>
    <div class="lvl tp"><span class="name">TP1</span><span class="px">${num(s.tp1, i0.d)}</span><span class="rr">+${s.rr.tp1.toFixed(2)}R · ${s.levels[2].atrMult.toFixed(1)}× ATR</span></div>
    <div class="lvl entry"><span class="name">ENTRY</span><span class="px">${num(s.entry, i0.d)}</span><span class="rr">zona ${num(s.zone.low, i0.d)} – ${num(s.zone.high, i0.d)}</span></div>
    <div class="lvl sl"><span class="name">SL</span><span class="px">${num(s.sl, i0.d)}</span><span class="rr">−1,00R · ${s.levels[4].atrMult.toFixed(1)}× ATR</span></div>
    <p class="footnote">Semua level diturunkan dari satu angka ATR yang sama. Diberi entry dan ATR, siapa pun bisa menghitung ulang seluruh tangganya.</p>
  </div>

  <div class="card">
    <div class="card-h"><h3>Jarak ke zona entry</h3><span class="tag ${stTone === 'g' ? 'g' : stTone === 'r' ? 'r' : 'm'}">${stTxt}</span></div>
    <div class="zonecard">
      <div class="zt"><span class="muted">Harga sekarang</span><span class="mono">${num(s.price, i0.d)}</span></div>
      <div class="zt" style="margin-top:4px"><span class="muted">Tengah zona</span><span class="mono">${num(s.entry, i0.d)}</span></div>
      <div class="zv ${Math.abs(s.distToZonePct) < 0.15 ? 'up' : ''}" style="margin-top:6px">${s.distToZonePct >= 0 ? '+' : ''}${s.distToZonePct.toFixed(2)}%</div>
      <div class="tiny dim">${esc(stNote)}</div>
    </div>
    <div class="row" style="margin-top:8px"><span class="k">Alasan zona</span><span class="v small" style="max-width:60%;text-align:right">${esc(s.zoneReason)}</span></div>
    <button class="btn primary block" style="margin-top:10px" data-act="copySetup">Salin setup</button>
    <p class="footnote">Verdict yang benar di harga yang salah tetap bisa merugi. Kartu ini mencegah entry benar-arah-salah-harga.</p>
  </div>

  <details class="sub">
    <summary>Teks setup (untuk disalin) <span class="chev">▶</span></summary>
    <div class="body"><pre class="mono small" style="white-space:pre-wrap;margin:0;color:var(--muted)">${esc(s.setupText)}</pre></div>
  </details>`;

  $('#setupBody').innerHTML = card;
  const cv = $('#setupChart');
  if (cv) {
    cv._opts = {
      candles: S.candlesByTF[S.settings.verdictTF], ind: v.ind, count: 80, dec: i0.d,
      overlays: { ema20: true, ema50: true, vwap: true, sr: true },
      setup: s, height: 268, label: `${i0.code} ${tfLabel(S.settings.verdictTF)} · ${s.side}`,
    };
    drawChart(cv, cv._opts);
    bindCrosshair(cv);
  }
}

// ---------------------------------------------------------------- panel 4: Paper Trading
function renderPaper() {
  const st = paperStats(S.paper);
  const hv = S.tickers;
  const priceByPair = Object.fromEntries(Object.entries(S.scan).map(([k, v]) => [k, v.price]));
  for (const [k, t] of Object.entries(hv)) if (t?.price) priceByPair[k] = t.price;
  const float = S.paper.positions.reduce((a, p) => a + ((priceByPair[p.pair] ?? p.entry) - p.entry) * p.dir * p.qtyOpen, 0);
  const equity = S.paper.balance + float;
  const lastRun = S.paper.lastRun ? new Date(S.paper.lastRun) : null;
  const lastRunTxt = lastRun ? `${String(new Date(lastRun.getTime() + 7 * 3600e3).getUTCHours()).padStart(2, '0')}:${String(new Date(lastRun.getTime() + 7 * 3600e3).getUTCMinutes()).padStart(2, '0')} WIB` : 'belum pernah';
  const lastReport = S.paper.runs[0];
  const brake = lastReport?.brake;

  const ruleRow = `<div class="seg" style="margin-bottom:10px">
    ${['v1', 'v2', 'v3'].map(v => `<button class="${S.paper.ruleVersion === v ? 'on' : ''}" data-act="ruleVersion" data-val="${v}">${v === 'v3' ? 'v3 (default)' : v}</button>`).join('')}
  </div>`;

  const stats = `<div class="card">
    <div class="card-h"><h3>Mesin Paper Trading</h3><span class="tag ${S.paper.ruleVersion === 'v3' ? 'g' : 'm'}">aturan ${S.paper.ruleVersion}</span><span class="hint">tiap 5 menit</span></div>
    ${ruleRow}
    <div class="grid2" style="margin-bottom:8px">
      <div class="stat"><div class="l">Saldo berjalan</div><div class="n">${money(S.paper.balance)}</div><div class="s">modal awal ${money(S.paper.startBalance, 0)}</div></div>
      <div class="stat"><div class="l">Ekuitas</div><div class="n">${money(equity)}</div><div class="s ${dirCls(float)}">mengambang ${money(float)}</div></div>
      <div class="stat"><div class="l">PnL realisasi</div><div class="n ${dirCls(st.realized)}">${money(st.realized)}</div><div class="s">${pct(st.growthPct)} dari modal</div></div>
      <div class="stat"><div class="l">Win rate</div><div class="n">${st.winRate.toFixed(1)}%</div><div class="s">${st.wins} menang / ${st.closed} tutup</div></div>
    </div>
    <div class="row"><span class="k">Aturan risiko</span><span class="v">1% saldo · maks 1 posisi/pair</span></div>
    <div class="row"><span class="k">Run terakhir</span><span class="v">${lastRunTxt} · ${S.paper.history.length} trade tercatat</span></div>
    <div class="row"><span class="k">Run berikutnya</span><span class="v mono" id="nextRun">—</span></div>
    <div class="row"><span class="k">Data siap untuk mesin</span><span class="v ${Object.keys(S.scan).length >= 20 ? '' : 'down'}">${Object.keys(S.scan).length}/40 pair</span></div>
    <div class="row"><span class="k">Rem konsentrasi</span><span class="v ${brake ? 'down' : 'muted'}">${brake ? 'AKTIF — risiko 0,5%' : 'tidak aktif'}</span></div>
    ${lastReport ? `<div class="row"><span class="k">Sebaran run terakhir</span><span class="v">${lastReport.longs}L / ${lastReport.shorts}S / ${lastReport.waits}T</span></div>` : ''}
    <div style="display:flex;gap:8px;margin-top:10px">
      <button class="btn primary" style="flex:1" data-act="runEngine" ${S.paperBusy ? 'disabled' : ''}>${S.paperBusy ? 'Menjalankan…' : 'Jalankan mesin sekarang'}</button>
      <button class="btn sm" data-act="resetPaper">Reset</button>
    </div>
    <p class="footnote">Mesin berjalan otomatis selama aplikasi terbuka dan mengejar run tertinggal saat dibuka kembali. Sizing: kuantitas = risiko $ ÷ jarak entry–SL.</p>
  </div>`;

  const posRows = S.paper.positions.map(p => {
    const px = priceByPair[p.pair] ?? p.entry;
    const upnl = (px - p.entry) * p.dir * p.qtyOpen;
    const prog = p.dir > 0 ? (px - p.entry) / (p.tp1 - p.entry) : (p.entry - px) / (p.entry - p.tp1);
    return `<div class="pos">
      <div class="posto">
        <span class="side ${p.dir > 0 ? 'long' : 'short'}">${p.dir > 0 ? 'LONG' : 'SHORT'}</span>
        <b>${p.pair}</b>
        ${p.kind !== 'main' ? `<span class="badge-mode">${p.kind === 'recovery_counter' ? 'COUNTER 55%' : 'RE-ENTRY 45%'}</span>` : ''}
        ${p.beMoved ? '<span class="tag m">BE</span>' : ''}
        <span class="mono ${dirCls(upnl)}" style="margin-left:auto">${money(upnl)}</span>
      </div>
      <div class="posnums">
        <span>entry <b>${num(p.entry, p.dec)}</b></span>
        <span>SL <b>${num(p.sl, p.dec)}</b></span>
        <span>TP1 <b>${num(p.tp1, p.dec)}</b></span>
        <span>risiko <b>${money(p.riskAmount)}</b></span>
        <span>qty <b>${num(p.qtyOpen, 4)}</b></span>
      </div>
      <div class="bar" style="height:3px;margin-top:6px"><i class="g" style="width:${clamp(prog * 100, 0, 100)}%"></i></div>
    </div>`;
  }).join('') || '<div class="empty">Tidak ada posisi terbuka.</div>';

  const groups = groupHistoryByPair(S.paper);
  const histRows = groups.map(g => {
    const open = !!S.openAcc[g.pair];
    const rows = g.trades.slice(0, 25).map(h => {
      const d = new Date(h.closedAt + 7 * 3600e3);
      const mins = Math.max(1, Math.round((h.durationMs || 0) / 60000));
      return `<div class="row" style="font-size:11px">
        <span class="k mono">${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} · <span class="${h.dir > 0 ? 'up' : 'down'}">${h.dir > 0 ? 'L' : 'S'}</span> ${h.result} · ${mins}m</span>
        <span class="v ${dirCls(h.pnl)}">${money(h.pnl)} <span class="dim">${(h.rMultiple || 0).toFixed(2)}R</span></span>
      </div>`;
    }).join('');
    return `<div class="acc ${open ? 'open' : ''}">
      <div class="acc-h" data-act="acc" data-val="${g.pair}">
        <b>${g.pair}</b><span class="dim tiny">${g.trades.length} trade</span>
        <span class="pnl ${dirCls(g.pnl)}">${money(g.pnl)}</span><span class="chev">▾</span>
      </div>
      <div class="acc-b">${rows}</div>
    </div>`;
  }).join('') || '<div class="empty">Belum ada trade tertutup. Jalankan mesin atau tunggu run otomatis.</div>';

  const notes = (S.paper.notifications || []).slice(0, 8).map(n => {
    const d = new Date(n.at + 7 * 3600e3);
    return `<div class="row" style="font-size:11px;align-items:flex-start">
      <span class="k mono" style="flex:0 0 38px">${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}</span>
      <span class="v" style="font-family:var(--sans);font-weight:400;text-align:left;flex:1;color:var(--muted)">${esc(n.text)}</span>
    </div>`;
  }).join('');

  $('#paperBody').innerHTML = stats +
    `<div class="card"><div class="card-h"><h3>Posisi terbuka</h3><span class="tag m">${S.paper.positions.length}</span></div>${posRows}</div>` +
    `<div class="card"><div class="card-h"><h3>Riwayat per pair</h3><span class="hint">klik baris untuk buka</span></div>${histRows}
      <p class="footnote">Win rate saja menipu: satu TP3 besar ≈ +2,67R melawan banyak SL ≈ −1R. Audit PnL dan R per pair, bukan persen menang.</p></div>` +
    (notes ? `<div class="card"><div class="card-h"><h3>Catatan peristiwa</h3><span class="hint">tersimpan di server lokal</span></div>${notes}</div>` : '');
}

// ---------------------------------------------------------------- panel 5: Own Simulation
function ownCalcBlock() {
  const i0 = ins();
  const v = S.view;
  const atr = v?.atr ?? S.scan[i0.code]?.atr;
  const price = v?.price ?? S.scan[i0.code]?.price;
  const dir = S.ownForm.dir ?? (v?.verdict === 'SHORT' ? -1 : 1);
  const entry = S.ownForm.manual && S.ownForm.entry ? S.ownForm.entry : price;
  const mode = S.own.mode;
  const pctVal = mode === 'risk' ? S.own.pctRisk : S.own.pctAlloc;
  if (!entry || !atr) return `<div class="warn">Data ATR/harga belum tersedia untuk pair ini.</div>`;
  const prev = ownPreview({ capital: S.own.capital, mode, pct: pctVal, price: entry, atr, dir, dec: i0.d });
  return `
  <div class="sep"></div>
  <div class="grid2">
    <div class="stat"><div class="l">Risiko ke SL</div><div class="n down">${money(prev.riskAmount)}</div><div class="s">jarak SL ${prev.slDistPct.toFixed(2)}%</div></div>
    <div class="stat"><div class="l">Alokasi / notional</div><div class="n ${prev.warnOverCapital ? 'down' : ''}">${money(prev.alloc)}</div><div class="s">${prev.allocPct.toFixed(1)}% modal</div></div>
    <div class="stat"><div class="l">Kuantitas</div><div class="n">${num(prev.qty, 4)}</div><div class="s">spot 1×</div></div>
    <div class="stat"><div class="l">SL</div><div class="n">${num(prev.sl, i0.d)}</div><div class="s">TP1 ${num(prev.tp1, i0.d)}</div></div>
  </div>
  <div class="row"><span class="k">TP2 / TP3</span><span class="v">${num(prev.tp2, i0.d)} / ${num(prev.tp3, i0.d)} · ${prev.rr.tp3.toFixed(2)}R</span></div>
  ${prev.warnOverCapital ? `<div class="warn r">Alokasi melebihi modal (${prev.allocPct.toFixed(1)}% modal). Bukan error rumus: jarak SL sempit membuat alokasi membesar. Turunkan % risiko bila tidak nyaman.</div>` : ''}
  <button class="btn primary block" style="margin-top:10px" data-act="ownStart">Mulai Simulasi</button>`;
}

function renderOwn() {
  const i0 = ins();
  const v = S.view;
  const price = v?.price ?? S.scan[i0.code]?.price;
  const dir = S.ownForm.dir ?? (v?.verdict === 'SHORT' ? -1 : 1);
  const entry = S.ownForm.manual && S.ownForm.entry ? S.ownForm.entry : price;
  const st = ownStats(S.own);
  const mode = S.own.mode;
  const pctVal = mode === 'risk' ? S.own.pctRisk : S.own.pctAlloc;

  const form = `<div class="card">
    <div class="card-h"><h3>Simulasi manual</h3><span class="tag i">modal sendiri</span><span class="hint">tabel terpisah dari Paper</span></div>
    <div class="inputrow"><label>Modal trading</label><input type="number" id="ownCapital" value="${S.own.capital}" min="1" step="10" inputmode="decimal"></div>
    <div class="inputrow"><label>Pair</label><input type="text" value="${i0.code}" readonly></div>
    <div class="inputrow"><label>Harga entry</label>
      <input type="number" id="ownEntry" value="${entry ? entry.toFixed(i0.d) : ''}" step="any" inputmode="decimal">
      <button class="btn sm" data-act="ownAuto">auto</button>
    </div>
    <div class="inputrow"><label>Arah</label>
      <div class="seg" style="flex:1">
        <button class="${dir > 0 ? 'on' : ''}" data-act="ownDir" data-val="1">LONG</button>
        <button class="${dir < 0 ? 'on' : ''}" data-act="ownDir" data-val="-1">SHORT</button>
      </div>
    </div>
    <div class="inputrow"><label>Mode ukuran</label>
      <div class="seg" style="flex:1">
        <button class="${mode === 'alloc' ? 'on' : ''}" data-act="ownMode" data-val="alloc">Alokasi %</button>
        <button class="${mode === 'risk' ? 'on' : ''}" data-act="ownMode" data-val="risk">Risiko %</button>
      </div>
    </div>
    <div class="inputrow"><label>${mode === 'risk' ? 'Risiko' : 'Alokasi'} modal %</label>
      <input type="number" id="ownPct" value="${pctVal}" min="0.1" max="100" step="0.1" inputmode="decimal"></div>
    <div id="ownPreview">${ownCalcBlock()}</div>
    <p class="footnote">Mode Risiko mengunci besarnya kerugian; mode Alokasi mengunci besarnya notional. Yang dirasakan saat SL tersentuh hanya yang pertama.</p>
  </div>`;

  const openSims = S.own.sims.map(s2 => {
    const px = S.tickers[s2.pair]?.price ?? s2.price ?? s2.entry;
    const pnl = (px - s2.entry) * s2.dir * s2.qty;
    return `<div class="pos">
      <div class="posto">
        <span class="side ${s2.dir > 0 ? 'long' : 'short'}">${s2.dir > 0 ? 'LONG' : 'SHORT'}</span>
        <b>${s2.pair}</b>
        <span class="badge-mode">${s2.mode === 'risk' ? `risiko ${s2.pct}%` : `alokasi ${s2.pct}%`}</span>
        <span class="mono ${dirCls(pnl)}" style="margin-left:auto">${money(pnl)}</span>
      </div>
      <div class="posnums">
        <span>entry <b>${num(s2.entry, s2.dec)}</b></span>
        <span>SL <b>${num(s2.sl, s2.dec)}</b></span>
        <span>TP1 <b>${num(s2.tp1, s2.dec)}</b></span>
        <span>notional <b>${money(s2.notional)}</b></span>
        <span>risiko <b>${money(s2.riskAmount)}</b></span>
      </div>
      <button class="btn sm" style="margin-top:6px" data-act="ownClose" data-val="${s2.id}">Tutup manual</button>
    </div>`;
  }).join('') || '<div class="empty">Belum ada simulasi berjalan.</div>';

  const hist = S.own.history.slice(0, 20).map(h => {
    const d = new Date(h.closedAt + 7 * 3600e3);
    return `<div class="row" style="font-size:11px">
      <span class="k mono">${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} · ${h.pair} <span class="${h.dir > 0 ? 'up' : 'down'}">${h.dir > 0 ? 'L' : 'S'}</span> · ${h.result}</span>
      <span class="v ${dirCls(h.pnl)}">${money(h.pnl)} <span class="dim">${h.mode === 'risk' ? `r${h.pct}%` : `a${h.pct}%`}</span></span>
    </div>`;
  }).join('') || '<div class="empty">Belum ada simulasi selesai.</div>';

  $('#ownBody').innerHTML = form +
    `<div class="card"><div class="card-h"><h3>Berjalan</h3><span class="tag m">${S.own.sims.length}</span><span class="hint">mengambang ${money(st.float)}</span></div>${openSims}</div>` +
    `<div class="card"><div class="card-h"><h3>Total Own Simulation</h3><span class="hint">${st.closed} tutup · ${st.wins} menang</span></div>
      <div class="grid3" style="margin-bottom:8px">
        <div class="stat"><div class="l">PnL total</div><div class="n ${dirCls(st.pnl)}">${money(st.pnl)}</div></div>
        <div class="stat"><div class="l">Win rate</div><div class="n">${st.winRate.toFixed(0)}%</div></div>
        <div class="stat"><div class="l">Modal</div><div class="n">${money(S.own.capital, 0)}</div></div>
      </div>
      ${hist}
    </div>`;
}

function updateOwnPreview() {
  const el = $('#ownPreview');
  if (el) el.innerHTML = ownCalcBlock();
}

function bindCrosshair(canvas) {
  if (canvas._bound) return;
  canvas._bound = true;
  let raf = 0;
  let lastIdx = null;
  const paint = (clientX) => {
    const g = canvas._geom;
    if (!g || !canvas._opts) return;
    const rect = canvas.getBoundingClientRect();
    const idx = Math.round(clamp((clientX - rect.left - g.padL) / g.cw - 0.5, 0, g.n - 1));
    if (idx === lastIdx) return; // hanya gambar ulang bila candle yang disorot berubah
    lastIdx = idx;
    canvas._cross = idx;
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; if (canvas._opts) drawChart(canvas, canvas._opts); });
  };
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return; // jangan redraw saat jari menggulir halaman
    paint(e.clientX);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') paint(e.clientX);
  });
  canvas.addEventListener('pointerleave', () => {
    if (canvas._cross == null) { lastIdx = null; return; }
    canvas._cross = null;
    lastIdx = null;
    if (canvas._opts) drawChart(canvas, canvas._opts);
  });
}

// ---------------------------------------------------------------- data loading
let loadSeq = 0;

async function loadPair(force = false) {
  const seq = ++loadSeq;
  const i0 = ins();
  const tfV = S.settings.verdictTF;
  if (S.candlesPair !== i0.code) { S.candlesByTF = {}; S.candlesPair = i0.code; }

  // status memuat dipasang SEBELUM menunggu jaringan: jangan pernah menampilkan
  // verdict pair lama di bawah nama pair baru.
  S.loadingPair = true;
  S.view = null;
  S.chartInd = null;
  S.signal = null;
  S.dataError = null;
  S.fundingDataset = S.funding[i0.code] || null;
  renderPairBar(); renderData(); renderVerdict(); renderSetup(); renderOwn();

  const need = [...new Set([S.settings.chartTF, tfV, htfFor(tfV), ...(MTF_SET[tfV] || [])])];
  const map = { ...S.candlesByTF };
  await Promise.all(need.map(async (t) => {
    if (!force && map[t]) return;
    const r = await withTimeout(P.fetchCandles(i0, t), 14000);
    if (r && r.candles && r.candles.length) map[t] = r.candles;
  }));
  if (seq !== loadSeq) return; // pair sudah diganti saat menunggu → buang hasil usang
  S.candlesByTF = map;

  const ms = marketStatus(i0);
  const ctx = {
    htfTF: htfFor(tfV),
    nowMs: Date.now(),
    funding: S.funding[i0.code]?.funding ?? null,
    oiChangePct: S.funding[i0.code]?.oiChangePct ?? null,
    blackout: P.blackoutCheck(S.calendar, i0.cls === 'crypto' ? 'USD' : i0.base, Date.now()),
  };
  const v = computeVerdict({
    candlesByTF: map, tf: tfV, pair: i0.code, instrument: i0, ctx,
    ruleVersion: S.paper.ruleVersion, mtfSet: MTF_SET[tfV], marketOpen: ms.open,
    staleReason: `${ms.label} — verdict memakai data terakhir`,
  });

  if (v.ok) {
    S.view = v;
  } else {
    S.view = null;
    const label = tfLabel(tfV);
    S.dataError = `Candle ${label} ${i0.code} tidak bisa dimuat. Sumber data tidak menjawab, atau instrumen ini tidak menyediakan timeframe ${label}. Coba lagi atau pilih pair/timeframe lain.`;
  }
  S.chartInd = map[S.settings.chartTF] ? computeIndicators(map[S.settings.chartTF]) : null;
  S.signal = S.chartInd ? signalSummary(S.chartInd, { htfBias: v.ok ? v.htfBias : 0 }) : null;
  S.loadingPair = false;

  if (i0.cls === 'crypto' && !S.funding[i0.code]) {
    P.fetchFundingOI(i0.code).then((d) => {
      if (!d) { S.fundingDataset = null; return; }
      S.funding[i0.code] = d;
      if (S.candlesPair !== i0.code) return;
      S.fundingDataset = d;
      loadPair(true);
    });
  }
  store.saveSettings({ pair: i0.code, chartTF: S.settings.chartTF, verdictTF: tfV });

  renderPairBar();
  renderData();
  renderVerdict();
  renderSetup();
  renderOwn();
}

// pindai 40 instrumen (screener + sebaran + mesin)
async function scanAll() {
  if (S.scanning) return;
  S.scanning = true;
  const order = [...byClass('crypto'), ...byClass('forex'), ...byClass('gold'), ...byClass('idx')];
  const queue = [...order];
  let done = 0;
  const worker = async () => {
    while (queue.length) {
      const i0 = queue.shift();
      await withTimeout(scanOne(i0), 12000); // satu pair tidak boleh menahan seluruh pindai
      done++;
      if (done % 5 === 0) { renderPairBar(); refreshScreener(); }
    }
  };
  // batas waktu keseluruhan: pemindaian SELALU selesai, sehingga mesin paper tetap bisa jalan
  await Promise.race([
    Promise.all(Array.from({ length: 5 }, worker)),
    new Promise((r) => setTimeout(r, 40000)),
  ]);
  S.scanning = false;
  S.scanAt = Date.now();
  renderPairBar();
  renderData();
  renderVerdict();
  maybeRunEngine();
}

async function scanOne(i0) {
  const tf = i0.cls === 'idx' ? '1d' : '1h';
  const htf = i0.cls === 'idx' ? '1w' : '1d';
  const [a, b] = await Promise.all([P.fetchCandles(i0, tf), P.fetchCandles(i0, htf)]);
  if (!a || a.candles.length < 60) return;
  const candlesByTF = { [tf]: a.candles, [htf]: b?.candles };
  const v = computeVerdict({
    candlesByTF, tf, pair: i0.code, instrument: i0,
    ctx: { htfTF: htf, nowMs: Date.now(), funding: S.funding[i0.code]?.funding ?? null, oiChangePct: S.funding[i0.code]?.oiChangePct ?? null, blackout: P.blackoutCheck(S.calendar, i0.cls === 'crypto' ? 'USD' : i0.base, Date.now()) },
    ruleVersion: S.paper.ruleVersion, marketOpen: true,
  });
  if (!v.ok) return;
  S.scan[i0.code] = {
    price: v.price, atr: v.atr, verdict: v.verdict, score: v.score, rsi: v.rsi,
    changePct: S.tickers[i0.code]?.changePct ?? null,
    candles: a.candles.slice(0, -1).slice(-72), dec: i0.d, ts: Date.now(), tf,
  };
}

async function loadTickers() {
  await P.fetchTickerBatch(INSTRUMENTS, (code, t) => { S.tickers[code] = t; });
  renderPairBar();
}

async function loadContext() {
  const [fng, cal, news] = await Promise.all([P.fetchFearGreed(), P.fetchCalendar(), P.fetchNews()]);
  if (fng) S.fng = fng;
  if (cal && cal.events?.length) S.calendar = cal;
  if (news && news.items?.length) S.news = news;
  S.contextTried = true;
  renderData();
}

// ---------------------------------------------------------------- engine
function buildMarket() {
  const market = {};
  const sess = sessionInfo();
  for (const i0 of INSTRUMENTS) {
    const sc = S.scan[i0.code];
    if (!sc) continue;
    market[i0.code] = {
      price: sc.price, atr: sc.atr, verdict: sc.verdict, score: sc.score,
      candles: sc.candles, dec: i0.d, sessionWIB: sess.window,
    };
  }
  return market;
}

async function maybeRunEngine(force = false) {
  if (S.paperBusy) return;
  const now = Date.now();
  const due = now - (S.paper.lastRun || 0) >= PAPER.runMs;
  if (!force && !due) return;
  const market = buildMarket();
  const minPairs = force ? 10 : 20;
  if (Object.keys(market).length < minPairs) return; // tunggu pindaian cukup
  S.paperBusy = true;
  renderPaper();
  try {
    const report = cyclePaper(S.paper, market, { now, ruleVersion: S.paper.ruleVersion });
    savePaper();
    renderPaper();
    if (force) toast(`Run selesai: buka ${report.opened.length}, tutup ${report.closed.length}`);
  } finally {
    S.paperBusy = false;
    renderPaper();
  }
}

async function resetPaper() {
  const ok = await askConfirm(
    'Reset Paper Trading?',
    'Saldo kembali ke $1.000, seluruh posisi terbuka ditutup paksa, dan riwayat trade dihapus. Own Simulation tidak ikut terhapus.',
    'Ya, reset',
  );
  if (!ok) return;
  const ruleVersion = S.paper.ruleVersion;
  S.paper = ensurePaperState(null, ruleVersion);
  savePaper();
  renderPaper();
  toast('Paper Trading direset ke $1.000');
}

// ---------------------------------------------------------------- own sim ticks
function tickOwn() {
  const prices = {};
  for (const [code, s] of Object.entries(S.scan)) prices[code] = s.price;
  for (const [code, t] of Object.entries(S.tickers)) if (t?.price) prices[code] = t.price;
  const candles = {};
  for (const sim of S.own.sims) {
    const sc = S.scan[sim.pair];
    if (sc?.candles?.length) candles[sim.pair] = sc.candles;
    if (sim.pair === S.settings.pair && S.candlesByTF[S.settings.chartTF]) candles[sim.pair] = S.candlesByTF[S.settings.chartTF];
  }
  const closed = tickSims(S.own, prices, candles);
  if (closed.length) { saveOwn(); renderOwn(); }
}

// ---------------------------------------------------------------- events
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const { act, val } = t.dataset;
  switch (act) {
    case 'class': S.classFilter = val; renderPairBar(); break;
    case 'pair':
      S.settings.pair = val;
      S.ownForm = { dir: null, entry: null, manual: false };
      loadPair();
      break;
    case 'fav': {
      S.favorites = store.toggleFavorite(val);
      renderPairBar();
      break;
    }
    case 'chartTF': S.settings.chartTF = val; store.saveSettings({ chartTF: val }); loadPair(); break;
    case 'verdictTF': S.settings.verdictTF = val; store.saveSettings({ verdictTF: val }); loadPair(); break;
    case 'toggleInd': {
      S.settings.indicators = { ...S.settings.indicators, [val]: !S.settings.indicators[val] };
      store.saveSettings({ indicators: S.settings.indicators });
      renderData();
      break;
    }
    case 'acc': S.openAcc = { ...S.openAcc, [val]: !S.openAcc[val] }; renderPaper(); break;
    case 'copySetup': {
      const txt = S.view?.setup?.setupText;
      if (!txt) return toast('Belum ada setup untuk disalin');
      copyText(txt).then((ok) => toast(ok ? 'Setup disalin ke clipboard' : 'Clipboard tidak tersedia di perangkat ini'));
      break;
    }
    case 'goSetup': scrollToPanel('setup'); break;
    case 'ruleVersion':
      S.paper.ruleVersion = val; savePaper(); renderPaper(); loadPair();
      toast(`Aturan ${val} dipilih`);
      break;
    case 'retryPair': loadPair(true); break;
    case 'runEngine': maybeRunEngine(true); break;
    case 'resetPaper': resetPaper(); break;
    case 'ownMode': S.own.mode = val; saveOwn(); renderOwn(); break;
    case 'ownDir': S.ownForm.dir = Number(val); renderOwn(); break;
    case 'ownAuto': S.ownForm.manual = false; S.ownForm.entry = null; renderOwn(); break;
    case 'ownStart': {
      const v = S.view; const i0 = ins();
      const atr = v?.atr; const price = S.ownForm.manual && S.ownForm.entry ? S.ownForm.entry : v?.price;
      if (!atr || !price) return toast('Data harga/ATR belum siap');
      const dir = S.ownForm.dir ?? (v?.verdict === 'SHORT' ? -1 : 1);
      startSim(S.own, { pair: i0.code, dir, entry: price, atr, dec: i0.d, verdict: v?.verdict, score: v?.score });
      saveOwn(); renderOwn();
      toast('Simulasi dimulai');
      break;
    }
    case 'ownClose': {
      const sim = S.own.sims.find(s => s.id === val);
      if (!sim) return;
      const px = S.tickers[sim.pair]?.price ?? sim.price ?? sim.entry;
      closeSim(S.own, sim, px, 'MANUAL');
      saveOwn(); renderOwn();
      toast(`Ditutup manual @ ${num(px, sim.dec)}`);
      break;
    }
    default: break;
  }
});

document.addEventListener('input', (e) => {
  const id = e.target.id;
  if (id === 'ownCapital') { S.own.capital = Number(e.target.value) || 0; saveOwn(); updateOwnPreview(); }
  if (id === 'ownPct') {
    const v = Number(e.target.value) || 0;
    if (S.own.mode === 'risk') S.own.pctRisk = v; else S.own.pctAlloc = v;
    saveOwn(); updateOwnPreview();
  }
  if (id === 'ownEntry') {
    S.ownForm.manual = true;
    S.ownForm.entry = Number(e.target.value) || null;
    updateOwnPreview();
  }
});

function scrollToPanel(id) {
  const el = $('#panel-' + id);
  if (!el) return;
  const topH = $('.topbar')?.getBoundingClientRect().height || 56;
  const navH = $('#jumpnav')?.getBoundingClientRect().height || 46;
  const y = Math.max(0, el.getBoundingClientRect().top + window.scrollY - topH - navH - 6);
  const before = window.scrollY;
  try { window.scrollTo({ top: y, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, y); }
  // Jaring pengaman: sebagian WebView mengabaikan behavior:'smooth' tanpa error.
  setTimeout(() => {
    if (Math.abs(window.scrollY - before) < 8 && Math.abs(window.scrollY - y) > 8) window.scrollTo(0, y);
  }, 280);
}

$('#jumpnav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]');
  if (!b) return;
  scrollToPanel(b.dataset.go);
  [...document.querySelectorAll('.jbtn')].forEach(x => x.classList.toggle('on', x === b));
});

$('#btnRefresh').addEventListener('click', async (e) => {
  e.currentTarget.classList.add('spin');
  await Promise.all([loadTickers(), loadPair(true)]);
  await loadContext();
  await scanAll();
  e.currentTarget.classList.remove('spin');
  toast('Data dimuat ulang');
});

$('#btnFav').addEventListener('click', () => {
  const cur = S.favorites.includes(S.settings.pair);
  S.favorites = store.toggleFavorite(S.settings.pair);
  renderPairBar();
  toast(cur ? `${S.settings.pair} dilepas dari favorit` : `${S.settings.pair} ditandai favorit ★`);
});
$('#btnPairPicker').addEventListener('click', () => {
  S.classFilter = S.classFilter === 'fav' ? 'all' : 'fav';
  renderPairBar();
});

// scroll spy
const sections = ['data', 'verdict', 'setup', 'paper', 'own'];
const spy = new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (en.isIntersecting) {
      const id = en.target.id.replace('panel-', '');
      [...document.querySelectorAll('.jbtn')].forEach(b => b.classList.toggle('on', b.dataset.go === id));
    }
  }
}, { rootMargin: '-30% 0px -60% 0px' });
sections.forEach(s => { const el = $('#panel-' + s); if (el) spy.observe(el); });

// simpan status buka/tutup sub-panel supaya tidak menutup sendiri saat data diperbarui
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!d || d.tagName !== 'DETAILS' || !d.dataset.drawer) return;
  S.drawers = { ...S.drawers, [d.dataset.drawer]: d.open };
}, true);

// resize → redraw
let rt = null;
window.addEventListener('resize', () => {
  clearTimeout(rt);
  rt = setTimeout(() => { syncTopbarHeight(); renderData(); renderSetup(); }, 180);
});

function syncTopbarHeight() {
  const h = $('.topbar')?.getBoundingClientRect().height || 56;
  document.documentElement.style.setProperty('--topbar-h', Math.round(h) + 'px');
}

// ---------------------------------------------------------------- boot
(async function boot() {
  renderPairBar();
  renderData();
  renderVerdict();
  renderSetup();
  renderPaper();
  renderOwn();
  tickClock();
  setInterval(tickClock, 1000);

  window.__S = S;
  syncTopbarHeight();
  window.__runEngine = () => maybeRunEngine(true);
  // konteks (berita, kalender, F&G) paralel — jangan menunggu pindai 40 pair selesai
  loadContext();
  await loadPair();
  loadTickers();
  await scanAll();
  tickOwn();

  setInterval(() => maybeRunEngine(), 60 * 1000);
  setInterval(() => { if (Date.now() - S.scanAt > 4.5 * 60e3) scanAll(); }, 60 * 1000);
  setInterval(() => loadContext(), 5 * 60 * 1000);
  setInterval(() => loadTickers().then(() => renderPairBar()), 3 * 60 * 1000);
  setInterval(tickOwn, 30 * 1000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { tickClock(); loadPair(true); scanAll(); tickOwn(); }
  });
})();
