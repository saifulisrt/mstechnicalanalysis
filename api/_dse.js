// Shared helpers: read the public tables on the DSE website.
const HOSTS = ['https://old.dsebd.org', 'https://dsebd.org', 'https://www.dsebd.org'];

async function page(path) {
  let reason = '';
  for (const host of HOSTS) {
    try {
      const r = await fetch(host + path, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
      if (r.ok) return await r.text();
      reason = `HTTP ${r.status}`;
    } catch (e) { reason = e.cause?.code || e.message; }
  }
  throw new Error('Could not reach DSE: ' + reason);
}

const clean = s => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const num = s => Number(String(s ?? '').replace(/,/g, '')) || 0;

// Returns one object per data row, keyed by the column names (letters only).
function tableRows(html) {
  const out = [];
  let head = null;
  for (const tr of html.split(/<tr[\s>]/i).slice(1)) {
    const cells = [...tr.split(/<\/tr>/i)[0].matchAll(/<t([hd])[^>]*>([\s\S]*?)<\/t\1>/gi)].map(m => clean(m[2]));
    const keys = cells.map(c => c.toUpperCase().replace(/\(.*?\)|[^A-Z]/g, ''));
    if (keys.includes('TRADINGCODE')) { head = keys; continue; }
    if (head && cells.length === head.length) out.push(Object.fromEntries(head.map((k, i) => [k, cells[i]])));
  }
  return out;
}

async function archive(start, end, symbol) {
  const q = new URLSearchParams({ startDate: start, endDate: end, inst: symbol || 'All Instrument', archive: 'data' });
  const rows = tableRows(await page('/day_end_archive.php?' + q));
  return rows.map(r => {
    const close = num(r.CLOSEP) || num(r.LTP), high = num(r.HIGH), low = num(r.LOW);
    const open = Math.min(Math.max(num(r.OPENP) || num(r.YCP) || close, low), high);
    return { ticker: r.TRADINGCODE, date: r.DATE, open, high, low, close, volume: num(r.VOLUME), trades: num(r.TRADE), value: num(r.VALUE) };
  }).filter(r => r.ticker && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.close > 0 && r.low > 0 && r.volume > 0);
}

// DSEX value, point change and % change from the DSE homepage.
function parseIndex(html) {
  // The page may split the word "DSEX" with tags, so allow spaces between letters.
  const text = clean(html.replace(/<!--[\s\S]*?-->|<(script|style)[\s\S]*?<\/\1>/gi, ' '));
  const n = '([+-]?[\\d,]+(?:\\.\\d+)?)';
  const m = text.match(new RegExp(`D\\s*S\\s*E\\s*X\\s+Index\\s+${n}\\s+${n}\\s+${n}\\s*%`, 'i'));
  if (!m) return { dsex: null, dsexChange: null, dsexPct: null };
  const [dsex, dsexChange, dsexPct] = m.slice(1).map(v => Number(v.replace(/,/g, '')));
  return { dsex, dsexChange, dsexPct };
}

async function latest() {
  const [html, home] = await Promise.all([
    page('/latest_share_price_scroll_l.php'),
    page('/').catch(() => '') // prices must still load if the homepage fails
  ]);
  const rows = tableRows(html).map(r => ({
    symbol: r.TRADINGCODE, ltp: num(r.LTP) || num(r.CLOSEP), ycp: num(r.YCP), close: num(r.CLOSEP),
    high: num(r.HIGH), low: num(r.LOW), trades: num(r.TRADE), valueMn: num(r.VALUE), volume: num(r.VOLUME)
  })).filter(r => r.symbol && r.ltp > 0 && r.ycp > 0);
  const d = clean(html).match(/On ([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/);
  const month = d && 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(d[1]) / 3 + 1;
  const marketDate = d ? `${d[3]}-${String(month).padStart(2, '0')}-${d[2].padStart(2, '0')}` : null;
  return { rows, marketDate, ...parseIndex(home) };
}

async function categories() {
  const groups = ['A', 'B', 'G', 'N', 'Z'];
  const lists = await Promise.all(groups.map(async g => tableRows(await page('/latest_share_price_scroll_group.php?group=' + g))));
  const cats = {};
  lists.forEach((rows, i) => rows.forEach(r => {
    // A code in two groups means the page is not filtering by group.
    if (cats[r.TRADINGCODE]) throw new Error('DSE category pages returned overlapping lists');
    cats[r.TRADINGCODE] = groups[i];
  }));
  if (Object.keys(cats).length < 200) throw new Error('DSE category list is incomplete');
  return cats;
}

function send(res, body, status = 200) {
  res.setHeader('Cache-Control', status === 200 ? 's-maxage=60, stale-while-revalidate=300' : 'no-store');
  res.status(status).json(body);
}

module.exports = { categories, archive, latest, send, tableRows, parseIndex };
