// Back-office : chiffres de fréquentation, réservés au mot de passe ADMIN_PASSWORD
// (Vercel › Settings › Environment Variables).
const crypto = require('crypto');
const { pipeline, day, configured } = require('./_redis');

function ok(pass) {
  const want = process.env.ADMIN_PASSWORD || '';
  if (!want || !pass) return false;
  const a = crypto.createHash('sha256').update(String(pass)).digest(), b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}
const toObj = (arr) => { const o = {}; for (let i = 0; arr && i < arr.length; i += 2) o[arr[i]] = +arr[i + 1]; return o; };

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!process.env.ADMIN_PASSWORD) return res.status(503).json({ error: 'Le mot de passe ADMIN_PASSWORD n’est pas encore défini dans Vercel.' });
  if (!ok(auth)) { await new Promise((r) => setTimeout(r, 800)); return res.status(401).json({ error: 'Mot de passe incorrect.' }); }
  if (!configured()) return res.status(503).json({ error: 'La base de données n’est pas encore reliée au site dans Vercel.' });

  if (req.query.newsletter) {
    try {
      const [emails] = await pipeline([['ZRANGE', 'nl:t', 0, -1]]);
      if (!emails || !emails.length) return res.status(200).json({ count: 0, list: [] });
      const [recs] = await pipeline([['HMGET', 'nl', ...emails]]);
      const list = emails.map((e, k) => { let r = {}; try { r = JSON.parse(recs[k]) || {}; } catch (x) {} return { email: e, date: r.t || '', page: r.p || '' }; }).reverse();
      return res.status(200).json({ count: list.length, list });
    } catch (e) { console.error(e); return res.status(502).json({ error: 'La base de données ne répond pas.' }); }
  }
  if (req.query.live) {
    try {
      const now = Date.now();
      const [ids] = await pipeline([['ZRANGEBYSCORE', 'live', now - 75000, '+inf']]);
      if (!ids || !ids.length) return res.status(200).json({ live: 0, visitors: [] });
      const [a, b] = await pipeline([['MGET', ...ids.map((i) => 'lv:' + i)], ['MGET', ...ids.map((i) => 'lvs:' + i)]]);
      const visitors = ids.map((id, k) => { let v = {}; try { v = JSON.parse(a[k]) || {}; } catch (e) {} return { p: v.p || '', d: v.d || '', c: v.c || '', s: b[k] || 'Accès direct' }; }).filter((v) => v.p);
      return res.status(200).json({ live: visitors.length, visitors });
    } catch (e) { console.error(e); return res.status(502).json({ error: 'La base de données ne répond pas.' }); }
  }

  const n = Math.max(1, Math.min(400, parseInt(req.query.days, 10) || 30));
  const days = [];
  for (let i = n - 1; i >= 0; i--) days.push(day(new Date(Date.now() - i * 864e5)));
  const uniq = [...new Set(days)];
  const cmds = [];
  uniq.forEach((d) => cmds.push(['PFCOUNT', 'v:' + d], ['GET', 'pv:' + d], ['HGETALL', 'pg:' + d], ['HGETALL', 'src:' + d], ['HGETALL', 'dev:' + d], ['HGETALL', 'ct:' + d]));
  let out;
  try { out = await pipeline(cmds); } catch (e) { console.error(e); return res.status(502).json({ error: 'La base de données ne répond pas.' }); }

  const series = [], pages = {}, sources = {}, devices = {}, countries = {};
  const add = (into, o) => { for (const k in o) into[k] = (into[k] || 0) + o[k]; };
  uniq.forEach((d, i) => {
    const r = out.slice(i * 6, i * 6 + 6);
    series.push({ day: d, visitors: +r[0] || 0, views: +r[1] || 0 });
    add(pages, toObj(r[2])); add(sources, toObj(r[3])); add(devices, toObj(r[4])); add(countries, toObj(r[5]));
  });
  return res.status(200).json({ today: day(), series, pages, sources, devices, countries });
};
