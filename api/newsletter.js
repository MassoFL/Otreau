// Inscription à la newsletter : l'adresse e-mail et la preuve du consentement (date, page, texte accepté),
// conservées dans la base Redis du site. Liste consultable et exportable depuis le back-office (/admin.html).
const crypto = require('crypto');
const { pipeline, configured } = require('./_redis');

const CONSENT = "J'accepte de recevoir la newsletter d'Otreau et j'ai lu la politique de confidentialité.";
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[a-z]{2,24}$/i;

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Méthode non autorisée.' }); }
  if (!configured()) return res.status(503).json({ error: 'Inscription momentanément indisponible. Réessayez plus tard.' });
  let b = req.body || {};
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  if (b.website) return res.status(200).json({ ok: true }); // champ piège anti-robots
  const email = String(b.email || '').trim().toLowerCase().slice(0, 254);
  if (!EMAIL.test(email)) return res.status(400).json({ error: 'Adresse e-mail invalide.' });
  if (b.consent !== true) return res.status(400).json({ error: 'Merci de cocher la case de consentement.' });

  // 5 inscriptions par heure au plus depuis une même connexion (empreinte non conservée au-delà d'une heure)
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const rk = 'nlr:' + crypto.createHash('sha256').update(ip + '|' + new Date().toISOString().slice(0, 13)).digest('hex').slice(0, 20);
  try {
    const [n] = await pipeline([['INCR', rk], ['EXPIRE', rk, 3600]]);
    if (n > 5) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans une heure.' });
    const rec = JSON.stringify({ t: new Date().toISOString(), p: String(b.p || '').slice(0, 120), c: CONSENT });
    await pipeline([['HSETNX', 'nl', email, rec], ['ZADD', 'nl:t', 'NX', Date.now(), email]]);
  } catch (e) { console.error(e); return res.status(502).json({ error: 'Inscription momentanément indisponible. Réessayez plus tard.' }); }
  return res.status(200).json({ ok: true });
};
