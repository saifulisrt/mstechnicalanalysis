const { categories, archive, latest, send } = require('./_dse');
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

module.exports = async (req, res) => {
  const { endpoint, symbol = '', limit = 100, start, end } = req.query;
  const code = String(symbol).toUpperCase();
  try {
    if (endpoint === 'eod') {
      // All instruments, at most 15 calendar days per request.
      if (!isDate(start) || !isDate(end) || (Date.parse(end) - Date.parse(start)) / 864e5 > 15) throw new Error('Bad date range');
      return send(res, { ok: true, rows: await archive(start, end) });
    }
    if (endpoint === 'categories') return send(res, { ok: true, cats: await categories() });
    if (!/^[A-Z0-9()&._-]{1,20}$/.test(code)) throw new Error('Bad symbol');
    if (endpoint === 'history') {
      const days = Math.min(Number(limit) || 100, 730);
      const rows = await archive(iso(Date.now() - days * 864e5), iso(Date.now()), code);
      return send(res, { ok: true, source: 'DSE day-end archive', data: rows.sort((a, b) => a.date.localeCompare(b.date)) });
    }
    if (endpoint === 'quote') {
      const q = (await latest()).rows.find(r => r.symbol === code);
      if (!q) throw new Error('Symbol not found');
      return send(res, { ok: true, quote: { close: q.ltp, previous_close: q.ycp, change_percent: (q.ltp - q.ycp) / q.ycp, high: q.high, low: q.low, volume: q.volume, trades: q.trades, value_mn: q.valueMn } });
    }
    throw new Error('Unknown endpoint');
  } catch (e) { send(res, { ok: false, error: e.message }, 502); }
};
