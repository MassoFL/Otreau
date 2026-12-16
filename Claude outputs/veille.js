// Back-office : veille Google (relevés des pages de résultats et dernier rapport), réservée au mot de passe ADMIN_PASSWORD.
// Les données sont écrites par les agents de veille dans un dépôt GitHub PRIVÉ (le dépôt du site est public) :
//   releves.json : [{ "quand": "2026-12-15T14:47:00+01:00", "requete": "veste chauffante", "otreau": 14, "fiches": 29,
//                     "top4": ["Nature & Découvertes 79,95 €", …], "annonces": ["G-Heat", …], "ia": ["G-Heat", …] }, …]
//                    otreau = position dans le carrousel (null si absent), fiches = nombre de fiches (0 = pas de carrousel)
//   rapport.json : { "date": "2026-12-15", "resume": "…", "faits": ["…"], "actions": [{ "priorite": 1, "titre": "…", "impact": "…" }], "lien": "https://…" }
// Variables Vercel (Settings › Environment Variables) :
//   GITHUB_VEILLE_TOKEN : jeton GitHub en lecture seule limité à ce dépôt (Contents : Read-only)
//   VEILLE_REPO         : facultatif, par défaut MassoFL/otreau-veille
const crypto = require('crypto');

function ok(pass) {
  const want = process.env.ADMIN_PASSWORD || '';
  if (!want || !pass) return false;
  const a = crypto.createHash('sha256').update(String(pass)).digest(), b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

async function file(repo, token, path) {
  const r = await fetch('https://api.github.com/repos/' + repo + '/contents/' + path, {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github.raw+json', 'User-Agent': 'otreau-backoffice', 'X-GitHub-Api-Version': '2022-11-28' },
    cache: 'no-store'
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('GitHub ' + r.status);
  return JSON.parse(await r.text());
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!process.env.ADMIN_PASSWORD) return res.status(503).json({ error: 'Le mot de passe ADMIN_PASSWORD n’est pas encore défini dans Vercel.' });
  if (!ok(auth)) { await new Promise((r) => setTimeout(r, 800)); return res.status(401).json({ error: 'Mot de passe incorrect.' }); }

  const token = process.env.GITHUB_VEILLE_TOKEN, repo = process.env.VEILLE_REPO || 'MassoFL/otreau-veille';
  if (!token) return res.status(200).json({ configured: false, message: 'La veille n’est pas encore reliée au back-office : ajoutez GITHUB_VEILLE_TOKEN dans Vercel.' });

  try {
    const [releves, rapport] = await Promise.all([file(repo, token, 'releves.json'), file(repo, token, 'rapport.json')]);
    const depuis = Date.now() - 14 * 864e5;
    const list = (Array.isArray(releves) ? releves : []).filter((x) => x && x.quand && Date.parse(x.quand) >= depuis)
      .sort((a, b) => Date.parse(b.quand) - Date.parse(a.quand));
    return res.status(200).json({ configured: true, releves: list, rapport: rapport || null });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'Les données de veille ne répondent pas.' });
  }
};
