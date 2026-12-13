(() => {
const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const f2 = n => Number(n).toFixed(2);
const card = 'bg-white dark:bg-[#1e293b] rounded-xl border border-slate-200 dark:border-slate-700';
const field = 'px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs';

// History grouped once per data change, so lists and previews are instant.
let cacheFor, cache;
function history() {
  if (cacheFor !== stockHistoryRows) {
    cacheFor = stockHistoryRows; cache = new Map();
    for (const r of stockHistoryRows) {
      if (/^(00DSEGEN|DSEX|DS30|DSES)$|^\d+_/.test(r.ticker)) continue;
      if (!cache.has(r.ticker)) cache.set(r.ticker, []);
      cache.get(r.ticker).push(r);
    }
    cache.forEach(a => a.sort((x, y) => x.date.localeCompare(y.date)));
  }
  return cache;
}

function draw(cv, rows) {
  const w = cv.clientWidth, h = cv.clientHeight, d = devicePixelRatio || 1;
  cv.width = w * d; cv.height = h * d;
  const g = cv.getContext('2d'); g.scale(d, d);
  const hi = Math.max(...rows.map(r => r.high)), lo = Math.min(...rows.map(r => r.low));
  const vm = Math.max(...rows.map(r => r.volume)) || 1, step = (w - 44) / rows.length;
  const y = p => 6 + (hi - p) / (hi - lo || 1) * (h - 60);
  g.font = '10px sans-serif'; g.fillStyle = '#94a3b8';
  [hi, (hi + lo) / 2, lo].forEach(p => g.fillText(f2(p), w - 38, y(p) + 3));
  let month = '';
  rows.forEach((r, i) => {
    const x = i * step + step / 2;
    const m = new Date(r.date).toLocaleString('en', { month: 'short' });
    g.fillStyle = '#94a3b8'; if (m !== month && i) g.fillText(m, x, h - 2); month = m;
    g.fillStyle = r.close >= r.open ? '#0a9d55' : '#e11d24';
    g.fillRect(x, y(r.high), 1, Math.max(1, y(r.low) - y(r.high)));
    g.fillRect(x - step * .32, y(Math.max(r.open, r.close)), Math.max(1, step * .64), Math.max(1, Math.abs(y(r.open) - y(r.close))));
    g.globalAlpha = .35; const vh = r.volume / vm * 30; g.fillRect(x - step * .32, h - 14 - vh, Math.max(1, step * .64), vh); g.globalAlpha = 1;
  });
}

// Replaces the old hover preview: canvas drawing from saved data.
const asked = new Set();
window.showHoldingHoverChart = function show(symbol, ev) {
  const box = $('holding-hover-chart'), all = history().get(symbol) || [];
  const since = all.length ? new Date(Date.parse(all.at(-1).date) - 92 * 864e5).toISOString().slice(0, 10) : '';
  const rows = all.filter(r => r.date >= since);
  holdingHoverSymbol = symbol;
  box.classList.remove('hidden');
  box.style.width = '380px';
  box.style.left = Math.max(8, Math.min(ev.clientX + 14, innerWidth - 390)) + 'px';
  box.style.top = Math.max(8, Math.min(ev.clientY + 14, innerHeight - 290)) + 'px';
  const last = rows.at(-1), prev = rows.at(-2) || last;
  $('holding-hover-symbol').textContent = symbol;
  $('holding-hover-price').textContent = last ? last.date : '';
  $('holding-hover-candle').innerHTML = '<canvas style="width:100%;height:100%"></canvas>';
  $('holding-hover-status').textContent = last ? '' : 'No saved history for this stock yet.';
  older(symbol, ev);
  if (!last) { $('holding-hover-meta').textContent = ''; return; }
  const ch = last.close - prev.close;
  $('holding-hover-meta').innerHTML = `O <b>${f2(last.open)}</b> H <b>${f2(last.high)}</b> L <b>${f2(last.low)}</b> C <b>${f2(last.close)}</b> V <b>${f2(last.volume / 1e5)} lac</b> <b style="color:${ch < 0 ? '#e11d24' : '#0a9d55'}">${ch >= 0 ? '+' : ''}${f2(ch)} (${f2(ch / prev.close * 100)}%)</b>`;
  draw($('holding-hover-candle').firstChild, rows);
};
// If less than 3 months is saved, fetch the older days once and redraw.
async function older(symbol, ev) {
  const a = history().get(symbol) || [];
  if (asked.has(symbol) || (a.length && Date.parse(a.at(-1).date) - Date.parse(a[0].date) >= 85 * 864e5)) return;
  asked.add(symbol);
  try {
    const j = await liveJson(`/api/dse-api?endpoint=history&symbol=${encodeURIComponent(symbol)}&limit=100`);
    await saveCandles(j.data.map(r => ({ ...r, ticker: symbol, id: `${symbol}|${r.date}` })));
    if (holdingHoverSymbol === symbol) window.showHoldingHoverChart(symbol, ev);
  } catch (e) {
    asked.delete(symbol);
    if (holdingHoverSymbol === symbol) $('holding-hover-status').textContent = 'Older days could not load: ' + e.message;
  }
}

function stats(days) {
  const h = history(); let end = '';
  h.forEach(a => { if (a.at(-1).date > end) end = a.at(-1).date; });
  const from = end && new Date(Date.parse(end) - (days - 1) * 864e5).toISOString().slice(0, 10);
  const out = [];
  h.forEach((a, symbol) => {
    const i = a.findIndex(r => r.date >= from); if (i < 0) return;
    const p = a.slice(i), base = i ? a[i - 1].close : p[0].open, close = p.at(-1).close;
    out.push({ symbol, p, close, chg: close - base, pct: (close - base) / base * 100,
      open: p[0].open, high: Math.max(...p.map(r => r.high)), low: Math.min(...p.map(r => r.low)),
      volume: p.reduce((t, r) => t + r.volume, 0),
      value: p.reduce((t, r) => t + (r.value || r.close * r.volume / 1e6), 0),
      trades: p.every(r => r.trades) ? p.reduce((t, r) => t + r.trades, 0) : null });
  });
  return { out, end, from };
}
const order = { Gainers: (a, b) => b.pct - a.pct, Losers: (a, b) => a.pct - b.pct, Value: (a, b) => b.value - a.value, Volume: (a, b) => b.volume - a.volume, Trade: (a, b) => (b.trades || 0) - (a.trades || 0) };

// Fetch trade counts missing from saved days (at most the last 3 months).
const tried = new Set(); let loading = false, tradeNote = '';
async function loadTrades() {
  const { end } = stats(1); if (loading || !end) return;
  const from = new Date(Date.parse(end) - (Math.min(period, 92) - 1) * 864e5).toISOString().slice(0, 10);
  const dates = [...new Set(stockHistoryRows.filter(r => r.date >= from && !r.trades && !tried.has(r.date)).map(r => r.date))].sort().reverse();
  if (!dates.length) return;
  loading = true; tradeNote = 'Loading trade counts from DSE…'; renderTop();
  try {
    while (dates.length) {
      const last = dates[0], min = new Date(Date.parse(last) - 2 * 864e5).toISOString().slice(0, 10);
      let first = last;
      while (dates.length && dates[0] >= min) { first = dates.shift(); tried.add(first); }
      const j = await liveJson(`/api/dse-api?endpoint=eod&start=${first}&end=${last}`);
      if (!j.ok || !j.rows.length) throw new Error(j.error || 'DSE returned no rows');
      await saveCandles(j.rows.map(r => ({ ...r, id: `${r.ticker}|${r.date}` })));
    }
    tradeNote = '';
  } catch (e) { tradeNote = 'Trade counts could not load: ' + e.message; }
  loading = false; renderTop();
}

// New tabs
const nav = document.querySelector('.nav-tab').parentElement, main = document.querySelector('main');
function addTab(id, label, html) {
  const b = nav.querySelector('[data-tab="market-summary"]').cloneNode();
  b.dataset.tab = id; b.textContent = label; nav.insertBefore(b, nav.children[2]);
  main.insertAdjacentHTML('beforeend', `<section id="tab-${id}" class="tab-panel hidden space-y-3">${html}</section>`);
  return b;
}
let period = 1, mode = 'Gainers';
const chips = (name, list) => `<div class="flex gap-1 flex-wrap">${list.map(([t, v]) => `<button data-${name}="${v}" class="${field} font-semibold">${t}</button>`).join('')}</div>`;
const topBtn = addTab('top', 'Top', `<div class="${card} p-4 space-y-3">
  <div class="flex flex-wrap justify-between gap-2"><div><h2 class="font-bold">Top</h2><p id="top-info" class="text-xs text-slate-500"></p></div>${chips('mode', Object.keys(order).map(k => [k, k]))}</div>
  <div class="flex flex-wrap gap-2">${chips('period', [['Daily', 1], ['Weekly', 7], ['15 days', 15], ['Monthly', 30], ['Yearly', 365]])}<select id="top-sector" class="${field}"><option value="">All sectors</option>${WORKBOOK_SECTOR_NAMES.map(n => `<option>${esc(n)}</option>`).join('')}</select></div>
  <div class="overflow-x-auto"><div id="top-head" class="top-grid py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400 border-b border-slate-200 dark:border-slate-700"><span></span><span>Script</span><span>Last 12 sessions</span><span class="text-center">Range in the period</span><span class="text-right">Activity in the period</span><span class="text-right">Close · change</span><span></span></div><div id="top-rows" class="divide-y divide-slate-100 dark:divide-slate-700 "></div></div></div>`);

function spark(p, w = 165, h = 44) {
  const a = p.slice(-12), lo = Math.min(...a.map(r => r.close)), hi = Math.max(...a.map(r => r.close));
  const vm = Math.max(...a.map(r => r.volume)) || 1, step = 165 / 12;
  const pts = a.map((r, i) => `${i * step + step / 2},${24 - (r.close - lo) / (hi - lo || 1) * 21}`).join(' ');
  const bars = a.map((r, i) => { const bh = Math.max(1.5, r.volume / vm * 15); return `<rect x="${i * step + 2}" y="${44 - bh}" width="${step - 4}" height="${bh}" rx="1" fill="${r.close >= r.open ? '#2fa866' : '#e5534b'}"/>`; }).join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 165 44"><polygon fill="#0a9d55" opacity=".1" points="${step / 2},26 ${pts} ${(a.length - .5) * step},26"/><polyline fill="none" stroke="#0a9d55" stroke-width="1.6" points="${pts}"/><line x1="0" x2="165" y1="26" y2="26" stroke="#cbd5e1" stroke-dasharray="2 3"/>${bars}</svg>`;
}
const dmy = d => d.split('-').reverse().join('/');
const badge = c => c ? `<span class="ml-2 px-1.5 rounded border text-[10px]" style="color:#059669;border-color:#a7d8c3">${esc(c)}</span>` : '';
document.head.insertAdjacentHTML('beforeend', '<style>.top-grid{display:grid;align-items:center;gap:16px;grid-template-columns:24px minmax(190px,1.4fr) 165px minmax(130px,1fr) minmax(130px,1fr) 130px 24px;min-width:900px;padding-left:6px;padding-right:6px}</style>');
function renderTop() {
  const { out, end, from } = stats(period), sec = $('top-sector').value;
  const list = out.filter(r => !sec || (WORKBOOK_SECTOR_MAP[r.symbol] || 'Miscellaneous') === sec).sort(order[mode]).slice(0, 20);
  document.querySelectorAll('[data-mode],[data-period]').forEach(b => {
    const on = b.dataset.mode === mode || Number(b.dataset.period) === period;
    b.style.background = on ? '#e3f4ec' : ''; b.style.color = on ? '#047857' : ''; b.style.borderColor = on ? '#34a57a' : '';
  });
  const names = { 1: 'Daily', 7: 'Weekly', 15: '15 days', 30: 'Monthly', 365: 'Yearly' };
  $('top-info').textContent = end ? `${names[period]} · from ${dmy(from)} to ${dmy(end)} · ${list.length} scripts ${tradeNote}` : 'Loading saved data…';
  const watched = new Set(state.watchlist.map(w => w.symbol));
  $('top-rows').innerHTML = list.map((r, i) => {
    const at = v => Math.max(0, Math.min(100, (v - r.low) / (r.high - r.low || 1) * 100));
    const color = r.chg < 0 ? '#e11d24' : '#0a9d55', sign = r.chg > 0 ? '+' : '';
    const label = t => `<span class="text-slate-400">${t}</span>`;
    return `<div data-stock-hover-symbol="${esc(r.symbol)}" class="top-grid py-3 text-xs tabular-nums cursor-pointer border-b border-slate-100 dark:border-slate-700">
    <span class="text-slate-400">${i + 1}</span>
    <div><b class="text-sm">${esc(r.symbol)}</b>${badge(state.dseMarket.find(x => x.symbol === r.symbol)?.cat)}<div>${label('O:')}${f2(r.open)} ${label('H:')}${f2(r.high)} ${label('L:')}${f2(r.low)}</div><div class="text-slate-500">${esc(WORKBOOK_SECTOR_MAP[r.symbol] || 'Miscellaneous')}</div></div>
    ${spark(history().get(r.symbol))}
    <div><div style="position:relative;height:4px;border-radius:2px;background:#e2e8f0"><i style="position:absolute;top:-4px;width:2px;height:12px;background:#475569;left:${at(r.open)}%"></i><i style="position:absolute;top:-3px;width:10px;height:10px;border-radius:5px;background:#0a9d55;left:calc(${at(r.close)}% - 5px)"></i></div><div class="flex justify-between mt-1 text-slate-500"><span>${f2(r.low)}</span><span>${f2(r.high)}</span></div></div>
    <div class="text-right">${label('VOL')} ${r.volume.toLocaleString('en-US')}<br>${label('VAL')} ${f2(r.value / 10)} cr<br>${label('TRD')} ${r.trades?.toLocaleString('en-US') ?? '—'}</div>
    <div class="text-right" style="color:${color}"><b class="text-sm text-slate-800 dark:text-slate-100">${f2(r.close)}</b><div class="mt-1">${sign}${f2(r.chg)} <span class="px-1.5 py-0.5 rounded" style="background:${color}1f">${sign}${f2(r.pct)}%</span></div></div>
    <button data-heart="${esc(r.symbol)}" title="Add to watchlist" class="text-base" style="color:${watched.has(r.symbol) ? '#e11d48' : '#cbd5e1'}">${watched.has(r.symbol) ? '♥' : '♡'}</button></div>`;
  }).join('');
}

// Chart page: side Top list, and database tools folded away.
const chartCard = $('stock-price-chart-wrap').closest('.overflow-hidden');
const layout = document.createElement('div'); layout.className = 'grid gap-3 xl:grid-cols-[minmax(0,1fr)_290px]';
chartCard.before(layout); layout.append(chartCard);
layout.insertAdjacentHTML('beforeend', `<aside class="${card} p-2 text-xs"><b class="text-sm">Top list</b><div id="side-tabs" class="flex gap-1 my-2">${['Gainers', 'Losers', 'Volume', 'Value'].map(k => `<button data-side="${k}" class="${field}">${k}</button>`).join('')}</div><div id="side-rows" class="overflow-y-auto" style="max-height:470px"></div></aside>`);
const db = $('stock-eod-upload-btn').closest('.border-dashed'), fold = document.createElement('details');
fold.innerHTML = '<summary class="text-xs cursor-pointer mb-2">Upload or export EOD data</summary>'; db.before(fold); fold.append(db);
let side = 'Gainers';
function renderSide() {
  $('side-rows').innerHTML = stats(1).out.sort(order[side]).slice(0, 14).map(r => `<div data-pick="${esc(r.symbol)}" data-stock-hover-symbol="${esc(r.symbol)}" class="grid grid-cols-4 gap-1 py-1.5 cursor-pointer tabular-nums"><b class="truncate">${esc(r.symbol)}</b><span class="text-right">${f2(r.close)}</span><span class="text-right" style="color:${r.pct < 0 ? '#e11d24' : '#0a9d55'}">${f2(r.pct)}%</span><span class="text-right">${side === 'Value' ? r.value.toFixed(1) + ' mn' : f2(r.volume / 1e5) + 'L'}</span></div>`).join('');
}
function openChart(s) {
  $('stock-chart-symbol').value = s;
  nav.querySelector('[data-tab="stock-charts"]').click(); loadStockChart();
}

// Stock and period selectors sit in the chart's top bar.
const oldBlock = $('stock-chart-symbol').closest('.grid'), bar = chartCard.firstElementChild.firstElementChild;
$('stock-chart-symbol').className = field + ' w-36 font-bold uppercase';
$('stock-chart-period').className = field;
bar.prepend($('stock-chart-symbol'), $('stock-chart-period'));
$('stock-chart-symbol').addEventListener('focus', e => e.target.select());
oldBlock.style.display = 'none'; $('sc-chart-symbol').style.display = 'none';

// Change stock with arrow keys, mouse wheel or the arrow buttons.
let listOrder = null, stepTimer, lastWheel = 0;
function step(n) {
  const input = $('stock-chart-symbol');
  const list = listOrder || stockChartSymbols().filter(s => !/^\d+_/.test(s));
  if (!list.length) return;
  const i = list.indexOf(input.value.trim().toUpperCase());
  input.value = list[i < 0 ? 0 : (i + n + list.length) % list.length];
  clearTimeout(stockChartAutoTimer); clearTimeout(stepTimer);
  stepTimer = setTimeout(loadStockChart, 120);
}
const onCharts = () => !$('tab-stock-charts').classList.contains('hidden');
document.addEventListener('keydown', e => {
  if (!onCharts() || e.ctrlKey || e.altKey || e.metaKey) return;
  const n = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
  const el = e.target, typing = el.matches('input,select,textarea');
  if (!n || (typing && !(el.id === 'stock-chart-symbol' && /Up|Down/.test(e.key)))) return;
  e.preventDefault(); step(n);
});
// Wheel changes stock; Ctrl + wheel still zooms the chart.
$('stock-price-chart-wrap').addEventListener('wheel', e => {
  if (e.ctrlKey) return;
  e.preventDefault(); e.stopPropagation();
  if (Date.now() - lastWheel < 180 || !e.deltaY) return;
  lastWheel = Date.now(); step(Math.sign(e.deltaY));
}, { capture: true, passive: false });
$('stock-chart-symbol').addEventListener('input', () => { listOrder = null; });
[['‹', -1], ['›', 1]].forEach(([t, n]) => {
  const b = document.createElement('button');
  b.textContent = t; b.className = field + ' font-bold'; b.title = n < 0 ? 'Previous stock' : 'Next stock';
  b.onclick = () => step(n);
  n < 0 ? bar.prepend(b) : $('stock-chart-symbol').after(b);
});

// Slim header: name and sync message, then tabs. Everything else sits below.
const head = nav.previousElementSibling, tools = document.createElement('div');
tools.className = 'flex flex-wrap items-center gap-2';
[...head.children].slice(1).forEach(el => tools.append(el));
const sync = tools.querySelector('#live-import-status');
if (sync) { head.append(sync); sync.style.marginLeft = 'auto'; }
main.append($('sample-data-warning'), tools);
head.style.padding = '4px 16px';
head.firstElementChild.querySelector('p')?.remove();
const logo = head.firstElementChild.firstElementChild; logo.style.width = logo.style.height = '26px';
$('sample-data-warning').style.cssText = 'padding:4px 10px;font-size:12px;margin-bottom:6px';

// Fit the chart to the window and remove the space above it.
const panel = $('tab-stock-charts'), top1 = document.querySelector('header');
panel.firstElementChild.append(fold);
fold.firstElementChild.className = 'text-xs cursor-pointer mt-2';
function fit() {
  const on = onCharts(), wrap = $('stock-price-chart-wrap');
  main.append($('sample-data-warning'), tools);
  main.style.paddingTop = on ? '6px' : '';
  panel.firstElementChild.style.padding = on ? '6px' : '';
  if (!on) return;
  scrollTo(0, 0);
  const above = wrap.getBoundingClientRect().top, below = wrap.nextElementSibling.offsetHeight + 12;
  wrap.style.height = Math.max(300, innerHeight - above - below) + 'px';
  $('side-rows').style.maxHeight = Math.max(250, innerHeight - above - 60) + 'px';
}
document.querySelectorAll('.nav-tab').forEach(b => b.addEventListener('click', () => setTimeout(fit)));
addEventListener('resize', fit);
new ResizeObserver(() => { if (onCharts()) fit(); }).observe($('sample-data-warning'));

// Alerts
const alertBtn = addTab('alerts', 'Alerts', `<div class="${card} p-4 space-y-3 text-xs">
  <h2 class="font-bold text-base">Price alerts</h2>
  <div class="flex flex-wrap gap-2"><input id="al-key" type="password" placeholder="Alert key" class="${field}"><input id="al-symbol" list="stock-chart-symbol-list" placeholder="Symbol" class="${field}"><select id="al-dir" class="${field}"><option value="above">Rises to</option><option value="below">Falls to</option></select><input id="al-price" type="number" step="0.1" placeholder="Target price" class="${field}"><input id="al-note" placeholder="Note (optional)" class="${field}"><button id="al-add" class="${field} font-bold">Add alert</button><button id="al-test" class="${field}">Send test message</button></div>
  <p id="al-status" class="text-slate-500">Enter your alert key to see your alerts.</p><div id="al-list"></div></div>`);
try { $('al-key').value = localStorage.getItem('dse_alert_key') || ''; } catch {}
async function api(body) {
  const key = $('al-key').value; if (!key) return;
  localStorage.setItem('dse_alert_key', key);
  try {
    const r = await fetch('/api/alerts', { method: body ? 'POST' : 'GET', headers: { 'x-alert-key': key, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const j = await r.json(); if (!j.ok) throw new Error(j.error);
    $('al-status').textContent = `${j.alerts.length} waiting, ${j.fired.length} triggered`;
    $('al-list').innerHTML = [...j.alerts, ...j.fired].map(a => `<div class="flex justify-between py-1.5"><span><b>${esc(a.symbol)}</b> ${a.dir === 'above' ? 'rises to' : 'falls to'} ${esc(a.price)} ${esc(a.note)} ${a.hit ? `✅ hit ${esc(a.hit)} on ${esc(a.date)}` : ''}</span><button data-del="${esc(a.id)}" class="text-rose-600">Delete</button></div>`).join('');
  } catch (e) { $('al-status').textContent = 'Alerts not working: ' + e.message; }
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-heart],[data-mode],[data-period],[data-side],[data-pick],[data-del],#top-rows [data-stock-hover-symbol]');
  if (!t) return;
  const d = t.dataset;
  if (d.heart) { addStockToWatchlist(d.heart).then(renderTop); }
  else if (d.mode) { mode = d.mode; renderTop(); loadTrades(); }
  else if (d.period) { period = Number(d.period); renderTop(); loadTrades(); }
  else if (d.side) { side = d.side; renderSide(); }
  else if (d.del) api({ action: 'delete', id: d.del });
  else { listOrder = [...t.parentElement.children].map(x => x.dataset.pick || x.dataset.stockHoverSymbol); openChart(d.pick || d.stockHoverSymbol); }
});
$('top-sector').onchange = renderTop;
topBtn.addEventListener('click', () => { tried.clear(); renderTop(); loadTrades(); });
alertBtn.addEventListener('click', () => api());
$('al-add').onclick = () => api({ action: 'add', symbol: $('al-symbol').value, dir: $('al-dir').value, price: $('al-price').value, note: $('al-note').value });
$('al-test').onclick = () => api({ action: 'test' });
nav.querySelector('[data-tab="stock-charts"]').addEventListener('click', () => { renderSide(); setTimeout(loadStockChart); });

// Same small chart as the Top tab beside every stock name on the site.
const marks = '[data-market-symbol],[data-stock-hover-symbol],[data-holding-symbol]';
function addSparks() {
  main.querySelectorAll(marks).forEach(el => {
    if (el.closest('#top-rows,#side-rows') || el.querySelector('.mini-spark')) return;
    const symbol = el.dataset.marketSymbol || el.dataset.stockHoverSymbol || el.dataset.holdingSymbol;
    const rows = history().get(symbol); if (!rows) return;
    const host = el.tagName === 'TR' ? el.cells[0] : el.tagName === 'TD' ? el : el.firstElementChild;
    if (!host) return;
    const s = document.createElement('span');
    s.className = 'mini-spark'; s.style.cssText = 'display:inline-block;vertical-align:middle;margin-left:6px';
    s.innerHTML = spark(rows, 82, 22);
    host.append(s);
  });
}
let queued;
new MutationObserver(() => { clearTimeout(queued); queued = setTimeout(addSparks, 100); }).observe(main, { childList: true, subtree: true });

// Share categories (A, B, G, N, Z) from the DSE website, refreshed daily.
let cats = {}, market;
function applyCats() {
  if (!Object.keys(cats).length) return;
  market = state.dseMarket;
  market.forEach(s => { s.cat = cats[s.symbol] || s.cat; });
  renderAll();
}
(async () => {
  const today = new Date().toDateString();
  try { const c = JSON.parse(localStorage.getItem('dse_cats')); if (c) cats = c.cats; if (c?.day === today) return applyCats(); } catch {}
  try {
    const j = await liveJson('/api/dse-api?endpoint=categories');
    if (!j.ok) throw new Error(j.error);
    cats = j.cats; localStorage.setItem('dse_cats', JSON.stringify({ day: today, cats }));
  } catch (e) { showToast('DSE categories could not load: ' + e.message, 'error'); }
  applyCats();
})();
setInterval(() => { if (market !== state.dseMarket) applyCats(); }, 2000);

// Refresh the lists once saved data has loaded.
let seen;
setInterval(() => { if (seen !== stockHistoryRows) { seen = stockHistoryRows; addSparks(); renderSide(); if (!$('tab-top').classList.contains('hidden')) renderTop(); } }, 1000);
})();
