// Mesure d'audience interne d'Otreau, sans cookie et sans conserver d'adresse IP.
// Chaque page vue envoie ici son adresse, sa provenance et le type d'appareil.
// Un visiteur est reconnu seulement le temps d'une journée : empreinte chiffrée (IP + navigateur + clé du jour),
// recalculée chaque jour et jamais stockée en clair. Données agrégées par jour, effacées au bout de 13 mois.
const crypto = require('crypto');
const { pipeline, day, configured, secret } = require('./_redis');

const TTL = 60 * 60 * 24 * 396; // 13 mois
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|pingdom|monitor|facebookexternalhit|embedly|whatsapp|curl|wget|python|axios|node-fetch/i;
const clean = (v, max) => String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

function device(ua) {
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return 'Tablette';
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return 'Mobile';
  return 'Ordinateur';
}

function source(b) {
  const u = clean(b.u, 60).toLowerCase();
  if (b.g) return 'Google Ads';
  if (u) {
    if (/insta/.test(u)) return 'Instagram';
    if (/facebook|^fb|meta/.test(u)) return 'Facebook';
    if (/linkedin/.test(u)) return 'LinkedIn';
    if (/google/.test(u)) return 'Google';
    if (/mail|newsletter/.test(u)) return 'E-mail';
    return u.charAt(0).toUpperCase() + u.slice(1);
  }
  let h = '';
  try { h = new URL(clean(b.r, 500)).hostname.replace(/^www\./, ''); } catch (e) { h = ''; }
  if (!h) return 'Accès direct';
  if (/(^|\.)otreau\.com$|myshopify\.com$|shop\.app$|shopify\.com$|vercel\.app$/.test(h)) return '';
  if (/(^|\.)google\./.test(h)) return 'Google (recherche)';
  if (/instagram\.com$/.test(h)) return 'Instagram';
  if (/facebook\.com$|fb\.com$|fb\.me$/.test(h)) return 'Facebook';
  if (/linkedin\.com$|lnkd\.in$/.test(h)) return 'LinkedIn';
  if (/bing\.com$/.test(h)) return 'Bing';
  if (/duckduckgo\.com$/.test(h)) return 'DuckDuckGo';
  if (/qwant\.com$/.test(h)) return 'Qwant';
  if (/ecosia\.org$/.test(h)) return 'Ecosia';
  if (/yahoo\./.test(h)) return 'Yahoo';
  if (/t\.co$|twitter\.com$|x\.com$/.test(h)) return 'X (Twitter)';
  if (/tiktok\.com$/.test(h)) return 'TikTok';
  if (/pinterest\./.test(h)) return 'Pinterest';
  if (/youtube\.com$|youtu\.be$/.test(h)) return 'YouTube';
  if (/mail\.|outlook\.|gmail/.test(h)) return 'E-mail';
  return h;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).end(); }
  const ua = clean(req.headers['user-agent'], 400);
  if (!configured() || !ua || BOT.test(ua)) return res.status(204).end();

  let b = req.body || {};
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  let p = clean(b.p, 200).toLowerCase();
  if (!/^\/[a-z0-9\-._/?=&%]*$/.test(p)) return res.status(204).end();
  if (p === '/index.html') p = '/';

  const d = day();
  const ip = clean(String(req.headers['x-forwarded-for'] || '').split(',')[0], 64);
  const vid = crypto.createHash('sha256').update(secret() + '|' + d + '|' + ip + '|' + ua).digest('hex').slice(0, 24);
  const country = clean(req.headers['x-vercel-ip-country'], 2).toUpperCase() || '??';

  // Visiteurs en direct : présence gardée 90 secondes, rafraîchie à chaque page et toutes les 30 s par la page ouverte
  const now = Date.now(), live = [
    ['SET', 'lv:' + vid, JSON.stringify({ p: p, d: device(ua), c: country }), 'EX', 90],
    ['ZADD', 'live', now, vid], ['ZREMRANGEBYSCORE', 'live', 0, now - 90000], ['EXPIRE', 'live', 3600]
  ];
  if (b.h) { try { await pipeline(live); } catch (e) { console.error(e); } return res.status(204).end(); }
  const s0 = source(b); if (s0) live.push(['SET', 'lvs:' + vid, s0, 'EX', 1800]);
  try { await pipeline(live); } catch (e) { console.error(e); }

  try {
    const [isNew] = await pipeline([['PFADD', 'v:' + d, vid]]);
    const cmds = [
      ['INCR', 'pv:' + d],
      ['HINCRBY', 'pg:' + d, p, 1],
      ['EXPIRE', 'v:' + d, TTL], ['EXPIRE', 'pv:' + d, TTL], ['EXPIRE', 'pg:' + d, TTL]
    ];
    // Provenance, appareil et pays : comptés une fois par visiteur et par jour (à sa première page)
    if (isNew === 1) {
      const s = source(b) || 'Accès direct';
      cmds.push(['HINCRBY', 'src:' + d, s, 1], ['HINCRBY', 'dev:' + d, device(ua), 1], ['HINCRBY', 'ct:' + d, country, 1],
        ['EXPIRE', 'src:' + d, TTL], ['EXPIRE', 'dev:' + d, TTL], ['EXPIRE', 'ct:' + d, TTL]);
    }
    await pipeline(cmds);
  } catch (e) { console.error(e); }
  return res.status(204).end();
};
