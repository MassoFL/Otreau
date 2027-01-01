// Flux produits Google Merchant Center (une ligne par variante), généré en direct depuis Shopify.
// Adresse du flux : https://www.otreau.com/merchant-feed.tsv
// Délais (à garder identiques partout) : traitement 1–2 j, livraison 6–8 j, total 7–10 j (lun–ven), livraison gratuite en France
const SHOP = 'https://pcbvi7-ea.myshopify.com/api/2026-10/graphql.json';
const TOKEN = '454c67e9623c56f1a73831ea0a3e76bf'; // jeton Storefront public (déjà présent dans assets/shopify.js)
const SITE = 'https://www.otreau.com/';
const PAGES = {
  'veste-otreau': 'veste-otreau', 'doudoune': 'doudoune-otreau', 'gilet': 'gilet-otreau',
  'gilet-ultra-fin': 'gilet-ultra-fin-otreau', 'gilet-avec-capuche': 'gilet-avec-capuche-otreau',
  'gilet-camouflage': 'gilet-camouflage-otreau', 'softshell': 'softshell-otreau', 'la-softshell-polaire': 'softshell-polaire-otreau', 'sweet': 'sweat-otreau',
  'sweat-fin': 'sweat-fin-otreau', 'parka': 'parka-homme-otreau', 'parka-femme': 'parka-femme-otreau',
  'veste-polaire': 'parka-polaire-otreau', 'gants-chauffants': 'gants-chauffants-otreau',
  'chaussettes-chauffantes': 'chaussettes-chauffantes-otreau', 'chauffe-mains': 'chauffe-mains-otreau'
};
// Couleur principale (utilisée si Shopify n'a pas d'option « Couleur ») — à vérifier
const COLORS = {
  'veste-otreau': 'Noir', 'doudoune': 'Noir', 'gilet': 'Noir', 'gilet-ultra-fin': 'Noir', 'gilet-avec-capuche': 'Noir',
  'gilet-camouflage': 'Camouflage gris', 'softshell': 'Noir', 'la-softshell-polaire': 'Noir', 'sweet': 'Noir', 'sweat-fin': 'Gris', 'parka': 'Noir',
  'parka-femme': 'Rose', 'veste-polaire': 'Kaki/Noir', 'gants-chauffants': 'Noir', 'chaussettes-chauffantes': 'Gris',
  'chauffe-mains': 'Gris'
};
// Titres du flux (les titres Shopify sont trop courts pour Google)
const TITLES = {
  'veste-otreau': 'Veste chauffante Otreau', 'doudoune': 'Doudoune chauffante Otreau', 'gilet': 'Gilet doudoune chauffant Otreau',
  'gilet-ultra-fin': 'Gilet chauffant ultra fin Otreau', 'gilet-avec-capuche': 'Gilet chauffant avec capuche Otreau',
  'gilet-camouflage': 'Gilet chauffant camouflage Otreau', 'softshell': 'Softshell chauffante Otreau', 'la-softshell-polaire': 'Softshell polaire chauffante Otreau', 'sweet': 'Sweat à capuche chauffant Otreau',
  'sweat-fin': 'Sweat fin chauffant Otreau', 'parka': 'Parka chauffante homme Otreau', 'parka-femme': 'Parka chauffante femme Otreau',
  'veste-polaire': 'Parka polaire chauffante Otreau', 'gants-chauffants': 'Gants chauffants Otreau',
  'chaussettes-chauffantes': 'Chaussettes chauffantes Otreau', 'chauffe-mains': 'Chauffe-mains Otreau'
};
// Caractéristiques ajoutées au titre (vérifiées sur les fiches produits / confirmées par M. Assimi)
const FEATS = {
  'veste-otreau': '4 zones, 3 niveaux de chaleur', 'doudoune': '19 zones, 3 niveaux de chaleur', 'gilet': '21 zones, 3 niveaux de chaleur',
  'gilet-ultra-fin': '5 zones, 3 niveaux de chaleur', 'gilet-avec-capuche': '9 zones, 3 niveaux de chaleur', 'gilet-camouflage': '9 zones, 3 niveaux de chaleur',
  'softshell': '9 zones, 3 niveaux de chaleur', 'la-softshell-polaire': '8 zones', 'sweet': '9 zones, 3 niveaux de chaleur', 'sweat-fin': '5 zones, 3 niveaux de chaleur',
  'parka': '3 zones, 3 niveaux de chaleur', 'parka-femme': '3 zones, 3 niveaux de chaleur', 'veste-polaire': '4 zones, 3 niveaux de chaleur',
  'gants-chauffants': '3 niveaux de chaleur', 'chaussettes-chauffantes': '3 niveaux de chaleur', 'chauffe-mains': '3 niveaux de chaleur'
};
function newBatt(t) {
  // Descriptions Shopify encore écrites pour l'ancienne offre (batterie 20 000 mAh en option) : mises à jour à l'affichage
  var s = String(t || '');
  s = s.replace(new RegExp("20((?:\\s|&nbsp;|\\u00a0|\\u202f)*)000((?:\\s|&nbsp;|\\u00a0|\\u202f)*)mAh", 'g'), "60$1000$2mAh");
  s = s.replace(new RegExp("jusqu[\u2019']\u00e0(?:\\s|&nbsp;|\\u00a0|\\u202f)+10(?:\\s|&nbsp;|\\u00a0|\\u202f)+heures(?:\\s|&nbsp;|\\u00a0|\\u202f)+d[\u2019']affil\u00e9e", 'g'), "plusieurs jours");
  s = s.replace(new RegExp("jusqu[\u2019']\u00e0(?:\\s|&nbsp;|\\u00a0|\\u202f)+10(?:\\s|&nbsp;|\\u00a0|\\u202f)+heures", 'g'), "plusieurs jours");
  s = s.replace(new RegExp("Deux(?:\\s|&nbsp;|\\u00a0|\\u202f)+versions(?:\\s|&nbsp;|\\u00a0|\\u202f)+existent(?:\\s|&nbsp;|\\u00a0|\\u202f)*:(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie,(?:\\s|&nbsp;|\\u00a0|\\u202f)+si(?:\\s|&nbsp;|\\u00a0|\\u202f)+vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+en(?:\\s|&nbsp;|\\u00a0|\\u202f)+poss\u00e9dez(?:\\s|&nbsp;|\\u00a0|\\u202f)+d\u00e9j\u00e0(?:\\s|&nbsp;|\\u00a0|\\u202f)+une,(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+accompagn\u00e9e(?:\\s|&nbsp;|\\u00a0|\\u202f)+de(?:\\s|&nbsp;|\\u00a0|\\u202f)+notre", 'g'), "Elle est livr\u00e9e avec notre");
  s = s.replace(new RegExp("Deux(?:\\s|&nbsp;|\\u00a0|\\u202f)+formules(?:\\s|&nbsp;|\\u00a0|\\u202f)+sont(?:\\s|&nbsp;|\\u00a0|\\u202f)+propos\u00e9es,(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)*:(?:\\s|&nbsp;|\\u00a0|\\u202f)+notre", 'g'), "Elle est livr\u00e9e avec notre");
  s = s.replace(new RegExp("mAh((?:</a>)?)(?:\\s|&nbsp;|\\u00a0|\\u202f)+lui apporte", 'g'), "mAh$1, qui lui apporte");
  s = s.replace(new RegExp(",(?:\\s|&nbsp;|\\u00a0|\\u202f)+et(?:\\s|&nbsp;|\\u00a0|\\u202f)+si(?:\\s|&nbsp;|\\u00a0|\\u202f)+vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+poss\u00e9dez(?:\\s|&nbsp;|\\u00a0|\\u202f)+d\u00e9j\u00e0(?:\\s|&nbsp;|\\u00a0|\\u202f)+une(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)+USB,(?:\\s|&nbsp;|\\u00a0|\\u202f)+la(?:\\s|&nbsp;|\\u00a0|\\u202f)+version(?:\\s|&nbsp;|\\u00a0|\\u202f)+seule(?:\\s|&nbsp;|\\u00a0|\\u202f)+suffit\\.", 'g'), ".");
  s = s.replace(new RegExp("Propos\u00e9(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie,(?:\\s|&nbsp;|\\u00a0|\\u202f)+il(?:\\s|&nbsp;|\\u00a0|\\u202f)+peut(?:\\s|&nbsp;|\\u00a0|\\u202f)+\u00eatre(?:\\s|&nbsp;|\\u00a0|\\u202f)+compl\u00e9t\u00e9(?:\\s|&nbsp;|\\u00a0|\\u202f)+par(?:\\s|&nbsp;|\\u00a0|\\u202f)+notre", 'g'), "Il est livr\u00e9 avec notre");
  s = s.replace(new RegExp("Elle(?:\\s|&nbsp;|\\u00a0|\\u202f)+existe(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)*:(?:\\s|&nbsp;|\\u00a0|\\u202f)+associ\u00e9e(?:\\s|&nbsp;|\\u00a0|\\u202f)+\u00e0(?:\\s|&nbsp;|\\u00a0|\\u202f)+notre", 'g'), "Elle est livr\u00e9e avec notre");
  s = s.replace(new RegExp("mAh\\),(?:\\s|&nbsp;|\\u00a0|\\u202f)+elle chauffe", 'g'), "mAh)\u00a0: elle chauffe");
  s = s.replace(new RegExp("Vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+pouvez(?:\\s|&nbsp;|\\u00a0|\\u202f)+la(?:\\s|&nbsp;|\\u00a0|\\u202f)+prendre(?:\\s|&nbsp;|\\u00a0|\\u202f)+seule(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+la", 'g'), "Elle est livr\u00e9e avec la");
  s = s.replace(new RegExp("Elle(?:\\s|&nbsp;|\\u00a0|\\u202f)+est(?:\\s|&nbsp;|\\u00a0|\\u202f)+vendue(?:\\s|&nbsp;|\\u00a0|\\u202f)+seule(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)*:(?:\\s|&nbsp;|\\u00a0|\\u202f)+notre", 'g'), "Elle est livr\u00e9e avec notre");
  s = s.replace(new RegExp("mAh((?:</a>)?)(?:\\s|&nbsp;|\\u00a0|\\u202f)+lui assure", 'g'), "mAh$1, qui lui assure");
  s = s.replace(new RegExp("Vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+pouvez(?:\\s|&nbsp;|\\u00a0|\\u202f)+le(?:\\s|&nbsp;|\\u00a0|\\u202f)+commander(?:\\s|&nbsp;|\\u00a0|\\u202f)+seul(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+notre", 'g'), "Il est livr\u00e9 avec notre");
  s = s.replace(new RegExp("Il(?:\\s|&nbsp;|\\u00a0|\\u202f)+est(?:\\s|&nbsp;|\\u00a0|\\u202f)+disponible(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+accompagn\u00e9(?:\\s|&nbsp;|\\u00a0|\\u202f)+de(?:\\s|&nbsp;|\\u00a0|\\u202f)+la", 'g'), "Il est livr\u00e9 avec la");
  s = s.replace(new RegExp("Le(?:\\s|&nbsp;|\\u00a0|\\u202f)+gilet(?:\\s|&nbsp;|\\u00a0|\\u202f)+est(?:\\s|&nbsp;|\\u00a0|\\u202f)+vendu(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie\\.(?:\\s|&nbsp;|\\u00a0|\\u202f)+Associ\u00e9(?:\\s|&nbsp;|\\u00a0|\\u202f)+\u00e0(?:\\s|&nbsp;|\\u00a0|\\u202f)+notre", 'g'), "Le gilet est livr\u00e9 avec notre");
  s = s.replace(new RegExp("mAh((?:</a>)?),(?:\\s|&nbsp;|\\u00a0|\\u202f)+il chauffe plusieurs jours", 'g'), "mAh$1\u00a0: il chauffe plusieurs jours");
  s = s.replace(new RegExp("(?:\\s|&nbsp;|\\u00a0|\\u202f)*;(?:\\s|&nbsp;|\\u00a0|\\u202f)*vous poss\u00e9dez une batterie USB(?:\\s|&nbsp;|\\u00a0|\\u202f)*\\?(?:(?:\\s|&nbsp;|\\u00a0|\\u202f)+Prenez simplement la version seule\\.)?", 'g'), ".");
  s = s.replace(new RegExp("Vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+pouvez(?:\\s|&nbsp;|\\u00a0|\\u202f)+le(?:\\s|&nbsp;|\\u00a0|\\u202f)+choisir(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie\\.(?:\\s|&nbsp;|\\u00a0|\\u202f)+Avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+notre", 'g'), "Il est livr\u00e9 avec notre");
  s = s.replace(new RegExp("mAh((?:</a>)?),(?:\\s|&nbsp;|\\u00a0|\\u202f)+comptez", 'g'), "mAh$1\u00a0: comptez");
  s = s.replace(new RegExp("(?:\\s|&nbsp;|\\u00a0|\\u202f)*;(?:\\s|&nbsp;|\\u00a0|\\u202f)*si(?:\\s|&nbsp;|\\u00a0|\\u202f)+vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+en(?:\\s|&nbsp;|\\u00a0|\\u202f)+avez(?:\\s|&nbsp;|\\u00a0|\\u202f)+d\u00e9j\u00e0(?:\\s|&nbsp;|\\u00a0|\\u202f)+une,(?:\\s|&nbsp;|\\u00a0|\\u202f)+la(?:\\s|&nbsp;|\\u00a0|\\u202f)+version(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)+vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+suffira\\.", 'g'), ".");
  s = s.replace(new RegExp("Vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+pouvez(?:\\s|&nbsp;|\\u00a0|\\u202f)+la(?:\\s|&nbsp;|\\u00a0|\\u202f)+commander(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie\\.(?:\\s|&nbsp;|\\u00a0|\\u202f)+Si(?:\\s|&nbsp;|\\u00a0|\\u202f)+vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+avez(?:\\s|&nbsp;|\\u00a0|\\u202f)+d\u00e9j\u00e0(?:\\s|&nbsp;|\\u00a0|\\u202f)+une(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)+externe(?:\\s|&nbsp;|\\u00a0|\\u202f)+USB,(?:\\s|&nbsp;|\\u00a0|\\u202f)+choisissez(?:\\s|&nbsp;|\\u00a0|\\u202f)+la(?:\\s|&nbsp;|\\u00a0|\\u202f)+version(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie\\.(?:\\s|&nbsp;|\\u00a0|\\u202f)+Sinon,(?:\\s|&nbsp;|\\u00a0|\\u202f)+la(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)+Otreau", 'g'), "Elle est livr\u00e9e avec la batterie Otreau");
  s = s.replace(new RegExp("mAh(?:\\s|&nbsp;|\\u00a0|\\u202f)+offre plusieurs", 'g'), "mAh, qui offre plusieurs");
  s = s.replace(new RegExp("Il(?:\\s|&nbsp;|\\u00a0|\\u202f)+est(?:\\s|&nbsp;|\\u00a0|\\u202f)+propos\u00e9(?:\\s|&nbsp;|\\u00a0|\\u202f)+avec(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie\\.(?:\\s|&nbsp;|\\u00a0|\\u202f)+La(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)+Otreau", 'g'), "Il est livr\u00e9 avec la batterie Otreau");
  s = s.replace(new RegExp("mAh(?:\\s|&nbsp;|\\u00a0|\\u202f)+assure plusieurs", 'g'), "mAh, qui assure plusieurs");
  s = s.replace(new RegExp("(?:\\s|&nbsp;|\\u00a0|\\u202f)+Vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+poss\u00e9dez(?:\\s|&nbsp;|\\u00a0|\\u202f)+d\u00e9j\u00e0(?:\\s|&nbsp;|\\u00a0|\\u202f)+une(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)+externe(?:\\s|&nbsp;|\\u00a0|\\u202f)+USB(?:\\s|&nbsp;|\\u00a0|\\u202f)+5(?:\\s|&nbsp;|\\u00a0|\\u202f)+V(?:\\s|&nbsp;|\\u00a0|\\u202f)*\\?(?:\\s|&nbsp;|\\u00a0|\\u202f)+La(?:\\s|&nbsp;|\\u00a0|\\u202f)+version(?:\\s|&nbsp;|\\u00a0|\\u202f)+sans(?:\\s|&nbsp;|\\u00a0|\\u202f)+batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)+suffit\\.", 'g'), "");
  s = s.replace(new RegExp("vous(?:\\s|&nbsp;|\\u00a0|\\u202f)+pouvez(?:\\s|&nbsp;|\\u00a0|\\u202f)+utiliser(?:\\s|&nbsp;|\\u00a0|\\u202f)+la(?:\\s|&nbsp;|\\u00a0|\\u202f)+v\u00f4tre(?:\\s|&nbsp;|\\u00a0|\\u202f)+ou(?:\\s|&nbsp;|\\u00a0|\\u202f)+notre(?:\\s|&nbsp;|\\u00a0|\\u202f)*(?:<a[^>]*>)?batterie(?:\\s|&nbsp;|\\u00a0|\\u202f)+60(?:\\s|&nbsp;|\\u00a0|\\u202f)+000(?:\\s|&nbsp;|\\u00a0|\\u202f)+mAh(?:</a>)?\\.", 'g'), "il fonctionne avec toute batterie externe USB.");
  return s;
}
const GENDER = { 'parka': 'male', 'parka-femme': 'female', 'la-softshell-polaire': 'male' }; // les autres : unisex
const ONE_SIZE = ['gants-chauffants', 'chaussettes-chauffantes', 'chauffe-mains'];

