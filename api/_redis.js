// Accès à la base Upstash Redis (ajoutée depuis Vercel › Storage). Aucune dépendance : API REST d'Upstash.
// Variables créées automatiquement par Vercel lors de l'ajout de la base :
//   KV_REST_API_URL et KV_REST_API_TOKEN (ou UPSTASH_REDIS_REST_URL et UPSTASH_REDIS_REST_TOKEN)
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function pipeline(cmds) {
  if (!URL_ || !TOKEN) throw new Error('Base Redis non configurée');
  const r = await fetch(URL_.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('Redis ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return (await r.json()).map((x) => x.result);
}

// Jour au fuseau de Paris, ex. 2026-11-26
function day(d) {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d || new Date());
}

module.exports = { pipeline, day, configured: () => !!(URL_ && TOKEN), secret: () => TOKEN || '' };
