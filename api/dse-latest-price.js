const { latest, send } = require('./_dse');

module.exports = async (req, res) => {
  try {
    const data = await latest();
    if (!data.rows.length) throw new Error('No price rows found on the DSE page');
    send(res, { ok: true, source: 'DSE latest share price', fetchedAt: new Date().toISOString(), ...data });
  } catch (e) { send(res, { ok: false, error: e.message }, 502); }
};