const Q = `query F @inContext(country: FR, language: FR) { products(first: 100) { nodes {
  handle title description
  images(first: 6) { nodes { url } }
  variants(first: 100) { nodes { id title availableForSale price { amount currencyCode } selectedOptions { name value } image { url } } }
} } }`;

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const cell = (v) => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

module.exports = async function handler(req, res) {
  try {
    const r = await fetch(SHOP, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': TOKEN }, body: JSON.stringify({ query: Q }) });
    const j = await r.json();
    if (!j.data) throw new Error(JSON.stringify(j.errors || j).slice(0, 300));
    const cols = ['id', 'item_group_id', 'title', 'description', 'link', 'image_link', 'additional_image_link', 'availability', 'price',
      'brand', 'condition', 'identifier_exists', 'gender', 'age_group', 'color', 'size', 'shipping', 'shipping_label', 'min_handling_time', 'max_handling_time', 'custom_label_0'];
    const rows = [cols.join('\t')];
    for (const p of j.data.products.nodes) {
      const page = PAGES[p.handle]; if (!page) continue;
      const imgs = p.images.nodes.map((i) => i.url);
      // plusieurs couleurs ? (dans ce cas, chaque déclinaison garde sa propre photo, pour que la couleur montrée corresponde)
      const nColors = new Set(p.variants.nodes.map((x) => (x.selectedOptions.find((o) => norm(o.name) === 'couleur') || {}).value).filter(Boolean)).size;
      for (const v of p.variants.nodes) {
        const vid = v.id.split('/').pop();
        const opt = (n) => (v.selectedOptions.find((o) => norm(o.name) === n) || {}).value || '';
        const size = ONE_SIZE.includes(p.handle) ? 'Taille unique' : opt('taille');
        const batt = opt('batterie'), color = opt('couleur') || COLORS[p.handle] || '';
        // Ordre : batterie (info qui compte) puis couleur, taille en dernier (souvent tronquée par Google)
        // batterie incluse : citée juste après le nom, en termes factuels (Google refuse le texte promotionnel du type « offerte » dans les titres), plus de « – Avec batterie » en doublon
        const offered = batt && norm(batt).indexOf('sans') !== 0;
        const extra = [offered ? '' : batt, color, size && size !== 'Taille unique' ? 'Taille ' + size : ''].filter(Boolean).join(' – ');
        // Photo principale envoyée à Google : la photo des zones (nom contenant « zones »), sinon la 2e photo du produit ; si le produit existe en plusieurs couleurs, la photo de la déclinaison
        const zonesImg = imgs.find((u) => /zones/i.test(decodeURIComponent(u.split('?')[0].split('/').pop())));
        const img = (nColors > 1 && v.image && v.image.url) || zonesImg || imgs[1] || (v.image && v.image.url) || imgs[0] || '';
        rows.push([
          vid, p.handle, (TITLES[p.handle] || p.title) + (offered ? ' avec batterie 60 000 mAh' : '') + (FEATS[p.handle] ? ' – ' + FEATS[p.handle] : '') + (extra ? ' – ' + extra : ''), newBatt(p.description || TITLES[p.handle] || p.title).slice(0, 4900),
          SITE + page + '.html?variant=' + vid, img, imgs.filter((u) => u !== img).slice(0, 5).join(','),
          v.availableForSale ? 'in_stock' : 'out_of_stock', Number(v.price.amount).toFixed(2) + ' ' + v.price.currencyCode,
          'Otreau', 'new', 'no', GENDER[p.handle] || 'unisex', 'adult', color, size, 'FR:::0.00 EUR', '', '1', '2',
          // libellé personnalisé 0 : nom du produit, identique pour toutes les tailles (regroupement des rapports Google Ads par produit)
          (TITLES[p.handle] || p.title).replace(/\s*Otreau$/, '')
        ].map(cell).join('\t'));
      }
    }
    res.setHeader('Content-Type', 'text/tab-separated-values; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=300');
    return res.status(200).send(rows.join('\n') + '\n');
  } catch (e) {
    console.error(e);
    return res.status(502).send('Flux indisponible');
  }
};
