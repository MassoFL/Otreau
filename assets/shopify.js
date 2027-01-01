/* ==========================================================================
   Otreau × Shopify (Storefront API, headless)
   - Cartes produit : prix + tailles disponibles depuis Shopify (attribut data-handle)
   - Page produit : options, prix, disponibilité, ajout au panier (data-shopify-handle)
   - Panier latéral + paiement sécurisé Shopify (checkoutUrl)
   Le jeton ci-dessous est le jeton PUBLIC du canal Headless : il est fait pour être visible.
   ========================================================================== */
(function () {
  var SHOP = {
    domain: 'pcbvi7-ea.myshopify.com',
    token: '454c67e9623c56f1a73831ea0a3e76bf',
    version: '2026-10'
  };
  var CART_KEY = 'otreau_cart_id';
  var ENDPOINT = 'https://' + SHOP.domain + '/api/' + SHOP.version + '/graphql.json';

  /* ---------- utilitaires ---------- */
  function gql(query, variables) {
    var headers = { 'Content-Type': 'application/json' };
    if (SHOP.token) headers['X-Shopify-Storefront-Access-Token'] = SHOP.token;
    return fetch(ENDPOINT, { method: 'POST', headers: headers, body: JSON.stringify({ query: query, variables: variables || {} }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.errors && j.errors.length) throw new Error(j.errors.map(function (e) { return e.message; }).join(' / '));
        return j.data;
      });
  }
  function money(m) {
    if (!m) return '';
    try { var v = parseFloat(m.amount), whole = Math.abs(v - Math.round(v)) < 0.005; return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: m.currencyCode, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(v); }
    catch (e) { return m.amount + ' ' + m.currencyCode; }
  }
  // prix affichés toutes taxes comprises (les prix Shopify sont saisis TTC)
  var TTC = '<span class="ttc">TTC</span>';
  function ttc(m) { return esc(money(m)).replace('€', '<span class="pd-cur">€</span>') + ' ' + TTC; }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase(); }
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------- produits ---------- */
  var PRODUCT_FIELDS = 'id handle title availableForSale ' +
    'priceRange { minVariantPrice { amount currencyCode } } ' +
    'options { name optionValues { name swatch { color image { previewImage { url } } } } } ' +
    'variants(first: 100) { nodes { id title availableForSale price { amount currencyCode } compareAtPrice { amount currencyCode } selectedOptions { name value } image { url altText } } } ' +
    'descriptionHtml featuredImage { url altText } ' +
    'media(first: 20) { nodes { mediaContentType alt previewImage { url } ' +
    '... on MediaImage { image { url altText } } ' +
    '... on Video { sources { url mimeType height } } } }';

  function fetchProducts(handles) {
    if (!handles.length) return Promise.resolve({});
    // Un produit est retrouvé que son identifiant Shopify soit « doudoune » ou « doudoune-otreau »
    function alt(h) { return /-otreau$/.test(h) ? h.replace(/-otreau$/, '') : h + '-otreau'; }
    var all = [];
    handles.forEach(function (h) { [h, alt(h)].forEach(function (x) { if (all.indexOf(x) < 0) all.push(x); }); });
    var q = all.map(function (h) { return 'handle:' + h; }).join(' OR ');
    function run(fields) {
      return gql('query P($q: String!) { products(first: 50, query: $q) { nodes { ' + fields + ' } } }', { q: q });
    }
    return run(PRODUCT_FIELDS).then(function (d) {
      var map = {};
      d.products.nodes.forEach(function (p) { sortSizes(p); map[p.handle] = p; });
      handles.forEach(function (h) { if (!map[h] && map[alt(h)]) map[h] = map[alt(h)]; });
      return map;
    });
  }
  // Titre Shopify « Veste » ou « Gilet fin » → « VESTE » / « GILET FIN »
  // (type en majuscules, sans suffixe ; un « Otreau » déjà présent n'est pas doublé)
  function baseTitle(t) {
    return String(t || '').replace(/[\s’'-]*otreau\s*$/i, '').trim().toLocaleUpperCase('fr-FR');
  }
  // « chauffant(e) » dans le titre des fiches : le visiteur comprend tout de suite ce qu'il regarde
  var HEAT_TITLE = { 'VESTE': 'VESTE|CHAUFFANTE', 'DOUDOUNE': 'DOUDOUNE|CHAUFFANTE', 'GILET': 'GILET|CHAUFFANT', 'GILET DOUDOUNE': 'GILET DOUDOUNE|CHAUFFANT',
    'GILET AVEC CAPUCHE': 'GILET|CHAUFFANT AVEC CAPUCHE', 'GILET CAMOUFLAGE': 'GILET|CHAUFFANT CAMOUFLAGE', 'GILET ULTRA FIN': 'GILET|CHAUFFANT ULTRA FIN',
    'PARKA FEMME': 'PARKA|CHAUFFANTE FEMME', 'PARKA HOMME': 'PARKA|CHAUFFANTE HOMME', 'PARKA POLAIRE': 'PARKA POLAIRE|CHAUFFANTE',
    'SOFTSHELL': 'SOFTSHELL|CHAUFFANTE', 'SOFTSHELL POLAIRE': 'SOFTSHELL POLAIRE|CHAUFFANTE', 'SWEAT': 'SWEAT|CHAUFFANT', 'SWEAT FIN': 'SWEAT FIN|CHAUFFANT', 'BATTERIE': 'LA BATTERIE|EXTERNE' };
  function heatParts(t) {
    var b = baseTitle(t), art = '', m = /^(LA|LE|LES|L')\s*/.exec(b);
    if (m) { art = m[1] + (m[1] === "L'" ? '' : ' '); b = b.slice(m[0].length); }
    // si le nom du modèle (ex. « Everest ») ou « chauffant(e) » a été ajouté au titre Shopify, on l'enlève avant de recomposer
    var nm = document.querySelector('main.pd .pd-name'), model = nm ? nm.textContent.replace(/[—–-]/g, ' ').trim().toLocaleUpperCase('fr-FR') : '';
    if (model && !/\d/.test(model)) b = b.replace(new RegExp('\\s*' + model.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$'), '');
    var bare = b.replace(/\s+CHAUFFANTE?S?\b/, '').replace(/\s+/g, ' ').trim();
    var h = HEAT_TITLE[bare];
    return h ? { art: art, a: h.split('|')[0], b: h.split('|')[1] } : { art: art, a: b, b: '' };
  }
  function plainTitle(t) { var q = heatParts(t); return (q.art + q.a + (q.b ? ' ' + q.b : '')).trim(); }
  function titleHtml(t, heat) {
    if (!heat) return '<span style="font-weight: 600">' + esc(baseTitle(t)) + '</span>';
    var q = heatParts(t);
    return '<span style="font-weight: 600">' + esc(q.art + q.a) + '</span>' + (q.b ? ' <span class="pd-t-heat">' + esc(q.b) + '</span>' : '');
  }
  function sized(url, w) { return url ? url + (url.indexOf('?') > -1 ? '&' : '?') + 'width=' + w : url; }
  // médias Shopify → liste simple {type, src, poster, alt}
  // Photo « portée » (mannequin) ou visuel technique (infographie, détails) ?
  // D'après le texte alternatif saisi dans Shopify, sinon le nom du fichier.
  var MODEL_RE = /portrait|mod[eè]le|homme|femme|couple|duo|senior|souriant|port[eé]e?\b|lifestyle/i;
  var TECH_RE = /infograph|guide|zone|niveau|fonctionnal|d[eé]tail|finition|lavable|lavage|poche|bouton|taille|captur|sch[eé]ma/i;
  // Photo prise en caméra thermique : défile avec les autres, avec la mention « Carte thermique »
  var THERMAL_RE = /thermique|thermal|infrarouge/i;
  function isThermalPhoto(src, alt) {
    var f = ''; try { f = decodeURIComponent(String(src || '').split('?')[0].split('/').pop()); } catch (e) { f = String(src || ''); }
    return THERMAL_RE.test((alt || '') + ' ' + f.replace(/[_-]+/g, ' '));
  }
  // Photo montrant les zones chauffantes : elle défile toujours avec les autres sur l'accueil.
  // Repérée par son texte alternatif Shopify (« Zones chauffantes ») ou par son nom de fichier :
  // « zones-chauffantes… », « vue(s) avant (et/-) arrière », « vue double », « recto verso »,
  // ou l'un des fichiers listés dans ZONES_FILES (photos dont le nom ne le dit pas).
  var ZONES_FILES = ['doudoune-otreau-zones', 'Doudounes_chauffantes_et_batterie_60', 'Hoodie_chauffant_en_polaire_lumineuse', 'Gilet_chauffant_noir_avec_zones_lumineuses', 'Gants_chauffants_noirs_a_lueur_rouge', 'Chaussettes_chauffantes_a_effet_thermique'];
  // Nombre de zones chauffantes par produit (affiché sur la photo des zones : « 21 Zones »).
  // Un nombre écrit dans le texte alternatif Shopify (« Zones chauffantes 6 ») est prioritaire.
  var ZONES_COUNT = { 'veste-otreau': 4, 'veste': 4, 'doudoune': 19, 'gilet': 21, 'gilet-femmes': 15, 'gilet-bicolore-hommes': 15, 'softshell': 9, 'la-softshell-polaire': 8, 'sweet': 9, 'parka': 3, 'parka-femme': 3, 'veste-polaire': 4, 'gilet-avec-capuche': 9, 'gilet-ultra-fin': 5, 'gilet-camouflage': 9, 'sweat-fin': 5 }; window.OTREAU_ZONES = ZONES_COUNT;
  function zonesCount(handle, alt) {
    var m = /zones?[\s_-]*chauffantes?\D{0,3}(\d{1,2})/i.exec(String(alt || ''));
    return m ? parseInt(m[1], 10) : (ZONES_COUNT[handle] || ZONES_COUNT[String(handle || '').replace(/-otreau$/, '')] || 0);
  }
  var ZONES_FILE_RE = /^zones?[_-]+chauffantes?|avant[\s_-]*(et[\s_-]*)?arri[eè]re|vues?[\s_-]+double|recto[\s_-]*verso/i;
  function zonesOf(src, alt) {
    var f = ''; try { f = decodeURIComponent(String(src || '').split('?')[0].split('/').pop()); } catch (e) { f = String(src || ''); }
    var base = f.replace(/\.[a-z0-9]+$/i, '');
    return /zones?[\s_-]*chauffantes?/i.test(String(alt || '')) || ZONES_FILE_RE.test(f) || ZONES_FILES.some(function (n) { return base.indexOf(n) === 0; });
  }
  // Photo du produit avec un effet d'eau (lavable / déperlant) : elle défile aussi avec les autres sur l'accueil.
  var WATER_RE = /[eé]clabouss|pluie|gouttes?\b|splash|lessive|lavage|en machine/i;
  function isWaterPhoto(src, alt) {
    var f = ''; try { f = decodeURIComponent(String(src || '').split('?')[0].split('/').pop()); } catch (e) { f = String(src || ''); }
    return WATER_RE.test((alt || '') + ' ' + f.replace(/[_-]+/g, ' '));
  }
  function isModelPhoto(src, alt) {
    var f = ''; try { f = decodeURIComponent(String(src || '').split('?')[0].split('/').pop()); } catch (e) { f = String(src || ''); }
    var t = (alt || '') + ' ' + f.replace(/[_-]+/g, ' ');
    return MODEL_RE.test(t) && !TECH_RE.test(t);
  }
  function isTechPhoto(src, alt) {
    var f = ''; try { f = decodeURIComponent(String(src || '').split('?')[0].split('/').pop()); } catch (e) { f = String(src || ''); }
    var txt = (alt || '') + ' ' + f.replace(/[_-]+/g, ' ');
    // une photo du vêtement ouvert reste une photo produit, même si son nom parle des détails intérieurs
    if (/ouvert/i.test(txt) && !/collage|infograph|sch[eé]ma|captur/i.test(txt)) return false;
    return TECH_RE.test(txt);
  }
  // Photo du produit seul : fond transparent sur les bords, et pas de peau dans le haut (pas de mannequin).
  var cutCache = {};
  function isCutout(url) {
    var key = String(url).split('?')[0]; if (cutCache[key]) return cutCache[key];
    return (cutCache[key] = new Promise(function (res) {
      var im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = function () {
        try {
          var N = 64, c = document.createElement('canvas'); c.width = c.height = N; var x = c.getContext('2d'); x.drawImage(im, 0, 0, N, N);
          var d = x.getImageData(0, 0, N, N).data, t = 0, n = 0;
          for (var i = 0; i < N; i++) [[i, 0], [i, N - 1], [0, i], [N - 1, i]].forEach(function (q) { var k = (q[1] * N + q[0]) * 4; n++; if (d[k + 3] < 20) t++; });
          if (t / n <= 0.5) return res(false);
          // détourée, mais portée ? On cherche la peau (visage, cou) dans le haut de la silhouette.
          var op = 0, sk = 0;
          for (var y = 0; y < N * 0.4; y++) for (var X = 0; X < N; X++) {
            var k = (y * N + X) * 4, r = d[k], g = d[k + 1], b = d[k + 2];
            if (d[k + 3] < 128) continue; op++;
            if (r > 95 && g > 40 && b > 20 && r > g && r > b && r - g > 15 && Math.max(r, g, b) - Math.min(r, g, b) > 15) sk++;
          }
          res(!op || sk / op < 0.15);
        } catch (e) { res(false); }
      };
      im.onerror = function () { res(false); };
      im.src = sized(url, 96);
    }));
  }
  function mediaList(p) {
    var out = [];
    ((p.media && p.media.nodes) || []).forEach(function (m) {
      if (m.mediaContentType === 'IMAGE' && m.image) out.push({ type: 'image', src: m.image.url, alt: m.image.altText || m.alt || p.title, model: isModelPhoto(m.image.url, m.image.altText || m.alt), zones: zonesOf(m.image.url, m.image.altText || m.alt), zonesN: zonesCount(p.handle, m.image.altText || m.alt), water: isWaterPhoto(m.image.url, m.image.altText || m.alt) && !isTechPhoto(m.image.url, m.image.altText || m.alt), rawSrc: 1, rawAlt: m.image.altText || m.alt || '' });
      else if (m.mediaContentType === 'VIDEO' && m.sources && m.sources.length) {
        var mp4 = m.sources.filter(function (s) { return /mp4/.test(s.mimeType); }).sort(function (a, b) { return (b.height || 0) - (a.height || 0); });
        var best = mp4.filter(function (s) { return (s.height || 0) <= 1080; })[0] || mp4[mp4.length - 1] || m.sources[0];
        out.push({ type: 'video', src: best.url, poster: m.previewImage && m.previewImage.url, alt: m.alt || p.title });
      }
    });
    out.forEach(function (x) { if (x.type === 'image' && x.rawSrc) { x.thermal = !x.zones && isThermalPhoto(x.src, x.rawAlt) && !isTechPhoto(x.src, x.rawAlt); delete x.rawSrc; } });
    // photos thermiques : vue de devant / vue de dos (d'après le nom ou le texte alternatif, sinon l'ordre : 1re devant, 2e dos)
    var th = out.filter(function (x) { return x.thermal; });
    th.forEach(function (x, k) {
      var t = (x.rawAlt || '') + ' ' + String(x.src).split('?')[0].split('/').pop().replace(/[_-]+/g, ' ');
      x.view = /\b(dos|arri[eè]re|back)\b/i.test(t) ? 'Vue de dos' : /\b(devant|face|front)\b/i.test(t) ? 'Vue de devant' : (k % 2 ? 'Vue de dos' : 'Vue de devant');
    });
    if (!out.length && p.featuredImage) out.push({ type: 'image', src: p.featuredImage.url, alt: p.featuredImage.altText || p.title });
    return out;
  }
  // Pastilles de couleur : couleur/image définie dans Shopify, sinon couleurs courantes
  var COLORS = { blanc: '#F4F3EF', ecru: '#EDE6D6', beige: '#D8C7A8', camel: '#B8875A', marron: '#6B4A35', noir: '#1A1A1A',
    gris: '#9AA0A6', 'gris clair': '#C9CDD1', 'gris fonce': '#4A4F55', anthracite: '#3A3D42', bleu: '#2F5D9E', 'bleu marine': '#1F2A44', marine: '#1F2A44',
    vert: '#4E6B4A', kaki: '#6B6B3E', 'vert kaki': '#6B6B3E', rouge: '#B3312C', bordeaux: '#6D1F2A', rose: '#E7A9B8', orange: '#E8641F', jaune: '#E9C46A', violet: '#6A4C93',
    black: '#1A1A1A', white: '#F4F3EF', blue: '#2F5D9E', navy: '#1F2A44', red: '#B3312C', green: '#4E6B4A', grey: '#9AA0A6', gray: '#9AA0A6', pink: '#E7A9B8', khaki: '#6B6B3E', camouflage: 'linear-gradient(135deg,#4E5B3A 0 30%,#7A7450 30% 55%,#2F3526 55% 75%,#8C8460 75%)' };
  function swatchStyle(v) {
    var sw = v.swatch || {};
    if (sw.image && sw.image.previewImage) return 'background:url(' + JSON.stringify(sw.image.previewImage.url) + ') center/cover';
    var c = sw.color || COLORS[norm(v.name)];
    return c ? 'background:' + c : '';
  }
  // tailles toujours dans l'ordre XS → 3XL, quel que soit l'ordre saisi dans Shopify
  var SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL', '6XL', '7XL', '8XL', '9XL'];
  function isBlack(n) { n = norm(n); return n === 'noir' || n === 'black' || n.indexOf('noir') === 0 || n.indexOf('black') === 0; }
  function sortSizes(p) {
    (p.options || []).forEach(function (o) {
      // couleur : le noir est placé au milieu des pastilles
      if (norm(o.name) === 'couleur') {
        var bi = -1; o.optionValues.forEach(function (v, i) { if (bi < 0 && isBlack(v.name)) bi = i; });
        if (bi > -1 && o.optionValues.length > 2) { var bk = o.optionValues.splice(bi, 1)[0]; o.optionValues.splice(Math.floor(o.optionValues.length / 2), 0, bk); }
        return;
      }
      if (norm(o.name) !== 'taille') return;
      o.optionValues.sort(function (a, b) {
        var ia = SIZE_ORDER.indexOf(String(a.name).toUpperCase()), ib = SIZE_ORDER.indexOf(String(b.name).toUpperCase());
        if (ia < 0 && ib < 0) return 0; if (ia < 0) return 1; if (ib < 0) return -1; return ia - ib;
      });
    });
  }
  // Batterie d'un produit : 'included' (option Batterie sans valeur « Sans »), 'option' (les deux), 'none' (pas d'option Batterie)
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
  // Variante affichée par défaut sur la fiche produit (même règle que la présélection de la fiche) :
  // taille du milieu disponible, noir en premier, « avec batterie » en premier, sinon la première valeur disponible
  function defaultVariant(p) {
    var sel = {};
    (p.options || []).forEach(function (o) {
      var n = norm(o.name), c = o.optionValues.map(function (v) { return v.name; });
      if (n === 'taille' && c.length > 1) { var pref = ['L', 'XL', 'M', '2XL', 'XXL', 'S', '3XL'], rk = function (x) { var k = pref.indexOf(String(x).trim().toUpperCase()); return k < 0 ? 99 : k; }, pos = c.slice(); c.sort(function (a, b) { return (rk(a) - rk(b)) || (pos.indexOf(a) - pos.indexOf(b)); }); } /* taille par défaut : L (ou la plus proche disponible), plus la taille du milieu */
      if (n === 'couleur') c.sort(function (a, b) { return isBlack(b) - isBlack(a); });
      if (n === 'batterie') c.sort(function (a, b) { return (norm(a).indexOf('sans') === 0) - (norm(b).indexOf('sans') === 0); });
      sel[o.name] = c.filter(function (v) { return valueAvailable(p, o.name, v); })[0] || c[0];
    });
    return p.variants.nodes.filter(function (v) { return v.selectedOptions.every(function (o) { return sel[o.name] === undefined || sel[o.name] === o.value; }); })[0] || null;
  }
  function battMode(p) {
    var o = optionOf(p, 'Batterie'); if (!o) return 'none';
    return o.optionValues.some(function (v) { return norm(v.name).indexOf('sans') === 0; }) ? 'option' : 'included';
  }
  // écart de prix entre les versions avec et sans batterie (le plus petit prix de chaque côté), en euros entiers
  function battExtra(p) {
    var isSans = function (v) { return v.selectedOptions.some(function (o) { return norm(o.name) === 'batterie' && norm(o.value).indexOf('sans') === 0; }); };
    var low = function (l) { return l.length ? Math.min.apply(null, l.map(function (v) { return parseFloat(v.price.amount); })) : NaN; };
    var d = Math.round(low(p.variants.nodes.filter(function (v) { return !isSans(v); })) - low(p.variants.nodes.filter(isSans)));
    return d > 0 ? d : 0;
  }
  // ligne « batterie » des caractéristiques d'une carte produit, alignée sur Shopify
  function battFeat(el, p, mode) {
    var li = [].slice.call(el.querySelectorAll('.pc-feats li')).filter(function (x) { return /batterie/i.test(x.textContent); })[0];
    if (!li) return;
    if (mode === 'none') {
      // gants, chaussettes, chauffe-mains : alimentation indiquée comme sur les fiches
      var pw = { 'gants-chauffants': 'Piles AAA non incluses', 'chaussettes-chauffantes': 'Piles AA non incluses', 'chauffe-mains': 'USB, batterie non incluse' }[p.handle];
      if (!pw) { li.remove(); return; }
      (li.querySelector('span') || li).textContent = pw; return;
    }
    var sp = li.querySelector('span') || li;
    if (mode === 'included') sp.textContent = 'Batterie offerte';
    else { var d = battExtra(p); sp.textContent = 'Batterie en option' + (d ? ' (+' + d + '\u00a0€)' : ''); }
    var ul = li.closest('.pc-feats'); if (ul && mode === 'option') ul.setAttribute('aria-label', 'Caractéristiques de l’article');
  }
  // variantes « avec batterie » (toutes si le produit n'a pas d'option Batterie)
  function withBattery(p) {
    var opt = optionOf(p, 'Batterie'); if (!opt) return p.variants.nodes;
    var out = p.variants.nodes.filter(function (v) {
      return v.selectedOptions.some(function (o) { return norm(o.name) === 'batterie' && norm(o.value).indexOf('sans') !== 0; });
    });
    return out.length ? out : p.variants.nodes;
  }
  function optionOf(p, name) {
    var n = norm(name);
    return (p.options || []).filter(function (o) { return norm(o.name) === n; })[0];
  }
  function valueAvailable(p, optName, value) {
    return p.variants.nodes.some(function (v) {
      return v.availableForSale && v.selectedOptions.some(function (o) { return norm(o.name) === norm(optName) && o.value === value; });
    });
  }

  /* ---------- panier (Cart API) ---------- */
  var CART_FIELDS = 'id checkoutUrl totalQuantity cost { subtotalAmount { amount currencyCode } totalAmount { amount currencyCode } } discountCodes { code applicable } discountAllocations { discountedAmount { amount currencyCode } } ' +
    'lines(first: 50) { nodes { id quantity cost { totalAmount { amount currencyCode } } ' +
    'merchandise { ... on ProductVariant { id title selectedOptions { name value } image { url altText } price { amount currencyCode } product { title handle featuredImage { url altText } } } } } }';
  var cart = null;

  function getCart() {
    var id = load(CART_KEY);
    if (!id) return Promise.resolve(null);
    return gql('query C($id: ID!) @inContext(country: FR, language: FR) { cart(id: $id) { ' + CART_FIELDS + ' } }', { id: id }).then(function (d) {
      if (!d.cart) { store(CART_KEY, null); return null; }
      return d.cart;
    });
  }
  function checkErrors(res) {
    if (res.userErrors && res.userErrors.length) throw new Error(res.userErrors.map(function (e) { return e.message; }).join(' / '));
    return res.cart;
  }
  // suivi (assets/tracking.js) : identifiant Google Analytics, gclid et choix cookies transmis au pixel Shopify du paiement
  function trackAttrs() { try { return (window.otreauTracking && window.otreauTracking.cartAttributes()) || []; } catch (e) { return []; } }
  function syncTrackAttrs(id) { var a = trackAttrs(); if (!a.length || !id) return; gql('mutation M($id: ID!, $a: [AttributeInput!]!) { cartAttributesUpdate(cartId: $id, attributes: $a) { userErrors { message } } }', { id: id, a: a }).catch(function () {}); }
  function createCart(lines) {
    return gql('mutation M($input: CartInput!) @inContext(country: FR, language: FR) { cartCreate(input: $input) { cart { ' + CART_FIELDS + ' } userErrors { message } } }',
      { input: pendingCode() ? { lines: lines, attributes: trackAttrs(), discountCodes: [pendingCode()] } : { lines: lines, attributes: trackAttrs() } }).then(function (d) { var c = checkErrors(d.cartCreate); store(CART_KEY, c.id); return c; });
  }
  function addLines(lines) {
    var id = load(CART_KEY);
    if (!id) return createCart(lines);
    return gql('mutation M($id: ID!, $lines: [CartLineInput!]!) @inContext(country: FR, language: FR) { cartLinesAdd(cartId: $id, lines: $lines) { cart { ' + CART_FIELDS + ' } userErrors { message } } }',
      { id: id, lines: lines }).then(function (d) {
        if (!d.cartLinesAdd.cart) { store(CART_KEY, null); return createCart(lines); }
        var c = checkErrors(d.cartLinesAdd); syncTrackAttrs(c.id); return c;
      });
  }
  function updateLine(lineId, qty) {
    var id = load(CART_KEY);
    if (qty <= 0) {
      return gql('mutation M($id: ID!, $ids: [ID!]!) @inContext(country: FR, language: FR) { cartLinesRemove(cartId: $id, lineIds: $ids) { cart { ' + CART_FIELDS + ' } userErrors { message } } }',
        { id: id, ids: [lineId] }).then(function (d) { return checkErrors(d.cartLinesRemove); });
    }
    return gql('mutation M($id: ID!, $lines: [CartLineUpdateInput!]!) @inContext(country: FR, language: FR) { cartLinesUpdate(cartId: $id, lines: $lines) { cart { ' + CART_FIELDS + ' } userErrors { message } } }',
      { id: id, lines: [{ id: lineId, quantity: qty }] }).then(function (d) { return checkErrors(d.cartLinesUpdate); });
  }

  // Code promo : saisi dans le panier, ou apporté par un lien (?code=OTREAU5), appliqué au panier Shopify (déjà déduit au paiement)
  var CODE_KEY = 'otreau_code';
  try { var urlCode = new URLSearchParams(location.search).get('code'); if (urlCode) store(CODE_KEY, urlCode.trim().toUpperCase().slice(0, 40)); } catch (e) {}
  function pendingCode() { return load(CODE_KEY); }
  function setCodes(codes) {
    var id = load(CART_KEY); if (!id) return Promise.resolve(null);
    return gql('mutation M($id: ID!, $c: [String!]!) @inContext(country: FR, language: FR) { cartDiscountCodesUpdate(cartId: $id, discountCodes: $c) { cart { ' + CART_FIELDS + ' } userErrors { message } } }',
      { id: id, c: codes }).then(function (d) { return checkErrors(d.cartDiscountCodesUpdate); });
  }
  function discountOf(c) { return ((c && c.discountAllocations) || []).reduce(function (t, a) { return t + parseFloat(a.discountedAmount.amount || 0); }, 0); }

  /* ---------- panier latéral (UI) ---------- */
  var css = '' +
    '.oc-badge{position:absolute;top:4px;right:2px;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#14212B;color:#fff;font:700 11px/18px Manrope,sans-serif;text-align:center;pointer-events:none}' +
    '.oc-badge[hidden]{display:none}' +
    '.oc-overlay{position:fixed;inset:0;background:rgba(0,0,0,.4);opacity:0;pointer-events:none;transition:opacity .3s;z-index:200}' +
    '.oc-overlay.is-open{opacity:1;pointer-events:auto}' +
    '.oc-drawer{font-family:\'DM Sans\',system-ui,-apple-system,sans-serif;position:fixed;top:0;right:0;bottom:0;width:min(420px,100%);background:#F8F6F1;color:#14212B;z-index:201;display:flex;flex-direction:column;transform:translateX(100%);transition:transform .35s cubic-bezier(.65,0,.35,1),visibility 0s .35s;visibility:hidden}' +
    '.oc-drawer.is-open{transform:none;visibility:visible;transition:transform .35s cubic-bezier(.65,0,.35,1);box-shadow:-20px 0 60px -30px rgba(0,0,0,.4)}' +
    '.oc-head{display:flex;align-items:center;justify-content:space-between;padding:22px 24px;border-bottom:1px solid #E4DFD5}' +
    '.oc-head h2{margin:0;font:300 22px/1.1 Manrope,sans-serif;text-transform:uppercase;letter-spacing:.01em}' +
    '.oc-close{width:40px;height:40px;border:0;background:transparent;font-size:26px;line-height:1;cursor:pointer;color:#14212B}' +
    '.oc-body{flex:1;overflow-y:auto;padding:8px 24px}' +
    '.oc-empty{padding:48px 0;text-align:center;color:#55616B;display:flex;flex-direction:column;align-items:center;gap:20px}' +
    '.oc-line{display:grid;grid-template-columns:76px 1fr auto;gap:14px;padding:18px 0;border-bottom:1px solid #E4DFD5}' +
    '.oc-img{width:76px;height:76px;background:transparent;object-fit:cover;display:block}' +
    '.oc-ups{margin:14px 0 4px;padding:14px;border:1px solid #E4DFD5;border-radius:12px;background:#fff}.oc-ups-h{margin:0 0 10px;font:700 12px/1 Manrope,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#14212B}' +
    '.oc-ups-i{display:grid;grid-template-columns:52px 1fr auto;align-items:center;gap:10px}.oc-ups-i + .oc-ups-i{margin-top:10px;padding-top:10px;border-top:1px solid #EFEBE3}.oc-ups-i img,.oc-ups-i > span{width:52px;height:52px;object-fit:contain;border-radius:8px;background:#F4F2EE}' +
    '.oc-ups-t{margin:0;font:600 13px/1.25 Manrope,sans-serif}.oc-ups-p{margin:2px 0 0;font-size:13px;color:#55616B}.oc-ups-add{padding:8px 14px;border:1px solid #14212B;border-radius:999px;background:#fff;color:#14212B;font:700 12px Manrope,sans-serif;cursor:pointer}.oc-ups-add:hover{background:#14212B;color:#fff}.oc-ups-add:disabled{opacity:.6}' +
    '.oc-name{font:600 15px/1.25 Manrope,sans-serif;margin:0 0 4px}.oc-gift{margin:2px 0 6px;font-size:12.5px;color:#B8400C}.oc-gift b{font-weight:700}' +
    '.oc-var{font-size:13px;color:#8A949B;margin:0 0 10px}' +
    '.oc-qty{display:inline-flex;align-items:center;border:1px solid #C9C2B4;border-radius:999px;background:#fff}' +
    '.oc-qty button{width:32px;height:32px;border:0;background:transparent;font-size:17px;cursor:pointer;color:#14212B}' +
    '.oc-qty span{min-width:22px;text-align:center;font:700 14px Manrope,sans-serif}' +
    '.oc-price{font:700 15px Manrope,sans-serif;text-align:right;white-space:nowrap}' +
    '.oc-rm{display:block;margin-top:8px;border:0;background:none;padding:0;font-size:12px;color:#8A949B;text-decoration:underline;cursor:pointer}' +
    '.oc-foot{padding:20px 24px 24px;border-top:1px solid #E4DFD5;display:flex;flex-direction:column;gap:12px;background:#F8F6F1}' +
    '.oc-sub{display:flex;justify-content:space-between;font:700 17px Manrope,sans-serif}' +
    '.oc-ship{display:flex;justify-content:space-between;font-size:14px;color:#55616B;margin-top:-4px}' +
    '.oc-batt{display:flex;align-items:flex-start;gap:10px;padding:11px 13px;border:1px solid #E4DFD5;border-left:3px solid #E8641F;border-radius:8px;background:#FFFFFF;font-size:13px;line-height:1.45;color:#14212B}' +
    '.oc-batt p{margin:0}.oc-batt b{font-weight:700}' +
    '.oc-batt-ic{flex:none;width:18px;height:18px;margin-top:1px;background:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%23E8641F%27 stroke-width=%272%27 stroke-linecap=%27round%27 stroke-linejoin=%27round%27%3E%3Crect x=%271%27 y=%273%27 width=%2715%27 height=%2713%27/%3E%3Cpath d=%27M16 8h4l3 3v5h-7z%27/%3E%3Ccircle cx=%275.5%27 cy=%2718.5%27 r=%272.5%27/%3E%3Ccircle cx=%2718.5%27 cy=%2718.5%27 r=%272.5%27/%3E%3C/svg%3E") center/contain no-repeat}' +
    '.oc-note{margin:0;font-size:12.5px;color:#8A949B}' +
    '.oc-code{display:flex;gap:8px;margin:2px 0}.oc-code input{flex:1;min-width:0;height:44px;padding:0 12px;border:1px solid #C9CED2;border-radius:10px;background:#fff;font:500 14px \'DM Sans\',sans-serif;text-transform:uppercase;color:#14212B}.oc-code input:focus{outline:2px solid #F5A623;outline-offset:1px;border-color:transparent}.oc-code button{flex:none;height:44px;padding:0 16px;border:1px solid #14212B;border-radius:10px;background:#fff;color:#14212B;font:700 13px Manrope,sans-serif;cursor:pointer}.oc-code button:disabled{opacity:.5;cursor:default}' +
    '.oc-code-on{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px}.oc-code-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:#FFF3E8;border:1px solid #E8641F;color:#B8400C;font:700 12.5px Manrope,sans-serif}.oc-code-rm{border:0;background:none;color:#55616B;font-size:13px;text-decoration:underline;cursor:pointer}' +
    '.oc-offer{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px;color:#14212B}.oc-offer-tag{padding:3px 9px;border-radius:999px;background:#E8641F;color:#fff;font-weight:700}.oc-offer-btn{margin-left:auto;padding:6px 12px;border:1px dashed #E8641F;border-radius:8px;background:#FFF3E8;color:#B8400C;font:600 13px Manrope,sans-serif;cursor:pointer}.oc-offer-btn:disabled{opacity:.6}' +
    '.oc-code-more{font-size:13px;color:#55616B}.oc-code-more summary{cursor:pointer;list-style:none;text-decoration:underline;width:fit-content}.oc-code-more summary::-webkit-details-marker{display:none}.oc-code-more[open] summary{margin-bottom:8px}' +
    '.oc-welcome .oc-code-chip{font-weight:600}.oc-lockic{width:16px;height:16px;margin-right:8px;vertical-align:-2px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
    '.oc-disc{display:flex;justify-content:space-between;font-size:14px;color:#B8400C;margin-top:-4px}.oc-code-msg{margin:0;font-size:12.5px;color:#B8400C}' +
    '.oc-btn{display:flex;align-items:center;justify-content:center;min-height:54px;border:0;border-radius:999px;background:#14212B;color:#fff;font:700 16px Manrope,sans-serif;cursor:pointer;text-decoration:none;padding:0 28px}' +
    '.oc-btn[disabled]{opacity:.5;cursor:default}' +
    /* « Aller au paiement » : même style que « Ajouter au panier » (lueur qui tourne, chaleur au survol) */
    '@property --oc-glow-a{syntax:"<angle>";inherits:false;initial-value:0deg}' +
    '.oc-btn.oc-btn-heat{position:relative;isolation:isolate;overflow:visible;border:2px solid #14212B;transition:border-color .45s ease,box-shadow .45s ease}' +
    '.oc-btn.oc-btn-heat span{position:relative;z-index:2;color:#FFFFFF}' +
    '.oc-btn.oc-btn-heat::before{content:"";position:absolute;inset:0;z-index:0;border-radius:999px;background:linear-gradient(100deg,#9E3A0C 0%,#C9480F 45%,#E8641F 80%,#F5A623 100%);clip-path:inset(0 100% 0 0 round 999px);transition:clip-path .5s cubic-bezier(.65,0,.35,1)}' +
    '.oc-btn.oc-btn-heat:hover::before,.oc-btn.oc-btn-heat:focus-visible::before{clip-path:inset(0 0 0 0 round 999px)}' +
    '.oc-btn.oc-btn-heat::after{content:"";position:absolute;inset:-2.5px;padding:2.5px;z-index:1;pointer-events:none;border-radius:999px;filter:drop-shadow(0 0 4px rgba(245,166,35,.8)) drop-shadow(0 0 10px rgba(232,100,31,.45));background:conic-gradient(from var(--oc-glow-a),transparent 0 55%,#F5A623 65%,#FFC15E 75%,#FFE8C2 84%,#FFF4E0 89%,#FFD27A 95%,transparent 100%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);animation:oc-glow-spin 4.5s linear infinite}' +
    '@keyframes oc-glow-spin{to{--oc-glow-a:360deg}}' +
    '.oc-btn.oc-btn-heat:hover,.oc-btn.oc-btn-heat:focus-visible{color:#FFFFFF !important;border-color:#F5A623;box-shadow:0 8px 30px -10px rgba(245,166,35,.45)}' +
    '.oc-btn.oc-btn-heat:hover::after,.oc-btn.oc-btn-heat:focus-visible::after{opacity:0;transition:opacity .3s}' +
    '@media (prefers-reduced-motion: reduce){.oc-btn.oc-btn-heat::after{animation:none}}' +
    '.oc-busy{opacity:.55;pointer-events:none}' +
    '.oc-msg{margin:8px 0 0;font-size:13px;color:#C2361F}' +
    '.pc-car{position:relative;width:100%;aspect-ratio:1/1;overflow:hidden;background:transparent}' +
    '.pc-car > video,.pc-car > .pc-car-base{position:absolute;inset:0;width:100% !important;height:100% !important;aspect-ratio:auto !important;object-fit:cover;display:block}' +
    '.pc-car > .pc-car-base{object-fit:contain !important;object-position:center}' +
    '.pc-car > video,.pc-car > .pc-car-base{transition:opacity .35s ease}' +
    '.pc-car > .is-off{opacity:0 !important}' +
    '.pc-thermal{position:absolute;left:50%;bottom:0;margin-left:0;white-space:nowrap;translate:-50% 0;z-index:4;display:inline-flex;align-items:center;gap:6px;padding:3px 9px;background:#FFD23F;color:#14212B;font:700 9.5px/1.2 Manrope,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;pointer-events:none;opacity:0;transition:opacity .15s ease}' +
    '.pc-thermal::before{content:"";width:7px;height:7px;border-radius:50%;background:linear-gradient(135deg,#FFE14D,#FF7A1A 45%,#D61F6B 75%,#5A1FA8)}' +
    '.pc-thermal.is-on{opacity:1}' +
    '.pc-wash{position:absolute;left:50%;top:auto;bottom:0;z-index:4;translate:-50% 0;display:inline-flex;align-items:center;gap:10px;padding:10px 20px;border-radius:0;border-bottom:0 !important;background:rgba(12,18,24,.5);-webkit-backdrop-filter:blur(10px) saturate(1.2);backdrop-filter:blur(10px) saturate(1.2);border:1px solid #7CC4FA;box-shadow:0 0 10px rgba(124,196,250,.55),inset 0 0 8px rgba(124,196,250,.25);color:#FFFFFF;text-shadow:none;font:600 12.5px/1 Manrope,Arial,sans-serif;letter-spacing:.18em;text-transform:uppercase;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .2s ease}' +
    '.pc-wash svg{width:24px;height:18px;fill:none;stroke:#7CC4FA;filter:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
    '.pc-wash.is-on{opacity:1}' +
    '.pc-wash > span{font-size:15px;font-weight:800;letter-spacing:.16em}' +
    '.pd-main{--cov-h:clamp(58px,6.6vw,78px)}' +
    '.pd-main.has-cover > img{margin-top:0;height:calc(100% - var(--cov-h)) !important;transition:none}' +
    '.pd-cover{position:absolute;left:0;right:0;top:auto;bottom:0;height:var(--cov-h);z-index:3;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:clamp(12px,1.6vw,18px);padding:0 16px;background:transparent;color:#14212B;pointer-events:none;opacity:0;transition:opacity .45s ease}' +
    '.pd-cover.is-in{opacity:1}' +
    '.pd-main.has-cover{--cov-h:clamp(64px,6.6vw,80px)}@media (max-width:560px){.pd-main.has-cover{--cov-h:86px}.pd-cover .pd-cover-t{white-space:normal;text-align:center}}' +
    '.pd-cover-scrim{position:absolute;inset:0;z-index:2;pointer-events:none;background:radial-gradient(ellipse 42% 40% at 50% 50%,rgba(8,13,18,.55) 0%,rgba(8,13,18,.28) 55%,rgba(8,13,18,0) 100%);opacity:0;transition:opacity .5s ease}' +
    '.pd-cover-scrim.is-in{opacity:1}' +
    '.pd-main .pd-count,#pd-count{display:none !important}' +
    '.pd-gallery.has-story{display:grid !important;grid-template-columns:minmax(200px,.5fr) minmax(0,1fr);grid-template-rows:auto auto auto;grid-template-areas:"story main" ". cap" ". thumbs";column-gap:clamp(16px,2vw,28px);margin-left:max(-110px, calc(16px - max(0px, (100vw - 1600px) / 2) - clamp(16px,4vw,64px)));row-gap:12px;align-items:start}' +
    '.pd-gallery.has-story > .pd-story{grid-area:story;align-self:center}.pd-gallery.has-story > .pd-main{grid-area:main;width:100%}.pd-gallery.has-story > .pd-cap{grid-area:cap}.pd-gallery.has-story > .pd-thumbs{grid-area:thumbs}' +
    '@media (min-width:901px){main.pd:has(.pd-gallery.has-story){max-width:1600px}.pd-top:has(> .pd-gallery.has-story:not(.story-below)){grid-template-columns:minmax(0,1.55fr) minmax(400px,1fr) !important;gap:clamp(24px,3vw,48px) !important}}' +
    '.pd-story{color:#14212B}' +
    '.pd-story{position:relative}.pd-story-leave{position:absolute;left:0;right:0;top:0;pointer-events:none;will-change:transform,opacity}.pd-story-enter{will-change:transform,opacity}.pd-story-enter,.pd-story-leave{display:flex;flex-direction:column;align-items:inherit;text-align:inherit}' +
    '.pd-gallery.has-story .pd-story-h{min-height:2.16em}.pd-gallery.has-story .pd-story-p{min-height:3em}.pd-gallery.has-story .pd-story-l{margin-top:14px !important}.pd-gallery.has-story .pd-story-l li{height:54px}' +
    '.pd-story-l{width:100% !important;text-align:center !important}.pd-story-l li{justify-content:center !important;text-align:center}.pd-story-l li::before{content:none !important}' +
    '.pd-story{text-align:center}.pd-story-p{margin-left:auto !important;margin-right:auto !important}.pd-story-l{width:fit-content;max-width:100%;margin-left:auto !important;margin-right:auto !important;text-align:left}' +
    '@media (min-width:1360px){' +
      'main.pd:has(.pd-gallery.has-story){max-width:1880px;padding-left:24px !important;padding-right:24px !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story){position:relative;grid-template-columns:clamp(300px,22vw,420px) minmax(0,1fr) minmax(490px,clamp(490px,27vw,560px)) !important;grid-template-rows:auto auto auto !important;grid-template-areas:"story main info" ". cap info" ". thumbs info" !important;column-gap:clamp(22px,1.8vw,36px) !important;row-gap:12px !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info{grid-area:info;order:0 !important;padding-left:30px}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info .pd-trust-tab{padding:8px 4px !important;gap:5px !important}main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info .pd-trust-tab svg{width:21px;height:21px}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info .pd-trust-panel{margin-top:6px !important;padding:12px 16px !important;font-size:13.5px !important;line-height:1.5 !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info .pd-faq-row .pd-q{font-size:14px !important;line-height:1.25 !important}main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info .pd-faq-row .pd-a{font-size:13px !important;line-height:1.35 !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info .pd-size-field .pd-size-link{margin-top:2px !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) + .pd-details{margin-top:clamp(64px,6.7vw,96px) !important}' +
      'main.pd .pd-top > .pd-info.is-fit{display:flex;flex-direction:column;justify-content:space-between;row-gap:2px;align-self:start}' +
      'main.pd .pd-top > .pd-info.is-fit > *{margin-top:0 !important;margin-bottom:0 !important;flex:none}' +
      'main.pd .pd-top > .pd-info.is-fit > [hidden],main.pd .pd-top > .pd-info.is-fit > .oc-msg[hidden]{display:none !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info > .pd-title{font-size:clamp(44px,3.4vw,66px) !important;line-height:.92 !important;letter-spacing:-.02em}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info > .pd-price{margin:14px 0 24px !important}' +
      'main.pd .pd-top > .pd-info.pd-left-buy{grid-area:story !important;height:auto !important;align-self:start;margin-top:clamp(24px,1.8vw,34px);padding-left:34px !important;display:flex;flex-direction:column;align-items:stretch;gap:clamp(26px,2.2vw,40px);min-width:0}' +
      'main.pd .pd-top > .pd-left-buy > .pd-title{margin:0;text-align:center;font-size:clamp(44px,3.4vw,66px) !important;line-height:.92 !important;letter-spacing:-.02em}' +
      'main.pd .pd-top > .pd-left-buy > .pd-price{margin:0 !important;text-align:center;line-height:1 !important}' +
      'main.pd .pd-top > .pd-left-buy > .pd-field{margin:0 !important}' +
      'main.pd .pd-top > .pd-left-buy > .pd-story-right .pd-story-p{margin-top:16px !important}main.pd .pd-top > .pd-left-buy > .pd-story-right .pd-story-l{margin-top:34px !important;gap:30px !important}main.pd .pd-top > .pd-left-buy > .pd-story-right .pd-story-l li{height:auto !important}main.pd .pd-top > .pd-left-buy > .pd-story-right .pd-story-l small{margin-top:5px !important}' +
      'main.pd .pd-top > .pd-left-buy > .pd-story-right{margin:clamp(22px,1.8vw,32px) 0 0 !important;width:auto;max-width:none}main.pd .pd-top > .pd-info:not(.pd-left-buy){padding-top:clamp(64px,5vw,96px) !important}main.pd .pd-top > .pd-left-buy > .pd-story-right .pd-story-h{min-height:0 !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info .pd-batt-field{margin-top:0 !important}' +
      '.pd-gallery.has-story{display:contents !important}' +
      '.pd-gallery.has-story > .pd-main{grid-area:main;width:min(100%, calc(100vh - 150px)) !important;justify-self:center;align-self:start;margin-top:clamp(24px,1.8vw,34px)}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) .pd-story-h{font-weight:500 !important;font-size:clamp(32px,2.5vw,48px) !important;line-height:1 !important;letter-spacing:-.02em !important}' +
      '.pd-gallery.has-story > .pd-story{grid-area:story;align-self:start;justify-self:stretch;margin-top:clamp(118px,8.8vw,160px);margin-left:34px;width:auto;max-width:none;min-width:0}main.pd .pd-top:has(> .pd-gallery.has-story) .pd-faq-row *{white-space:normal !important}main.pd .pd-top:has(> .pd-gallery.has-story) .pd-faq-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr) !important}main.pd .pd-top:has(> .pd-gallery.has-story) .pd-faq-row > .pd-faq-field{padding:0 12px !important;min-width:0}' +
    '}' +
    '.pd-gallery.has-story{padding-left:40px}' +
    '.pd-gallery.has-story > .pd-arrow{position:absolute;margin-top:-20px;opacity:.9 !important;pointer-events:auto !important}' +
    '.pd-gallery.has-story > .pd-arrow-prev{left:0 !important}.pd-gallery.has-story > .pd-arrow-next{right:-40px !important;left:auto !important}' +
    '.pd-gallery.has-story > .pd-arrow:hover{opacity:1 !important}' +
    '.pd-gallery.has-story > .pd-arrow{opacity:0 !important;visibility:hidden;pointer-events:auto !important;transition:opacity .6s ease 1.5s,visibility 0s linear 2.1s}' +
    '.pd-gallery.has-story.is-ui > .pd-arrow{opacity:.9 !important;visibility:visible;transition-delay:0s,0s}' +
    '@media (hover:hover){.pd-gallery.has-story:hover > .pd-arrow{opacity:.9 !important;visibility:visible;transition-delay:0s,0s}.pd-gallery.has-story > .pd-arrow:hover{opacity:1 !important}}' +
    '.pd-gallery.has-story.story-below > .pd-arrow-prev{left:4px !important}.pd-gallery.has-story.story-below > .pd-arrow-next{right:4px !important}' +
    '.pd-story-k{margin:0 0 10px;font:600 12.5px/1 Manrope,Arial,sans-serif;letter-spacing:.24em;text-transform:uppercase;color:#6F7A82}' +
    '.pd-story-h{margin:0;color:#3A4650;font:600 clamp(24px,2.1vw,32px)/1.08 Manrope,Arial,sans-serif;letter-spacing:-.01em;text-transform:uppercase}' +
    '.pd-story-p{margin:10px 0 0;max-width:280px;font-size:14.5px;line-height:1.5;color:#55616B}' +
    '.pd-story-l{list-style:none;margin:clamp(14px,1.6vw,22px) 0 0;padding:0;display:flex;flex-direction:column;gap:clamp(8px,1vw,14px)}' +
    '.pd-story-l li{display:flex;align-items:center;gap:13px}' +
    '.pd-story .pd-story-l li.has-lvl{display:flex !important;align-items:center !important;justify-content:center !important;gap:12px !important;text-align:left !important}.pd-story-lvl{flex:none;width:40px;height:40px;display:block}' +
    '.pd-story-i{flex:none;width:clamp(40px,3.4vw,48px);height:clamp(40px,3.4vw,48px);border-radius:0;background:rgba(255,255,255,.72);box-shadow:0 6px 18px -10px rgba(20,33,43,.35);display:flex;align-items:center;justify-content:center}' +
    '.pd-story-i svg{width:46%;height:46%;fill:none;stroke:#14212B;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}' +
    '.pd-story-l strong{display:block;font:600 14px/1.25 Manrope,Arial,sans-serif;color:#14212B}' +
    '.pd-story-l small{display:block;margin-top:2px;font-size:12.5px;line-height:1.4;color:#6F7A82}' +
    '.pd-gallery.story-snug .pd-story-k{margin-bottom:6px}.pd-gallery.story-snug .pd-story-p{margin-top:8px;font-size:13.5px}.pd-gallery.story-snug .pd-story-l{margin-top:12px;gap:7px}.pd-gallery.story-snug .pd-story-i{width:38px;height:38px}' +
    '.pd-gallery.story-tight .pd-story-p{display:none}.pd-gallery.story-tight .pd-story-l{margin-top:14px;gap:8px}.pd-gallery.story-tight .pd-story-l small{font-size:12px}' +
    '.pd-gallery.has-story.story-below{margin-left:0;padding-left:0;grid-template-columns:minmax(0,1fr);grid-template-areas:"main" "cap" "thumbs" "story"}.pd-gallery.story-below > .pd-story{margin-top:18px;align-self:start}.pd-gallery.story-below .pd-story-p{display:block;max-width:none}' +
    '@media (max-width:900px){.pd-gallery.has-story{position:relative !important;top:auto !important}.pd-gallery.has-story > .pd-arrow-prev{left:4px !important}.pd-gallery.has-story > .pd-arrow-next{right:4px !important}.pd-gallery.has-story{margin-left:0;padding-left:0;grid-template-columns:minmax(0,1fr);grid-template-rows:none;grid-template-areas:"main" "cap" "thumbs" "story"}.pd-gallery.has-story > .pd-story{margin-top:18px;align-self:start}.pd-story-p{max-width:none}}' +
    '.pd-trust-tab,.pd-trust-tab:hover,.pd-trust-tab[aria-selected="true"]{background:transparent !important;border-color:transparent !important;box-shadow:none !important;transform:none !important}.pd-trust-tab::before,.pd-trust-tab::after{display:none !important}' +
    '.pd-trust-panel{background:transparent !important;border:0 !important;box-shadow:none !important}' +
    'main.pd .pd-story-h{color:#14212B !important}' +
    /* mobile : titres des points clés (« 3 niveaux de chaleur »…) à la taille du nom du modèle (« EVEREST ») */
    '@media (max-width:900px){main.pd .pd-gallery .pd-story-h.pd-story-h,main.pd .pd-top:has(> .pd-gallery.has-story) .pd-story-h.pd-story-h{font-size:15px !important;line-height:1.2 !important;letter-spacing:.04em !important;min-height:0 !important}}' +
    '@media (min-width:1360px){main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-left-buy .pd-story-h{font-size:clamp(20px,1.45vw,26px) !important;line-height:1.1 !important;font-weight:500 !important;letter-spacing:.01em !important}main.pd .pd-top > .pd-left-buy > .pd-price{font-size:clamp(28px,2.1vw,36px) !important}}' +
    '@media (min-width:1360px){main.pd .pd-top:has(> .pd-left-buy) > .pd-info:not(.pd-left-buy) > .pd-price{margin:0 !important;text-align:center;line-height:1 !important;font-size:clamp(38px,2.8vw,52px) !important}main.pd .pd-top:has(> .pd-left-buy) > .pd-info:not(.pd-left-buy) > .pd-price small,main.pd .pd-top:has(> .pd-left-buy) > .pd-info:not(.pd-left-buy) > .pd-price span{font-size:.42em !important}}' +
    '@media (min-width:1360px){main.pd .pd-top > .pd-info.is-fit:not(.pd-left-buy):not(:has(> .pd-color-field:not([hidden]))){justify-content:flex-start !important;row-gap:clamp(22px,1.9vw,34px) !important}}' +
    'main.pd .pd-details,main.pd .pd-top + .pd-details{margin-top:clamp(64px,6.7vw,96px) !important}main.pd .pd-details + section{margin-top:clamp(64px,6.7vw,96px) !important}' +
    '.pd-batt-q{margin:0 0 12px;text-align:center;font:800 13px/1.2 Manrope,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#8A949B}' +
    'main.pd .pd-info .pd-opt,main.pd .pd-info .pd-opt::before,main.pd .pd-info .pd-opt::after{border-radius:0 !important}' +
    '.pd-trust-tabs .pd-trust-tab{color:#8A949B !important;opacity:.85;transition:color .2s,opacity .2s,box-shadow .25s !important}.pd-trust-tabs .pd-trust-tab:hover{color:#14212B !important;opacity:1}' +
    '.pd-trust-tabs .pd-trust-tab{transition:transform .2s ease,color .2s ease}' +
    'main.pd .pd-info .pd-trust{margin-top:40px !important}main.pd .pd-top > .pd-info.is-fit > .pd-trust{padding-top:22px !important}' +
    '.pd-trust-tabs .pd-trust-tab[aria-selected="true"]{transform:scale(1.22) !important;color:#17703A !important;opacity:1;box-shadow:none !important;font-weight:800 !important}.pd-trust-tabs .pd-trust-tab[aria-selected="true"] span{font-weight:800 !important}.pd-trust-tabs .pd-trust-tab[aria-selected="true"] svg{stroke:#17703A !important;stroke-width:2.4 !important}' +
    '.pd-crumb{display:none !important}' +
    '@keyframes pdTurn{0%,100%{transform:rotateY(-5deg)}50%{transform:rotateY(5deg)}}@media (prefers-reduced-motion:reduce){main.pd .pd-gallery .pd-main > img:not(.pd-peek){animation:none !important}}' +
    '@media (max-width:900px){' +
      '.pd-gallery.has-story{grid-template-areas:"story" "main" "cap" "thumbs" !important}' +
      '.pd-gallery.has-story > .pd-story{margin:0 0 8px !important;align-self:start}' +
      '.pd-gallery.has-story .pd-story-h{min-height:0 !important;font-size:20px !important;line-height:1.15 !important;font-weight:600 !important}' +
      /* mobile : prix, batterie, couleur et taille dans un même cadre fin blanc, découpé en cases par les traits */
      'main.pd .pd-info > .pd-batt-field,main.pd .pd-info > .pd-color-field,main.pd .pd-info > .pd-size-field{border:1px solid #FFFFFF !important;border-top:0 !important;padding:14px 10px 12px !important;margin:0 !important}main.pd .pd-info > .pd-size-field{margin-bottom:14px !important}' +
      'main.pd .pd-info > .pd-size-field:has(+ .pd-faq-row){border-bottom:0 !important;margin-bottom:0 !important;padding-bottom:4px !important}main.pd .pd-info > .pd-size-field + .pd-faq-row{border:1px solid #FFFFFF !important;border-top:0 !important;margin-top:0 !important;padding:6px 10px 14px !important}' +
      /* mobile : couleur, tailles et « En stock » plus serrés verticalement */
      'main.pd .pd-info > .pd-color-field > .pd-opts{padding-top:4px !important;padding-bottom:4px !important}main.pd .pd-info > .pd-size-field > .pd-size-row{padding-top:6px !important;padding-bottom:6px !important}main.pd .pd-info > .pd-size-field > .pd-stock{margin-top:2px !important}' +
      /* mobile : le prix, première case du cadre, un peu descendu (« TTC » sur la ligne de base du prix) */
      'main.pd .pd-info > .pd-price{border:1px solid #FFFFFF !important;padding:14px 0 !important;margin-bottom:0 !important}main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info > .pd-price.pd-price{margin-top:28px !important;margin-bottom:0 !important}main.pd .pd-info > .pd-price .ttc{bottom:18px !important}' +
      /* mobile : « La batterie est-elle incluse ? », le bouton d'achat et les onglets Service client / Livraison / Retour plus rapprochés */
      'main.pd .pd-top > .pd-info > .pd-faq-row.pd-faq-row{margin-bottom:12px !important}main.pd .pd-top > .pd-info > .pd-buy.pd-buy{margin-top:18px !important;margin-bottom:12px !important}main.pd .pd-top > .pd-info > .pd-trust.pd-trust{margin-top:18px !important;padding-top:0 !important}main.pd .pd-trust-panel{margin-top:6px !important}' +
      /* mobile : pas de question « La batterie est-elle incluse ? » (le choix est déjà juste au-dessus) */
      'main.pd .pd-faq-row > .pd-faq-field:not(.pd-wash){display:none !important}' +
      /* mobile : trait court et centré entre « Quelle taille choisir ? » et « La batterie est-elle incluse ? » */
      'main.pd .pd-faq-row > .pd-faq-field + .pd-faq-field{border-top:0 !important;position:relative}main.pd .pd-faq-row > .pd-faq-field + .pd-faq-field::before{content:"";position:absolute;top:0;left:50%;width:120px;margin-left:-60px;height:1px;background:#D9D3C7}' +
      /* mobile : dans la description, le cadre des caractéristiques (batterie, niveaux de chaleur, fiche) d'abord, toujours affiché ; « Afficher la suite / moins » ne replie que le texte (déplacement fait en JS, en bas du fichier) */
      'main.pd .pd-details > .pd-rv-pre{width:auto !important;margin-left:0 !important}main.pd .pd-details > .pd-mag-heat{display:block !important;width:auto !important;margin:0 0 36px !important}main.pd .pd-details > .pd-mag-heat > .pd-heat{margin-left:0 !important;margin-right:0 !important;width:auto !important;opacity:1 !important;translate:none !important;scale:none !important}' +
      /* mobile : moins d'espace entre les onglets Service client / Livraison / Retour et la description, cadre des caractéristiques aussi large que celui du prix */
      'main.pd .pd-top > .pd-info > .pd-trust.pd-trust{margin-bottom:0 !important}main.pd .pd-top + .pd-details.pd-details{margin-top:28px !important}main.pd .pd-details .pd-rv .pd-mag{width:auto !important;margin-left:0 !important;margin-right:0 !important}main.pd .pd-details .pd-rv .pd-mag > .pd-heat{margin-left:0 !important;margin-right:0 !important;width:auto !important}' +
      /* mobile : pas de compteur de photos (« 01 — 07 ») sous la photo */
      'main.pd .pd-gallery .pd-cap{display:none !important}' +
      /* mobile : prix bien plus grand ; « TTC » petit à côté */
      'main.pd .pd-price{font-size:40px !important;line-height:1.1 !important}main.pd .pd-price .ttc{font-size:16px !important}' +
      /* mobile : photo du produit sur un présentoir tournant, très léger (comme les cartes de l'accueil), avec une ombre au sol */
      'main.pd .pd-gallery .pd-main{perspective:900px;overflow:visible !important;overflow-x:clip !important}main.pd .pd-gallery .pd-main > img:not(.pd-peek):not(.pd-leave){position:relative;z-index:1}main.pd .pd-gallery .pd-main > img:not(.pd-peek):not(.pd-leave):not([style*="translate"]){transform-origin:50% 60%;animation:pdTurn 9s ease-in-out infinite}' +
      'main.pd .pd-gallery .pd-main::after{content:"";position:absolute;left:22%;right:22%;bottom:2%;height:14px;border-radius:50%;background:radial-gradient(closest-side,rgba(20,33,43,.28),rgba(20,33,43,0));filter:blur(2px);z-index:0;pointer-events:none}' +
      /* mobile : photo de la batterie, puis la question « Avec ou sans batterie ? », puis les deux options rapprochées et centrées */
      'main.pd .pd-batt-field{grid-template-columns:1fr auto 12px auto 1fr !important;column-gap:0 !important;row-gap:0 !important}' +
      'main.pd .pd-batt-field > .pd-batt-q{grid-column:1/-1 !important;grid-row:2 !important;margin:0 0 10px !important}' +
      'main.pd .pd-batt-field > .pd-batt-side{grid-column:1/-1 !important;grid-row:1 !important;height:100px !important;width:auto !important;margin:0 0 8px !important;justify-self:center !important;align-self:center !important}' +
      'main.pd .pd-batt-field > .pd-opts{grid-column:2/5 !important;grid-row:3 !important;display:grid !important;grid-template-columns:subgrid !important;gap:0 !important;width:auto !important}' +
      'main.pd .pd-batt-field > .pd-opts > .pd-opt:nth-child(1){grid-column:1}main.pd .pd-batt-field > .pd-opts > .pd-opt:nth-child(2){grid-column:3}' +
      '.pd-gallery.has-story .pd-story-p,.pd-gallery.has-story > .pd-story > .pd-story-l,.pd-gallery.has-story .pd-story-enter > .pd-story-l,.pd-gallery.has-story .pd-story-leave > .pd-story-l{display:none !important}' +
      '.pd-gallery.has-story .pd-story-m{display:block;order:2;margin:6px auto 0;max-width:340px;min-height:2.8em;font-size:13.5px;line-height:1.4;color:#55616B}.pd-gallery.has-story > .pd-story{display:flex;flex-direction:column}.pd-gallery.has-story .pd-story-h{order:1}' +
      '.pd-gallery.has-story .pd-story-l{margin:6px auto 0 !important;width:100% !important;display:grid !important;grid-template-columns:1fr 1fr;gap:2px 12px !important}' +
      '.pd-gallery.has-story .pd-story-l li{height:auto !important;display:block !important;text-align:center}' +
      '.pd-gallery.has-story .pd-story-l li::before{content:none !important}' +
      '.pd-gallery.has-story .pd-story-l small{display:none !important}' +
      '.pd-gallery.has-story .pd-story-l strong{font-size:12.5px !important;font-weight:600 !important;white-space:nowrap}' +
    '}' +
    '.pd-story-m{display:none}' +
    '.pd-main{touch-action:pan-y}.pd-main .pd-peek{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:center;display:block;z-index:1;pointer-events:none;will-change:transform}.pd-main > img{will-change:transform}.pd-main > .pd-leave{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;z-index:1;pointer-events:none}' +
    '@media (max-width:900px){' +
      'main.pd .pd-top:has(> .pd-gallery.has-story){display:flex !important;flex-direction:column;position:relative;text-align:center;gap:0 !important}main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info > *,main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-gallery > :not(.pd-arrow){width:100%;box-sizing:border-box}main.pd .pd-top:has(> .pd-gallery.has-story) .pd-opts:not(.pd-size-row),main.pd .pd-top:has(> .pd-gallery.has-story) .pd-color-field,main.pd .pd-top:has(> .pd-gallery.has-story) .pd-size-field{justify-content:center !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-gallery,main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info{display:contents !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info > .pd-title{order:0;margin:0 0 6px !important}main.pd:has(.pd-gallery.has-story){padding-top:12px !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-gallery > .pd-story{order:1}main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-gallery > .pd-main{order:2}main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-gallery > .pd-cap{order:3;margin:10px 0 0 !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-gallery > .pd-thumbs{display:none !important}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info > .pd-price{order:4;margin:4px 0 20px !important;text-align:center}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info > .pd-price{position:relative}main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info > .pd-price .ttc{position:absolute;margin-left:.35em;bottom:.28em;white-space:nowrap}' +
      'main.pd .pd-top:has(> .pd-gallery.has-story) > .pd-info > *{order:5}' +
    '}' +
    '.pd-cap{display:flex;justify-content:center;margin:12px 0 2px}.pd-cap[hidden]{display:none}' +
    '.pd-cap-n{font:500 11.5px/1 \'DM Mono\',monospace;letter-spacing:.2em;color:#8A6A3B}' +
    'svg.pd-cover-big{display:block;height:calc(clamp(30px,3vw,42px) * .873);margin:0;width:auto;overflow:visible}' +
    'svg.pd-cover-big text{font:600 120px/1 Manrope,Arial,sans-serif;letter-spacing:-.01em;dominant-baseline:alphabetic}' +
    'svg.pd-cover-big .b0{fill:#FFFFFF;stroke:#F0462A;stroke-width:3.5;paint-order:stroke;filter:drop-shadow(0 0 3px rgba(240,70,42,.45)) drop-shadow(0 0 10px rgba(240,80,40,.2))}' +
    'svg.pd-cover-big .b1{fill:none;stroke:#FF8A55;stroke-width:1.5;opacity:.5}' +
    'svg.pd-cover-big .b2{fill:none;stroke:#FFE3C2;stroke-width:2.2;stroke-linecap:round;stroke-dasharray:34 242;opacity:.75;filter:drop-shadow(0 0 3px rgba(255,160,90,.7));animation:pdTrace 3.6s linear infinite}' +
    '@keyframes pdTrace{to{stroke-dashoffset:-276}}' +
    '@media (prefers-reduced-motion:reduce){svg.pd-cover-big .b2{animation:none;opacity:0}}' +
    '.pd-cover-t{margin:0;padding:0;border:0;font:600 clamp(30px,3vw,42px)/1.05 Manrope,Arial,sans-serif;letter-spacing:-.01em;text-transform:uppercase;white-space:nowrap}' +
    '.pd-cover-t.pd-cover-solo{margin:0;padding:0;border:0;white-space:normal;overflow:hidden;text-overflow:ellipsis;font:700 clamp(15px,1.7vw,20px)/1.2 Manrope,Arial,sans-serif;letter-spacing:.02em;text-transform:none;max-width:70%}' +
    '.pc-wash.pc-heat{border-color:#FF5A1F;box-shadow:0 0 6px #FF4D1A,0 0 16px rgba(255,77,26,.85),0 0 30px rgba(255,60,0,.5),inset 0 0 10px rgba(255,90,30,.45);color:#FFFFFF;text-shadow:none;font-weight:800;letter-spacing:.16em}' +
        '.pc-wash.pc-heat b{font-weight:800;font-size:1em;letter-spacing:0;margin-right:.15em;color:#FFFFFF;text-shadow:none}' +
    '.pc-wash.pc-heat svg{width:18px;height:18px;stroke:#FF6A2B;filter:none}' +
    '.pc-car > .pc-wash{transition:none}.pc-car.is-swing > .pc-wash{opacity:0}' +
    '.pc-swing .pc-wash-sw{z-index:2;backface-visibility:hidden;-webkit-backface-visibility:hidden;transition:transform 1s cubic-bezier(.45,0,.2,1),opacity 1s cubic-bezier(.45,0,.2,1)}' +
    '.pc-swing .pc-wash-sw.pc-swing-out{opacity:1}.pc-swing.is-go .pc-wash-sw.pc-swing-out{opacity:0}' +
    '.pc-swing .pc-wash-sw.pc-swing-in{opacity:0}.pc-swing.is-go .pc-wash-sw.pc-swing-in{opacity:1}' +
    '.pd-photo-txt{position:absolute;left:clamp(14px,2vw,24px);top:clamp(12px,1.8vw,22px);z-index:4;pointer-events:none;font:800 clamp(22px,3vw,38px)/1 Manrope,Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;white-space:nowrap;background-image:linear-gradient(90deg,#7CC4FA 0%,#3E9BEA 14%,#B9E0FF 26%,#FFD27A 38%,#F5A623 50%,#E8641F 62%,#FFD27A 74%,#B9E0FF 86%,#7CC4FA 100%);background-size:200% 100%;background-repeat:repeat-x;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 1px 1px rgba(0,0,0,.35)) drop-shadow(0 2px 6px rgba(0,0,0,.2));animation:pdTxtFlow 4s linear infinite}' +
    '@keyframes pdTxtFlow{from{background-position:0% 50%}to{background-position:200% 50%}}' +
    '@media (prefers-reduced-motion:reduce){.pd-photo-txt{animation:none}}' +
    '.pc-view{position:absolute;left:10px;top:10px;z-index:4;padding:4px 9px;background:rgba(14,20,26,.78);color:#fff;font:500 10.5px/1.2 Manrope,Arial,sans-serif;letter-spacing:.04em;pointer-events:none;opacity:0;transition:opacity .15s ease}' +
    '.pc-view.is-on{opacity:1}' +
    '.pc-car-slide{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:center;opacity:0;transition:opacity .35s ease;pointer-events:none}' +
    '.pc-car-slide.is-on{opacity:1}' +
    '.pc-snap .pc-track{position:absolute;inset:0;display:flex;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch;scrollbar-width:none;touch-action:pan-x pan-y}.pc-snap .pc-track::-webkit-scrollbar{display:none}' +
    '.pc-snap .pc-track > *{position:relative !important;inset:auto !important;flex:0 0 100%;width:100% !important;height:100% !important;opacity:1 !important;visibility:visible !important;scroll-snap-align:start;scroll-snap-stop:always;transition:none !important;object-fit:contain}' +
    '.pc-snap .pc-arrow{display:none !important}' +
    '.pc-snap .pc-cell > img{position:absolute !important;inset:0 !important;width:100% !important;height:100% !important;opacity:1 !important;visibility:visible !important;object-fit:contain;transition:none !important}' +
    '.pc-snap > .pc-wash,.pc-snap > .pc-thermal,.pc-snap > .pc-view{display:none !important}' +
    // l'effet orange d'un badge reste dans sa photo (ne déborde pas sur la photo voisine)
    '.pc-snap .pc-cell{overflow:hidden}' +
    // Complétez votre tenue : pas de signature 'Otreau en haut à droite des photos
    '.pd-cross .pc-car::after{content:none !important}' +
    '.pc-dots{display:none !important}' +
    '.pc-arrow{background:transparent !important;box-shadow:none !important;border:0 !important;border-radius:0 !important;width:28px !important}.pc-arrow:hover{background:transparent !important}.pc-arrow svg{width:18px !important;height:18px !important;stroke:#000000 !important;stroke-width:2.2 !important;filter:drop-shadow(0 0 1px #FFFFFF) drop-shadow(0 0 3px #FFFFFF) drop-shadow(0 0 8px rgba(255,255,255,.95)) drop-shadow(0 0 16px rgba(255,255,255,.8))}.pc-arrow-prev{left:2px !important}.pc-arrow-next{right:2px !important}' +
    '.pc-car::after{content:"\\2019Otreau";position:absolute;top:10px;right:12px;z-index:3;font:300 13px/1 Manrope,sans-serif;letter-spacing:.01em;color:#8A949B;pointer-events:none}' +
    '.pc-car{perspective:1100px}.pc-car.is-swing > img{visibility:hidden}.pc-swing{position:absolute;inset:0;z-index:1;pointer-events:none;perspective:1100px;overflow:hidden}.pc-swing img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block;backface-visibility:hidden;-webkit-backface-visibility:hidden;transform-origin:50% 50%;transition:transform 1s cubic-bezier(.45,0,.2,1),opacity 1s cubic-bezier(.45,0,.2,1),filter 1s ease}.pc-swing-out{transform:rotateY(0) scale(1);opacity:1}.pc-swing-in{transform:rotateY(calc(var(--d) * 70deg)) scale(.86);opacity:0;filter:brightness(.85)}.pc-swing.is-go .pc-swing-out{transform:rotateY(calc(var(--d) * -70deg)) scale(.86);opacity:0;filter:brightness(.85)}.pc-swing.is-go .pc-swing-in{transform:rotateY(0) scale(1);opacity:1;filter:none}' +
    '.pc-arrow{position:absolute;top:50%;z-index:2;width:32px;height:32px;margin-top:-16px;border:0;border-radius:50%;background:rgba(255,255,255,.88);box-shadow:0 2px 8px rgba(0,0,0,.12);display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:0;transition:opacity .2s,background .2s}' +
    '.pc-arrow svg{width:15px;height:15px;fill:none;stroke:#14212B;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}' +
    '.pc-arrow:hover{background:#fff}' +
    '.pc-arrow-prev{left:10px}.pc-arrow-next{right:10px}' +
    'a:hover .pc-arrow,.pc-car:focus-within .pc-arrow{opacity:1}' +
    '@media (hover:none){.pc-arrow{opacity:.9}}' +
    '.pc-dots{position:absolute;left:0;right:0;bottom:12px;z-index:2;display:flex;justify-content:center;gap:6px;opacity:0;transition:opacity .3s}' +
    'a:hover .pc-dots{opacity:1}' +
    '@media (hover:none){.pc-dots{opacity:1}}' +
    '.pc-dots span{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,.55);box-shadow:0 0 2px rgba(0,0,0,.3);transition:background .3s,transform .3s}' +
    '.pc-dots span.is-on{background:#fff;transform:scale(1.25)}' +
    '.pd-main.has-media{background:transparent}' +
    '.pc-colors{display:flex;justify-content:center;flex-wrap:wrap;gap:12px;margin-top:6px;padding:4px}' +
    '.pc-color{width:22px;height:22px;padding:0;border-radius:50%;border:0;box-shadow:0 0 0 1px rgba(20,33,43,.12);cursor:pointer;font:700 10px Manrope,sans-serif;color:#14212B;background:#F4F3EF;transition:transform .15s,box-shadow .15s}' +
    '.pc-color:hover{transform:scale(1.12)}' +
    '.pc-color[aria-pressed="true"]{transform:scale(1.08);box-shadow:0 0 0 3px #FFFFFF,0 0 0 5px #F5A623,0 4px 10px rgba(20,33,43,.25)}' +
    '.pc-arrow[hidden]{display:none !important}' +
    'html.shop-pending [data-handle],html.shop-pending .pd-x[data-shop-handle]{visibility:hidden}' +
    '@media (min-width:561px){.product-grid.is-few{grid-template-columns:repeat(var(--n),minmax(0,300px)) !important;justify-content:center}}' +
    '.pd-info .pd-size-row{position:relative;justify-content:flex-start !important;gap:10px !important;padding:10px calc(50% - 30px) !important;scroll-snap-type:x mandatory;' +
      '-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 22%,#000 78%,transparent 100%);mask-image:linear-gradient(90deg,transparent 0,#000 22%,#000 78%,transparent 100%)}' +
    '.pd-info .pd-size-row > *{margin:0 !important;scroll-snap-align:center;scroll-snap-stop:normal;transition:transform .12s ease-out,opacity .12s ease-out,background .1s,color .1s}' +
    '.pd-info .pd-size-row.has-pick > :not([aria-pressed="true"]){transform:scale(.9);opacity:.7}' +
    '.pd-info .pd-size-row > [aria-pressed="true"]{transform:scale(1.22);opacity:1;z-index:1}' +
    /* mobile : toutes les tailles visibles d'un coup, en grille, sans roue ni agrandissement (plus de grand carré noir) */
    '@media (max-width:900px){main.pd .pd-info .pd-size-field .pd-size-row.pd-size-row{display:flex !important;flex-wrap:wrap !important;justify-content:center !important;gap:8px !important;padding:8px 0 !important;overflow:visible !important;scroll-snap-type:none !important;-webkit-mask-image:none !important;mask-image:none !important}main.pd .pd-info .pd-size-field .pd-size-row.pd-size-row > *{transform:none !important;opacity:1 !important;min-width:48px !important;min-height:44px !important;flex:0 0 auto !important}main.pd .pd-info .pd-size-field .pd-size-row.pd-size-row::before,main.pd .pd-info .pd-size-field .pd-size-row.pd-size-row::after{content:none !important;display:none !important}}' +
    /* collection et accueil : cadres gris animés pendant le chargement des cartes, au lieu d'une grille vide */
    'html.shop-pending .product-grid > a[data-handle]{visibility:visible !important;min-height:360px;background:linear-gradient(90deg,#ECE7DD 25%,#F6F2EA 50%,#ECE7DD 75%) !important;background-size:200% 100% !important;animation:oSk 1.2s linear infinite}html.shop-pending .product-grid > a[data-handle] > *{visibility:hidden}@keyframes oSk{to{background-position:-200% 0}}' +
    '.pd-pack-items div.is-off{opacity:1 !important}' +
    '.pd-pack-items div.is-off > svg,.pd-pack-items div.is-off > span{opacity:.35}' +
    '.pd-pack-add{display:none;margin-top:4px;min-height:34px;padding:0 14px;border:0;border-radius:999px;background:#14212B;color:#fff;font:700 12.5px Manrope,sans-serif;cursor:pointer;white-space:nowrap}' +
    '.pd-pack-add:hover{background:#2A3A46}' +
    '.pd-pack-items div.is-off .pd-pack-add{display:inline-flex;align-items:center}' +
    '.pd-arrow{position:absolute;top:50%;z-index:2;width:40px;height:40px;margin-top:-20px;border:0;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 2px 10px rgba(0,0,0,.12);display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:.85;transition:opacity .2s,background .2s}' +
    '.pd-arrow:hover{opacity:1;background:#fff}' +
    // Guide des tailles des pages produits : photo sans flèches, donc plus de lettres A, B, C, D dans le tableau
    'main.pd #guide-tailles .size-table .key{display:none !important}' +
    '.pd-arrow svg{width:18px;height:18px;fill:none;stroke:#14212B;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}' +
    '.pd-arrow-prev{left:12px}.pd-arrow-next{right:12px}' +
    '.pd-main .pd-arrow,.pd-main .pd-count{opacity:0;pointer-events:none;transition:opacity .25s}' +
    '.pd-main.is-ui .pd-arrow,.pd-main.is-ui .pd-count{opacity:.9;pointer-events:auto}' +
    '@media (hover:hover){.pd-main:hover .pd-arrow,.pd-main:hover .pd-count{opacity:.9;pointer-events:auto}}' +
    '.pd-main .pd-arrow:hover{opacity:1}' +
    '.pd-arrow{background:transparent !important;box-shadow:none !important;border:0 !important;border-radius:0 !important;width:36px !important}.pd-arrow:hover{background:transparent !important}' +
    '.pd-arrow svg{width:22px !important;height:22px !important;stroke:#000000 !important;stroke-width:2.2 !important;filter:drop-shadow(0 0 1px #FFFFFF) drop-shadow(0 0 3px #FFFFFF) drop-shadow(0 0 8px rgba(255,255,255,.95)) drop-shadow(0 0 16px rgba(255,255,255,.8))}' +
    '.pd-arrow-prev{left:4px !important}.pd-arrow-next{right:4px !important}' +
    '@media (hover:none),(max-width:900px){main.pd .pd-main .pd-arrow.pd-arrow,main.pd .pd-gallery > .pd-arrow.pd-arrow,main.pd .pd-gallery.has-story > .pd-arrow.pd-arrow{opacity:.9 !important;visibility:visible !important;pointer-events:auto !important;transition:none !important}}' +
    '.pd-thumbs{display:flex !important;flex-wrap:nowrap;gap:8px;overflow:hidden}' +
    '.pd-thumbs .pd-thumb{position:relative;flex:0 0 auto;width:68px;height:68px;aspect-ratio:auto}' +
    '.pd-thumb-more{font:700 20px/1 Manrope,sans-serif;letter-spacing:.05em;color:#14212B;background:transparent !important;border:1.5px solid #E4DFD5 !important}' +
    '.pd-thumb-more:hover{border-color:#14212B !important}' +
    '.pd-thumb-play{position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(0,0,0,.55)}' +
    '.pd-thumb-play::after{content:"";position:absolute;left:8px;top:6px;border-left:8px solid #fff;border-top:5px solid transparent;border-bottom:5px solid transparent}' +
    '@media (max-width:480px){.pd-thumbs .pd-thumb{width:56px;height:56px}}' +
    '.pd-thumb.has-img{background:transparent;border-color:#E4DFD5}' +
    '.pd-thumb.has-img.is-active{border-color:#14212B}' +
    '.ttc{font-size:.62em;font-weight:600;letter-spacing:.04em;opacity:.7;margin-left:2px}' +
    '.is-out{position:relative;opacity:.45;text-decoration:line-through}' +
    '.pd-stock{display:flex;align-items:center;justify-content:center;gap:8px;margin:12px 0 0;font:700 14px/1.2 Manrope,sans-serif;color:#14212B}' +
    'main.pd .pd-info .pd-stock:not(.is-out){color:#1E7A3C !important}' +
    'main.pd .pd-info .pd-stock{margin-top:4px !important;gap:4px !important;font-size:13.5px !important;letter-spacing:.02em}' +
    'main.pd .pd-info .pd-stock .pd-stock-dot{display:none !important}' +
    'main.pd .pd-info .pd-size-field .pd-opt{position:relative}' +
    '.pd-sel-dot{position:absolute;top:6px;left:50%;margin-left:-2.5px;width:5px;height:5px;border-radius:50%;background:#2FA05A;animation:pdStockBlink 1.6s ease-in-out infinite;pointer-events:none}' +
    '.pd-sel-dot.is-out{background:#8A949B;animation:none}' +
    // Avec ou sans batterie : petite photo de la batterie à gauche des deux choix, estompée si « Sans batterie »
    '.pd-batt-field:has(> .pd-batt-side){display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;column-gap:0}.pd-batt-field > .pd-batt-side{justify-self:end;margin-right:14px}@media (min-width:901px){.pd-batt-field > .pd-batt-side{height:128px !important}}@media (max-width:640px){.pd-batt-field > .pd-batt-side{margin-right:8px}}.pd-batt-field > .pd-batt-side{align-self:center;margin-top:-44px;margin-bottom:-44px}@media (min-width:901px){.pd-batt-field > .pd-batt-side{margin-top:-64px;margin-bottom:-64px}}' +
    '.pd-batt-field:has(> .pd-batt-side) > .pd-batt-q{grid-column:1 / -1}' +
    '.pd-batt-field > .pd-batt-side{display:block;height:88px;width:auto;filter:drop-shadow(0 6px 8px rgba(20,33,43,.25));transition:opacity .3s ease,filter .3s ease}' +
    '.pd-batt-field:has(.pd-opt[aria-pressed="true"][data-value^="Sans"]) > .pd-batt-side,.pd-batt-field:has(.pd-opt[aria-pressed="true"][data-value^="sans"]) > .pd-batt-side{opacity:.35;filter:grayscale(1)}' +
    // Description (mobile) : lignes Genre / Matière / Zones… serrées, sans le format carré des tuiles
    '@media (max-width:640px){main.pd .pd-details .pd-props .pd-row{aspect-ratio:auto !important;height:auto !important;min-height:0 !important;padding-top:14px !important;padding-bottom:14px !important}}' +
    // le repère vert n'apparaît que sous la taille sélectionnée (jamais en point sur l'ancienne taille pendant le changement)
    ':not([aria-pressed="true"]) > .pd-sel-dot{display:none !important}' +
    '@media (prefers-reduced-motion:reduce){.pd-sel-dot{animation:none}}' +
    'main.pd .pd-info .pd-size-row > [aria-pressed="true"]{transform:scale(var(--pd-sel-k,1.22)) !important}' +
    '.pd-stock-dot{width:8px;height:8px;border-radius:50%;background:#1E7A3C;box-shadow:0 0 0 0 rgba(30,122,60,.45);animation:pdStockBlink 1.6s ease-in-out infinite}' +
    '@keyframes pdStockBlink{0%,100%{opacity:1;box-shadow:0 0 0 0 rgba(30,122,60,.45)}50%{opacity:.35;box-shadow:0 0 0 5px rgba(30,122,60,0)}}' +
    '@media (prefers-reduced-motion:reduce){.pd-stock-dot{animation:none}}' +
    '.pd-size-field > .pd-stock{flex:0 0 100%;width:100%;order:0}' +
    '.pd-size-line{flex:0 0 100%;display:flex;flex-wrap:nowrap;align-items:center;justify-content:center;gap:4px;min-width:0}' +
    '.pd-size-line > .pd-opts{flex:0 1 auto !important;min-width:0 !important;width:auto !important}' +
    '.pd-size-line > .pd-size-link{flex:none !important;width:auto !important;margin:0 0 0 12px !important;white-space:nowrap;align-self:center;order:0}' +
    '@media (max-width:640px){.pd-size-line{justify-content:space-between}.pd-size-line > .pd-label{flex:none}.pd-size-line > .pd-size-link{font-size:12px !important;line-height:1.3;margin-left:6px !important;white-space:normal !important;width:66px !important;text-align:left !important}}' +
    '.pd-faq-row .pd-a a.pd-link{font:inherit !important;color:inherit !important;letter-spacing:inherit !important;text-transform:inherit !important;text-decoration:underline !important;text-decoration-color:rgba(20,33,43,.28) !important;text-decoration-thickness:1px !important;text-underline-offset:3px !important;transition:text-decoration-color .2s}' +
    '.pd-faq-row .pd-a a.pd-link:hover,.pd-faq-row .pd-a a.pd-link:focus-visible{text-decoration-color:rgba(20,33,43,.7) !important}' +
    '.pd-stock.is-out{color:#8A949B}.pd-stock.is-out .pd-stock-dot{background:#8A949B;box-shadow:0 0 0 4px rgba(138,148,155,.16);animation:none}' +
    'body.oc-lock{overflow:hidden}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var overlay = document.createElement('div'); overlay.className = 'oc-overlay';
  var drawer = document.createElement('aside');
  drawer.className = 'oc-drawer'; drawer.setAttribute('aria-label', 'Panier'); drawer.setAttribute('aria-hidden', 'true');
  drawer.innerHTML = '<div class="oc-head"><h2>Votre panier</h2><button type="button" class="oc-close" aria-label="Fermer le panier">×</button></div>' +
    '<div class="oc-body"></div><div class="oc-foot"></div>';
  document.body.appendChild(overlay); document.body.appendChild(drawer);
  var body = drawer.querySelector('.oc-body'), foot = drawer.querySelector('.oc-foot');
  // Page « Panier » (panier.html) : le panier s'affiche dans la page, pas dans le tiroir
  var cartPage = document.getElementById('cart-page');
  if (cartPage) { body = cartPage.querySelector('.cp-lines'); foot = cartPage.querySelector('.cp-sum'); }
  var CART_URL = 'panier.html';

  function openCart() { if (cartPage) return; overlay.classList.add('is-open'); drawer.classList.add('is-open'); drawer.setAttribute('aria-hidden', 'false'); document.body.classList.add('oc-lock'); }
  function closeCart() { overlay.classList.remove('is-open'); drawer.classList.remove('is-open'); drawer.setAttribute('aria-hidden', 'true'); document.body.classList.remove('oc-lock'); }
  overlay.addEventListener('click', closeCart);
  drawer.querySelector('.oc-close').addEventListener('click', closeCart);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeCart(); });

  // icône panier du menu
  var badges = [];
  document.querySelectorAll('a[aria-label="Panier"]').forEach(function (a) {
    a.style.position = 'relative';
    var b = document.createElement('span'); b.className = 'oc-badge'; b.hidden = true; a.appendChild(b); badges.push(b);
    a.setAttribute('href', CART_URL);
    if (cartPage) a.setAttribute('aria-current', 'page');
    else a.addEventListener('click', function (e) { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); renderCart(); openCart(); });
  });

  // « Complétez votre tenue » dans le panier : gants et chaussettes chauffants, ajoutés en un clic (s'ils ne sont pas déjà dans le panier)
  var UPS_HANDLES = ['gants-chauffants', 'chaussettes-chauffantes'], upsP = null;
  function fillUpsell(box) {
    if (!box) return;
    if (!upsP) upsP = fetchProducts(UPS_HANDLES).catch(function () { return {}; });
    upsP.then(function (map) {
      if (!box.isConnected || !cart) return;
      var inCart = cart.lines.nodes.map(function (l) { return l.merchandise.product.handle; });
      var items = UPS_HANDLES.map(function (h) { return map[h]; }).filter(function (p) {
        return p && p.availableForSale && inCart.indexOf(p.handle) < 0 && inCart.indexOf(p.handle.replace(/-otreau$/, '')) < 0 && inCart.indexOf(p.handle + '-otreau') < 0;
      });
      if (!items.length) { box.hidden = true; return; }
      box.innerHTML = '<p class="oc-ups-h">Complétez votre tenue</p>' + items.map(function (p) {
        var v = p.variants.nodes.filter(function (x) { return x.availableForSale; })[0]; if (!v) return '';
        var img = (v.image || p.featuredImage || {}).url;
        return '<div class="oc-ups-i">' + (img ? '<img src="' + esc(sized(img, 160)) + '" alt="">' : '<span></span>') +
          '<div><p class="oc-ups-t">' + titleHtml(p.title, true) + '</p><p class="oc-ups-p">' + money(v.price) + '</p></div>' +
          '<button type="button" class="oc-ups-add" data-v="' + esc(v.id) + '">Ajouter</button></div>';
      }).join('');
      box.hidden = false;
      [].forEach.call(box.querySelectorAll('.oc-ups-add'), function (btn) {
        btn.addEventListener('click', function () {
          btn.disabled = true; btn.textContent = '…';
          addLines([{ merchandiseId: btn.dataset.v, quantity: 1 }]).then(function (c) { cart = c; renderCart(); })
            .catch(function () { btn.disabled = false; btn.textContent = 'Ajouter'; });
        });
      });
    });
  }
  function cartProductUrl(h) { var pp = (typeof PRODUCT_PAGES === 'object' && PRODUCT_PAGES) || {}; return pp[h] || 'collection.html'; }
  function renderCart(err) {
    if (cartPage) cartPage.classList.toggle('is-empty', !cart || !cart.lines.nodes.length);
    var n = cart ? cart.totalQuantity : 0;
    badges.forEach(function (b) { b.textContent = n; b.hidden = !n; });
    if (!cart || !cart.lines.nodes.length) {
      body.innerHTML = '<div class="oc-empty"><p style="margin:0">Votre panier est vide.</p>' +
        (cartPage ? '<p class="cp-empty-sub">Découvrez nos vêtements chauffants et ajoutez vos articles préférés.</p>' : '') +
        '<a class="oc-btn" href="index.html#collection">Voir la collection</a></div>' + (err ? '<p class="oc-msg">' + esc(err) + '</p>' : '');
      foot.innerHTML = ''; foot.hidden = true;
      body.querySelector('.oc-btn').addEventListener('click', closeCart);
      return;
    }
    foot.hidden = false;
    body.innerHTML = cart.lines.nodes.map(function (l) {
      var m = l.merchandise, img = (m.image || m.product.featuredImage || {}).url;
      var variant = m.title && m.title !== 'Default Title' ? m.title : '';
      // la batterie offerte a sa propre ligne sous l'article : on ne la répète pas dans « L / … / Noir »
      if (variant && (m.selectedOptions || []).length) variant = m.selectedOptions.filter(function (o) { return norm(o.name) !== 'batterie'; }).map(function (o) { return o.value; }).join(' / ');
      return '<div class="oc-line" data-line="' + esc(l.id) + '">' +
        (img ? '<img class="oc-img" src="' + esc(img + (img.indexOf('?') > -1 ? '&' : '?') + 'width=200') + '" alt="">' : '<div class="oc-img"></div>') +
        '<div><p class="oc-name">' + (cartPage ? '<a href="' + esc(cartProductUrl(m.product.handle)) + '">' + titleHtml(m.product.title, true) + '</a>' : titleHtml(m.product.title, true)) + '</p>' + (variant ? '<p class="oc-var">' + esc(variant) + '</p>' : '') +
        (((m.selectedOptions || []).some(function (o) { return norm(o.name) === 'batterie' && norm(o.value).indexOf('sans') !== 0; })) ? '<p class="oc-gift">🎁 Batterie 60\u00a0000\u00a0mAh · <b>Offerte</b> (valeur 49\u00a0€)</p>' : '') +
        '<div class="oc-qty"><button type="button" data-d="-1" aria-label="Retirer un">−</button><span>' + l.quantity + '</span><button type="button" data-d="1" aria-label="Ajouter un">+</button></div></div>' +
        '<div><div class="oc-price">' + money(l.cost.totalAmount) + '</div><button type="button" class="oc-rm">Retirer</button></div></div>';
    }).join('') + (err ? '<p class="oc-msg">' + esc(err) + '</p>' : '') + '<div class="oc-ups" hidden></div>';
    fillUpsell(body.querySelector('.oc-ups'));
    // Batterie expédiée séparément : prévenir dès le panier si une ligne contient une batterie
    var hasBatt = cart.lines.nodes.some(function (l) { return ((l.merchandise || {}).selectedOptions || []).some(function (o) { return norm(o.name) === 'batterie' && norm(o.value).indexOf('sans') !== 0; }); });
    var battNote = hasBatt ? '<div class="oc-batt"><span class="oc-batt-ic" aria-hidden="true"></span><p><b>Préparez-vous : votre batterie peut arriver en premier !</b> Elle voyage dans un colis séparé et peut vous parvenir avant votre vêtement (sous 7 à 10 jours).</p></div>' : '';
    var codes = cart.discountCodes || [], code = codes[0], disc = discountOf(cart), cur = cart.cost.subtotalAmount.currencyCode;
    // code de bienvenue appliqué : dit clairement ; aucun code : on propose le −5 € plutôt qu'un champ vide (le champ reste accessible, replié)
    var welcome = code && code.applicable && String(code.code).toUpperCase() === 'OTREAU5';
    var codeHtml = welcome
      ? '<div class="oc-code-on oc-welcome"><span class="oc-code-chip">✓ Code de bienvenue appliqué : −5\u00a0€</span><button type="button" class="oc-code-rm">Retirer</button></div>'
      : code
      ? '<div class="oc-code-on"><span class="oc-code-chip">' + esc(code.code) + '</span><button type="button" class="oc-code-rm">Retirer le code</button></div>' +
        (code.applicable ? '' : '<p class="oc-code-msg">Ce code n’est pas applicable à ce panier ; il sera vérifié au paiement.</p>')
      : '<div class="oc-offer"><span class="oc-offer-tag">−5\u00a0€</span><span class="oc-offer-txt">sur votre 1<sup>re</sup> commande</span><button type="button" class="oc-offer-btn">Appliquer</button></div>' +
        '<details class="oc-code-more"><summary>J’ai un autre code</summary><form class="oc-code" novalidate><label class="sr-only" for="oc-code-in">Code promo</label><input id="oc-code-in" name="code" placeholder="Code promo" autocomplete="off" maxlength="40"><button type="submit">Appliquer</button></form></details>';
    foot.innerHTML = '<div class="oc-sub"><span>Sous-total</span><span>' + ttc(cart.cost.subtotalAmount) + '</span></div>' +
      (disc > 0 ? '<div class="oc-disc"><span>Réduction' + (code ? ' (' + esc(code.code) + ')' : '') + '</span><span>−' + esc(money({ amount: disc, currencyCode: cur })) + '</span></div>' : '') +
      '<div class="oc-ship"><span>Livraison</span><span>Gratuite</span></div>' +
      (disc > 0 ? '<div class="oc-sub"><span>Total</span><span>' + ttc(cart.cost.totalAmount) + '</span></div>' : '') +
      codeHtml +
      '<p class="oc-note">Prix TTC. Livraison suivie gratuite en France métropolitaine.</p>' +
      battNote +
      '<a class="oc-btn oc-btn-heat" href="' + esc(cart.checkoutUrl) + '"><span><svg class="oc-lockic" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>Paiement sécurisé</span></a>' +
      (cartPage ? '<a class="cp-continue" href="index.html#collection">Continuer mes achats</a>' : '');
    if (cartPage) foot.insertAdjacentHTML('afterbegin', '<h2 class="cp-sum-t">Récapitulatif</h2>');
    var cf = foot.querySelector('.oc-code');
    if (cf) cf.addEventListener('submit', function (e) {
      e.preventDefault(); var v = (cf.code.value || '').trim().toUpperCase(); if (!v) return;
      var btn = cf.querySelector('button'); btn.disabled = true;
      setCodes([v]).then(function (c) { if (c) { cart = c; store(CODE_KEY, v); var ok = (c.discountCodes || []).some(function (x) { return x.code.toUpperCase() === v && x.applicable; }); renderCart(ok ? '' : 'Code « ' + v + ' » non reconnu ou non applicable à ce panier.'); } })
        .catch(function (er) { btn.disabled = false; renderCart('Impossible d’appliquer le code. ' + er.message); });
    });
    var cob = foot.querySelector('.oc-offer-btn');
    if (cob) cob.addEventListener('click', function () { cob.disabled = true; setCodes(['OTREAU5']).then(function (c) { if (c) { cart = c; store(CODE_KEY, 'OTREAU5'); renderCart(); } }).catch(function () { cob.disabled = false; }); });
    var crm = foot.querySelector('.oc-code-rm');
    if (crm) crm.addEventListener('click', function () { store(CODE_KEY, null); setCodes([]).then(function (c) { if (c) { cart = c; renderCart(); } }).catch(function () {}); });
    body.querySelectorAll('.oc-line').forEach(function (row) {
      var id = row.dataset.line, line = cart.lines.nodes.filter(function (l) { return l.id === id; })[0];
      function change(q) {
        row.classList.add('oc-busy');
        updateLine(id, q).then(function (c) { cart = c; renderCart(); })
          .catch(function (e) { row.classList.remove('oc-busy'); renderCart('Impossible de modifier le panier. ' + e.message); });
      }
      row.querySelectorAll('[data-d]').forEach(function (b) { b.addEventListener('click', function () { change(line.quantity + parseInt(b.dataset.d, 10)); }); });
      row.querySelector('.oc-rm').addEventListener('click', function () { change(0); });
    });
  }

  getCart().then(function (c) { if (c && pendingCode() && !(c.discountCodes || []).some(function (x) { return x.code.toUpperCase() === pendingCode(); })) return setCodes([pendingCode()]).catch(function () { return c; }); return c; }).then(function (c) { cart = c; renderCart(); if (c && cartPage) { syncTrackAttrs(c.id); document.dispatchEvent(new CustomEvent('otreau:cart', { detail: c })); } }).catch(function () { renderCart(); });

  /* ---------- cartes produit (accueil) ---------- */
  var cardEls = document.querySelectorAll('[data-handle],[data-shop-handle]');
  var handles = [];
  cardEls.forEach(function (el) { var h = el.dataset.handle || el.dataset.shopHandle; if (handles.indexOf(h) < 0) handles.push(h); });
  // tant que Shopify n'a pas répondu, on masque les cartes (évite d'afficher des produits qui n'existent pas)
  document.documentElement.classList.add('shop-pending');
  var pendingTimer = setTimeout(function () { document.documentElement.classList.remove('shop-pending'); }, 5000);
  function shopDone() { clearTimeout(pendingTimer); document.documentElement.classList.remove('shop-pending'); }

  // Retire du site tout produit qui n'existe pas (ou plus) dans Shopify :
  // cartes de l'accueil, lignes mobiles, liens du menu, suggestions de la page produit.
  function removeMissing(map) {
    document.querySelectorAll('[data-handle],[data-shop-handle]').forEach(function (el) {
      var h = el.dataset.handle || el.dataset.shopHandle; if (!map[h]) el.remove();
    });
    document.querySelectorAll('.cat-row').forEach(function (r) {
      var n = r.querySelectorAll('[data-handle]').length;
      if (!n) r.remove(); else if (n < 2) { var sm = r.querySelector('.cat-title small'); if (sm) sm.remove(); }
    });
    var grid = document.querySelector('.product-grid');
    if (grid) {
      // après le retrait des produits absents de Shopify : toujours 4 produits sur la première ligne
      [].slice.call(grid.querySelectorAll(':scope > a[data-handle]')).forEach(function (a, i) { a.classList.toggle('product-extra', i >= (innerWidth >= 1280 ? 5 : 4)); });
      var n = grid.querySelectorAll(':scope > a').length;
      if (!grid.querySelector('.product-extra')) { var w = document.querySelector('.show-all-wrap'); if (w) w.style.display = 'none'; }
      if (n && n < (innerWidth >= 1280 ? 5 : 4)) { grid.classList.add('is-few'); grid.style.setProperty('--n', n); }
      // filtres par type inutiles tant qu'il n'y a qu'un produit
      if (n < 2) { var tf = document.querySelector('.type-filters'); if (tf) tf.style.display = 'none'; }
    }
    document.querySelectorAll('.pd-cross-grid').forEach(function (g) { if (!g.querySelector('.pd-x,a[data-handle]')) { var sec = g.closest('section'); if (sec) sec.remove(); } });
  }

  /* ---------- page produit ---------- */
  var pdInfo = document.querySelector('[data-shopify-handle]');
  // retire l'écran d'attente (logo) une fois la page produit remplie avec les vraies données
  function pdReady() {
    var h = document.documentElement; if (!h.classList.contains('pd-loading')) return;
    requestAnimationFrame(function () { h.classList.add('pd-ready'); setTimeout(function () { h.classList.remove('pd-loading', 'pd-ready'); }, 450); });
  }
  if (pdInfo && handles.indexOf(pdInfo.dataset.shopifyHandle) < 0) handles.push(pdInfo.dataset.shopifyHandle);

  // Accueil : toute la collection vient de Shopify. Chaque produit publié reçoit sa carte
  // (les cartes déjà écrites dans la page sont réutilisées), avec une catégorie pour les filtres.
  function catOf(p) {
    var c = ((p.category && p.category.name) || '') + ' ' + (p.productType || '') + ' ' + (p.title || '');
    if (/chauffe[\s-]*mains?|hand[\s-]*warmer|accessoire/i.test(c)) return 'accessoires';
    if (/vest\b|vests|gilet/i.test(c)) return 'gilet';
    if (/parka/i.test(c)) return 'veste';   // les parkas sont rangées avec les vestes
    if (/glove|mitten|gant/i.test(c)) return 'gants';
    if (/sock|chaussette/i.test(c)) return 'chaussettes';
    return 'veste';
  }
  function pageOf(h) { return PRODUCT_PAGES[h] || 'collection.html'; }
  function buildCollection() {
    var grid = document.querySelector('.product-grid');
    if (!grid) return Promise.resolve();
    return gql('{ products(first: 100) { nodes { handle title productType category { name } } } }').then(function (d) {
      var tpl = grid.querySelector(':scope > a[data-handle]');
      var all = d.products.nodes;
      function strip(h) { return h.replace(/-otreau$/, ''); }
      all.forEach(function (p) {
        var card = [].slice.call(grid.querySelectorAll(':scope > a[data-handle]')).filter(function (a) { return strip(a.dataset.handle) === strip(p.handle); })[0];
        if (!card && tpl) {
          card = tpl.cloneNode(true);
          var v = card.querySelector('video');
          if (v) { var ph = document.createElement('div'); ph.className = 'pc-ph'; ph.setAttribute('style', 'width: 100%; aspect-ratio: 1 / 1; background: transparent'); v.replaceWith(ph); }
          card.querySelectorAll('.pc-car').forEach(function (c) { c.remove(); });
          card.dataset.handle = p.handle;
          var h3 = card.querySelector('h3'); if (h3) h3.innerHTML = titleHtml(p.title, true);
          var pr = card.querySelector('.pc-price'); if (pr) pr.textContent = '';
          grid.appendChild(card);
        }
        if (!card) return;
        card.dataset.cat = catOf(p);
        card.href = pageOf(p.handle);
        if (handles.indexOf(card.dataset.handle) < 0) handles.push(card.dataset.handle);
      });
      // les 4 premiers produits sont visibles, les suivants s'affichent avec « Voir toute la collection »
      [].slice.call(grid.querySelectorAll(':scope > a[data-handle]')).forEach(function (a, i) { a.classList.toggle('product-extra', i >= (innerWidth >= 1280 ? 5 : 4)); });
      document.dispatchEvent(new CustomEvent('otreau:collection'));
    }).catch(function () {});
  }

  buildCollection().then(function () { return fetchProducts(handles); }).then(function (map) {
    removeMissing(map);
    shopDone();
    // cartes (y compris les copies des lignes mobiles)
    document.querySelectorAll('[data-handle]').forEach(function (el) {
      var p = map[el.dataset.handle]; if (!p) return;
      var h3 = el.querySelector('h3');
      if (h3 && p.title) h3.innerHTML = titleHtml(p.title, true);
      // Accueil : la vidéo du site (dossier assets) reste toujours en premier,
      // puis les photos Shopify, accessibles avec les petites flèches.
      // Règle : la vidéo Shopify du produit sert UNIQUEMENT ici (accueil), en premier ;
      // à défaut, on garde la vidéo du dossier assets.
      var list = mediaList(p), shopVid = list.filter(function (x) { return x.type === 'video'; })[0];
      var imgs = list.filter(function (x) { return x.type === 'image'; });
      var vid = el.querySelector('video'), ph = vid || (h3 && h3.parentNode.previousElementSibling);
      // Accueil : pas de vidéo dans les cartes produit, uniquement les photos
      if (false && shopVid && ph) {
        if (!vid) {
          vid = document.createElement('video'); vid.muted = true; vid.playsInline = true; vid.loop = true; vid.autoplay = true; vid.preload = 'metadata';
          vid.setAttribute('style', 'width: 100%; aspect-ratio: 1 / 1; object-fit: cover; background: transparent; display: block');
          ph.replaceWith(vid); ph = vid;
        }
        vid.src = shopVid.src; if (shopVid.poster) vid.poster = sized(shopVid.poster, 800);
        vid.setAttribute('aria-label', shopVid.alt);
      }
      // Accueil : le défilement automatique ne montre que les photos du produit seul (détouré, sans mannequin ni fond) ;
      // au clic, toutes les photos sont accessibles
      if (imgs.length && ph) {
        if (vid) { var hold = document.createElement('div'); hold.className = 'pc-ph'; hold.setAttribute('style', 'width:100%;aspect-ratio:1/1'); vid.replaceWith(hold); ph = hold; vid = null; }
        (function (ph, imgs) {
          var cand = imgs.filter(function (x) { return !x.model && !isTechPhoto(x.src, x.rawAlt); });
          Promise.all(cand.map(function (x) { return isCutout(x.src); })).then(function (ok) {
            var packs = cand.filter(function (_, k) { return ok[k]; });
            var pick = packs.length ? packs : imgs.filter(function (x) { return !isTechPhoto(x.src, x.rawAlt); });
            if (!pick.length) pick = imgs;
            // toutes les photos restent accessibles aux flèches ; seules celles retenues défilent toutes seules
            var all = imgs.map(function (x) { return Object.assign({}, x, { auto: pick.indexOf(x) > -1 || !!x.thermal || !!x.zones || !!x.water }); });
            var first = 0; all.some(function (x, k) { if (x.auto) { first = k; return true; } });
            // 1re photo des cartes : celle des zones chauffantes (repérée par son nom), à défaut la 2e photo des vêtements chauffants
            var zi = -1; all.some(function (x, k) { if (x.zones) { zi = k; return true; } });
            if (zi < 0 && battMode(p) === 'included' && all.length > 1) zi = 1;
            if (zi >= 0) { first = zi; all[zi].auto = true; }
            if (ph.isConnected) cardCarousel(ph, all, false, first ? { start: first } : undefined);
          });
        })(ph, imgs);
      }
      else if (vid) { var ph2 = document.createElement('div'); ph2.className = 'pc-ph'; ph2.setAttribute('style', 'width:100%;aspect-ratio:1/1;background:#EFEFEF'); vid.replaceWith(ph2); }
      var price = el.querySelector('.pc-price');
      if (!price && h3) { price = document.createElement('p'); price.className = 'pc-price'; h3.insertAdjacentElement('afterend', price); }
      // Batterie, d'après Shopify : « incluse » (plus de version Sans batterie), « en option » (les deux versions existent)
      // ou sans objet (pas d'option Batterie : gants, chaussettes, chauffe-mains)
      var bMode = battMode(p);
      if (price) {
        // un seul prix : celui de la variante que la fiche présélectionne (même taille, même couleur), pour que carte et fiche concordent
        var dv = defaultVariant(p);
        if (dv) price.innerHTML = ttc(dv.price);
        else { var pv = bMode === 'option' ? p.variants.nodes : withBattery(p), lo = pv.reduce(function (a, b) { return parseFloat(b.price.amount) < parseFloat(a.price.amount) ? b : a; }); price.innerHTML = ttc(lo.price); }
      }
      battFeat(el, p, bMode);
      cardColors(el, p);
      var sizes = el.querySelector('.pc-sizes'), opt = optionOf(p, 'Taille');
      if (sizes && !opt) sizes.hidden = true;   // produit sans option Taille dans Shopify
      if (sizes && opt) {
        sizes.innerHTML = opt.optionValues.map(function (v) {
          var ok = !p.availableForSale || valueAvailable(p, opt.name, v.name);
          return '<li' + (ok ? '' : ' class="is-out" title="Épuisé"') + '>' + esc(v.name) + '</li>';
        }).join('');
      }
    });
    // Produit en brouillon, archivé ou supprimé dans Shopify : la page n'est plus indexée et renvoie vers la collection
    if (pdInfo && !map[pdInfo.dataset.shopifyHandle]) {
      var nr = document.createElement('meta'); nr.name = 'robots'; nr.content = 'noindex'; document.head.appendChild(nr);
      document.querySelectorAll('script[type="application/ld+json"]').forEach(function (x) { x.remove(); });
      location.replace('collection.html');
      return;
    }
    if (pdInfo) { try { initProductPage(map[pdInfo.dataset.shopifyHandle]); } finally { pdReady(); } try { document.dispatchEvent(new CustomEvent('otreau:view_item', { detail: map[pdInfo.dataset.shopifyHandle] })); } catch (e) {} }
  }).catch(function (e) {
    shopDone();
    if (window.console) console.warn('[Otreau] Shopify indisponible :', e.message);
    if (pdInfo) { try { initProductPage(null); } finally { pdReady(); } }
  });

  /* ---------- page produit : texte à gauche de la photo (zones chauffantes) ---------- */
  // Contenu par produit. Les produits absents n'affichent que le titre (nombre de zones) et la phrase d'accroche.
  var STORY_ICONS = { wash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6l2 13h14l2-13"/><path d="M3.8 10c1.4-1.2 2.8-1.2 4.2 0s2.8 1.2 4.2 0 2.8-1.2 4.2 0 2.8 1.2 3.8.2"/></svg>', drop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c3.5 4.4 5.5 7.6 5.5 10.2a5.5 5.5 0 0 1-11 0c0-2.6 2-5.8 5.5-10.2z"/></svg>', air: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 14h15a3 3 0 1 1-3 3"/></svg>', batt: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="16" height="10" rx="1.5"/><path d="M21 10.5v3"/><path d="M6.5 10v4M9.5 10v4M12.5 10v4"/></svg>', bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3L5 14h6l-1 7 8-11h-6z"/></svg>', phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/></svg>', clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>', lvl1: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8 15h8"/></svg>', lvl2: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8 15h8M8 11.5h8"/></svg>', lvl3: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8 15h8M8 11.5h8M8 8h8"/></svg>', heat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 20c-2-2.5-2-4.5 0-7s2-4.5 0-7"/><path d="M12.5 20c-2-2.5-2-4.5 0-7s2-4.5 0-7"/><path d="M17 20c-2-2.5-2-4.5 0-7s2-4.5 0-7"/></svg>', thermo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9v7.5"/><circle cx="12" cy="17.5" r="1.4"/></svg>' };
  var PD_STORY = {
    'veste-otreau': {
      items: [
        { ico: 'heat', t: '2 zones à l’avant', d: 'Chaleur au niveau du ventre et des poches' },
        { ico: 'heat', t: '1 zone dans le dos', d: 'Chaleur homogène du haut du dos' },
        { ico: 'heat', t: '1 zone dans la capuche', d: 'Protège la tête et la nuque' },
        { ico: 'thermo', t: 'Réglage de la température', d: '3 niveaux de chaleur selon vos besoins' }
      ]
    },
    'gilet-camouflage': {
      items: [
        { ico: 'heat', t: '3 zones à l’avant', d: 'Une dans le col, deux sur le ventre' },
        { ico: 'heat', t: '6 zones dans le dos', d: 'Épaules, colonne et taille' },
        { ico: 'thermo', t: '3 niveaux de chaleur', d: 'Environ 25, 35 ou 45 °C' }
      ]
    },
    'sweat-fin': {
      items: [
        { ico: 'heat', t: '2 zones à l’avant', d: 'Chaleur au niveau du ventre' },
        { ico: 'heat', t: '3 zones dans le dos', d: 'En haut du dos et sur les lombaires' },
        { ico: 'thermo', t: '3 modes de chaleur', d: 'Environ 50, 55 ou 60 °C' }
      ]
    },
    'gilet-ultra-fin': {
      items: [
        { ico: 'heat', t: '2 zones à l’avant', d: 'Chaleur au niveau du ventre' },
        { ico: 'heat', t: '1 zone entre les omoplates', d: 'Chaleur en haut du dos' },
        { ico: 'heat', t: '2 zones en bas du dos', d: 'Chaleur au niveau des reins' },
        { ico: 'thermo', t: 'Réglage de la température', d: '3 niveaux de chaleur selon vos besoins' }
      ]
    },
    'parka': {
      items: [
        { ico: 'heat', t: '2 zones à l’avant', d: 'Une chaleur de chaque côté, à l’avant' },
        { ico: 'heat', t: '1 grande zone dans le dos', d: 'Chaleur répartie sur tout le dos' },
        { ico: 'thermo', t: 'Réglage de la température', d: '3 niveaux de chaleur selon vos besoins' }
      ]
    },
    'parka-femme': {
      items: [
        { ico: 'heat', t: '2 zones à l’avant', d: 'Une chaleur de chaque côté, à l’avant' },
        { ico: 'heat', t: '1 grande zone dans le dos', d: 'Chaleur répartie sur tout le dos' },
        { ico: 'thermo', t: 'Réglage de la température', d: '3 niveaux de chaleur selon vos besoins' }
      ]
    },
    'softshell': {
      items: [
        { ico: 'heat', t: '2 zones à l’avant', d: 'En bas du ventre, au niveau des poches' },
        { ico: 'heat', t: '6 zones dans le dos', d: 'Du haut au bas du dos' },
        { ico: 'heat', t: '1 zone dans le col', d: 'Garde la nuque au chaud' },
        { ico: 'thermo', t: 'Écran de température', d: '3 niveaux : 39, 45 ou 55 °C' }
      ]
    },
    'veste-polaire': {
      items: [
        { ico: 'heat', t: '2 zones à l’avant', d: 'En bas du ventre, une de chaque côté' },
        { ico: 'heat', t: '1 grande zone dans le dos', d: 'Chaleur répartie sur tout le dos' },
        { ico: 'heat', t: '1 zone dans la capuche', d: 'Protège la tête et la nuque' },
        { ico: 'thermo', t: 'Température constante', d: '3 niveaux : 45, 55 ou 65 °C' }
      ]
    },
    'gilet-avec-capuche': {
      items: [
        { ico: 'heat', t: 'Cou et épaules', d: 'La chaleur remonte jusqu’au col' },
        { ico: 'heat', t: 'Ventre', d: 'Zones à l’avant, réglage « ventre »' },
        { ico: 'heat', t: 'Dos et bas du dos', d: 'Zones à l’arrière, réglage « dos »' },
        { ico: 'thermo', t: '3 niveaux de chaleur', d: '38, 46 ou 53 °C' }
      ]
    },
    'sweet': {
      items: [
        { ico: 'heat', t: '2 zones dans la poche avant', d: 'Pour se réchauffer les mains' },
        { ico: 'heat', t: '6 zones dans le dos', d: 'Chaleur répartie du haut au bas du dos' },
        { ico: 'heat', t: '1 zone dans la capuche', d: 'Protège la tête et la nuque' },
        { ico: 'thermo', t: 'Réglage de la température', d: '3 niveaux de chaleur selon vos besoins' }
      ]
    }
  };
  var STORY_TEXT = 'Une chaleur ciblée et homogène pour rester au chaud, par tous les temps.';
  // Détails visibles sur la photo des finitions (4 zooms), par produit
  var FINITIONS = {
    'veste-otreau': { h: 'Les finitions', p: 'Quatre détails pensés pour tenir chaud et durer.', items: [
      { t: 'Capuche ajustable', d: 'Cordons de serrage pour la fermer au vent' },
      { t: 'Poignets élastiqués', d: 'Le froid reste dehors, la chaleur dedans' },
      { t: 'Bouton de chaleur', d: 'Sur la poitrine, à portée de main' },
      { t: 'Fermeture zippée', d: 'Zip intégral jusqu’au col montant' } ] },
    'gilet': { h: 'Les finitions', p: 'Quatre détails pensés pour tenir chaud et durer.', items: [
      { t: 'Col montant zippé', d: 'Protège le cou du vent' },
      { t: 'Matelassage en diagonale', d: 'Le garnissage reste bien réparti' },
      { t: 'Boutons de commande', d: 'Sur la poitrine, à portée de main' },
      { t: 'Poches zippées', d: 'Vos affaires restent en place' } ] }
  };
  // Températures des niveaux de chaleur (seulement quand elles sont connues pour le produit)
  // petite photo du bouton allumé, une par niveau (couleur du voyant)
  var LEVEL_IMGS = { 'veste-otreau': ['assets/niveau-bleu.webp', 'assets/niveau-blanc.webp', 'assets/niveau-rouge.webp'], 'doudoune': ['assets/niveau-bleu.webp', 'assets/niveau-blanc.webp', 'assets/niveau-rouge.webp'] };
  var LEVEL_TEMPS = { 'veste-otreau': ['voyant bleu · 40 – 45 °C', 'voyant blanc · 45 – 50 °C', 'voyant rouge · 50 – 55 °C'], 'doudoune': ['voyant bleu · 30 °C', 'voyant blanc · 40 °C', 'voyant rouge · 50 °C'] };
  // Contenu du bloc de gauche selon la photo affichée
  function storyContent(it, handle) {
    var h = String(handle || ''), base = h.replace(/-otreau$/, '');
    var n = ZONES_COUNT[h] || ZONES_COUNT[base] || 0;
    var f = it ? decodeURIComponent(String(it.src || '').split('?')[0].split('/').pop()).replace(/[_-]+/g, ' ') : '';
    if (it && it.zones && n) {
      var cfg = PD_STORY[h] || PD_STORY[base] || {};
      // sans détail des emplacements pour ce produit : points clés communs à tous nos vêtements
      var gen = [
        { ico: 'heat', t: n + ' zone' + (n > 1 ? 's' : '') + ' chauffante' + (n > 1 ? 's' : ''), d: 'Intégrées dans le vêtement' },
        { ico: 'thermo', t: '3 niveaux de chaleur', d: 'Un appui sur le bouton pour changer' },
        { ico: 'clock', t: 'Plusieurs jours d’autonomie', d: 'Avec la batterie 60 000 mAh' }
      ];
      return { h: n + ' zone' + (n > 1 ? 's' : '') + ' chauffante' + (n > 1 ? 's' : ''), p: cfg.text || STORY_TEXT, items: cfg.items || gen };
    }
    if (it && it.water) return { h: 'Lavable en machine', p: 'Retirez la batterie : le vêtement se lave comme les autres.', items: [
      { ico: 'batt', t: 'Batterie retirée', d: 'Sortez-la et refermez la poche avant le lavage' },
      { ico: 'wash', t: 'Programme délicat', d: '30 °C max., dans un filet de lavage, lessive douce' },
      { ico: 'air', t: 'Séchage à l’air libre', d: 'Ni essorage, ni repassage, ni javel' },
      { ico: 'drop', t: 'Tissu déperlant', d: 'La pluie fine et les éclaboussures glissent' } ] };
    // Photo du vêtement ouvert (doublure, poche intérieure)
    if (/ouvert|int[eé]rieur|doubl[ée]e?\b/i.test(f)) return { h: 'À l’intérieur', p: 'La chaleur se cache dans la doublure.', items: [
      { ico: 'batt', t: 'Poche intérieure', d: 'Pour ranger la batterie pendant que vous marchez' },
      { ico: 'heat', t: 'Zones chauffantes intégrées', d: 'Invisibles de l’extérieur' },
      { ico: 'thermo', t: 'Doublure isolante', d: 'Garde la chaleur près du corps' } ] };
    // Photo « finitions » (4 zooms sur les détails) : contenu propre à chaque produit, sinon points communs
    if (/finition|collage|d[eé]tails?/i.test(f)) { var fz = FINITIONS[h] || FINITIONS[base]; if (fz) return fz;
      return { h: 'Les finitions', p: 'Des détails pensés pour l’hiver.', items: [
        { t: 'Bouton de chaleur', d: 'Un appui pour changer de niveau' },
        { t: 'Câble discret', d: 'Relié à la batterie dans la poche intérieure' },
        { t: 'Matières d’hiver', d: 'Chaudes et agréables à porter' } ] }; }
    if (/batterie|powerbank/i.test(f)) return { h: 'Batterie 60 000 mAh', p: 'Une seule charge pour plusieurs jours dehors.', items: [
      { ico: 'clock', t: 'Plusieurs jours d’autonomie', d: '6 fois une batterie standard' },
      { ico: 'bolt', t: '4 sorties USB', d: 'Jusqu’à 20 W en charge rapide' },
      { ico: 'phone', t: 'Recharge aussi votre téléphone', d: 'Charge bidirectionnelle' },
      { ico: 'batt', t: 'Écran numérique', d: 'La charge restante, en un coup d’œil' } ] };
    // Photo du guide des tailles (tableau des mesures)
    if (/guide des tailles|tailles?\b.*(guide|mesure)/i.test(f)) return { h: 'Le guide des tailles', p: 'Nos modèles taillent petit : comparez avant de choisir.', items: [
      { ico: 'thermo', t: 'Mesures à plat', d: 'Poitrine, longueur, épaules et manche, en cm' },
      { ico: 'heat', t: 'Taillent petit', d: 'Comparez avec un vêtement qui vous va bien' },
      { ico: 'clock', t: 'Un doute ?', d: 'Écrivez-nous votre taille et votre poids' } ] };
    // Photo avec pictogrammes (veste : « Chaleur hivernale face aux montagnes ») : mêmes arguments que la fiche technique
    if (/chaleur hivernale/i.test(f)) return { h: 'Fiche technique', p: 'L’essentiel en un coup d’œil.', items: [
      { ico: 'heat', t: (n || 4) + ' zones chauffantes', d: 'Intégrées dans le vêtement' },
      { ico: 'clock', t: '36 h', d: 'Environ, en doux' },
      { ico: 'batt', t: '60 000 mAh', d: 'Batterie offerte' },
      { ico: 'thermo', t: 'Doux, moyen, élevé', d: 'Env. 36 h, 30 h, 24 h d’autonomie' } ] };
    // Photo portée (mannequin, portrait, scène en extérieur)
    if (/portrait|homme|femme|senior|duo|souriant|souffle|montagne|hivernale|selfie|groupe|rires?\b|chalet|rocher|ennei?g/i.test(f)) return { h: 'Porté au quotidien', p: 'Une coupe sobre, en ville comme dehors.', items: [
      { ico: 'heat', t: 'Chaleur discrète', d: 'Aucun câble ni zone visible de l’extérieur' },
      { ico: 'thermo', t: '3 niveaux de chaleur', d: 'Un appui sur le bouton pour changer' },
      { ico: 'clock', t: 'Plusieurs jours d’autonomie', d: 'Avec la batterie 60 000 mAh' } ] };
    var t = LEVEL_TEMPS[h] || LEVEL_TEMPS[base] || null, li = LEVEL_IMGS[h] || LEVEL_IMGS[base] || [];
    return { h: '3 niveaux de chaleur', p: 'Un appui sur le bouton suffit pour passer d’un niveau à l’autre.', items: [
      { ico: 'lvl1', img: li[0], t: 'Doux', d: t ? t[0] : 'Pour les journées fraîches' },
      { ico: 'lvl2', img: li[1], t: 'Moyen', d: t ? t[1] : 'Pour le froid de tous les jours' },
      { ico: 'lvl3', img: li[2], t: 'Élevé', d: t ? t[2] : 'Pour les grands froids' },
      { ico: 'clock', t: 'Plusieurs jours d’autonomie', d: 'Avec la batterie 60 000 mAh' } ] };
  }
  // Version mobile : les points clés réunis en une phrase (« A, B, C et D. »)
  function storySentence(items) {
    var t = items.map(function (x, k) { var s = x.t; return k && /^[A-ZÉÈÀ][a-zéèêàâîôûç]/.test(s) && !/^[A-Z]{2}/.test(s) ? s.charAt(0).toLocaleLowerCase('fr-FR') + s.slice(1) : s; });
    if (!t.length) return '';
    return (t.length > 1 ? t.slice(0, -1).join(', ') + ' et ' + t[t.length - 1] : t[0]) + '.';
  }
  function storyHtml(c) {
    return '<p class="pd-story-m">' + esc(storySentence(c.items)) + '</p>' + '<h2 class="pd-story-h">' + esc(c.h).replace(/mAh/g, '<span style="text-transform:none">mAh</span>') + '</h2>' + '<p class="pd-story-p">' + esc(c.p) + '</p>' +
      (c.items.length ? '<ul class="pd-story-l">' + c.items.map(function (x) {
        return '<li' + (x.img ? ' class="has-lvl"' : '') + '>' + (x.img ? '<img class="pd-story-lvl" src="' + esc(x.img) + '" width="120" height="120" alt="" aria-hidden="true">' : '') + '<span><strong>' + esc(x.t) + '</strong><small>' + esc(x.d) + '</small></span></li>';
      }).join('') + '</ul>' : '');
  }
  var storyHandle = '';
  function updateStory(it) {
    var box = document.querySelector('.pd-story'); if (!box) return;
    var html = storyHtml(storyContent(it, storyHandle)); if (box._html === html) return;
    box._html = html; clearTimeout(box._t);
    if (!box.innerHTML) { box.innerHTML = html; return; }
    var dir = storyDir || 1; storyDir = 0;
    if (reduceMotionPd()) { box.innerHTML = html; return; }
    // le texte glisse avec sa photo (même sens, même durée, même courbe)
    var old = box.querySelector(':scope > .pd-story-leave'); if (old) old.remove();
    var lv = document.createElement('div'); lv.className = 'pd-story-leave'; lv.setAttribute('aria-hidden', 'true');
    [].slice.call(box.children).forEach(function (c) { var d = getComputedStyle(c).display; if (d === 'none') c.style.display = 'none'; lv.appendChild(c); });
    box.innerHTML = html;
    var nw = document.createElement('div'); nw.className = 'pd-story-enter';
    while (box.firstChild) nw.appendChild(box.firstChild);
    box.appendChild(nw); box.appendChild(lv);
    [].slice.call(nw.children).forEach(function (c) { var m = lv.querySelector(':scope > .' + (c.className || 'x').split(' ')[0]); if (m && m.style.display === 'none') c.style.display = 'none'; });
    var D = 40 * dir, E = 'transform ' + PD_MS + 'ms ' + PD_EASE + ',opacity ' + PD_MS + 'ms ' + PD_EASE;
    nw.style.transform = 'translate3d(' + D + 'px,0,0)'; nw.style.opacity = '0';
    void box.offsetWidth;
    nw.style.transition = E; lv.style.transition = E;
    nw.style.transform = 'none'; nw.style.opacity = '1';
    lv.style.transform = 'translate3d(' + (-D) + 'px,0,0)'; lv.style.opacity = '0';
    box._t = setTimeout(function () { lv.remove(); while (nw.firstChild) { nw.firstChild.style && (nw.firstChild.style.display = ''); box.insertBefore(nw.firstChild, nw); } nw.remove(); }, PD_MS + 40);
  }
  var storyDir = 0, PD_MS = 480, PD_EASE = 'cubic-bezier(.65,0,.35,1)';
  function reduceMotionPd() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function buildStory(handle) {
    var gal = document.querySelector('.pd-gallery'); if (!gal || gal.querySelector('.pd-story')) return;
    var n = ZONES_COUNT[handle] || ZONES_COUNT[String(handle || '').replace(/-otreau$/, '')] || 0;
    if (!n) return;
    storyHandle = handle;
    var box = document.createElement('aside'); box.className = 'pd-story'; box.setAttribute('aria-live', 'polite');
    box.innerHTML = storyHtml(storyContent({ zones: true }, handle));
    gal.insertBefore(box, gal.firstChild); gal.classList.add('has-story');
    // le texte ne doit jamais dépasser la hauteur de la photo : on le resserre, puis on le passe sous la photo si besoin
    function fit() {
      var main = gal.querySelector('.pd-main'); if (!main) return;
      gal.classList.remove('story-snug', 'story-tight', 'story-below');
      var wide = getComputedStyle(gal).display === 'contents' && window.innerWidth >= 1360;
      if (!wide && getComputedStyle(gal).gridTemplateAreas.indexOf('story main') < 0) return;
      (wide ? ['story-snug', 'story-tight'] : ['story-snug', 'story-tight', 'story-below']).some(function (c) { if (box.offsetHeight <= main.offsetHeight) return true; gal.classList.add(c); return false; });
    }
    fit(); window.addEventListener('resize', fit); window.addEventListener('load', fit);
    if (window.ResizeObserver) new ResizeObserver(fit).observe(gal.querySelector('.pd-main') || gal);
  }
  // Photo + texte = un seul bloc : les flèches encadrent le bloc (texte à gauche de la photo sur grand écran)
  function placeStoryArrows() {
    var gal = document.querySelector('.pd-gallery.has-story'); if (!gal) return;
    var main = gal.querySelector('.pd-main'); if (!main) return;
    [].slice.call(main.querySelectorAll('.pd-arrow')).forEach(function (a) { gal.appendChild(a); });
    function pos() {
      var cs = getComputedStyle(gal), t = main.offsetTop + main.offsetHeight / 2, wide = (cs.display === 'contents' && window.innerWidth >= 1360) || (cs.display === 'grid' && cs.gridTemplateAreas.indexOf('story main') > -1);
      var story = document.querySelector('.pd-story');
      [].slice.call(gal.querySelectorAll(':scope > .pd-arrow')).forEach(function (a) {
        a.style.top = t + 'px';
        if (wide && story) {
          var prev = a.classList.contains('pd-arrow-prev');
          a.style.setProperty('left', Math.max(0, prev ? main.offsetLeft - a.offsetWidth + 4 : main.offsetLeft + main.offsetWidth + 6) + 'px', 'important');
          a.style.setProperty('right', 'auto', 'important');
        } else { a.style.removeProperty('left'); a.style.removeProperty('right'); }
      });
    }
    pos(); window.addEventListener('resize', pos); window.addEventListener('load', pos);
    if (window.ResizeObserver) new ResizeObserver(pos).observe(gal);
    // Bloc d'achat (titre → onglets) : réparti pour finir exactement au niveau du bas des miniatures
    var info = document.querySelector('.pd-top > .pd-info'), thumbs = gal.querySelector('.pd-thumbs');
    // grand écran : titre + prix + texte de la photo à gauche ; options d'achat (batterie → guide des tailles) à droite
    var leftBox = null, swapMq = window.matchMedia('(min-width:99999px)') /* mise en page classique : photos à gauche, texte à droite (plus de colonne de gauche titre + texte) */, swapped = false, storyHome = null, moved = [];
    function swapBlocks() {
      if (!info) return;
      if (swapMq.matches && !swapped) {
        var st = gal.querySelector('.pd-story'); if (!st) return;
        leftBox = leftBox || document.createElement('div'); leftBox.className = 'pd-info pd-left-buy';
        moved = [];
        var kids = [].slice.call(info.children);
        for (var i = 0; i < kids.length; i++) { if (kids[i].classList.contains('pd-field')) break; if (kids[i].classList.contains('pd-price')) continue; moved.push(kids[i]); } // le prix reste en haut de la colonne de droite
        moved.forEach(function (k) { leftBox.appendChild(k); });
        storyHome = { parent: st.parentNode, next: st.nextSibling };
        leftBox.appendChild(st); st.classList.add('pd-story-right');
        info.parentNode.insertBefore(leftBox, info);
        swapped = true;
      } else if (!swapMq.matches && swapped) {
        var st2 = leftBox.querySelector('.pd-story');
        if (st2 && storyHome) { storyHome.parent.insertBefore(st2, storyHome.next); st2.classList.remove('pd-story-right'); }
        moved.slice().reverse().forEach(function (k) { info.insertBefore(k, info.firstChild); });
        leftBox.remove(); swapped = false;
      }
    }
    // après l'association des options Shopify (même tour d'exécution), puis à chaque changement de largeur
    setTimeout(function () { swapBlocks(); fitInfo(); window.dispatchEvent(new Event('resize')); }, 0); (swapMq.addEventListener ? swapMq.addEventListener('change', function () { swapBlocks(); fitInfo(); }) : swapMq.addListener(function () { swapBlocks(); fitInfo(); }));
    function fitInfo() {
      if (!info || !thumbs) return;
      info.classList.remove('is-fit'); info.style.height = '';
      if (getComputedStyle(gal).display !== 'contents' || window.innerWidth < 1360) return;
      // on mesure la colonne photo sans l'influence du bloc d'achat (hauteur 0 le temps de la mesure)
      info.classList.add('is-fit'); info.style.height = '0px'; info.style.overflow = 'hidden';
      var top = info.getBoundingClientRect().top, target = thumbs.getBoundingClientRect().bottom - top, need = info.scrollHeight;
      info.style.overflow = '';
      if (need > target + 1) { info.classList.remove('is-fit'); info.style.height = ''; } else info.style.height = target + 'px';
    }
    fitInfo(); window.addEventListener('resize', fitInfo); window.addEventListener('load', fitInfo);
    if (window.ResizeObserver) { var ro = new ResizeObserver(function () { requestAnimationFrame(fitInfo); }); ro.observe(thumbs); var tp = info && info.querySelector('.pd-trust-panel'); if (tp) ro.observe(tp); }
  }
  /* ---------- Page produit (mobile et ordinateur) : date de livraison estimée et barre d'achat fixe ---------- */
  // Tout est lu dans la page (options choisies, prix, bouton) : rien d'autre à brancher.
  function pdExtras() {
    var info = document.querySelector('main.pd .pd-info'), priceEl = document.getElementById('pd-price'), addBtn = document.querySelector('.pd-add');
    var buy = addBtn && addBtn.closest('.pd-buy');
    if (!info || !priceEl || !buy || document.querySelector('.pd-eta')) return;
    // Code de bienvenue sous le prix : appliqué au panier au clic sur « Appliquer le code »
    if (!document.querySelector('.pd-coupon')) {
      var cp = document.createElement('p'); cp.className = 'pd-coupon';
      cp.innerHTML = '<span class="pd-coupon-tag">\u22125\u00a0€</span><span class="pd-coupon-txt">sur votre 1<sup>re</sup> commande</span><button type="button" class="pd-coupon-btn">Appliquer le code</button>';
      buy.insertAdjacentElement('beforebegin', cp);
      // toujours juste au-dessus du bouton « Ajouter au panier », même quand la mise en page déplace ce bloc
      var cpSync = function () {
        // ordinateur et mobile : juste au-dessus du bouton « Ajouter au panier »
        var tt = document.querySelector('main.pd .pd-top > .pd-info:not(.pd-left-buy) > .pd-title');
        if (false && tt) { if (tt.previousElementSibling !== cp) tt.insertAdjacentElement('beforebegin', cp); cp.style.order = ''; cp.classList.add('is-top'); return; }
        cp.classList.remove('is-top');
        var bb = document.querySelector('.pd-add'); bb = bb && bb.closest('.pd-buy'); if (!bb) return;
        if (bb.previousElementSibling !== cp) bb.insertAdjacentElement('beforebegin', cp);
        cp.style.order = getComputedStyle(bb).order;
      };
      cpSync(); [100, 400, 1200, 3000].forEach(function (t) { setTimeout(cpSync, t); });
      window.addEventListener('resize', cpSync); document.addEventListener('otreau:product', cpSync);
      cp.querySelector('.pd-coupon-btn').addEventListener('click', function () {
        var c = document.createElement('b'); c.className = 'pd-coupon-code'; c.textContent = 'OTREAU5'; c.title = 'Code appliqué à votre panier';
        this.replaceWith(c); c.insertAdjacentHTML('afterend', '<small class="pd-coupon-ok">\u2713 appliqué</small>');
        var help = document.createElement('small'); help.className = 'pd-coupon-help';
        help.textContent = 'Code appliqué : les 5 € seront déduits dans votre panier.';
        store(CODE_KEY, 'OTREAU5'); if (cart && !(cart.discountCodes || []).length) setCodes(['OTREAU5']).then(function (c2) { if (c2) { cart = c2; renderCart(); } }).catch(function () {});
        cp.appendChild(help);
        try { if (navigator.clipboard) navigator.clipboard.writeText('OTREAU5').then(function () { help.textContent = 'Code appliqué : les 5 € seront déduits dans votre panier.'; }, function () {}); } catch (e) {}
      });
      var cs = document.createElement('style'); cs.id = 'pd-coupon-css';
      cs.textContent = 'main.pd .pd-coupon{display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 9px;font:500 14px/1.4 Manrope,sans-serif;color:#14212B}' +
        'main.pd .pd-coupon-tag{display:inline-block;padding:4px 11px;border-radius:999px;background:#E8641F;color:#FFFFFF;font-weight:800;font-size:17px;line-height:1.2;white-space:nowrap}' +
        'main.pd .pd-coupon-btn{appearance:none;cursor:pointer;padding:4px 10px;border:1.5px dashed #E8641F;border-radius:6px;background:#FFF6EE;color:#C9480F;font:700 13px/1.3 Manrope,sans-serif;text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:1.5px}' +
        'main.pd .pd-coupon-btn:hover{background:#FFE9D6}' +
        'main.pd .pd-coupon-code{font-weight:800;letter-spacing:.08em;padding:3px 10px;border:1.5px dashed #E8641F;border-radius:6px;color:#C9480F;background:#FFF6EE;user-select:all}' +
        'main.pd .pd-coupon-ok{font-size:12px;color:#2E7D32}' +
        'main.pd .pd-coupon-txt{font-size:13.5px;color:#14212B}main.pd .pd-coupon-btn,main.pd .pd-coupon-code{white-space:nowrap}main.pd .pd-coupon-help{text-align:center}' +
        'main.pd .pd-coupon-help{flex-basis:100%;font-size:12.5px;line-height:1.4;color:#55616B}' +
        'main.pd .pd-coupon{margin:14px 0 12px !important}';
      document.head.appendChild(cs);
    }
    if (!document.getElementById('pd-extras-css')) {
      var st = document.createElement('style'); st.id = 'pd-extras-css';
      st.textContent = '' +
        'main.pd .pd-eta{display:flex;align-items:flex-start;gap:10px;margin:2px 0 14px;padding:12px 14px;border:1px solid #FFFFFF;background:rgba(255,255,255,.55);text-align:left;font-family:Manrope,sans-serif;font-size:13px;line-height:1.45;color:#14212B}' +
        'main.pd .pd-eta,main.pd .pd-eta[hidden]{display:none !important}' +
        '.pd-eta-dot{flex:none;width:8px;height:8px;margin-top:6px;border-radius:50%;background:#2E7D32;box-shadow:0 0 0 3px rgba(46,125,50,.15)}' +
        '.pd-eta p{margin:0}.pd-eta small{display:block;margin-top:2px;font-size:12px;color:#55616B}' +
        '.pd-sticky{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:120;align-items:center;gap:12px;padding:10px 14px calc(10px + env(safe-area-inset-bottom));background:rgba(255,255,255,.96);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:0 -8px 24px -12px rgba(0,0,0,.25);transform:translateY(110%);transition:transform .3s cubic-bezier(.2,.7,.2,1)}' +
        '.pd-sticky.is-on{transform:none}' +
        '@media (max-width:900px){body:has(.pd-sticky) main.pd{padding-bottom:84px !important}}' +
        '.pd-sticky-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;font-family:Manrope,sans-serif;color:#14212B}' +
        '.pd-sticky-n{font-weight:700;font-size:13px;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
        '.pd-sticky-o{font-size:12px;color:#55616B;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
        '.pd-sticky-b{flex:none;min-height:46px;padding:0 20px;border:0;border-radius:999px;background:#14212B;color:#FFFFFF;font-family:Manrope,sans-serif;font-weight:700;font-size:14px;cursor:pointer}' +
        '.pd-sticky-b:disabled{opacity:.5;cursor:default}' +
        // ordinateur : même barre, contenu centré sur la largeur du site
        '@media (min-width:901px){main.pd .pd-eta{margin:14px 0}.pd-sticky{gap:16px;padding:12px max(24px,calc(50% - 560px))}.pd-sticky-t{flex-direction:row;align-items:baseline;gap:14px}.pd-sticky-n{font-size:15px}.pd-sticky-o{font-size:14px}.pd-sticky-b{min-height:48px;padding:0 32px;font-size:15px}}' +
        '@media (prefers-reduced-motion:reduce){.pd-sticky{transition:none}}';
      document.head.appendChild(st);
    }

    // 1. Date de livraison estimée : commande avant 14 h (heure de Paris), puis 7 à 10 jours ouvrés (réglages du Merchant Center)
    var eta = document.createElement('div'); eta.className = 'pd-eta'; eta.setAttribute('aria-live', 'polite');
    buy.insertAdjacentElement('afterend', eta);
    var D = 864e5;
    function easter(y) {
      var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
        h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
      return Date.UTC(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1, 12);
    }
    function closed(t) { // week-end ou jour férié en France
      var x = new Date(t), wd = x.getUTCDay(), md = (x.getUTCMonth() + 1) + '-' + x.getUTCDate(), e = easter(x.getUTCFullYear());
      return wd === 0 || wd === 6 || ['1-1', '5-1', '5-8', '7-14', '8-15', '11-1', '11-11', '12-25'].indexOf(md) > -1 || [e + D, e + 39 * D, e + 50 * D].indexOf(t) > -1;
    }
    function addDays(t, n) { while (n > 0) { t += D; if (!closed(t)) n--; } return t; }
    function fmt(t) { return new Date(t).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }); }
    function etaHtml() {
      var p = {};
      try { new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; }); }
      catch (e) { return ''; }
      var t = Date.UTC(+p.year, +p.month - 1, +p.day, 12);
      if (closed(t) || (+p.hour % 24) >= 14) t = addDays(t, 1); // jour de prise en charge
      return '<span class="pd-eta-dot" aria-hidden="true"></span><p><strong>Livraison estimée</strong> entre le ' + fmt(addDays(t, 7)) + ' et le ' + fmt(addDays(t, 10)) +
        '<small>Commande avant 14 h (heure de Paris), expédiée sous 1 à 2 jours ouvrés, suivi par e-mail.</small></p>';
    }

    // 2. Barre d'achat fixe en bas de l'écran, une fois le bouton d'achat dépassé
    var bar = document.createElement('div'); bar.className = 'pd-sticky'; bar.setAttribute('aria-hidden', 'true');
    bar.innerHTML = '<div class="pd-sticky-t"><span class="pd-sticky-n"></span><span class="pd-sticky-o"></span></div><button type="button" class="pd-sticky-b" tabindex="-1">Ajouter au panier</button>';
    document.body.appendChild(bar);
    var barBtn = bar.querySelector('.pd-sticky-b');
    barBtn.addEventListener('click', function () { addBtn.click(); });
    var pastBuy = false, buyVisible = true, footVisible = false, mobQ = window.matchMedia ? window.matchMedia('(max-width:900px)') : null;
    function showBar() {
      // mobile : barre affichée dès l'arrivée, tant que le vrai bouton « Ajouter au panier » n'est pas à l'écran ; ordinateur : après l'avoir dépassé
      var on = (mobQ && mobQ.matches ? !buyVisible : pastBuy) && !footVisible;
      bar.classList.toggle('is-on', on); bar.setAttribute('aria-hidden', on ? 'false' : 'true'); barBtn.tabIndex = on ? 0 : -1;
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { es.forEach(function (e) { buyVisible = e.isIntersecting && e.intersectionRatio > 0.98; pastBuy = !e.isIntersecting && e.boundingClientRect.bottom < 0; }); showBar(); }, { threshold: [0, 0.5, 0.99, 1] }).observe(buy);
      if (mobQ) { if (mobQ.addEventListener) mobQ.addEventListener('change', showBar); else if (mobQ.addListener) mobQ.addListener(showBar); }
      var foot = document.querySelector('footer');
      if (foot) new IntersectionObserver(function (es) { es.forEach(function (e) { footVisible = e.isIntersecting; }); showBar(); }).observe(foot);
    }

    // Mise à jour quand le client change d'option
    var last = '';
    function sync() {
      var title = (document.querySelector('.pd-title') || {}).textContent || '';
      var opts = [].slice.call(info.querySelectorAll('.pd-field:not([hidden]) [aria-pressed="true"]')).map(function (b) { return b.textContent.trim() || b.dataset.value; }).filter(Boolean);
      var price = priceEl.textContent.replace(/\s+/g, ' ').trim();
      var key = title + '|' + opts.join() + '|' + price + '|' + addBtn.disabled;
      if (key === last) return; last = key;
      eta.hidden = true; // date de livraison estimée retirée de la fiche (on ne calcule plus de date d'arrivée)
      bar.querySelector('.pd-sticky-n').textContent = title.trim();
      bar.querySelector('.pd-sticky-o').textContent = [price].concat(opts).join(' · ');
      barBtn.disabled = addBtn.disabled; barBtn.textContent = addBtn.disabled ? 'Épuisé' : 'Ajouter au panier';
    }
    var q = 0;
    new MutationObserver(function () { if (!q) q = requestAnimationFrame(function () { q = 0; sync(); }); })
      .observe(info, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-pressed', 'disabled', 'hidden'] });
    sync();
  }

  function initProductPage(p) {
    if (pdInfo) buildStory(pdInfo.dataset.shopifyHandle);
    var addBtn = document.querySelector('.pd-add'), priceEl = document.getElementById('pd-price'), qtyEl = document.getElementById('pd-qty');
    var msg = document.createElement('p'); msg.className = 'oc-msg'; msg.hidden = true;
    addBtn.parentNode.insertAdjacentElement('afterend', msg);
    function say(t) { msg.textContent = t; msg.hidden = !t; }

    if (!p) {
      addBtn.addEventListener('click', function () { say('La boutique ouvre très bientôt : ce produit n’est pas encore disponible à la commande.'); });
      return;
    }
    pdExtras(); // date de livraison estimée, barre d'achat fixe
    // données structurées (JSON-LD) : prix aligné sur Shopify, pour que Google voie le même prix que le flux et la page
    try {
      var ldv = defaultVariant(p) || p.variants.nodes[0];
      if (ldv) document.querySelectorAll('script[type="application/ld+json"]').forEach(function (sc) {
        var j = JSON.parse(sc.textContent), ch = false;
        (Array.isArray(j) ? j : [j]).forEach(function (o) { if (o && o['@type'] === 'Product' && o.offers) { [].concat(o.offers).forEach(function (of) { of.price = parseFloat(ldv.price.amount).toFixed(2); ch = true; }); } });
        if (ch) sc.textContent = JSON.stringify(j);
      });
    } catch (e) {}

    // Titre, description et galerie depuis Shopify
    var h1 = document.querySelector('.pd-title');
    if (h1 && p.title) { h1.innerHTML = titleHtml(p.title, true); document.title = plainTitle(p.title) + ' · Otreau'; }
    var crumb = document.querySelector('.pd-crumb [aria-current="page"]');
    if (crumb && p.title) crumb.textContent = plainTitle(p.title);
    if (p.descriptionHtml) p.descriptionHtml = newBatt(p.descriptionHtml);
    /* description collée comme du texte dans Shopify (on voit « <p> » à l'écran) : on la remet en HTML */
    if (p.descriptionHtml && /&lt;(p|a|strong|br)[ >\/&]/i.test(p.descriptionHtml)) {
      var dx = document.createElement('div'); dx.innerHTML = p.descriptionHtml.replace(/<br\s*\/?>/gi, '\n');
      p.descriptionHtml = dx.textContent.trim();
    }
    /* une description Shopify trop courte (ex. juste le nom du produit) ne remplace pas le texte de la page */
    var descTxt = String(p.descriptionHtml || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (p.descriptionHtml && descTxt.length >= 150) {
      [].slice.call(document.querySelectorAll('.pd-acc')).forEach(function (d) {
        var s = d.querySelector('summary span');
        if (s && norm(s.textContent) === 'description') d.querySelector('.pd-acc-body').innerHTML = p.descriptionHtml;
      });
      [].slice.call(document.querySelectorAll('[data-pd-desc]')).forEach(function (d) {
        d.innerHTML = p.descriptionHtml;
        // liens internes collés depuis un aperçu (autre domaine) ou en absolu : on les ramène sur le site
        [].slice.call(d.querySelectorAll('a[href]')).forEach(function (l) {
          var m = /^https?:\/\/(?:www\.)?(?:claudeusercontent\.com|otreau\.com)\/(.*)$/i.exec(l.getAttribute('href'));
          if (m) l.setAttribute('href', m[1] || 'index.html');
        });
        [].slice.call(d.querySelectorAll('span')).forEach(function (sp) { if (!sp.attributes.length) sp.replaceWith.apply(sp, [].slice.call(sp.childNodes)); });
      });
    }
    // Règle : pas de vidéo sur la page produit (la vidéo est réservée à la page d'accueil)
    // Photo des zones chauffantes en premier à l'arrivée sur la fiche : celle repérée par son nom, à défaut la 2e photo Shopify des vêtements chauffants
    var gItems = mediaList(p).filter(function (x) { return x.type !== 'video'; }), zIdx = -1;
    gItems.some(function (x, k) { if (x.zones) { zIdx = k; return true; } });
    if (zIdx < 0 && battMode(p) === 'included' && gItems.length > 1) { zIdx = 1; gItems[1].zones = true; } // photo des zones sans nom parlant (ex. « Sans titre ») : on lui donne quand même le texte des zones
    if (zIdx > 0) gItems = gItems.slice(zIdx).concat(gItems.slice(0, zIdx)); // ordre 2 → 3 → 4 → 5 → 1, comme sur les cartes
    // Vidéo du produit porté (fichier du site, avec le logo Otreau) en 2e position de la galerie
    var PD_VIDEOS = { 'doudoune': { src: 'assets/doudoune-otreau-carre.mp4', poster: 'assets/doudoune-otreau-carre-poster.jpg', alt: 'La doudoune chauffante portée : batterie, bouton et capuche' } };
    var pv = PD_VIDEOS[p.handle] || PD_VIDEOS[String(p.handle || '').replace(/-otreau$/, '')];
    if (pv) gItems.splice(Math.min(1, gItems.length), 0, { type: 'video', src: pv.src, poster: pv.poster, alt: pv.alt });
    var gallery = buildGallery(gItems);
    // « L'histoire du produit » : en haut du cadre du milieu, la photo des zones chauffantes et de la batterie
    (function () {
      var th = document.querySelectorAll('.pd-thumbs img'), fig = document.querySelector('.pd-details .pd-heat .pd-batt img');
      var zt = th[zIdx >= 0 ? 0 : 1];
      if (!fig || !zt) return;
      var u = zt.getAttribute('src') || ''; if (!u) return;
      fig.src = /width=\d+/.test(u) ? u.replace(/width=\d+/, 'width=900') : u + (u.indexOf('?') > -1 ? '&' : '?') + 'width=900';
      fig.alt = (p.title ? baseTitle(p.title).toLocaleLowerCase('fr-FR') + ' : ' : '') + 'zones chauffantes et batterie';
      fig.removeAttribute('width'); fig.removeAttribute('height'); fig.style.height = 'auto';
    })();
    placeStoryArrows();
    // « Puis-je laver la veste / le gilet ? » selon le produit
    var packItem = document.getElementById('pd-pack-item');
    if (packItem && p.title) packItem.textContent = '1 ' + baseTitle(p.title).toLocaleLowerCase('fr-FR');
    var washQ = document.getElementById('pd-wash-q');
    if (washQ && p.title) {
      var base = baseTitle(p.title).replace(/^(LA|LE|LES)\s+|^L['’]\s*/, ''), first = base.split(' ')[0];
      var art = { VESTE: 'la ', DOUDOUNE: 'la ', PARKA: 'la ', SOFTSHELL: 'la ', GILET: 'le ', SWEAT: 'le ', GANTS: 'les ', CHAUSSETTES: 'les ' }[first];
      washQ.textContent = 'Puis-je laver ' + (art ? art + base.toLocaleLowerCase('fr-FR') : 'ce vêtement') + '\u00a0?';
    }

    // Associe chaque groupe d'options de la page à une option Shopify (Taille, Batterie, Couleur…)
    var groups = [];
    document.querySelectorAll('.pd-info .pd-opts').forEach(function (box) {
      var label = box.getAttribute('aria-label'), opt = optionOf(p, label), field = box.closest('.pd-field');
      if (!opt) {
        field.hidden = true;
        // pas d’option Batterie dans Shopify : on retire aussi la question « La batterie est-elle incluse ? »
        if (norm(label) === 'batterie') { var bq = document.querySelector('.pd-faq-row .pd-faq-field:not(.pd-wash)'); if (bq) bq.hidden = true; }
        return;
      }
      var old = [].slice.call(box.children), isSwatch = old.some(function (b) { return b.classList.contains('pd-swatch'); });
      box.innerHTML = '';
      opt.optionValues.forEach(function (v, i) {
        var tpl = old.filter(function (b) { return norm(b.dataset.name || b.textContent) === norm(v.name); })[0];
        var b, sw = isSwatch && swatchStyle(v);
        if (isSwatch && tpl) { b = tpl.cloneNode(true); }
        else if (sw) {
          b = document.createElement('button'); b.type = 'button'; b.className = 'pd-swatch';
          b.setAttribute('aria-label', v.name); b.title = v.name; b.dataset.name = v.name; b.setAttribute('style', sw);
        }
        else {
          b = document.createElement('button'); b.type = 'button'; b.className = 'pd-opt'; b.textContent = v.name;
          // batterie : présentée comme une réponse (« Inclure » / « Ne pas inclure »)
          if (norm(opt.name) === 'batterie') b.textContent = norm(v.name).indexOf('sans') === 0 ? 'Sans batterie' : 'Avec batterie';
        }
        b.dataset.value = v.name; b.removeAttribute('data-group');
        b.setAttribute('aria-pressed', 'false');
        box.appendChild(b);
      });
      groups.push({ name: opt.name, box: box, field: field, selected: null, count: opt.optionValues.length });
      // une seule couleur proposée (ou une seule encore disponible) : rien à choisir, on masque le choix
      if (norm(opt.name) === 'couleur') {
        var nAvail = opt.optionValues.filter(function (v) { return valueAvailable(p, opt.name, v.name); }).length;
        if (opt.optionValues.length <= 1 || nAvail === 1) { field.hidden = true; field.style.setProperty('display', 'none', 'important'); }
      }
    });

    // Batterie incluse : un produit sans variante « Sans batterie » dans Shopify n'a plus de choix à faire,
    // l'encadré batterie l'annonce à la place des deux boutons (rien à régler ici, tout suit Shopify)
    groups.forEach(function (g) {
      if (norm(g.name) !== 'batterie') return;
      var vals = [].slice.call(g.box.querySelectorAll('[data-value]')).map(function (b) { return b.dataset.value; });
      if (!vals.length || vals.some(function (v) { return norm(v).indexOf('sans') === 0; })) return;
      g.field.classList.add('is-included');
      var q = g.field.querySelector('.pd-batt-q'); if (q) q.innerHTML = 'Batterie offerte <a class="pd-batt-val" href="batterie-otreau.html">valeur 49\u00a0€</a>';
      // argument de vente sous la pastille
      if (!g.field.querySelector('.pd-batt-inc-note')) { var bn = document.createElement('p'); bn.className = 'pd-batt-inc-note'; bn.innerHTML = '<span class="pd-batt-inc-pill">6\u00a0fois une batterie standard</span>'; g.field.appendChild(bn); }
      // nom du produit sans article (« La veste » → « veste ») pour écrire « votre veste »
      var what = p.title ? 'votre ' + baseTitle(p.title).toLocaleLowerCase('fr-FR').replace(/^(la|le|les)\s+|^l['’]\s*/, '') : 'votre vêtement';
      var fa = document.querySelector('.pd-faq-row .pd-faq-field:not(.pd-wash) .pd-a');
      if (fa) fa.textContent = 'Oui, elle est fournie avec ' + what;
      if (!document.getElementById('pd-batt-inc-css')) {
        var bs = document.createElement('style'); bs.id = 'pd-batt-inc-css';
        bs.textContent = 'main.pd .pd-batt-field.is-included > .pd-opts{display:none !important}' +
          'main.pd .pd-batt-field.is-included > .pd-batt-q{grid-column:1 / -1 !important;grid-row:2 !important;justify-self:center !important;display:inline-flex !important;align-items:center;gap:8px;margin:0 !important;padding:9px 18px !important;border-radius:999px;background:linear-gradient(100deg,#1B5E20 0%,#2E7D32 50%,#43A047 100%);color:#FFFFFF !important;font:800 15px/1 Manrope,sans-serif !important;letter-spacing:.08em !important;box-shadow:0 8px 22px -10px rgba(46,125,50,.7)}' +
          'main.pd .pd-batt-field.is-included > .pd-batt-q::before{content:"\\2713";font-size:14px}' +
          'main.pd .pd-batt-field.is-included > .pd-batt-side{grid-column:1 / -1 !important;grid-row:1 !important;justify-self:center !important;align-self:center !important;margin:0 0 20px !important;height:176px !important;transform:none !important}' +
          'main.pd .pd-info > .pd-batt-field.is-included{padding:20px 10px 2px !important;margin-bottom:6px !important}' +
          'main.pd .pd-batt-field.is-included > .pd-batt-inc-note{grid-column:1 / -1 !important;grid-row:3 !important;justify-self:center;display:flex;flex-direction:column;align-items:center;gap:10px;margin:10px 0 0 !important;text-align:center}main.pd .pd-batt-inc-pill{display:inline-flex;align-items:center;padding:7px 16px;border-radius:999px;border:1.5px solid #2E7D32;background:#E8F5E9;color:#1B5E20;font:800 13px/1 Manrope,sans-serif;letter-spacing:.06em}main.pd .pd-batt-inc-txt{display:inline-flex;align-items:center;padding:7px 16px;border-radius:999px;border:1.5px solid #2E7D32;background:#E8F5E9;color:#1B5E20;font:800 13px/1.2 Manrope,sans-serif;letter-spacing:.06em;text-align:center}' +
          '';
        document.head.appendChild(bs);
      }
    });
    function pick(g, value, noCenter) {
      g.selected = value;
      g.box.querySelectorAll('[data-value]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.value === value ? 'true' : 'false'); });
      if (norm(g.name) === 'couleur') { var c = document.getElementById('pd-color'); if (c) c.textContent = value; }
      if (norm(g.name) === 'taille') { g.box.classList.add('has-pick'); if (!noCenter) { g.lock = Date.now() + 450; centerSize(g.box, g.box.querySelector('[aria-pressed="true"]'), true); } }
      if (norm(g.name) === 'batterie') { var pk = document.getElementById('pd-pack-batt'); if (pk) pk.classList.toggle('is-off', norm(value).indexOf('sans') === 0); }
      refresh(); say('');
    }
    // Contenu du pack : bouton « Inclure la batterie » quand le client a choisi « Sans batterie »
    var battGroup = groups.filter(function (g) { return norm(g.name) === 'batterie'; })[0];
    var packBatt = document.getElementById('pd-pack-batt');
    if (battGroup && packBatt) {
      var withValue = [].slice.call(battGroup.box.querySelectorAll('[data-value]')).map(function (b) { return b.dataset.value; })
        .filter(function (v) { return norm(v).indexOf('sans') !== 0; })[0];
      if (withValue) {
        var inc = document.createElement('button'); inc.type = 'button'; inc.className = 'pd-pack-add';
        inc.textContent = '+ Inclure';
        inc.addEventListener('click', function () { pick(battGroup, withValue); });
        packBatt.appendChild(inc);
      }
    }
    groups.forEach(function (g) {
      g.box.addEventListener('click', function (e) { var b = e.target.closest('[data-value]'); if (b) pick(g, b.dataset.value); });
    });

    function current() {
      return p.variants.nodes.filter(function (v) {
        return groups.every(function (g) {
          if (!g.selected) return false;
          return v.selectedOptions.some(function (o) { return norm(o.name) === norm(g.name) && o.value === g.selected; });
        });
      })[0];
    }
    function refresh() {
      // valeurs disponibles compte tenu des autres choix
      groups.forEach(function (g) {
        g.box.querySelectorAll('[data-value]').forEach(function (b) {
          var ok = p.variants.nodes.some(function (v) {
            if (!v.availableForSale) return false;
            return v.selectedOptions.every(function (o) {
              if (norm(o.name) === norm(g.name)) return o.value === b.dataset.value;
              var other = groups.filter(function (x) { return norm(x.name) === norm(o.name); })[0];
              return !other || !other.selected || other.selected === o.value;
            });
          });
          b.classList.toggle('is-out', !ok && p.availableForSale);
        });
      });
      var v = current();
      if (gallery && !skipJump) {
        var cst = colorG && colorInfo && colorInfo.starts.filter(function (x) { return x.name === colorG.selected; })[0];
        if (cst) { if (lastColor !== colorG.selected) gallery.show(cst.idx); }
        else if (v && v.image && pdActed) gallery.showUrl(v.image.url); // seulement après un choix du visiteur : à l'arrivée, la photo des zones reste affichée
      }
      if (colorG) lastColor = colorG.selected;
      if (v) priceEl.innerHTML = ttc(v.price);
      else {
        // prix le plus bas parmi les variantes compatibles avec les choix déjà faits
        var pool = p.variants.nodes.filter(function (x) {
          return groups.every(function (g) { return !g.selected || x.selectedOptions.some(function (o) { return norm(o.name) === norm(g.name) && o.value === g.selected; }); });
        });
        if (!pool.length) pool = p.variants.nodes;
        var min = pool.reduce(function (a, b) { return parseFloat(b.price.amount) < parseFloat(a.price.amount) ? b : a; });
        var same = pool.every(function (x) { return x.price.amount === min.price.amount; });
        priceEl.innerHTML = (same ? '' : 'Dès ') + ttc(min.price);
      }
      addBtn.querySelector('span').textContent = v && !v.availableForSale ? 'Épuisé' : 'Ajouter au panier';
      // mention de stock sous la taille (d'après la disponibilité Shopify de la variante choisie)
      var sizeG = groups.filter(function (g) { return norm(g.name) === 'taille'; })[0];
      if (sizeG) {
        var stk = sizeG.field.querySelector('.pd-stock');
        if (!stk) { stk = document.createElement('p'); stk.className = 'pd-stock'; stk.setAttribute('aria-live', 'polite'); var szLink = sizeG.field.querySelector('.pd-size-link'), szOpts = sizeG.field.querySelector('.pd-opts'); if (szLink && szOpts) { var ow = szOpts.getBoundingClientRect().width; if (ow) szOpts.style.maxWidth = Math.ceil(ow) + 'px'; var szLine = document.createElement('div'); szLine.className = 'pd-size-line'; var szLab = sizeG.field.querySelector('.pd-label'); szOpts.insertAdjacentElement('beforebegin', szLine); if (szLab) szLine.appendChild(szLab); szLine.appendChild(szOpts); szLine.appendChild(szLink); sizeG.field.classList.add('has-side-link'); } sizeG.field.appendChild(stk); }
        var inStock = v ? v.availableForSale : p.variants.nodes.some(function (x) {
          return x.availableForSale && groups.every(function (g) { return !g.selected || x.selectedOptions.some(function (o) { return norm(o.name) === norm(g.name) && o.value === g.selected; }); });
        });
        stk.classList.toggle('is-out', !inStock);
        stk.innerHTML = '<span class="pd-stock-dot" aria-hidden="true"></span>' + (inStock ? 'En stock' : (v ? 'Cette taille est épuisée' : 'Épuisé'));
      }
      addBtn.disabled = !!(v && !v.availableForSale);
    }

    // présélection : la 1re valeur disponible pour les options autres que la taille
    // Couleur ↔ photos : choisir une couleur montre ses photos ; en faisant défiler, on passe à la couleur suivante
    var colorG = groups.filter(function (g) { return norm(g.name) === 'couleur'; })[0];
    var colorInfo = colorG ? colorStarts(p, optionOf(p, colorG.name)) : null, lastColor = null, skipJump = false;
    var pdActed = false; ['pointerdown', 'keydown', 'touchstart'].forEach(function (t) { document.addEventListener(t, function () { pdActed = true; }, { once: true, passive: true, capture: true }); });
    if (gallery && colorInfo && colorInfo.starts.length) gallery.onChange = function (i) {
      var c = null; colorInfo.starts.forEach(function (x) { if (x.idx <= i) c = x; });
      if (!c) c = colorInfo.starts[colorInfo.starts.length - 1];
      if (c && c.name !== colorG.selected) { skipJump = true; lastColor = c.name; pick(colorG, c.name); skipJump = false; }
    };
    groups.forEach(function (g) {
      var cands = [].slice.call(g.box.querySelectorAll('[data-value]'));
      // taille : celle du milieu est sélectionnée par défaut (la plus proche disponible)
      if (norm(g.name) === 'taille' && cands.length > 1) {
        // taille par défaut : L, sinon la plus proche disponible (XL, M, 2XL…)
        var pref = ['L', 'XL', 'M', '2XL', 'XXL', 'S', '3XL'], pos = cands.slice(), rk = function (b) { var k = pref.indexOf(String(b.dataset.value).trim().toUpperCase()); return k < 0 ? 99 : k; };
        cands.sort(function (a, b) { return (rk(a) - rk(b)) || (pos.indexOf(a) - pos.indexOf(b)); });
      }
      // couleur : le noir est sélectionné par défaut
      if (norm(g.name) === 'couleur') cands.sort(function (a, b) { return isBlack(b.dataset.value) - isBlack(a.dataset.value); });
      // batterie : « avec batterie » sélectionnée par défaut
      if (norm(g.name) === 'batterie') cands.sort(function (a, b) { return (norm(a.dataset.value).indexOf('sans') === 0) - (norm(b.dataset.value).indexOf('sans') === 0); });
      var first = cands.filter(function (b) { return valueAvailable(p, g.name, b.dataset.value); })[0] || cands[0];
      var wanted = new URLSearchParams(location.search).get('couleur');
      if (wanted && norm(g.name) === 'couleur') { var w = cands.filter(function (b) { return norm(b.dataset.value) === norm(wanted); })[0]; if (w) first = w; }
      if (first) { g.selected = first.dataset.value; }
    });
    // ?variant=<id Shopify> (liens du flux Google Merchant Center) : présélectionne exactement cette variante
    var wantedV = new URLSearchParams(location.search).get('variant');
    if (wantedV) {
      var vv = p.variants.nodes.filter(function (v) { return v.id.split('/').pop() === wantedV; })[0];
      if (vv) groups.forEach(function (g) { vv.selectedOptions.forEach(function (o) { if (norm(o.name) === norm(g.name)) g.selected = o.value; }); });
    }
    // à l'arrivée sur la fiche, la galerie reste sur la photo des zones chauffantes (pas de saut vers la photo de la variante choisie par défaut)
    skipJump = !new URLSearchParams(location.search).get('couleur');
    groups.forEach(function (g) { if (g.selected) pick(g, g.selected); });
    skipJump = false;
    // Tailles : rangée centrée sur la taille du milieu (ou la taille choisie), les autres dépassent sur les côtés
    groups.forEach(function (g) {
      if (norm(g.name) !== 'taille') return;
      g.box.classList.add('pd-size-row');
      var btns = g.box.querySelectorAll('[data-value]');
      var target = g.box.querySelector('[aria-pressed="true"]') || btns[Math.floor(btns.length / 2)];
      requestAnimationFrame(function () { centerSize(g.box, target, false); });
      // la taille au centre devient la taille choisie EN DIRECT pendant le défilement (comme une roue)
      var raf = 0;
      function nearest() {
        var r = g.box.getBoundingClientRect(), mid = r.left + r.width / 2, best = null, bd = 1e9;
        g.box.querySelectorAll('[data-value]').forEach(function (b) {
          var bb = b.getBoundingClientRect(), d = Math.abs(bb.left + bb.width / 2 - mid);
          if (d < bd) { bd = d; best = b; }
        });
        return best;
      }
      g.box.addEventListener('scroll', function () {
        if (raf) return;
        raf = requestAnimationFrame(function () {
          raf = 0; if (g.lock && Date.now() < g.lock) return; var best = nearest();
          if (best && best.dataset.value !== g.selected) pick(g, best.dataset.value, true);
        });
      }, { passive: true });
      window.addEventListener('resize', function () { centerSize(g.box, g.box.querySelector('[aria-pressed="true"]') || target, false); });
    });
    refresh();

    addBtn.addEventListener('click', function () {
      var missing = groups.filter(function (g) { return !g.selected; })[0];
      if (missing) { say('Choisissez une ' + missing.name.toLowerCase() + '.'); missing.field.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      var v = current() || (groups.length ? null : p.variants.nodes[0]);
      if (!v) { say('Cette combinaison n’est pas disponible.'); return; }
      if (!v.availableForSale) { say('Cette taille est épuisée.'); return; }
      var q = Math.max(1, parseInt(qtyEl && qtyEl.value, 10) || 1);
      addBtn.classList.add('oc-busy');
      addLines([{ merchandiseId: v.id, quantity: q }]).then(function (c) {
        try { document.dispatchEvent(new CustomEvent('otreau:add_to_cart', { detail: { product: p, variant: v, quantity: q } })); } catch (e) {}
        cart = c; renderCart(); openCart(); // panier latéral : le client reste sur la fiche
      }).catch(function (e) { say('Impossible d’ajouter au panier pour le moment. ' + e.message); })
        .then(function () { addBtn.classList.remove('oc-busy'); });
    });
  }

  // Cartes : vidéo (ou 1re photo) puis photos, avec flèches précédent / suivant

  // Index (dans les photos du produit) où commence chaque couleur
  function colorStarts(p, opt) {
    function key(u) { return String(u || '').split('?')[0]; }
    var imgs = mediaList(p).filter(function (x) { return x.type === 'image'; }), out = [];
    opt.optionValues.forEach(function (ov) {
      var vr = p.variants.nodes.filter(function (x) { return x.image && x.selectedOptions.some(function (o) { return norm(o.name) === norm(opt.name) && o.value === ov.name; }); })[0];
      if (!vr) return;
      var k = -1; imgs.forEach(function (im, n) { if (k < 0 && key(im.src) === key(vr.image.url)) k = n; });
      if (k >= 0) out.push({ name: ov.name, idx: k });
    });
    out.sort(function (a, b) { return a.idx - b.idx; });
    return { imgs: imgs, starts: out };
  }
  // Carte produit : choix de la couleur (pastilles) → la photo de la variante s'affiche et le lien la présélectionne
  function cardColors(el, p) {
    var opt = optionOf(p, 'Couleur'); if (!opt || opt.optionValues.length < 2) return;
    var old = el.querySelector('.pc-colors'); if (old) old.remove();
    var box = document.createElement('div'); box.className = 'pc-colors'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Couleur');
    var base = el.getAttribute('href') || '';
    opt.optionValues.forEach(function (v) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'pc-color';
      b.setAttribute('aria-label', v.name); b.title = v.name; b.setAttribute('aria-pressed', 'false');
      var st = swatchStyle(v); if (st) b.setAttribute('style', st); else b.textContent = v.name.charAt(0);
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        box.querySelectorAll('.pc-color').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        selectColor(v.name, true);
      });
      box.appendChild(b);
    });
    function setPressed(name) {
      box.querySelectorAll('.pc-color').forEach(function (x) { x.setAttribute('aria-pressed', x.title === name ? 'true' : 'false'); });
      var url = base.split('#')[0]; url += (url.indexOf('?') > -1 ? '&' : '?') + 'couleur=' + encodeURIComponent(name);
      el.setAttribute('href', url);
    }
    function selectColor(name, rebuild) {
      setPressed(name);
      var cs = colorStarts(p, opt), st = cs.starts.filter(function (x) { return x.name === name; })[0];
      if (!rebuild || !cs.imgs.length) return;
      var cur = el.querySelector('.pc-car') || el.querySelector('video') || el.querySelector('.pc-ph');
      if (!cur) return;
      if (cur._stop) cur._stop();
      var ph = document.createElement('div'); cur.replaceWith(ph);
      // toutes les photos du produit, en partant de la couleur choisie ; en défilant, on passe à la couleur suivante
      cardCarousel(ph, cs.imgs, false, { start: st ? st.idx : 0, noAuto: true, onChange: function (i) {
        var c = null; cs.starts.forEach(function (x) { if (x.idx <= i) c = x; });
        if (!c && cs.starts.length) c = cs.starts[cs.starts.length - 1];
        if (c) setPressed(c.name);
      } });
    }
    var price = el.querySelector('.pc-price'); (price || el.querySelector('h3')).insertAdjacentElement('afterend', box);
  }
  var WASH_HTML = '<svg viewBox="0 0 32 24" aria-hidden="true"><path d="M3 5l2.6 15.5h20.8L29 5"/><path d="M4.2 9.5c1.6-1.4 3.2-1.4 4.8 0s3.2 1.4 4.8 0 3.2-1.4 4.8 0 3.2 1.4 4.8 0 3.2-1.4 4.4-.3"/></svg><span>Lavable</span>';
  // étiquette en bas de photo : « Lavable » (photo avec de l'eau) ou « 21 Zones » (photo des zones chauffantes)
  var HEAT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 20c-2-2.5-2-4.5 0-7s2-4.5 0-7"/><path d="M12.5 20c-2-2.5-2-4.5 0-7s2-4.5 0-7"/><path d="M17 20c-2-2.5-2-4.5 0-7s2-4.5 0-7"/></svg>';
  function badgeOf(it) {
    if (!it || it.type === 'video') return null;
    if (it.zones && it.zonesN) return { cls: 'pc-wash pc-heat', html: HEAT_ICON + '<span><b>' + it.zonesN + '</b> Zones</span>', label: it.zonesN + ' Zones' };
    if (it.water) return { cls: 'pc-wash', html: WASH_HTML, label: 'Lavable' };
    return null;
  }
  // Pendant que le visiteur agit sur le site (clic, saisie, menu, recherche ou panier ouverts, survol d'une carte),
  // les photos des produits ne défilent pas toutes seules ; le simple défilement de la page ne compte pas.
  var userBusyUntil = 0, BUSY_MS = 5000;
  function markBusy() { userBusyUntil = Date.now() + BUSY_MS; }
  document.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'touch') markBusy(); }, true);
  document.addEventListener('click', markBusy, true);
  ['keydown', 'input', 'change'].forEach(function (t) { document.addEventListener(t, markBusy, true); });
  var hoverMq = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)');
  function busyWait(box) {
    var left = userBusyUntil - Date.now(); if (left > 0) return left + 200;
    if (document.body.classList.contains('oc-lock') || document.documentElement.classList.contains('menu-lock') || document.querySelector('.os-panel.is-open, .mobile-menu.is-open')) return 800;
    var card = box.closest('a') || box;
    if (hoverMq && hoverMq.matches && card.matches(':hover')) return 800;
    return 0;
  }
  function cardCarousel(first, imgs, hasVideo, opts) {
    opts = opts || {};
    var box = document.createElement('div'); box.className = 'pc-car';
    first.replaceWith(box);
    var slides = [];
    if (hasVideo) { box.appendChild(first); slides.push(first); }
    imgs.forEach(function (it, k) {
      var im = document.createElement('img'); im.src = sized(it.src, 900); im.alt = (k || hasVideo) ? '' : it.alt;
      if (k || hasVideo) { im.loading = 'lazy'; im.className = 'pc-car-slide'; }
      else im.className = 'pc-car-base';
      box.appendChild(im); slides.push(im);
    });
    // mention par-dessus les photos prises en caméra thermique
    var thermTag = null, viewTag = null;
    if (imgs.some(function (it) { return it.thermal; })) {
      thermTag = document.createElement('span'); thermTag.className = 'pc-thermal'; thermTag.textContent = 'Carte thermique';
      box.appendChild(thermTag);
      viewTag = document.createElement('span'); viewTag.className = 'pc-view'; box.appendChild(viewTag);
    }
    // titre « LAVABLE » au milieu des photos avec effet d'eau
    var washTag = null;
    if (imgs.some(function (it) { return badgeOf(it); })) { washTag = document.createElement('span'); washTag.className = 'pc-wash'; box.appendChild(washTag); }
    function tagFor(k) {
      if (washTag) { var bw = badgeOf(imgs[k - (hasVideo ? 1 : 0)]); if (bw) { washTag.className = bw.cls + ' is-on'; washTag.innerHTML = bw.html; } else washTag.classList.remove('is-on'); }
      if (!thermTag) return; var it = imgs[k - (hasVideo ? 1 : 0)]; thermTag.classList.toggle('is-on', !!(it && it.thermal)); if (it && it.thermal) viewTag.textContent = it.view || ''; viewTag.classList.toggle('is-on', !!(it && it.thermal && it.view)); }
    tagFor(0);
    var tagTimer = 0;
    if (slides.length < 2) return box;
    var cur = 0, dots = document.createElement('div'); dots.className = 'pc-dots'; dots.setAttribute('aria-hidden', 'true');
    slides.forEach(function (_, k) { var d = document.createElement('span'); if (!k) d.className = 'is-on'; dots.appendChild(d); });
    // Effet présentoir : la photo pivote doucement sur elle-même comme sur un socle tournant,
    // la suivante arrive en pivotant de l'autre côté, avec un léger recul
    var reduceMo = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function prism(from, to, dir) {
      var a = slides[from], b = slides[to];
      if (reduceMo || !a || !b || a.tagName !== 'IMG' || b.tagName !== 'IMG') return;
      var old = box.querySelector('.pc-swing'); if (old) old.remove();
      var wrap = document.createElement('div'); wrap.className = 'pc-swing'; wrap.setAttribute('aria-hidden', 'true');
      function layer(src, cls) { var im = document.createElement('img'); im.src = src; im.alt = ''; im.className = cls; wrap.appendChild(im); return im; }
      var out = layer(a.currentSrc || a.src, 'pc-swing-out'), inn = layer(b.currentSrc || b.src, 'pc-swing-in');
      // l'étiquette « Lavable » tourne avec sa photo (même pivot : le centre de la photo)
      function washLayer(k, cls) {
        var bg = badgeOf(imgs[k - (hasVideo ? 1 : 0)]); if (!washTag || !bg) return;
        var t = document.createElement('span'); t.className = bg.cls + ' pc-wash-sw ' + cls; t.innerHTML = bg.html; wrap.appendChild(t);
        var br = box.getBoundingClientRect(), tr = t.getBoundingClientRect();
        t.style.transformOrigin = (br.left + br.width / 2 - tr.left) + 'px ' + (br.top + br.height / 2 - tr.top) + 'px';
      }
      wrap.style.setProperty('--d', dir > 0 ? 1 : -1);
      box.appendChild(wrap); washLayer(from, 'pc-swing-out'); washLayer(to, 'pc-swing-in');
      box.classList.add('is-swing'); void wrap.offsetWidth; wrap.classList.add('is-go');
      var done = false; function end() { if (done) return; done = true; wrap.remove(); box.classList.remove('is-swing'); }
      inn.addEventListener('transitionend', end); setTimeout(end, 1400);
    }
    var snap = !!(window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches), progScroll = false, snapIdle = false;
    var autoMove = false; // effet socle tournant : seulement pour le défilement automatique
    function show(i) {
      var from = cur, dir = i > cur ? 1 : -1;
      if (!autoMove) { var sw = box.querySelector('.pc-swing'); if (sw) { sw.remove(); box.classList.remove('is-swing'); } }
      cur = opts.noLoop ? Math.max(0, Math.min(slides.length - 1, i)) : (i + slides.length) % slides.length;
      if (opts.noLoop) { var pv = box.querySelector('.pc-arrow-prev'), nx = box.querySelector('.pc-arrow-next'); if (pv) pv.hidden = cur === 0; if (nx) nx.hidden = cur === slides.length - 1; }
      slides.forEach(function (sl, k) { if (k) sl.classList.toggle('is-on', k === cur); else sl.classList.toggle('is-off', cur !== 0); });
      [].slice.call(dots.children).forEach(function (d, k) { d.classList.toggle('is-on', k === cur); });
      // pendant la rotation, les mentions changent à mi-parcours, quand la nouvelle photo prend le dessus
      clearTimeout(tagTimer);
      if (from !== cur && autoMove && !reduceMo) { var c0 = cur; tagTimer = setTimeout(function () { tagFor(c0); }, 500); } else tagFor(cur);
      if (opts.onChange) opts.onChange(cur);
      if (hasVideo) { if (cur === 0) { var pr = first.play(); if (pr && pr.catch) pr.catch(function () {}); } else first.pause(); }
      if (snap) { var tr = box.querySelector('.pc-track'); if (tr && !snapIdle) { progScroll = true; tr.scrollTo({ left: cur * tr.clientWidth, behavior: (autoMove && !reduceMo) ? 'smooth' : 'auto' }); } return; }
      if (from !== cur && autoMove) prism(from, cur, dir);
    }
    ['prev', 'next'].forEach(function (dir) {
      var a = document.createElement('button'); a.type = 'button'; a.className = 'pc-arrow pc-arrow-' + dir;
      a.setAttribute('aria-label', dir === 'prev' ? 'Visuel précédent' : 'Visuel suivant');
      a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (dir === 'prev' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7') + '"/></svg>';
      a.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); manual(); show(cur + (dir === 'prev' ? -1 : 1)); });
      box.appendChild(a);
    });
    box.appendChild(dots);
    if (opts.noLoop || opts.start) show(opts.start || 0);
    // Mobile : défilement natif des photos (comme une galerie de téléphone), avec aimantation sur chaque photo
    if (snap) {
      var track = document.createElement('div'); track.className = 'pc-track';
      // chaque photo emporte ses propres mentions (zones, lavable, carte thermique) : elles défilent avec elle
      slides.forEach(function (sl, k) {
        var cell = document.createElement('div'); cell.className = 'pc-cell'; cell.appendChild(sl); track.appendChild(cell);
        var it = imgs[k - (hasVideo ? 1 : 0)]; if (!it) return;
        var bw = badgeOf(it); if (bw) { var t = document.createElement('span'); t.className = bw.cls + ' is-on'; t.innerHTML = bw.html; cell.appendChild(t); }
        if (it.thermal) {
          var th = document.createElement('span'); th.className = 'pc-thermal is-on'; th.textContent = 'Carte thermique'; cell.appendChild(th);
          if (it.view) { var vw = document.createElement('span'); vw.className = 'pc-view is-on'; vw.textContent = it.view; cell.appendChild(vw); }
        }
      });
      box.insertBefore(track, box.firstChild); box.classList.add('pc-snap');
      var st = 0;
      track.addEventListener('scroll', function () {
        clearTimeout(st);
        st = setTimeout(function () {
          var k = Math.round(track.scrollLeft / (track.clientWidth || 1));
          if (k !== cur) { if (!progScroll) manual(); snapIdle = true; show(k); snapIdle = false; }
          progScroll = false;
        }, 90);
      }, { passive: true });
    }

    // Défilement automatique tant que l'utilisateur ne touche à rien :
    // la vidéo joue jusqu'au bout, puis chaque photo ~2,5 s, puis retour à la vidéo… en boucle.
    var PHOTO_MS = 2500, timer = 0, auto = true, running = false;
    // seules la vidéo et les photos portées défilent toutes seules ; les flèches montrent tout
    var autoIdx = slides.map(function (_, k) { return k; }).filter(function (k) {
      if (hasVideo && k === 0) return true; var it = imgs[k - (hasVideo ? 1 : 0)]; return it && it.auto; });
    function nextAuto() { var a = autoIdx.filter(function (k) { return k > cur; }); return a.length ? a[0] : autoIdx[0]; }
    function schedule() {
      clearTimeout(timer); if (!auto || !running) return;
      if (hasVideo && cur === 0) {
        first.loop = false;
        var d = first.duration;
        // filet de sécurité si l'évènement « ended » n'arrive pas
        timer = setTimeout(advance, (isFinite(d) && d > 0 ? (d - first.currentTime) * 1000 + 600 : 12000));
      } else timer = setTimeout(advance, PHOTO_MS);
    }
    function advance() {
      if (!auto || !running || !autoIdx.length) return;
      var wait = busyWait(box); if (wait) { clearTimeout(timer); timer = setTimeout(advance, wait); return; }
      var n = nextAuto();
      if (n === cur) { if (hasVideo && cur === 0) { first.loop = true; var pr = first.play(); if (pr && pr.catch) pr.catch(function () {}); } return; }
      autoMove = true; show(n); autoMove = false; if (hasVideo && cur === 0) { try { first.currentTime = 0; } catch (e) {} } schedule();
    }
    function manual() { auto = false; clearTimeout(timer); if (hasVideo) first.loop = true; }
    if (hasVideo) {
      first.addEventListener('ended', function () { if (auto && running && cur === 0) advance(); });
      // le survol ne doit pas bloquer la boucle : on relance la vidéo si elle est à l'écran
      var card = box.closest('a') || box;
      card.addEventListener('mouseleave', function () {
        if (auto && running && cur === 0) setTimeout(function () { var pr = first.play(); if (pr && pr.catch) pr.catch(function () {}); }, 0);
      });
    }
    function start() { if (opts.noAuto || !autoIdx.length) return; running = true; auto = true; if (autoIdx.indexOf(cur) < 0) show(autoIdx[0]); if (hasVideo && cur === 0) { var pr = first.play(); if (pr && pr.catch) pr.catch(function () {}); } schedule(); }
    function stop() { running = false; clearTimeout(timer); if (hasVideo) first.pause(); }
    box._stop = stop;
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting && e.intersectionRatio >= 0.5) start(); else stop(); });
      }, { threshold: [0, 0.5] }).observe(box);
    } else start();
    return box;
  }

  function centerSize(row, btn, smooth) {
    if (!row || !btn) return;
    var r = row.getBoundingClientRect(), b = btn.getBoundingClientRect();
    var delta = (b.left + b.width / 2) - (r.left + r.width / 2);
    row.scrollTo({ left: row.scrollLeft + delta, behavior: smooth ? 'smooth' : 'auto' });
  }

  // Galerie de la page produit reconstruite avec les photos/vidéos Shopify
  function buildGallery(items) {
    var main = document.querySelector('.pd-main'), thumbsBox = document.querySelector('.pd-thumbs');
    if (!main || !thumbsBox || !items.length) return null;
    var count = document.getElementById('pd-count');
    // Légende par-dessus la photo principale, en bas à gauche, façon couverture de magazine.
    // Texte = « Texte alternatif » de la photo dans Shopify ; à défaut, le nombre de zones (photo des zones chauffantes) ou « Lavable en machine » (photo avec de l'eau).
    function captionOf(it) {
      var a = String(it.rawAlt || '').trim();
      if (a && !/^zones?[\s_-]*chauffantes?\s*\d*$/i.test(a)) return a;
      if (it.water && !document.querySelector('.pd-gallery.has-story')) return 'Lavable en machine';
      return '';
    }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    var cap = document.querySelector('.pd-cap');
    if (!cap) { cap = document.createElement('div'); cap.className = 'pd-cap'; cap.innerHTML = '<span class="pd-cap-n"></span>'; main.insertAdjacentElement('afterend', cap); }
    // Préchargement : les photos voisines sont téléchargées et décodées à l'avance, pour que la flèche réagisse tout de suite
    var PRE = {};
    function bigSrc(it) { return it.type === 'video' ? (it.poster ? sized(it.poster, 1200) : '') : sized(it.src, 1400); }
    function preload(k) {
      k = (k + items.length) % items.length; var it = items[k], src = bigSrc(it);
      if (!src || PRE[src]) return PRE[src];
      var im = new Image(); im.decoding = 'async'; im.src = src;
      im._ready = (im.decode ? im.decode() : new Promise(function (ok) { im.onload = ok; })).catch(function () {});
      return (PRE[src] = im);
    }
    function preloadAround(i) { [1, -1, 2, 3].forEach(function (d) { preload(i + d); }); }
    var want = -1;
    function goTo(i, d) {
      var im = preload(i); want = i;
      if (!im || (im.complete && im.naturalWidth)) { render(i, d); return; }
      var done = false, fire = function () { if (done || want !== i) return; done = true; render(i, d); };
      im._ready.then(fire); setTimeout(fire, 700); // au pire on n'attend pas plus de 0,7 s
    }
    function render(i, dir) {
      var it = items[i];
      var prevNode = dir ? main.querySelector(':scope > img, :scope > video') : null;
      if (prevNode) prevNode.remove();
      [].slice.call(main.querySelectorAll(':scope > .pd-leave')).forEach(function (c) { c.remove(); });
      [].slice.call(main.children).forEach(function (c) { if (c !== count && !c.classList.contains('pd-arrow')) c.remove(); });
      var node;
      if (it.type === 'video') {
        node = document.createElement('video');
        node.src = it.src; node.muted = true; node.loop = true; node.autoplay = true; node.playsInline = true;
        if (it.poster) node.poster = sized(it.poster, 1200);
        node.setAttribute('aria-label', it.alt);
        node.setAttribute('style', 'width:100%;height:100%;object-fit:cover;object-position:center;display:block');
      } else {
        node = document.createElement('img'); node.src = sized(it.src, 1400); node.alt = it.alt;
        node.setAttribute('style', 'width:100%;height:100%;object-fit:contain;object-position:center;display:block');
      }
      main.classList.add('has-media');
      main.insertBefore(node, main.firstChild);
      if (prevNode && !reduceMotionPd()) {
        // l'ancienne photo sort pendant que la nouvelle entre, d'un seul mouvement (comme le carrousel des tailles)
        var W = main.clientWidth, E = 'transform ' + PD_MS + 'ms ' + PD_EASE;
        prevNode.classList.add('pd-leave'); prevNode.style.transition = 'none'; main.appendChild(prevNode);
        node.style.transition = 'none'; node.style.transform = 'translate3d(' + (dir * W) + 'px,0,0)';
        void main.offsetWidth;
        node.style.transition = E; prevNode.style.transition = E;
        node.style.transform = 'translate3d(0,0,0)'; prevNode.style.transform = 'translate3d(' + (-dir * W) + 'px,0,0)';
        setTimeout(function () { prevNode.remove(); node.style.transition = ''; node.style.transform = ''; }, PD_MS + 40);
      }
      if (it.type === 'video') { var pr = node.play(); if (pr && pr.catch) pr.catch(function () {}); }
      if (count) { count.textContent = (i + 1) + ' / ' + items.length; count.hidden = items.length < 2; }
      cap.querySelector('.pd-cap-n').textContent = pad(i + 1) + ' — ' + pad(items.length); cap.hidden = items.length < 2;
      var ct = captionOf(it);
      main.classList.toggle('has-cover', !!ct);
      if (ct) {
        var cv = document.createElement('div'); cv.className = 'pd-cover'; cv.setAttribute('aria-hidden', 'true');
        var mm = /^(\d{1,3})\s+(.+)$/.exec(ct);
        // grand chiffre en SVG : contour rouge brillant + reflet lumineux qui tourne le long du contour
        var big = mm ? '<svg class="pd-cover-big" aria-hidden="true"><text class="b0" x="0" y="0">' + esc(mm[1]) + '</text><text class="b1" x="0" y="0">' + esc(mm[1]) + '</text><text class="b2" x="0" y="0">' + esc(mm[1]) + '</text></svg>' : '';
        cv.innerHTML = (mm || (it.water && ct === 'Lavable en machine')) ? '<span class="pd-cover-t">' + esc(ct) + '</span>' : '<span class="pd-cover-t pd-cover-solo">' + esc(ct) + '</span>';
        main.appendChild(cv);
        var sv = cv.querySelector('svg.pd-cover-big');
        if (sv) { try { var bb = sv.querySelector('text').getBBox(), pd = 8, top = -0.74 * 120 - pd, h = -top + pd; sv.setAttribute('viewBox', (bb.x - pd) + ' ' + top + ' ' + (bb.width + pd * 2) + ' ' + h); sv.style.aspectRatio = (bb.width + pd * 2) + ' / ' + h; /* hauteur = chiffre seul (de la ligne de base au haut du chiffre) */ } catch (e) {} }
        requestAnimationFrame(function () { cv.classList.add('is-in'); });
      }
      cur = i; if (i < start || i >= start + PER) { start = Math.floor(i / PER) * PER; drawThumbs(); }
      storyDir = dir || 0; updateStory(it);
      if (api.onChange) api.onChange(i);
      preloadAround(i);
      [].slice.call(thumbsBox.querySelectorAll('[data-i]')).forEach(function (b) { b.classList.toggle('is-active', +b.dataset.i === i); });
    }
    // une seule ligne de miniatures ; s'il y en a trop, une case « … » affiche les suivantes
    var MAX = 5, PER = items.length > MAX ? MAX - 1 : MAX, start = 0, cur = 0;
    var api = { onChange: null };
    function drawThumbs() {
      thumbsBox.innerHTML = '';
      items.slice(start, start + PER).forEach(function (it, k) {
        var i = start + k;
        var b = document.createElement('button'); b.type = 'button'; b.className = 'pd-thumb'; b.dataset.i = i;
        b.setAttribute('aria-label', (it.type === 'video' ? 'Vidéo : ' : 'Photo : ') + it.alt);
        var src = it.type === 'video' ? it.poster : it.src;
        if (src) b.classList.add('has-img');
        b.innerHTML = (src ? '<img src="' + esc(sized(src, 200)) + '" alt="" style="width:100%;height:100%;object-fit:contain;display:block">' : '<span>Vidéo</span>') +
          (it.type === 'video' ? '<span class="pd-thumb-play" aria-hidden="true"></span>' : '');
        b.classList.toggle('is-active', i === cur);
        b.addEventListener('click', function () { if (i !== cur) goTo(i, i > cur ? 1 : -1); });
        thumbsBox.appendChild(b);
      });
      if (items.length > MAX) {
        var more = document.createElement('button'); more.type = 'button'; more.className = 'pd-thumb pd-thumb-more';
        more.setAttribute('aria-label', 'Voir les autres visuels'); more.textContent = '…';
        more.addEventListener('click', function () { start = start + PER >= items.length ? 0 : start + PER; drawThumbs(); });
        thumbsBox.appendChild(more);
      }
    }
    drawThumbs();
    // flèches précédent / suivant (+ balayage au doigt sur mobile)
    if (items.length > 1) {
      ['prev', 'next'].forEach(function (dir) {
        var a = document.createElement('button'); a.type = 'button'; a.className = 'pd-arrow pd-arrow-' + dir;
        a.setAttribute('aria-label', dir === 'prev' ? 'Visuel précédent' : 'Visuel suivant');
        a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (dir === 'prev' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7') + '"/></svg>';
        a.addEventListener('click', function () { var d = dir === 'prev' ? -1 : 1; goTo((cur + d + items.length) % items.length, d); });
        main.appendChild(a);
      });
      // Balayage au doigt : la photo suit le doigt, la suivante (ou la précédente) arrive à côté
      var x0 = null, y0 = 0, dx = 0, axis = null, peek = null, peekDir = 0, t0 = 0, busy = false;
      function curNode() { return main.querySelector(':scope > img, :scope > video'); }
      function srcOf(k) { return bigSrc(items[k]); }
      function setPeek(dir) {
        if (peekDir === dir && peek) return;
        if (peek) { peek.remove(); peek = null; }
        peekDir = dir; if (!dir) return;
        var k = (cur + dir + items.length) % items.length, src = srcOf(k); if (!src) return;
        peek = document.createElement('img'); peek.src = src; peek.alt = ''; peek.className = 'pd-peek';
        main.appendChild(peek);
      }
      function place(x, anim) {
        var n = curNode(), W = main.clientWidth, tr = anim ? 'transform .34s cubic-bezier(.2,.7,.2,1)' : 'none';
        if (n) { n.style.transition = tr; n.style.transform = 'translate3d(' + x + 'px,0,0)'; }
        if (peek) { peek.style.transition = tr; peek.style.transform = 'translate3d(' + (x + (peekDir > 0 ? W : -W)) + 'px,0,0)'; }
      }
      main.addEventListener('touchstart', function (e) {
        if (busy || items.length < 2) return;
        x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; axis = null; t0 = Date.now();
      }, { passive: true });
      main.addEventListener('touchmove', function (e) {
        if (x0 == null) return;
        var mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
        if (!axis) { if (Math.abs(mx) < 6 && Math.abs(my) < 6) return; axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'; }
        if (axis !== 'x') return;
        if (e.cancelable) e.preventDefault();
        dx = mx; setPeek(dx < 0 ? 1 : dx > 0 ? -1 : 0); place(dx, false);
      }, { passive: false });
      function end() {
        if (x0 == null) return; x0 = null;
        if (axis !== 'x') return;
        var W = main.clientWidth, fast = Math.abs(dx) > 30 && Date.now() - t0 < 250;
        if ((Math.abs(dx) > W * 0.22 || fast) && peek) {
          var dir = dx < 0 ? 1 : -1; busy = true; place(dir > 0 ? -W : W, true);
          storyDir = dir; var k2 = (cur + dir + items.length) % items.length; storyDir = dir; updateStory(items[k2]);
          setTimeout(function () { var p = peek; peek = null; peekDir = 0; render(k2); if (p) p.remove(); busy = false; }, 340);
        } else {
          place(0, true); setTimeout(function () { setPeek(0); var n = curNode(); if (n) { n.style.transform = ''; n.style.transition = ''; } }, 280);
        }
      }
      main.addEventListener('touchend', end, { passive: true });
      main.addEventListener('touchcancel', end, { passive: true });
    }
    // flèches et numéro : visibles quand on touche/clique la photo, masqués dès qu'on clique ailleurs
    var uiT = 0;
    function showUi() { main.classList.add('is-ui'); var g = main.closest('.pd-gallery'); if (g) g.classList.add('is-ui'); clearTimeout(uiT); uiT = setTimeout(hideUi, 6000); }
    function hideUi() { main.classList.remove('is-ui'); var g = main.closest('.pd-gallery'); if (g) g.classList.remove('is-ui'); }
    main.addEventListener('click', showUi);
    main.addEventListener('touchstart', showUi, { passive: true });
    document.addEventListener('click', function (e) { var g = main.closest('.pd-gallery'); if (g && g.contains(e.target) && e.target.closest('.pd-arrow')) showUi(); }, true);
    document.addEventListener('click', function (e) { var g = main.closest('.pd-gallery'); if (!main.contains(e.target) && !thumbsBox.contains(e.target) && !(g && g.contains(e.target) && e.target.closest('.pd-arrow'))) hideUi(); });
    document.addEventListener('touchstart', function (e) { var g = main.closest('.pd-gallery'); if (!main.contains(e.target) && !thumbsBox.contains(e.target) && !(g && g.contains(e.target) && e.target.closest('.pd-arrow'))) hideUi(); }, { passive: true });
    thumbsBox.hidden = items.length < 2;
    render(0);
    api.show = function (i) { if (i >= 0 && i < items.length) render(i); };
    api.showUrl = function (url) {
      var base = String(url).split('?')[0];
      for (var i = 0; i < items.length; i++) if (String(items[i].src).split('?')[0] === base) { render(i); return; }
    };
    return api;
  }

  /* ---------- recherche (bouton loupe du menu) ---------- */
  // page dédiée de chaque produit (les autres renvoient vers la sélection de l'accueil)
  var PRODUCT_PAGES = { 'veste-otreau': 'veste-otreau.html', 'veste': 'veste-otreau.html', 'doudoune-otreau': 'doudoune-otreau.html', 'doudoune': 'doudoune-otreau.html', 'gilet-otreau': 'gilet-otreau.html', 'gilet': 'gilet-otreau.html', 'gilet-ultra-fin': 'gilet-ultra-fin-otreau.html', 'gilet-avec-capuche': 'gilet-avec-capuche-otreau.html', 'gilet-camouflage': 'gilet-camouflage-otreau.html', 'softshell': 'softshell-otreau.html', 'la-softshell-polaire': 'softshell-polaire-otreau.html', 'sweet': 'sweat-otreau.html', 'sweat': 'sweat-otreau.html', 'sweat-fin': 'sweat-fin-otreau.html', 'parka': 'parka-homme-otreau.html', 'parka-femme': 'parka-femme-otreau.html', 'veste-polaire': 'parka-polaire-otreau.html', 'gants-chauffants': 'gants-chauffants-otreau.html', 'chaussettes-chauffantes': 'chaussettes-chauffantes-otreau.html', 'chauffe-mains': 'chauffe-mains-otreau.html', 'batterie': 'batterie-otreau.html' };
  var SEARCH_Q = 'query S($q: String!) { predictiveSearch(query: $q, limit: 10, types: [PRODUCT], ' +
    'searchableFields: [TITLE, BODY, PRODUCT_TYPE, TAG, VARIANTS_TITLE, VENDOR], unavailableProducts: LAST) { products { ' +
    'handle title availableForSale featuredImage { url altText } priceRange { minVariantPrice { amount currencyCode } } ' +
    'options { name optionValues { name } } variants(first: 100) { nodes { price { amount currencyCode } selectedOptions { name value } } } } } }';
  var sCss = document.createElement('style');
  sCss.textContent = '' +
    '.os-overlay{position:fixed;inset:0;z-index:190;background:transparent;opacity:0;pointer-events:none;transition:opacity .25s}' +
    '.os-overlay.is-open{opacity:1;pointer-events:auto}' +
    '.os-panel{position:fixed;left:0;right:0;top:0;z-index:191;background:rgba(255,255,255,.14);-webkit-backdrop-filter:blur(26px) saturate(160%);backdrop-filter:blur(26px) saturate(160%);border-bottom:1px solid rgba(255,255,255,.35);color:#14212B;max-height:88vh;overflow-y:auto;transform:translateY(-100%);transition:transform .35s cubic-bezier(.65,0,.35,1),visibility 0s .35s;visibility:hidden;box-shadow:0 30px 60px -30px rgba(0,0,0,.45);font-family:\'DM Sans\',system-ui,sans-serif}' +
    '.os-panel.is-open{transform:none;visibility:visible;transition:transform .35s cubic-bezier(.65,0,.35,1)}' +
    '.os-inner{max-width:1100px;margin:0 auto;padding:22px 24px 36px}' +
    '.os-bar{display:flex;align-items:center;gap:12px}' +
    '.os-field{flex:1;display:flex;align-items:center;gap:12px;min-height:56px;padding:0 22px;border:1.5px solid rgba(20,33,43,.18);border-radius:999px;background:rgba(255,255,255,.55)}' +
    '.os-field:focus-within{border-color:#14212B}' +
    '.os-field svg{flex:none;width:20px;height:20px;fill:none;stroke:#14212B;stroke-width:1.8;stroke-linecap:round}' +
    '.os-field input{flex:1;min-width:0;border:0;outline:0;background:transparent;font:inherit;font-size:17px;color:#14212B}' +
    '.os-close{flex:none;width:48px;height:48px;border:0;border-radius:50%;background:transparent;font-size:28px;line-height:1;color:#14212B;cursor:pointer}' +
    '.os-close:hover{background:rgba(255,255,255,.5)}' +
    '.os-hint{margin:18px 4px 0;font-size:14px;color:#3D4A54}' +
    '.os-hint button{border:1px solid rgba(20,33,43,.18);background:rgba(255,255,255,.55);border-radius:999px;padding:6px 14px;margin:6px 6px 0 0;font:inherit;font-size:14px;color:#14212B;cursor:pointer}' +
    '.os-hint button:hover{border-color:#14212B}' +
    '.os-results{margin-top:24px;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:16px}' +
    '.os-item{display:flex;flex-direction:column;gap:10px;text-decoration:none;color:#14212B}' +
    '.os-item .os-img{aspect-ratio:1/1;background:transparent;overflow:hidden;border-radius:14px}' +
    '.os-item img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .35s}' +
    '.os-item:hover img{transform:scale(1.03)}' +
    '.os-item .os-t{font-family:Manrope,sans-serif;font-size:16px;line-height:1.2}' +
    '.os-item .os-p{font-size:14px;color:#55616B;margin-top:-6px}' +
    '.os-empty{margin-top:24px;font-size:15px;color:#55616B}' +
    '.os-panel,.os-panel *{color:#000 !important}' +
    '.os-panel input::placeholder{color:rgba(0,0,0,.55) !important}' +
    '.os-field svg{stroke:#000 !important}' +
    '.os-field{border-color:rgba(0,0,0,.25) !important}.os-field:focus-within{border-color:#000 !important}' +
    '.os-hint button{border-color:rgba(0,0,0,.25) !important}.os-hint button:hover{border-color:#000 !important}' +
    /* panneau de recherche : noir uni, sans effet de flou */
    '.os-panel{background:#000 !important;-webkit-backdrop-filter:none !important;backdrop-filter:none !important;border-bottom:1px solid #222 !important}' +
    '.os-panel,.os-panel *{color:#FFFFFF !important}' +
    '.os-panel input::placeholder{color:rgba(255,255,255,.55) !important}' +
    '.os-field{background:rgba(255,255,255,.08) !important;border-color:rgba(255,255,255,.28) !important}.os-field:focus-within{border-color:#F5A623 !important}' +
    '.os-field svg{stroke:#FFFFFF !important}' +
    '.os-close:hover{background:rgba(255,255,255,.12) !important}' +
    '.os-hint button{background:transparent !important;border-color:rgba(255,255,255,.28) !important}.os-hint button:hover{border-color:#F5A623 !important}' +
    '.os-item .os-p,.os-empty,.os-hint{color:rgba(255,255,255,.7) !important}' +
    '@media (max-width:560px){.os-results{grid-template-columns:repeat(2,minmax(0,1fr))}.os-field{min-height:50px;padding:0 16px}}';
  document.head.appendChild(sCss);
  var sOverlay = document.createElement('div'); sOverlay.className = 'os-overlay';
  var sPanel = document.createElement('div'); sPanel.className = 'os-panel'; sPanel.setAttribute('role', 'dialog'); sPanel.setAttribute('aria-label', 'Recherche');
  sPanel.innerHTML = '<div class="os-inner"><form class="os-bar" role="search">' +
    '<label class="os-field"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
    '<input type="search" placeholder="Rechercher un produit…" aria-label="Rechercher un produit" autocomplete="off"></label>' +
    '<button type="button" class="os-close" aria-label="Fermer la recherche">×</button></form>' +
    '<div class="os-out" aria-live="polite"></div></div>';
  document.body.appendChild(sOverlay); document.body.appendChild(sPanel);
  var sInput = sPanel.querySelector('input'), sOut = sPanel.querySelector('.os-out'), sTimer = 0, sSeq = 0;
  function openSearch() { sOverlay.classList.add('is-open'); sPanel.classList.add('is-open'); document.body.classList.add('oc-lock'); setTimeout(function () { sInput.focus(); }, 60); }
  function closeSearch() { sOverlay.classList.remove('is-open'); sPanel.classList.remove('is-open'); document.body.classList.remove('oc-lock'); }
  sOverlay.addEventListener('click', closeSearch);
  sPanel.querySelector('.os-close').addEventListener('click', closeSearch);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sPanel.classList.contains('is-open')) closeSearch(); });
  document.querySelectorAll('a[aria-label="Rechercher"]').forEach(function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); openSearch(); });
  });
  function runSearch(q) {
    q = q.trim(); var my = ++sSeq;
    if (q.length < 2) { sOut.innerHTML = ''; return; }
    gql(SEARCH_Q, { q: q }).then(function (d) {
      if (my !== sSeq) return;
      var list = (d.predictiveSearch && d.predictiveSearch.products) || [];
      if (!list.length) { sOut.innerHTML = '<p class="os-empty">Aucun produit ne correspond à « ' + esc(q) + ' ».</p>'; return; }
      sOut.innerHTML = '<div class="os-results">' + list.map(function (p) {
        var pv = withBattery(p), lo = pv.length ? pv.reduce(function (a, b) { return parseFloat(b.price.amount) < parseFloat(a.price.amount) ? b : a; }).price : p.priceRange.minVariantPrice;
        var img = p.featuredImage && p.featuredImage.url;
        return '<a class="os-item" href="' + esc(PRODUCT_PAGES[p.handle] || 'collection.html') + '">' +
          '<div class="os-img">' + (img ? '<img src="' + esc(sized(img, 500)) + '" alt="' + esc((p.featuredImage.altText) || baseTitle(p.title)) + '" loading="lazy">' : '') + '</div>' +
          '<div class="os-t">' + titleHtml(p.title, true) + '</div><div class="os-p">' + ttc(lo) + (p.availableForSale ? '' : ' · Épuisé') + '</div></a>';
      }).join('') + '</div>';
      sOut.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', closeSearch); });
    }).catch(function () { if (my === sSeq) sOut.innerHTML = '<p class="os-empty">La recherche est momentanément indisponible.</p>'; });
  }
  sInput.addEventListener('input', function () { clearTimeout(sTimer); sTimer = setTimeout(function () { runSearch(sInput.value); }, 250); });
  sPanel.querySelector('form').addEventListener('submit', function (e) { e.preventDefault(); clearTimeout(sTimer); runSearch(sInput.value); });

  window.OtreauCart = { open: function () { if (cartPage) return; renderCart(); openCart(); }, close: closeCart };
})();

