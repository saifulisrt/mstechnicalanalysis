// Price alerts: stored in Upstash Redis, sent to a Telegram group.
const { latest } = require('./_dse');
const env = process.env;

async function redis(...cmd) {
  const r = await fetch(env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL, {
    method: 'POST', body: JSON.stringify(cmd),
    headers: { Authorization: 'Bearer ' + (env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN) }
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const all = async key => ((await redis('HVALS', key)) || []).map(v => JSON.parse(v));

async function telegram(text) {
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text })
  });
  if (!r.ok) throw new Error('Telegram HTTP ' + r.status);
}

async function check() {
  const alerts = await all('alerts');
  if (!alerts.length) return 0;
  const { rows, marketDate } = await latest();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  if (marketDate !== today) return 0; // never fire on an old session
  let sent = 0;
  for (const a of alerts) {
    const q = rows.find(r => r.symbol === a.symbol);
    if (!q || !(a.dir === 'above' ? q.ltp >= a.price : q.ltp <= a.price)) continue;
    if (!(await redis('HDEL', 'alerts', a.id))) continue; // another run took it
    try {
      await telegram(`🔔 ${a.symbol} target met\nPrice: ${q.ltp} BDT\nTarget: ${a.dir} ${a.price}${a.note ? '\n' + a.note : ''}`);
      await redis('HSET', 'fired', a.id, JSON.stringify({ ...a, hit: q.ltp, date: today }));
      sent++;
    } catch (e) { await redis('HSET', 'alerts', a.id, JSON.stringify(a)); throw e; }
  }
  return sent;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const key = req.headers['x-alert-key'] || req.query.key;
  if (!env.ALERT_KEY || key !== env.ALERT_KEY) return res.status(401).json({ ok: false, error: 'Wrong alert key' });
  try {
    const b = req.body || {};
    if (req.method === 'POST' && b.action === 'add') {
      const a = { id: String(Date.now()), symbol: String(b.symbol || '').toUpperCase(), dir: b.dir === 'below' ? 'below' : 'above', price: Number(b.price), note: String(b.note || '').slice(0, 100) };
      if (!/^[A-Z0-9()&._-]{1,20}$/.test(a.symbol) || !(a.price > 0)) throw new Error('Enter a symbol and a price');
      await redis('HSET', 'alerts', a.id, JSON.stringify(a));
    } else if (req.method === 'POST' && b.action === 'delete') {
      await redis('HDEL', 'alerts', String(b.id)); await redis('HDEL', 'fired', String(b.id));
    } else if (req.method === 'POST' && b.action === 'test') {
      await telegram('✅ DSE alert test: this group is connected.');
    }
    const sent = req.query.run ? await check() : 0;
    res.status(200).json({ ok: true, sent, alerts: await all('alerts'), fired: await all('fired') });
  } catch (e) { res.status(502).json({ ok: false, error: e.message }); }
};