/* Pages produit : le bloc Service client / Livraison / Retour / Paiement garde toujours la même hauteur,
   pour que la colonne d'achat ne bouge pas quand les onglets défilent ; un texte trop long est coupé avec « Afficher plus » */
(function () {
  var panel = document.getElementById('pd-trust-panel'); if (!panel) return;
  var LINES = 4;
  var st = document.createElement('style');
  st.textContent = '.pd-trust-panel[hidden]{display:block !important;visibility:hidden}' +
    '.pd-trust-panel [data-content]{overflow:hidden;max-height:var(--tp-h);min-height:var(--tp-h)}' +
    '.pd-trust-panel [data-content] p{margin:0 !important}.pd-trust-panel [data-content] p + p{margin-top:0 !important}' +
    '.pd-trust-panel.is-more [data-content]{max-height:none}' +
    '.pd-trust-more{display:block;margin:6px auto 0;padding:2px 4px;border:0;background:none;cursor:pointer;font:600 12px/1.4 Manrope,sans-serif;letter-spacing:.04em;color:#55616B;text-decoration:underline;text-decoration-color:rgba(20,33,43,.28);text-underline-offset:3px}' +
    '.pd-trust-more:hover{color:#14212B}.pd-trust-more.is-off{visibility:hidden}';
  document.head.appendChild(st);
  var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'pd-trust-more'; btn.textContent = 'Afficher plus';
  panel.appendChild(btn);
  function cur() { return [].filter.call(panel.querySelectorAll('[data-content]'), function (c) { return !c.hidden; })[0]; }
  function size() {
    var lh = parseFloat(getComputedStyle(panel).lineHeight) || 21;
    panel.style.setProperty('--tp-h', Math.round(lh * LINES) + 'px');
    check();
  }
  function check() {
    var c = cur(), over = false;
    if (c && !panel.classList.contains('is-more')) over = c.scrollHeight > c.clientHeight + 2;
    btn.classList.toggle('is-off', !over && !panel.classList.contains('is-more'));
    btn.textContent = panel.classList.contains('is-more') ? 'Afficher moins' : 'Afficher plus';
  }
  btn.addEventListener('click', function (e) { e.stopPropagation(); panel.classList.toggle('is-more'); check(); });
  // changement d'onglet : on revient à la hauteur fixe
  new MutationObserver(function () { panel.classList.remove('is-more'); check(); }).observe(panel, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  size(); window.addEventListener('resize', size); window.addEventListener('load', size);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(size);
})();

/* Mention « En stock » : même largeur que la taille sélectionnée, centrée dessous */
(function () {
  var raf = 0;
  function fit() {
    raf = 0;
    var st = document.querySelector('main.pd .pd-info .pd-stock'); if (!st) return;
    var row = st.parentNode.querySelector('.pd-opts'), sel = row && row.querySelector('[aria-pressed="true"]');
    var sd = document.querySelector('.pd-sel-dot');
    if (!sel) { st.style.transform = ''; if (sd) sd.remove(); return; }
    if (!sd) { sd = document.createElement('span'); sd.className = 'pd-sel-dot'; sd.setAttribute('aria-hidden', 'true'); }
    sd.classList.toggle('is-out', st.classList.contains('is-out'));
    if (sd.parentNode !== sel) sel.appendChild(sd);
    var dot = st.querySelector('.pd-stock-dot'), r = document.createRange(); r.selectNodeContents(st);
    var tr = r.getBoundingClientRect(), dr = tr;
    var w = Math.max(tr.right, dr.right) - Math.min(tr.left, dr.left); if (!w) return;
    row.style.setProperty('--pd-sel-k', (w / (sel.offsetWidth || 46)).toFixed(3));
    var rr = row.getBoundingClientRect(), cur = parseFloat((st.style.transform.match(/-?[\d.]+/) || [0])[0]) || 0;
    var mid = (tr.left + tr.right) / 2 - cur, x = Math.round(((rr.left + rr.right) / 2 - mid) * 2) / 2;
    if (Math.abs(x - cur) > .4) st.style.transform = 'translateX(' + x + 'px)';
  }
  function req() { if (!raf) raf = requestAnimationFrame(fit); }
  document.addEventListener('click', function () { setTimeout(req, 30); setTimeout(req, 300); }, true);
  window.addEventListener('resize', req);
  window.addEventListener('load', req);
  var tries = 0, iv = setInterval(function () { req(); if (++tries > 20) clearInterval(iv); }, 250);
})();

/* Photo de la batterie : quand la photo produit est à côté de la colonne d’achat, on la place au milieu
   de l’espace entre le bord de la photo produit et les boutons « Avec / Sans batterie » */
(function () {
  var raf = 0;
  function place() {
    raf = 0;
    var img = document.querySelector('.pd-batt-field > .pd-batt-side'), main = document.querySelector('.pd-main');
    if (!img || !main) return;
    var opts = img.parentNode.querySelector('.pd-opts'); if (!opts) return;
    img.style.transform = '';
    // batterie incluse : les boutons sont masqués, la photo reste dans son encadré
    if (img.parentNode.classList.contains('is-included') || !opts.offsetWidth) return;
    var m = main.getBoundingClientRect(), o = opts.getBoundingClientRect(), i = img.getBoundingClientRect();
    var side = m.right <= i.left && m.bottom > i.top && m.top < i.bottom;
    if (!side) return;
    var dx = Math.round((m.right + o.left) / 2 - (i.left + i.width / 2));
    if (dx < 0) img.style.transform = 'translateX(' + dx + 'px)';
  }
  function soon() { if (!raf) raf = requestAnimationFrame(place); }
  window.addEventListener('resize', soon); window.addEventListener('load', soon); soon();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(soon);
  document.addEventListener('otreau:product', soon);
  if (window.ResizeObserver) { var ro = new ResizeObserver(soon); var mm = document.querySelector('.pd-main'); if (mm) ro.observe(mm); var ff = document.querySelector('.pd-batt-field'); if (ff) ro.observe(ff); }
})();

/* Fiche produit, mobile : le cadre des caractéristiques sort du bloc repliable de la description
   et s'affiche toujours au-dessus ; « Afficher la suite / moins » ne concerne plus que le texte.
   Sur ordinateur, il retrouve sa place d'origine. */
(function () {
  var mq = window.matchMedia ? window.matchMedia('(max-width:900px)') : null;
  function place() {
    var det = document.querySelector('main.pd .pd-details'); if (!det || !mq) return;
    var heat = det.querySelector('.pd-heat'); if (!heat) return;
    var box = det.querySelector(':scope > .pd-mag-heat');
    if (mq.matches) {
      // mobile : le cadre se place juste sous le titre « L'histoire du produit », avant le texte (ordinateur : texte à gauche et à droite du cadre)
      if (!heat._home) heat._home = { parent: heat.parentNode, next: heat.nextSibling };
      if (!box) { box = document.createElement('div'); box.className = 'pd-mag pd-mag-heat'; }
      if (heat.parentNode !== box) box.appendChild(heat);
      var h2 = det.querySelector(':scope > h2');
      var after = h2 ? h2.nextElementSibling : det.firstElementChild;
      if (after !== box) det.insertBefore(box, after);
    } else if (box && heat.parentNode === box && heat._home) {
      heat._home.parent.insertBefore(heat, heat._home.next && heat._home.next.parentNode === heat._home.parent ? heat._home.next : null);
      box.remove();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', place); else place();
  window.addEventListener('load', place); setTimeout(place, 300);
  if (mq) { if (mq.addEventListener) mq.addEventListener('change', place); else if (mq.addListener) mq.addListener(place); }
})();

/* Footer mobile : la photo de fond se bloque sous la barre de navigation */
(function () {
  var mq = window.matchMedia ? matchMedia('(max-width:900px)') : null, f, h, on = false, tick = false;
  function upd() {
    tick = false;
    if (!f) return;
    if (!mq || !mq.matches) { if (on) { f.style.removeProperty('background-position'); on = false; } return; }
    var nav = h ? Math.max(0, h.getBoundingClientRect().bottom) : 0;
    var y = Math.max(0, nav - f.getBoundingClientRect().top);
    f.style.setProperty('background-position', '0 0, 50% ' + Math.round(y) + 'px', 'important');
    on = true;
  }
  function req() { if (!tick) { tick = true; requestAnimationFrame(upd); } }
  function init() {
    f = document.querySelector('footer.site-footer'); h = document.querySelector('header.site-header');
    if (!f) return;
    window.addEventListener('scroll', req, { passive: true });
    window.addEventListener('resize', req);
    if (mq) { if (mq.addEventListener) mq.addEventListener('change', req); else if (mq.addListener) mq.addListener(req); }
    upd();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* Fiche produit : une photo pas tout à fait carrée (ex. selfie 1312 × 1199) remplit le cadre arrondi au lieu d'y flotter avec des coins pointus */
(function () {
  var seen = {};
  function fit(img) {
    if (!img || !img.naturalWidth || !img.closest('.pd-main')) return;
    // on ne touche au cadrage que si c'est nous qui l'avions changé (sinon la photo garde son « contain » d'origine)
    if (img.dataset.ofit) { img.style.objectFit = 'contain'; delete img.dataset.ofit; }
    var r = img.naturalWidth / img.naturalHeight;
    if (!(r > 0.8 && r < 1.25 && Math.abs(r - 1) > 0.01)) return;
    // seulement les vraies photos (fond plein, ex. selfie) : une photo détourée (zones chauffantes, produit seul) n'est jamais recadrée
    var src = img.currentSrc || img.src, key = src.split('?')[0];
    var go = function (opaque) { if (opaque && (img.currentSrc || img.src).split('?')[0] === key) { img.style.objectFit = 'cover'; img.dataset.ofit = '1'; } };
    if (key in seen) return go(seen[key]);
    var t = new Image(); t.crossOrigin = 'anonymous';
    t.onload = function () {
      var ok = false;
      try { var N = 32, c = document.createElement('canvas'); c.width = c.height = N; var x = c.getContext('2d'); x.drawImage(t, 0, 0, N, N); var d = x.getImageData(0, 0, N, N).data; ok = true;
        for (var i = 0; i < N; i++) [[i, 0], [i, N - 1], [0, i], [N - 1, i]].forEach(function (q) { if (d[(q[1] * N + q[0]) * 4 + 3] < 250) ok = false; }); } catch (e) { ok = false; }
      seen[key] = ok; go(ok);
    };
    t.onerror = function () { seen[key] = false; };
    t.src = key + '?width=64';
  }
  document.addEventListener('load', function (e) { if (e.target && e.target.tagName === 'IMG') fit(e.target); }, true);
  function all() { [].forEach.call(document.querySelectorAll('.pd-main img'), function (i) { if (i.complete) fit(i); }); }
  var q = 0; if (window.MutationObserver) new MutationObserver(function () { if (!q) q = requestAnimationFrame(function () { q = 0; all(); }); }).observe(document.documentElement, { childList: true, subtree: true });
  all();
})();

/* Ordinateur : le texte descriptif de la photo a sa zone dans la colonne de droite, entre le prix et la batterie ; mobile : il reste sous la photo */
(function () {
  var mq = window.matchMedia ? window.matchMedia('(min-width:901px)') : null; if (!mq) return;
  var home = null;
  function place() {
    var st = document.querySelector('main.pd .pd-story'), info = document.querySelector('main.pd .pd-top > .pd-info:not(.pd-left-buy)');
    if (!st || !info) return;
    var price = info.querySelector(':scope > .pd-checks') || info.querySelector(':scope > .pd-price');
    if (mq.matches) {
      if (st.parentNode !== info) { home = { parent: st.parentNode, next: st.nextSibling }; }
      if (price && price.nextElementSibling !== st) price.insertAdjacentElement('afterend', st);
    } else if (home && st.parentNode === info) {
      home.parent.insertBefore(st, home.next && home.next.parentNode === home.parent ? home.next : home.parent.firstChild);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', place); else place();
  window.addEventListener('load', place); [300, 1000, 2500].forEach(function (t) { setTimeout(place, t); });
  document.addEventListener('otreau:product', place);
  if (mq.addEventListener) mq.addEventListener('change', place); else if (mq.addListener) mq.addListener(place);
})();

/* Fiche produit : 3 points clés cochés sous le prix (vêtements chauffants) */
(function () {
  function run() {
    var info = document.querySelector('main.pd .pd-top > .pd-info:not(.pd-left-buy)'), price = info && info.querySelector(':scope > .pd-price');
    if (!price || info.querySelector('.pd-checks')) return;
    var h = (document.querySelector('.pd-info[data-shopify-handle]') || {}).dataset; h = h && h.shopifyHandle; if (!h) return;
    var Z = window.OTREAU_ZONES || {}, n = Z[h] || Z[h.replace(/-otreau$/, '')]; if (!n || !document.querySelector('.pd-batt-field')) return;
    var ul = document.createElement('ul'); ul.className = 'pd-checks';
    ul.innerHTML = ['<b>' + n + '</b> zone' + (n > 1 ? 's' : '') + ' chauffante' + (n > 1 ? 's' : '') + ', 3 niveaux de chaleur', 'Batterie 60\u00a0000\u00a0mAh offerte', 'Lavable en machine'].map(function (t) { return '<li>' + t + '</li>'; }).join('');
    price.insertAdjacentElement('afterend', ul);
    var st = info.querySelector(':scope > .pd-story'); if (st) ul.insertAdjacentElement('afterend', st);
    // les points cochés suivent la photo affichée : ils reprennent les points clés du texte de la photo
    function sync() {
      var box = document.querySelector('main.pd .pd-story'); if (!box) return;
      var li = [].slice.call(box.querySelectorAll(':scope > .pd-story-l > li, :scope > .pd-story-enter > .pd-story-l > li'));
      if (!li.length) return;
      var html = li.map(function (x) { var t = x.querySelector('strong'), d = x.querySelector('small'); return '<li><b>' + (t ? t.innerHTML : '') + '</b>' + (d && d.textContent.trim() ? '<span>' + d.innerHTML + '</span>' : '') + '</li>'; }).join('');
      if (ul._h !== html) { ul._h = html; ul.innerHTML = html; }
    }
    var qq = 0, topEl = document.querySelector('main.pd .pd-top');
    sync(); if (topEl && window.MutationObserver) new MutationObserver(function () { if (!qq) qq = requestAnimationFrame(function () { qq = 0; sync(); }); }).observe(topEl, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  window.addEventListener('load', run); setTimeout(run, 800);
})();
/* Ordinateur : « Everest » centré sous le titre (même largeur que le titre), avec ses petits traits de part et d'autre */
(function () {
  var mq = window.matchMedia ? window.matchMedia('(min-width:901px)') : null;
  function fit() {
    var t = document.querySelector('main.pd .pd-top > .pd-info:not(.pd-left-buy) > .pd-title'), n = t && t.nextElementSibling;
    if (!n || !n.classList.contains('pd-name')) return;
    if (!mq || !mq.matches) { n.style.width = ''; var p0 = t.parentNode.querySelector(':scope > .pd-price'); if (p0) p0.style.width = ''; return; }
    var r = document.createRange(); r.selectNodeContents(t); var w = r.getBoundingClientRect().width;
    var z = parseFloat(getComputedStyle(t.parentNode).zoom) || 1; if (w) n.style.width = Math.ceil(w / z) + 'px';
    var pr = t.parentNode.querySelector(':scope > .pd-price'); if (pr && w) pr.style.width = Math.ceil(w / z) + 'px'; // prix centré sous le titre, comme « Everest »
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fit); else fit();
  window.addEventListener('load', fit); window.addEventListener('resize', fit); [300, 1000, 2500].forEach(function (x) { setTimeout(fit, x); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
})();
/* Fiche produit : menu déroulant « Description et fiche technique » sous les onglets Service client / Livraison / Retour.
   Description = synthèse (2 premiers paragraphes de l'article) ; fiche technique = caractéristiques + autonomie.
   Les sections « L'histoire du produit » et « Fiche technique » de la page sont retirées (leur contenu est repris ici). */
(function () {
  function build() {
    var trust = document.querySelector('main.pd .pd-top .pd-trust'); if (!trust) return;
    var acc = document.getElementById('pd-acc');
    if (!acc) {
      acc = document.createElement('details'); acc.id = 'pd-acc'; acc.className = 'pd-acc';
      acc.innerHTML = '<summary><i class="pd-acc-l" aria-hidden="true"></i>Fiche technique<i aria-hidden="true"></i></summary><div class="pd-acc-b"><div class="pd-acc-tech"></div></div>';
      (document.getElementById('pd-rs-panel') || trust).insertAdjacentElement('afterend', acc);
    }
    var det = document.querySelector('main.pd .pd-details');
    // description : les deux premiers paragraphes de l'article
    var ps = det ? [].slice.call(det.querySelectorAll('.pd-intro > p')).slice(0, 2) : [];
    var dHtml = ps.map(function (p) { var c = p.cloneNode(true); [].forEach.call(c.querySelectorAll('[id]'), function (e) { e.removeAttribute('id'); }); return '<p>' + c.innerHTML + '</p>'; }).join('');
    // fiche technique : caractéristiques du produit, puis chiffres clés et autonomie
    var tBox = acc.querySelector('.pd-acc-tech');
    if (!tBox._done) {
      var rows = det ? [].slice.call(det.querySelectorAll('.pd-props .pd-row')) : [];
      var stats = det ? det.querySelector('.pd-heat .pd-batt-stats') : null;
      var ft = document.querySelector('#fiche-technique .ft');
      var html = '';
      if (rows.length) html += '<dl class="pd-acc-rows">' + rows.map(function (r) { var a = r.querySelector('span'), b = r.querySelector('strong'); return '<div><dt>' + (a ? a.textContent : '') + '</dt><dd>' + (b ? b.textContent : '') + '</dd></div>'; }).join('') + '</dl>';
      if (ft) { var c = ft.cloneNode(true); html += '<div class="ft pd-acc-ft">' + c.innerHTML + '</div>'; }
      else if (stats) html += '<div class="pd-batt-stats pd-acc-stats">' + stats.innerHTML + '</div>';
      if (html) { tBox.innerHTML = html; tBox._done = true; }
    }
    // guide des tailles : dans un 2e menu déroulant, sous la fiche technique (le tableau est déplacé, pas copié)
    var gs = document.getElementById('guide-tailles'), ts = gs && gs.querySelector('.table-scroll');
    if (ts && !document.getElementById('pd-acc-size')) {
      var sz = document.createElement('details'); sz.id = 'pd-acc-size'; sz.className = 'pd-acc pd-acc-size';
      sz.innerHTML = '<summary><i class="pd-acc-l" aria-hidden="true"></i>Guide des tailles<i aria-hidden="true"></i></summary><div class="pd-acc-b"><p class="pd-acc-note"><b>Nos tailles taillent petit :</b> suivez bien le tableau pour être sûr de votre taille. Mesures prises à plat, en cm.</p></div>';
      sz.querySelector('.pd-acc-b').appendChild(ts);
      acc.insertAdjacentElement('afterend', sz);
      gs.classList.add('is-moved');
    }
    // la batterie offerte reste sur la page : on la sort de « L'histoire du produit » avant de masquer la section
    var bt = det && det.querySelector(':scope > .pd-bt');
    if (bt && det.parentNode) { var w = document.createElement('section'); w.className = 'pd-bt-sec'; w.appendChild(bt); det.parentNode.insertBefore(w, det.nextSibling); }
    document.documentElement.classList.add('pd-acc-on');
  }
  function run() { try { build(); } catch (e) {} }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  window.addEventListener('load', run); [600, 1500, 3000, 6000].forEach(function (t) { setTimeout(run, t); });
})();
/* Réassurances sous le bouton d'achat : le texte détaillé s'affiche seulement au clic (un seul à la fois) */
(function () {
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.pd-reassure .pd-rs[data-k]'); if (!b) return;
    var p = document.getElementById('pd-rs-panel'); if (!p) return;
    var open = b.getAttribute('aria-expanded') === 'true';
    [].forEach.call(document.querySelectorAll('.pd-reassure .pd-rs[data-k]'), function (x) { x.setAttribute('aria-expanded', 'false'); });
    [].forEach.call(p.querySelectorAll('[data-k]'), function (x) { x.hidden = true; });
    if (open) { p.hidden = true; return; }
    b.setAttribute('aria-expanded', 'true');
    var c = p.querySelector('[data-k="' + b.dataset.k + '"]'); if (c) c.hidden = false;
    p.hidden = false;
  });
})();
/* Liens « Voir le guide des tailles » : ouvrent le menu déroulant du guide et y descendent */
(function () {
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href="#guide-tailles"]'); if (!a) return;
    var d = document.getElementById('pd-acc-size'); if (!d) return;
    e.preventDefault(); d.open = true;
    var y = d.getBoundingClientRect().top + window.scrollY - 110; window.scrollTo({ top: y, behavior: 'smooth' });
  }, true);
})();

/* Fiche produit : logos des moyens de paiement juste sous « Ajouter au panier » (mêmes logos que le pied de page) */
(function () {
  function run() {
    var buy = document.querySelector('main.pd .pd-top > .pd-info:not(.pd-left-buy) > .pd-buy'), src = document.querySelector('.site-footer .f-pay-icons');
    if (!buy || !src || document.querySelector('.pd-paylogos')) return;
    if (!document.getElementById('pd-paylogos-css')) {
      var st = document.createElement('style'); st.id = 'pd-paylogos-css';
      st.textContent = 'main.pd .pd-paylogos{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 8px;margin:12px 0 4px;padding:0;list-style:none}' +
        'main.pd .pd-paylogos li{display:flex;margin:0;padding:0;border:0;background:none}main.pd .pd-paylogos img{display:block;width:38px;height:24px}';
      document.head.appendChild(st);
    }
    var ul = src.cloneNode(true); ul.className = 'pd-paylogos'; ul.setAttribute('aria-label', 'Moyens de paiement acceptés');
    [].forEach.call(ul.querySelectorAll('img'), function (i) { i.removeAttribute('loading'); });
    buy.insertAdjacentElement('afterend', ul);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  window.addEventListener('load', run);
})();

/* Bannière « Batterie offerte · valeur 49 € » entièrement cliquable → page de la batterie */
(function () {
  if (!document.getElementById('pd-batt-link-css')) {
    var s = document.createElement('style'); s.id = 'pd-batt-link-css';
    s.textContent = '.pd-batt-q:has(a.pd-batt-val){cursor:pointer;transition:filter .2s ease,transform .2s ease}.pd-batt-q:has(a.pd-batt-val):hover{filter:brightness(1.06);transform:translateY(-1px)}';
    document.head.appendChild(s);
  }
  document.addEventListener('click', function (e) {
    var q = e.target.closest && e.target.closest('.pd-batt-q');
    if (!q || e.target.closest('a')) return;
    var a = q.querySelector('a.pd-batt-val');
    if (a) window.location.href = a.href;
  });
})();
