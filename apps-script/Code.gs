/**
 * Car Jaune Live — positions des cars jaunes (La Réunion) en temps réel
 * Web App Google Apps Script : le serveur récupère les flux open data
 * (GTFS statique + GTFS-RT) et la page Index.html affiche la carte.
 *
 * Données : Région Réunion / Pysae — Licence Ouverte (Etalab 2.0)
 */

// Flux temps réel (positions, retards, perturbations) — protobuf GTFS-RT
const RT_URLS = [
  'https://pysae.com/api/v2/groups/car-jaune/gtfs-rt',
  'https://www.data.gouv.fr/api/1/datasets/r/c0a17be1-e89a-48a3-aca1-d8eb8e89a55e'
];

// Horaires théoriques (lignes, arrêts, trajets, tracés) — zip GTFS
const GTFS_URLS = [
  'https://pysae.com/api/v2/groups/car-jaune/gtfs/pub',
  'https://transport.data.gouv.fr/resources/80934/download'
];

// Fiches horaires PDF officielles — source principale : site Car Jaune
const CJ_BASE = 'https://www.carjaune.re';
const CJ_INDEX = CJ_BASE + '/fr/horaires-et-fiches-lignes/23';

// Secours : fiches carjaune.re connues au 01/11/2026 (horaires à partir du 18/08)
const CJ_DEFAULT = {
  E1:  'fichehorairelignee1-e1x.pdf', E1X: 'fichehorairelignee1-e1x.pdf',
  E2:  'fichehorairelignee2.pdf',     E3:  'fiche-horaire-ligne-e3-a-partir-1808.pdf',
  O1:  'fichehoraireligneo1-o1x.pdf', O1X: 'fichehoraireligneo1-o1x.pdf',
  O2:  'fichehoraireligneo2.pdf',     O3:  'fichehoraireligneo3.pdf',
  S1:  'fichehorairelignes1.pdf',     S2:  'fichehorairelignes2.pdf',
  S3:  'fichehorairelignes3.pdf',     S4:  'fichehorairelignes4.pdf',
  S5:  'fichehorairelignes5.pdf',     S6:  'fichehorairelignes6.pdf',
  T:   'fichehorairelignet-tx.pdf',   TX:  'fichehorairelignet-tx.pdf'
};

const FICHES_PROP = 'fiches_v3';

const STATIC_TTL = 6 * 60 * 60; // 6 h (max CacheService)
const RT_TTL = 10;              // 10 s : évite de spammer le flux si plusieurs personnes ouvrent la page

/**
 * Sans paramètre : la page (Web App Apps Script).
 * Avec ?action=… : API JSON utilisée par l'appli installée sur le téléphone (PWA sur GitHub Pages).
 */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action) {
    let args = [];
    try { args = p.args ? JSON.parse(p.args) : []; } catch (err) { /* arguments invalides */ }
    return api_(p.action, args);
  }
  let page;
  try {
    page = HtmlService.createHtmlOutputFromFile('Index');
  } catch (err) {
    // pas de fichier Index dans le projet : l'appli est servie par GitHub Pages
    page = HtmlService.createHtmlOutput(
      '<meta http-equiv="refresh" content="0;url=' + APP_URL + '">' +
      '<p style="font-family:sans-serif">Ouverture de <a href="' + APP_URL + '" target="_top">Car Jaune Live</a>…</p>');
  }
  return page.setTitle('Car Jaune Live')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Adresse de l'appli installable (GitHub Pages)
const APP_URL = 'https://svperman.github.io/Car-Jaune-Live/';

// Envois volumineux (fiches lues) : POST avec un corps JSON {action, args}
function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { /* corps invalide */ }
  return api_(body.action, Array.isArray(body.args) ? body.args : []);
}

// Seules ces fonctions sont accessibles depuis l'extérieur (sans le paramètre « force »)
const API_ = {
  getStatic:         function () { return getStatic(); },
  getRealtime:       function () { return getRealtime(); },
  getTimetables:     function () { return getTimetables(); },
  getSchoolCalendar: function () { return getSchoolCalendar(); },
  getStopBoard:      function (ids) { return getStopBoard((ids || []).slice(0, 60).map(String)); },
  getParsedFiches:   function (urls) { return getParsedFiches((urls || []).slice(0, 60).map(String)); },
  getPdfB64:         function (url) { return getPdfB64(String(url || '')); },
  saveParsedFiche:   function (url, json) { return saveParsedFiche(String(url || ''), json); },
  setPushAlert:      function (cfg) { return setPushAlert(cfg); },
  deletePushAlert:   function (topic) { return deletePushAlert(String(topic || '')); },
  testPush:          function (topic) { return testPush(String(topic || '')); },
  pushSeen:          function (topic) { return pushSeen(String(topic || '')); },
  saveTravel:        function (json) { return saveTravel(json); },
  getTravel:         function () { return getTravel(); },
  getVersion:        function () { return getVersion(); },
  saveStats:         function (json) { return saveStats(json); },
  getStats:          function () { return getStats(); },
  report:            function (json) { return report(json); },
  getReports:        function () { return getReports(); },
  getCrowd:          function () { return getCrowd(); },
  ping:              function (json) { return ping(json); },
  logError:          function (json) { return logError(json); },
  feedback:          function (json) { return feedback(json); },
  getCreatorStats:   function () { return getCreatorStats(); },
  getVigilance:      function () { return getVigilance(); },
  getFlights:        function () { return getFlights(); },
  getPlanes:         function () { return getPlanes(); },
  liveDiag:          function (code, lines) { return liveDiag(code, lines); },
  getLiveDiag:       function (code, from) { return getLiveDiag(code, from); },
  getUrbanRt:        function (net) { return getUrbanRt(String(net || '')); }
};

function api_(action, args) {
  let out;
  try {
    if (!Object.prototype.hasOwnProperty.call(API_, action)) throw new Error('Action inconnue');
    out = { ok: true, result: API_[action].apply(null, args) };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/*  Temps réel                                                         */
/* ------------------------------------------------------------------ */

/** Renvoie le flux GTFS-RT encodé en base64 (décodé ensuite dans le navigateur). */
function getRealtime() {
  const cache = CacheService.getScriptCache();
  const cached = cacheGet_(cache, 'rt');
  if (cached) return JSON.parse(cached);

  const resp = fetchFirst_(RT_URLS);
  const out = {
    b64: Utilities.base64Encode(resp.getContent()),
    fetchedAt: Date.now()
  };
  cachePut_(cache, 'rt', JSON.stringify(out), RT_TTL);
  return out;
}

/**
 * Réseaux urbains avec positions en direct (open data transport.data.gouv.fr).
 * Citalis, Kar'Ouest et Estival ne publient que leurs horaires (lus directement par l'appli).
 */
const URBAN_RT = {
  alterneo: ['https://proxy.transport.data.gouv.fr/resource/alterneo-civis-gtfs-rt-vehicle-position'],
  carsud:   ['https://zenbus.net/gtfs/rt/poll.proto?src=true&dataset=carsud-reunion'],
  karouest: ['https://pysae.com/api/v2/groups/semto-2/gtfs-rt'],    // écran « Kar'Ouest temps réel » (Pysae)
  citalis:  ['https://pysae.com/api/v2/groups/citalis/gtfs-rt']      // Citalis (Pysae)
};
function getUrbanRt(net) {
  const urls = URBAN_RT[net];
  if (!urls) throw new Error('Réseau sans temps réel');
  const cache = CacheService.getScriptCache();
  const key = 'urt_' + net;
  const cached = cacheGet_(cache, key);
  if (cached) return JSON.parse(cached);
  const out = { b64: Utilities.base64Encode(fetchFirst_(urls).getContent()), fetchedAt: Date.now() };
  cachePut_(cache, key, JSON.stringify(out), 15);
  return out;
}

/* ------------------------------------------------------------------ */
/*  🌀 Vigilance météo et alerte cyclonique (Météo-France, La Réunion)  */
/* ------------------------------------------------------------------ */
// Source officielle et gratuite : l'API « Vigilance » du portail Météo-France (portail-api.meteofrance.fr),
// service « vigilanceom/flux/dernier » (outre-mer, dont La Réunion). Il faut une clé gratuite (compte, sans carte) :
// Apps Script → ⚙️ Paramètres du projet → Propriétés du script → MF_API_KEY = la clé (ou MF_APP_ID = l'« application id »).
// (L'ancien fichier vigilance.meteofrance.com/data/vigilance_OM.zip n'existe plus.)
const VIGI_API = 'https://public-api.meteofrance.fr/public/DPVigilance/v1/vigilanceom/flux/dernier';
const VIGI_PHEN = { 1: 'Vent violent', 9: 'Vagues-submersion', 10: 'Cyclone', 12: 'Fortes pluies et orages' };

/** En-têtes d'accès au portail Météo-France : clé API, ou jeton obtenu avec l'« application id » (valable 1 h). */
function mfHeaders_() {
  const props = PropertiesService.getScriptProperties();
  const key = (props.getProperty('MF_API_KEY') || '').trim();
  if (key) return { apikey: key };
  const app = (props.getProperty('MF_APP_ID') || '').trim();
  if (!app) return null;
  const cache = CacheService.getScriptCache();
  let tok = cache.get('mf_token');
  if (!tok) {
    const r = UrlFetchApp.fetch('https://portail-api.meteofrance.fr/token', { method: 'post', muteHttpExceptions: true,
      headers: { Authorization: 'Basic ' + app }, payload: { grant_type: 'client_credentials' } });
    if (r.getResponseCode() !== 200) throw new Error('jeton Météo-France refusé (' + r.getResponseCode() + ')');
    tok = JSON.parse(r.getContentText()).access_token;
    cache.put('mf_token', tok, 3000);                    // 50 min
  }
  return { Authorization: 'Bearer ' + tok };
}

function getVigilance() {
  const cache = CacheService.getScriptCache();
  const hit = cacheGet_(cache, 'vigi974');
  if (hit) return hit;
  let out;
  try {
    out = JSON.stringify(Object.assign({ ok: true, at: Date.now() }, readVigilance_()));
    cachePut_(cache, 'vigi974', out, 600);             // 10 min
  } catch (e) {
    out = JSON.stringify({ ok: false, at: Date.now(), error: String(e && e.message || e).slice(0, 200) });
    cachePut_(cache, 'vigi974', out, 120);
  }
  return out;
}

/** Télécharge le flux et ne garde que La Réunion (domaine VIGI974). */
function readVigilance_() {
  const docs = [];
  const errors = [];
  const headers = mfHeaders_();
  if (!headers) throw new Error('clé Météo-France manquante (propriété du script MF_API_KEY)');
  const tries = [{ url: VIGI_API, headers: headers }];
  for (let i = 0; i < tries.length && !docs.length; i++) {
    try {
      const r = UrlFetchApp.fetch(tries[i].url, { muteHttpExceptions: true, followRedirects: true, headers: tries[i].headers || {} });
      if (r.getResponseCode() !== 200) { errors.push('Météo-France ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 120)); continue; }
      const blob = r.getBlob(), bytes = blob.getBytes();
      if (bytes.length > 1 && bytes[0] === 0x50 && bytes[1] === 0x4B) {          // « PK » : fichier zip
        blob.setContentType('application/zip');
        Utilities.unzip(blob).forEach(function (f) {
          const name = f.getName();
          if (/\.json$/i.test(name) || /CDPV9[56]/.test(name)) {
            try { docs.push({ name: name, json: JSON.parse(f.getDataAsString('UTF-8')) }); } catch (e) { /* pas du JSON */ }
          }
        });
      } else {
        docs.push({ name: 'api', json: JSON.parse(r.getContentText('UTF-8')) });
      }
    } catch (e) { errors.push(String(e.message || e).slice(0, 80)); }
  }
  if (!docs.length) throw new Error('flux vigilance indisponible : ' + errors.join(' ; '));

  // niveaux : l'objet du domaine global VIGI974 (max_color_id + phenomenon_items)
  let dom = null, upd = null, end = null;
  const texts = [];
  const walk = function (o, fn) {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(function (x) { walk(x, fn); }); return; }
    fn(o);
    Object.keys(o).forEach(function (k) { walk(o[k], fn); });
  };
  docs.forEach(function (d) {
    walk(d.json, function (o) {
      if (o.domain_id === 'VIGI974' && (o.max_color_id != null || o.phenomenon_items) && !dom) dom = o;
      if (o.domain_id === 'VIGI974' && o.text_bloc_items) texts.push(o);
      if (!upd && o.update_time) upd = o.update_time;
      if (!end && o.end_validity_time) end = o.end_validity_time;
    });
  });
  if (!dom) throw new Error('La Réunion absente du flux (' + docs.map(function (d) { return d.name + ':' + JSON.stringify(d.json).slice(0, 160); }).join(' | ') + ')');
  const phen = (dom.phenomenon_items || []).map(function (p) {
    const id = +p.phenomenon_id;
    return { id: id, name: VIGI_PHEN[id] || ('Phénomène ' + id), c: +(p.phenomenon_max_color_id != null ? p.phenomenon_max_color_id : p.color_id) };
  });
  const cyc = phen.filter(function (p) { return p.id === 10; })[0];
  const level = Math.max.apply(null, [1].concat(phen.filter(function (p) { return p.id !== 10 && p.c >= 1 && p.c <= 4; }).map(function (p) { return p.c; })));
  let text = '';
  texts.slice(0, 1).forEach(function (t) {
    (t.text_bloc_items || []).forEach(function (b) {
      const parts = [b.bloc_title].concat((b.text_items || []).map(function (x) { return (x.title ? x.title + ' : ' : '') + (x.text || ''); }));
      text += parts.filter(String).join('\n') + '\n';
      if (t.update_time) upd = t.update_time;
      if (t.end_validity_time) end = t.end_validity_time;
    });
  });
  return { level: level, cyc: cyc ? cyc.c : -1, phen: phen, text: text.trim().slice(0, 1500), upd: upd, end: end };
}

/* ------------------------------------------------------------------ */
/*  Données théoriques                                                 */
/* ------------------------------------------------------------------ */

/** Lignes, trajets, arrêts et tracés simplifiés, en JSON compact. */
function getStatic(force) {
  const cache = CacheService.getScriptCache();
  if (!force) {
    const cached = cacheGet_(cache, 'static_v6');
    if (cached && cache.get(BOARD_PREFIX + 'ready')) return cached;
  }

  const resp = fetchFirst_(GTFS_URLS);
  const files = {};
  Utilities.unzip(resp.getBlob().setContentType('application/zip')).forEach(function (b) {
    files[b.getName().split('/').pop()] = b.getDataAsString('UTF-8');
  });

  const routes = {}, trips = {}, stops = {}, shapes = {};

  readCsv_(files['routes.txt']).forEach(function (r) {
    routes[r.route_id] = {
      s: r.route_short_name || r.route_id,
      l: r.route_long_name || '',
      c: (r.route_color || 'FFD200').replace('#', ''),
      t: (r.route_text_color || '1A1A1A').replace('#', '')
    };
  });

  // shape le plus utilisé par ligne + sens
  const shapeUse = {};
  const tripService = {}, tripPmr = {};
  readCsv_(files['trips.txt']).forEach(function (t) {
    trips[t.trip_id] = [t.route_id, t.trip_headsign || '', t.direction_id || ''];
    if (t.wheelchair_accessible === '1' || t.wheelchair_accessible === '2') tripPmr[t.trip_id] = t.wheelchair_accessible;
    tripService[t.trip_id] = t.service_id;
    if (t.shape_id) {
      const k = t.route_id + '|' + (t.direction_id || '0');
      shapeUse[k] = shapeUse[k] || {};
      shapeUse[k][t.shape_id] = (shapeUse[k][t.shape_id] || 0) + 1;
    }
  });

  readCsv_(files['stops.txt']).forEach(function (s) {
    stops[s.stop_id] = [s.stop_name, round5_(s.stop_lat), round5_(s.stop_lon)];
    // accessibilité fauteuil roulant (GTFS) : '1' oui, '2' non, sinon inconnu
    if (s.wheelchair_boarding === '1' || s.wheelchair_boarding === '2') stops[s.stop_id][3] = s.wheelchair_boarding;
  });

  if (files['shapes.txt']) {
    const wanted = {}; // shape_id -> route_id
    Object.keys(shapeUse).forEach(function (k) {
      const counts = shapeUse[k];
      const best = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
      wanted[best] = k.split('|')[0];
    });

    const pts = {};
    readCsv_(files['shapes.txt']).forEach(function (p) {
      if (!(p.shape_id in wanted)) return;
      (pts[p.shape_id] = pts[p.shape_id] || []).push([+p.shape_pt_sequence, round5_(p.shape_pt_lat), round5_(p.shape_pt_lon)]);
    });

    Object.keys(pts).forEach(function (id) {
      const arr = pts[id].sort(function (a, b) { return a[0] - b[0]; });
      const step = Math.max(1, Math.ceil(arr.length / 400)); // max ~400 points par tracé
      const line = arr
        .filter(function (p, i) { return i % step === 0 || i === arr.length - 1; })
        .map(function (p) { return [p[1], p[2]]; });
      const rid = wanted[id];
      (shapes[rid] = shapes[rid] || []).push(line);
    });
  }

  const built = buildServiceHours_(files, tripService, trips);
  Object.keys(tripPmr).forEach(function (id) { if (trips[id]) trips[id][8] = tripPmr[id]; });   // ♿ car accessible
  putBoardIndex_(cache, built.board);

  const json = JSON.stringify({ routes: routes, trips: trips, stops: stops, shapes: shapes, service: built.service,
                                routeStops: built.routeStops, builtAt: Date.now() });
  cachePut_(cache, 'static_v6', json, STATIC_TTL);
  return json;
}

/* ------------------------------------------------------------------ */
/*  Tableau des départs à l'arrêt                                      */
/* ------------------------------------------------------------------ */

const BOARD_PREFIX = 'sd4_';

/**
 * Passages prévus aux arrêts demandés : { stop_id: [[trip_id, heure (s)], ...] }
 * Le temps réel est appliqué ensuite dans le navigateur.
 */
function getStopBoard(stopIds) {
  const cache = CacheService.getScriptCache();
  if (!cache.get(BOARD_PREFIX + 'ready')) getStatic(true);   // index absent : reconstruction
  const keys = (stopIds || []).map(function (id) { return BOARD_PREFIX + id; });
  const got = keys.length ? cache.getAll(keys) : {};
  const out = {};
  (stopIds || []).forEach(function (id) {
    const v = got[BOARD_PREFIX + id];
    out[id] = v ? JSON.parse(v) : [];
  });
  return JSON.stringify(out);
}

function putBoardIndex_(cache, board) {
  try {
    const ids = Object.keys(board);
    for (let i = 0; i < ids.length; i += 80) {
      const o = {};
      ids.slice(i, i + 80).forEach(function (id) {
        const list = board[id].sort(function (a, b) { return a[1] - b[1]; });
        let s = JSON.stringify(list);
        if (s.length > 90000) s = JSON.stringify(list.slice(0, Math.floor(list.length * 90000 / s.length)));
        o[BOARD_PREFIX + id] = s;
      });
      cache.putAll(o, STATIC_TTL);
    }
    cache.put(BOARD_PREFIX + 'ready', '1', STATIC_TTL);
  } catch (e) {
    console.warn('Index des arrêts non mis en cache : ' + e.message);
  }
}

/**
 * Heures de service par calendrier GTFS :
 *  svc   : { service_id: [premier départ (s), dernière arrivée (s)] }  (peut dépasser 86400 après minuit)
 *  cal   : { service_id: ["1111100" (lun→dim), "AAAAMMJJ" début, "AAAAMMJJ" fin] }
 *  dates : { "AAAAMMJJ": { add: [service_id], rem: [service_id] } }
 */
function buildServiceHours_(files, tripService, trips) {
  // Par trajet : premier arrêt (départ) et dernier arrêt (arrivée), selon stop_sequence
  const ends = {};  // trip_id -> {s0, dep, stop0, s1, arr, stop1}
  const board = {}; // stop_id -> [[trip_id, départ (s)], ...]
  const seqs = {};  // trip_id -> [[seq, stop_id], ...]
  readCsv_(files['stop_times.txt']).forEach(function (st) {
    (seqs[st.trip_id] = seqs[st.trip_id] || []).push([+st.stop_sequence, st.stop_id]);
    const seq = +st.stop_sequence;
    const dep = toSec_(st.departure_time || st.arrival_time);
    const arr = toSec_(st.arrival_time || st.departure_time);
    if (dep == null && arr == null) return;
    const e = ends[st.trip_id] || (ends[st.trip_id] = { s0: Infinity, s1: -Infinity });
    if (seq < e.s0) { e.s0 = seq; e.dep = dep; e.stop0 = st.stop_id; }
    if (seq > e.s1) { e.s1 = seq; e.arr = arr; e.stop1 = st.stop_id; }
    if (st.pickup_type !== '1') (board[st.stop_id] = board[st.stop_id] || []).push([st.trip_id, dep != null ? dep : arr]);
  });

  // trips[id] = [route, headsign, direction, départ(s), arrivée(s), arrêt départ, arrêt arrivée, service_id]
  const tripSpan = {};
  Object.keys(trips).forEach(function (tid) {
    const t = trips[tid], e = ends[tid];
    t[3] = e ? e.dep : null; t[4] = e ? e.arr : null;
    t[5] = e ? e.stop0 : ''; t[6] = e ? e.stop1 : '';
    t[7] = tripService[tid] || '';
    if (e) tripSpan[tid] = [e.dep, e.arr];
  });

  const svc = {};
  Object.keys(tripSpan).forEach(function (tid) {
    const sid = tripService[tid];
    if (!sid) return;
    const sp = tripSpan[tid];
    const cur = svc[sid] || (svc[sid] = [Infinity, -Infinity]);
    if (sp[0] < cur[0]) cur[0] = sp[0];
    if (sp[1] > cur[1]) cur[1] = sp[1];
  });

  const cal = {};
  readCsv_(files['calendar.txt']).forEach(function (c) {
    cal[c.service_id] = [
      [c.monday, c.tuesday, c.wednesday, c.thursday, c.friday, c.saturday, c.sunday].map(function (x) { return x === '1' ? '1' : '0'; }).join(''),
      c.start_date, c.end_date
    ];
  });

  const dates = {};
  readCsv_(files['calendar_dates.txt']).forEach(function (d) {
    const o = dates[d.date] || (dates[d.date] = { add: [], rem: [] });
    (d.exception_type === '1' ? o.add : o.rem).push(d.service_id);
  });

  // Arrêts de chaque ligne dans l'ordre : le trajet le plus long de chaque sens
  // routeStops[route_id] = [[stop_id, ...] (sens 0), [stop_id, ...] (sens 1)]
  const best = {};
  Object.keys(seqs).forEach(function (tid) {
    const t = trips[tid];
    if (!t) return;
    const k = t[0] + '|' + (t[2] || '0');
    if (!best[k] || seqs[tid].length > best[k].length) best[k] = seqs[tid];
  });
  const routeStops = {};
  Object.keys(best).forEach(function (k) {
    const parts = k.split('|');
    const list = best[k].sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; });
    (routeStops[parts[0]] = routeStops[parts[0]] || [])[parts[1] === '1' ? 1 : 0] = list;
  });

  return { service: { svc: svc, cal: cal, dates: dates }, board: board, routeStops: routeStops };
}

/* ------------------------------------------------------------------ */
/*  Lecture des fiches PDF (faite dans le navigateur, gardée ici)      */
/* ------------------------------------------------------------------ */

const PDF_OK = /^https:\/\/(www\.carjaune\.re|static\.reu3\.cityway\.fr)\/ftp\/documents_CARJAUNE\/[\w.\-]+\.pdf$/i;
const FP_PREFIX = 'fp3_';

/** Renvoie le PDF d'une fiche carjaune.re en base64 (le navigateur ne peut pas le télécharger lui-même). */
function getPdfB64(url) {
  if (!PDF_OK.test(url)) throw new Error('Adresse de fiche non autorisée');
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  if (r.getResponseCode() !== 200) throw new Error('Fiche indisponible (HTTP ' + r.getResponseCode() + ')');
  return Utilities.base64Encode(r.getContent());
}

/** Horaires déjà extraits des fiches : { url: {v, tables} } (seulement pour les URL demandées). */
function getParsedFiches(urls) {
  const all = PropertiesService.getScriptProperties().getProperties();   // une seule lecture
  const out = {};
  (urls || []).forEach(function (url) {
    const s = propGet_(all, FP_PREFIX + hash_(url));
    if (s) out[url] = JSON.parse(s);
  });
  return JSON.stringify(out);
}

/** Enregistre les horaires extraits d'une fiche par le navigateur. */
function saveParsedFiche(url, json) {
  if (!PDF_OK.test(url)) throw new Error('Adresse de fiche non autorisée');
  if (typeof json !== 'string' || json.length > 150000) throw new Error('Données trop volumineuses');
  const o = JSON.parse(json);
  if (!o || !Array.isArray(o.tables)) throw new Error('Format invalide');
  propPut_(PropertiesService.getScriptProperties(), FP_PREFIX + hash_(url), json);
  return true;
}

// Pour relire toutes les fiches (après un changement de mise en page par exemple)
function resetParsedFiches() {
  const props = PropertiesService.getScriptProperties();
  Object.keys(props.getProperties()).forEach(function (k) { if (k.indexOf(FP_PREFIX) === 0) props.deleteProperty(k); });
}

function hash_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s)).replace(/=+$/, '');
}
// PropertiesService limite chaque valeur à 9 Ko : découpage en morceaux
function propPut_(props, key, str) {
  const size = 8000, n = Math.ceil(str.length / size), o = {};
  o[key + '_n'] = String(n);
  for (let i = 0; i < n; i++) o[key + '_' + i] = str.substr(i * size, size);
  props.setProperties(o);
}
function propGet_(all, key) {
  const n = +all[key + '_n'];
  if (!n) return null;
  let s = '';
  for (let i = 0; i < n; i++) {
    const part = all[key + '_' + i];
    if (part == null) return null;
    s += part;
  }
  return s;
}

function toSec_(t) {
  if (!t) return null;
  const p = t.split(':');
  if (p.length < 2) return null;
  return (+p[0]) * 3600 + (+p[1]) * 60 + (+(p[2] || 0));
}

/* ------------------------------------------------------------------ */
/*  Fiches horaires PDF (mise à jour automatique, 1 fois / 24 h)       */
/* ------------------------------------------------------------------ */

/**
 * Renvoie { lines: { "E1": {name, pdfs:[{url,label}]}, ... }, source, checkedAt }
 * Uniquement les fiches PDF du site Car Jaune (www.carjaune.re) :
 *   1. lecture automatique du site (nouvelles fiches et horaires exceptionnels inclus)
 *   2. sinon dernière version lue, puis liste intégrée CJ_DEFAULT
 * Le résultat est gardé 24 h (PropertiesService).
 */
function getTimetables(force) {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty(FICHES_PROP);
  if (saved && !force) {
    const o = JSON.parse(saved);
    if (Date.now() - o.checkedAt < 24 * 3600 * 1000) return saved;
  }
  try {
    const json = JSON.stringify({ lines: scrapeCarJaune_(), source: 'carjaune', checkedAt: Date.now() });
    props.setProperty(FICHES_PROP, json);
    return json;
  } catch (e) {
    console.warn('Fiches horaires carjaune.re : ' + e.message);
  }
  if (saved) return saved;                // dernière version lue sur le site
  return JSON.stringify({ lines: defaultLines_(), source: 'defaut', checkedAt: Date.now(), unchecked: true });
}

/** Lit la page « Horaires et Fiches Lignes » puis chaque page de ligne pour récupérer ses PDF. */
function scrapeCarJaune_() {
  const html = fetchFirst_([CJ_INDEX]).getContentText();
  const re = /<a[^>]+href="([^"]*\/RouteSchedules\/[^"]+)"[^>]*title="Horaires de la ligne ([^"]+)"/gi;
  const lines = {};
  let m;
  while ((m = re.exec(html)) !== null) {
    const short = m[2].trim();
    if (!lines[short]) lines[short] = { page: absCj_(m[1].replace(/&amp;/g, '&')), pdfs: [] };
  }
  const shorts = Object.keys(lines);
  if (!shorts.length) throw new Error('aucune ligne trouvée sur carjaune.re');

  const res = UrlFetchApp.fetchAll(shorts.map(function (s) {
    return { url: lines[s].page, muteHttpExceptions: true, followRedirects: true };
  }));
  const pdfRe = /<a[^>]+href="([^"]*documents_CARJAUNE\/[^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>/gi;
  let found = 0;
  res.forEach(function (r, i) {
    if (r.getResponseCode() !== 200) return;
    const page = r.getContentText();
    const seen = {};
    let p;
    pdfRe.lastIndex = 0;
    while ((p = pdfRe.exec(page)) !== null) {
      const url = absCj_(p[1]);
      if (seen[url]) continue;
      seen[url] = true;
      lines[shorts[i]].pdfs.push({ url: url, label: cleanPdfLabel_(p[2]) });
      found++;
    }
  });
  if (!found) throw new Error('aucune fiche PDF trouvée sur carjaune.re');

  const names = routeNames_();
  shorts.forEach(function (s) {
    lines[s].name = names[s] || '';
    delete lines[s].page;                 // seules les fiches PDF sont affichées
    if (!lines[s].pdfs.length && CJ_DEFAULT[s]) {
      lines[s].pdfs.push({ url: CJ_BASE + '/ftp/documents_CARJAUNE/' + CJ_DEFAULT[s], label: 'Fiche horaire' });
    }
  });
  return lines;
}

function defaultLines_() {
  const names = routeNames_(), out = {};
  Object.keys(CJ_DEFAULT).forEach(function (s) {
    out[s] = {
      name: names[s] || '',
      pdfs: [{ url: CJ_BASE + '/ftp/documents_CARJAUNE/' + CJ_DEFAULT[s], label: 'Fiche horaire · dès le 18/08' }]
    };
  });
  return out;
}

/** Nom long de chaque ligne (GTFS), ex. "E1" -> "St-Denis / St-Benoît". */
function routeNames_() {
  const out = {};
  try {
    const st = JSON.parse(getStatic());
    Object.keys(st.routes).forEach(function (rid) { out[st.routes[rid].s] = st.routes[rid].l; });
  } catch (e) { /* GTFS indisponible */ }
  return out;
}

function absCj_(u) { return /^https?:/i.test(u) ? u : CJ_BASE + (u.charAt(0) === '/' ? '' : '/') + u; }

/** "FichehoraireligneE2 à partir du 18/08 Nouvelle fenêtre (Document Acrobat…" → "Fiche horaire · dès le 18/08" */
function cleanPdfLabel_(raw) {
  let t = String(raw).replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\s+/g, ' ')
    .replace(/Nouvelle fen[êe]tre.*$/i, '').replace(/\(Document.*$/i, '').trim();
  const date = (t.match(/(?:à|a) partir (?:du |de )?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i) || [])[1];
  const exc = /exceptionnel|gr[èe]ve|f[ée]ri|dimanche|samedi|vacances|travaux/i.test(t);
  if (exc) return t.slice(0, 60);
  return 'Fiche horaire' + (date ? ' · dès le ' + date : '');
}

// À lancer à la main depuis l'éditeur pour forcer la mise à jour des fiches
function refreshTimetables() {
  const o = JSON.parse(getTimetables(true));
  console.log(Object.keys(o.lines).length + ' lignes (source : ' + o.source + ') : ' + JSON.stringify(o.lines, null, 1));
}

/* ------------------------------------------------------------------ */
/*  Calendrier scolaire & jours fériés de La Réunion                   */
/* ------------------------------------------------------------------ */

const SCHOOL_API = 'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records';
const FERIES_API = 'https://calendrier.api.gouv.fr/jours-feries/la-reunion/';
const SCHOOL_PROP = 'calendrier_v1';

// Secours si les API ne répondent pas : calendrier 2026-2027 (zone Réunion), fin = jour de reprise
const SCHOOL_DEFAULT = [
  { name: "Vacances d'Hiver austral",     start: '2026-07-04', end: '2026-08-18' },
  { name: 'Vacances après 1ère période', start: '2026-10-10', end: '2026-10-26' },
  { name: "Vacances d'Été austral",       start: '2026-12-19', end: '2027-02-01' },
  { name: 'Vacances après 3ème période', start: '2027-03-16', end: '2027-03-30' },
  { name: 'Vacances après 4ème période', start: '2027-05-05', end: '2027-05-19' },
  { name: "Vacances d'Hiver austral",     start: '2027-07-03', end: '2027-08-17' }
];

/**
 * { holidays: [{name, start, end}], feries: {"AAAA-MM-JJ": "nom"}, source, checkedAt }
 * start = 1er jour de vacances, end = jour de reprise (exclu). Mis à jour automatiquement chaque semaine.
 */
function getSchoolCalendar(force) {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty(SCHOOL_PROP);
  if (saved && !force) {
    const o = JSON.parse(saved);
    if (Date.now() - o.checkedAt < 7 * 24 * 3600 * 1000) return saved;
  }

  const out = { holidays: [], feries: {}, source: 'api', checkedAt: Date.now() };
  try {
    const since = Utilities.formatDate(new Date(Date.now() - 400 * 864e5), 'Indian/Reunion', 'yyyy-MM-dd');
    const url = SCHOOL_API + '?limit=100&order_by=start_date&where=' +
      encodeURIComponent('location="Réunion" and end_date >= "' + since + '"');
    const recs = JSON.parse(fetchFirst_([url]).getContentText()).results || [];
    const seen = {};
    recs.forEach(function (r) {
      if (/enseignant/i.test(r.population || '')) return;          // on garde le calendrier des élèves
      const start = parisDay_(r.start_date);
      let end = parisDay_(r.end_date);
      if (!start || !/vacances/i.test(r.description || '')) return;
      if (end <= start) end = addDays_(start, 45);                   // « Début des vacances… » sans date de fin
      const k = start + end;
      if (seen[k]) return;
      seen[k] = true;
      out.holidays.push({ name: String(r.description).replace(/^Début des /i, ''), start: start, end: end });
    });
    if (!out.holidays.length) throw new Error('aucune période trouvée');
  } catch (e) {
    console.warn('Calendrier scolaire : ' + e.message);
    out.holidays = SCHOOL_DEFAULT;
    out.source = 'defaut';
  }

  const y = +Utilities.formatDate(new Date(), 'Indian/Reunion', 'yyyy');
  [y - 1, y, y + 1].forEach(function (yr) {
    try {
      const f = JSON.parse(fetchFirst_([FERIES_API + yr + '.json']).getContentText());
      Object.keys(f).forEach(function (d) { out.feries[d] = f[d]; });
    } catch (e) { console.warn('Jours fériés ' + yr + ' : ' + e.message); }
  });

  const json = JSON.stringify(out);
  if (out.source === 'api') props.setProperty(SCHOOL_PROP, json);
  else if (saved) return saved;
  return json;
}

// "2026-10-09T22:00:00+00:00" (minuit heure de Paris) -> "2026-10-10"
function parisDay_(iso) {
  if (!iso) return '';
  return Utilities.formatDate(new Date(iso), 'Europe/Paris', 'yyyy-MM-dd');
}
function addDays_(day, n) {
  return Utilities.formatDate(new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5), 'UTC', 'yyyy-MM-dd');
}

// À lancer à la main pour voir le calendrier utilisé
function refreshSchoolCalendar() {
  console.log(getSchoolCalendar(true));
}

/* ------------------------------------------------------------------ */
/*  Outils                                                             */
/* ------------------------------------------------------------------ */

function fetchFirst_(urls) {
  let lastErr = '';
  for (let i = 0; i < urls.length; i++) {
    try {
      const r = UrlFetchApp.fetch(urls[i], { muteHttpExceptions: true, followRedirects: true });
      if (r.getResponseCode() === 200) return r;
      lastErr = 'HTTP ' + r.getResponseCode() + ' sur ' + urls[i];
    } catch (e) {
      lastErr = e.message;
    }
  }
  throw new Error('Flux indisponible (' + lastErr + ')');
}

function readCsv_(text) {
  if (!text) return [];
  const rows = Utilities.parseCsv(text.replace(/^﻿/, ''));
  if (!rows.length) return [];
  const head = rows[0].map(function (h) { return h.trim(); });
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.length < 2) continue;
    const o = {};
    for (let j = 0; j < head.length; j++) o[head[j]] = row[j] !== undefined ? row[j].trim() : '';
    out.push(o);
  }
  return out;
}

function round5_(v) { return Math.round(parseFloat(v) * 1e5) / 1e5; }

// CacheService limite chaque valeur à 100 Ko : on découpe en morceaux
function cachePut_(cache, key, str, ttl) {
  try {
    const size = 45000;
    const n = Math.ceil(str.length / size);
    const o = {};
    o[key + '_n'] = String(n);
    for (let i = 0; i < n; i++) o[key + '_' + i] = str.substr(i * size, size);
    cache.putAll(o, ttl);
  } catch (e) {
    console.warn('Cache non écrit : ' + e.message);
  }
}

function cacheGet_(cache, key) {
  try {
    const n = +cache.get(key + '_n');
    if (!n) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(key + '_' + i);
    const got = cache.getAll(keys);
    let s = '';
    for (let i = 0; i < keys.length; i++) {
      if (got[keys[i]] == null) return null;
      s += got[keys[i]];
    }
    return s;
  } catch (e) {
    return null;
  }
}


/* ------------------------------------------------------------------ */
/*  Alertes appli fermée : le serveur surveille ton arrêt et envoie    */
/*  la notification par ntfy, même téléphone verrouillé.               */
/*  Un déclencheur toutes les minutes, qui ne travaille que pendant    */
/*  tes créneaux (aller / retour) : le reste du temps il s'arrête net. */
/* ------------------------------------------------------------------ */

const PUSH_PREFIX = 'push_';
const NTFY_TOPIC = /^[A-Za-z0-9_-]{6,64}$/;

function pushId_(topic) { return hash_('push|' + topic).replace(/[^A-Za-z0-9]/g, '').slice(0, 16); }

/** Enregistre (ou remplace) l'alerte d'un téléphone. cfg = { topic, lead, lines[], quai, windows:[{days[1..7], from, to, fromIds[], toIds[], fromName, toName}] } */
function setPushAlert(cfg) {
  cfg = typeof cfg === 'string' ? JSON.parse(cfg) : cfg;
  if (!cfg || !NTFY_TOPIC.test(cfg.topic || '')) throw new Error('canal ntfy invalide');
  const hm = function (s) { return /^\d{2}:\d{2}$/.test(s || '') ? s : null; };
  const ids = function (a) { return (a || []).slice(0, 40).map(String); };
  const clean = {
    topic: cfg.topic,
    lead: Math.max(1, Math.min(30, +cfg.lead || 5)),
    lines: (cfg.lines || []).slice(0, 30).map(String),
    quai: cfg.quai !== false,
    windows: (cfg.windows || []).slice(0, 4).map(function (w) {
      return { days: (w.days || []).map(Number).filter(function (d) { return d >= 1 && d <= 7; }),
               from: hm(w.from), to: hm(w.to), fromIds: ids(w.fromIds), toIds: ids(w.toIds),
               fromName: String(w.fromName || '').slice(0, 60), toName: String(w.toName || '').slice(0, 60) };
    }).filter(function (w) { return w.from && w.to && w.days.length && w.fromIds.length; }),
    muteUntil: +cfg.muteUntil || 0,
    savedAt: Date.now()
  };
  if (!clean.windows.length) throw new Error('aucun créneau valide');
  PropertiesService.getScriptProperties().setProperty(PUSH_PREFIX + pushId_(clean.topic), JSON.stringify(clean));
  const trig = ensurePushTrigger_();
  return JSON.stringify({ ok: true, trigger: trig });
}

function deletePushAlert(topic) {
  if (!NTFY_TOPIC.test(topic)) throw new Error('canal ntfy invalide');
  PropertiesService.getScriptProperties().deleteProperty(PUSH_PREFIX + pushId_(topic));
  return JSON.stringify({ ok: true });
}

/** L'appli est ouverte à l'écran : le serveur se tait 3 min (pas de notification en double). */
function pushSeen(topic) {
  if (!NTFY_TOPIC.test(topic)) return '0';
  CacheService.getScriptCache().put('pseen_' + pushId_(topic), '1', 180);
  return '1';
}

function testPush(topic) {
  if (!NTFY_TOPIC.test(topic)) throw new Error('canal ntfy invalide');
  ntfySend_(topic, '🧪 Test du serveur Car Jaune', 'Ton serveur peut te prévenir même quand l’appli est fermée.', 3);
  return JSON.stringify({ ok: true, trigger: ensurePushTrigger_() });
}

function ensurePushTrigger_() {
  try {
    const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'pushTick'; });
    if (!has) ScriptApp.newTrigger('pushTick').timeBased().everyMinutes(1).create();
    return true;
  } catch (e) {
    return false;   // autorisation manquante : exécuter installPushTrigger une fois dans l'éditeur
  }
}

/** À exécuter UNE fois dans l'éditeur Apps Script (▶ Exécuter) pour autoriser les déclencheurs. */
function installPushTrigger() { Logger.log(ensurePushTrigger_() ? 'Déclencheur pushTick actif.' : 'Échec : autorise le script.'); }

function ntfySend_(topic, title, message, priority) {
  UrlFetchApp.fetch('https://ntfy.sh/', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ topic: topic, title: title, message: message, priority: priority || 4, tags: ['bus'] })
  });
}

/** Lancé chaque minute par le déclencheur. */
function pushTick() {
  const all = PropertiesService.getScriptProperties().getProperties();
  const cfgs = Object.keys(all).filter(function (k) { return k.indexOf(PUSH_PREFIX) === 0; })
    .map(function (k) { try { return JSON.parse(all[k]); } catch (e) { return null; } }).filter(Boolean);
  if (!cfgs.length) return;

  const now = new Date();
  const p = Utilities.formatDate(now, 'Indian/Reunion', 'u|HH|mm|ss|yyyyMMdd').split('|');
  const wd = +p[0], hmNow = p[1] + ':' + p[2], ymd = p[4];
  const midnight = now.getTime() - ((+p[1]) * 3600 + (+p[2]) * 60 + (+p[3])) * 1000;
  const cache = CacheService.getScriptCache();

  // créneaux actifs maintenant (élargis de l'avance demandée)
  const work = [];
  cfgs.forEach(function (c) {
    if (cache.get('pseen_' + pushId_(c.topic))) return;           // appli ouverte : elle s'en charge
    if (c.muteUntil && c.muteUntil > now.getTime()) return;      // notifications en pause
    c.windows.forEach(function (w) {
      if (w.days.indexOf(wd) < 0) return;
      if (hmNow >= addMin_(w.from, -c.lead) && hmNow <= w.to) work.push({ c: c, w: w });
    });
  });
  if (!work.length) return;

  // Liste des départs du jour, calculée une seule fois par jour et par créneau (gardée en cache) :
  // chaque minute, on ne fait que la parcourir — le flux temps réel n'est lu que si un car approche.
  let S = null, active, rt = null;
  const nowMs = now.getTime();
  work.forEach(function (job, wi) {
    const c = job.c, w = job.w;
    const dkey = 'pday_' + pushId_(c.topic) + '_' + ymd + '_' + c.windows.indexOf(w) + '_' + hash_(JSON.stringify(w)).slice(0, 8);
    let list = null;
    try { list = JSON.parse(cache.get(dkey) || 'null'); } catch (e) {}
    if (!list) {
      if (!S) { S = JSON.parse(getStatic()); active = activeServices_(S.service, ymd, wd); }
      const boards = JSON.parse(getStopBoard(w.fromIds.concat(w.toIds).slice(0, 60)));
      const toSec = {};
      w.toIds.forEach(function (id) { (boards[id] || []).forEach(function (r) { toSec[r[0]] = Math.max(toSec[r[0]] || 0, r[1]); }); });
      list = [];
      w.fromIds.forEach(function (sid) {
        (boards[sid] || []).forEach(function (r) {
          const tid = r[0], sec = r[1], t = S.trips[tid];
          if (!t || (active && !active[t[7]])) return;
          if (t[6] === sid) return;                                   // terminus : pas un départ
          if (w.toIds.length && !(toSec[tid] > sec)) return;          // ne va pas vers ma destination
          const route = S.routes[t[0]] || { s: '?' };
          if (c.lines.length && c.lines.indexOf(route.s) < 0) return;
          list.push([tid, sid, sec, route.s, w.toName || t[1] || '']);
        });
      });
      try { cache.put(dkey, JSON.stringify(list), 6 * 3600); } catch (e) {}
    }
    list.forEach(function (d) {
      const tid = d[0], sid = d[1], sched = midnight + d[2] * 1000;
      if (sched < nowMs - 20 * 60e3 || sched > nowMs + (c.lead + 25) * 60e3) return;   // loin : rien à faire
      if (rt === null) { rt = {}; try { rt = decodeTripUpdates_(Utilities.base64Decode(getRealtime().b64)); } catch (e) { console.warn('RT : ' + e.message); } }
      const tu = rt[tid];
      const delay = tu ? stopDelay_(tu, sid) : null;
      const eff = sched + (delay || 0) * 1000;
      const mins = (eff - nowMs) / 60000;
      const hm = Utilities.formatDate(new Date(eff), 'Indian/Reunion', 'HH:mm');
      const lateTxt = delay == null ? 'horaire prévu' : Math.abs(delay) < 60 ? 'à l’heure' : (delay > 0 ? 'retard ' : 'avance ') + Math.round(Math.abs(delay) / 60) + ' min';
      const send = function (kind, title, body, prio) {
        const key = 'psent_' + pushId_(c.topic) + '_' + kind + '_' + tid + '_' + ymd;
        if (cache.get(key)) return;
        cache.put(key, '1', 6 * 3600);
        ntfySend_(c.topic, title, body, prio);
      };
      if (mins <= c.lead + 0.75 && mins > c.lead - 1.5)
        send('lead', '🚌 ' + d[3] + ' → ' + d[4] + ' dans ' + Math.max(1, Math.round(mins)) + ' min',
             'Départ de ' + (w.fromName || 'ton arrêt') + ' à ' + hm + ' (' + lateTxt + ').', 4);
      if (c.quai && tu && mins <= 1 && mins > -1.5)
        send('quai', '🚏 ' + d[3] + ' arrive à quai', (w.fromName || 'Ton arrêt') + ' · ' + hm + ' (' + lateTxt + ').', 5);
    });
  });
}

function addMin_(hm, m) {
  const t = (+hm.slice(0, 2)) * 60 + (+hm.slice(3)) + m;
  const c = Math.max(0, Math.min(24 * 60 - 1, t));
  return ('0' + Math.floor(c / 60)).slice(-2) + ':' + ('0' + (c % 60)).slice(-2);
}

/** Services qui circulent ce jour-là (null si le calendrier est inconnu). */
function activeServices_(sv, ymd, wd) {
  if (!sv || !sv.cal) return null;
  const out = {};
  Object.keys(sv.cal).forEach(function (sid) {
    const c = sv.cal[sid];
    if (c[1] <= ymd && ymd <= c[2] && c[0].charAt(wd - 1) === '1') out[sid] = true;
  });
  const ex = (sv.dates || {})[ymd];
  if (ex) { ex.add.forEach(function (s) { out[s] = true; }); ex.rem.forEach(function (s) { delete out[s]; }); }
  return Object.keys(out).length || ex ? out : null;
}

/** Retard (s) du car à un arrêt : celui de l'arrêt, sinon du dernier arrêt connu avant, sinon du trajet. */
function stopDelay_(tu, stopId) {
  const s = tu.stops.filter(function (x) { return x.stopId === stopId; })[0] || tu.stops[0];
  if (s && s.delay != null) return s.delay;
  return tu.delay != null ? tu.delay : null;
}

/* ---- lecture minimale du flux GTFS-RT (protobuf) : retards des trajets ---- */
function decodeTripUpdates_(bytes) {
  const b = bytes.map(function (x) { return x & 255; });
  const out = {};
  pbEach_(b, 0, b.length, function (f, wt, v) {                       // FeedMessage
    if (f !== 2 || wt !== 2) return;
    pbEach_(b, v.s, v.e, function (f2, wt2, v2) {                      // FeedEntity
      if (f2 !== 3 || wt2 !== 2) return;
      const tu = { tripId: '', stops: [], delay: null };
      pbEach_(b, v2.s, v2.e, function (f3, wt3, v3) {                  // TripUpdate
        if (f3 === 1 && wt3 === 2) pbEach_(b, v3.s, v3.e, function (f4, wt4, v4) { if (f4 === 1 && wt4 === 2) tu.tripId = pbStr_(b, v4); });
        else if (f3 === 5 && wt3 === 0) tu.delay = pbInt_(v3);
        else if (f3 === 2 && wt3 === 2) {
          const st = { stopId: '', delay: null };
          pbEach_(b, v3.s, v3.e, function (f4, wt4, v4) {               // StopTimeUpdate
            if (f4 === 4 && wt4 === 2) st.stopId = pbStr_(b, v4);
            else if ((f4 === 2 || f4 === 3) && wt4 === 2) pbEach_(b, v4.s, v4.e, function (f5, wt5, v5) {
              if (f5 === 1 && wt5 === 0 && (st.delay == null || f4 === 3)) st.delay = pbInt_(v5);
            });
          });
          tu.stops.push(st);
        }
      });
      if (tu.tripId) out[tu.tripId] = tu;
    });
  });
  return out;
}
function pbEach_(b, i, end, cb) {
  while (i < end) {
    const key = pbVar_(b, i); i = key.i;
    const f = Math.floor(key.v / 8), wt = key.v % 8;
    if (wt === 0) { const r = pbVar_(b, i); i = r.i; cb(f, wt, r); }
    else if (wt === 2) { const r = pbVar_(b, i); const len = r.v; cb(f, wt, { s: r.i, e: r.i + len }); i = r.i + len; }
    else if (wt === 1) i += 8;
    else if (wt === 5) i += 4;
    else break;
  }
}
/** Entier « varint » protobuf, sans BigInt (compatible avec tous les moteurs Apps Script). */
function pbVar_(b, i) {
  let v = 0, lo = 0, mul = 1, n = 0;
  while (i < b.length) {
    const x = b[i++];
    if (n < 5) lo += (x & 127) * mul;                 // les 32 premiers bits (pour les nombres négatifs)
    v += (x & 127) * mul;
    mul *= 128; n++;
    if (!(x & 128)) break;
  }
  return { v: v, lo: lo % 4294967296, n: n, i: i };
}
/** int32 / int64 signé : un nombre négatif est codé sur 10 octets ; ses 32 bits bas suffisent pour un retard. */
function pbInt_(r) { return r.n >= 10 ? (r.lo | 0) : r.v; }
function pbStr_(b, r) { return Utilities.newBlob(b.slice(r.s, r.e).map(function (x) { return x > 127 ? x - 256 : x; })).getDataAsString('UTF-8'); }


/* ------------------------------------------------------------------ */
/*  Temps de parcours appris (mis en commun entre les téléphones)      */
/*  { "arrêtA>arrêtB": [ [moyenne_s, nb], ... 8 tranches de 3 h ] }    */
/* ------------------------------------------------------------------ */
const TRAVEL_PROP = 'travel_v1';

function getTravel() {
  return propGet_(PropertiesService.getScriptProperties().getProperties(), TRAVEL_PROP) || '{}';
}

function saveTravel(json) {
  const add = typeof json === 'string' ? JSON.parse(json) : json;
  if (!add || typeof add !== 'object') throw new Error('données invalides');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const cur = JSON.parse(propGet_(props.getProperties(), TRAVEL_PROP) || '{}');
    Object.keys(add).slice(0, 3000).forEach(function (k) {
      if (!/^[\w.:-]{1,40}>[\w.:-]{1,40}$/.test(k) || !Array.isArray(add[k])) return;
      const row = cur[k] || (cur[k] = []);
      add[k].slice(0, 8).forEach(function (c, i) {
        if (!c || !(c[0] > 0) || !(c[1] > 0)) return;
        const m = row[i];
        if (!m) { row[i] = [Math.round(c[0]), Math.min(30, c[1])]; return; }
        const n = Math.min(60, m[1] + c[1]);
        row[i] = [Math.round((m[0] * m[1] + c[0] * c[1]) / (m[1] + c[1])), n];   // moyenne pondérée
      });
    });
    let s = JSON.stringify(cur);
    if (s.length > 350000) {                          // trop gros pour PropertiesService : on garde les mieux connus
      const keys = Object.keys(cur).sort(function (a, b) { return weight_(cur[b]) - weight_(cur[a]); });
      const keep = {}; keys.slice(0, Math.floor(keys.length * 0.8)).forEach(function (k) { keep[k] = cur[k]; });
      s = JSON.stringify(keep);
    }
    propPut_(props, TRAVEL_PROP, s);
  } finally { lock.releaseLock(); }
  return '1';
}
function weight_(row) { return (row || []).reduce(function (a, c) { return a + (c ? c[1] : 0); }, 0); }

/* ------------------------------------------------------------------ */
/*  Version du serveur (l'appli affiche un voyant « à jour »)          */
/* ------------------------------------------------------------------ */
const SERVER_VERSION = '2026-11-30.2';
function getVersion() {
  let trigger = false;
  try { trigger = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'pushTick'; }); } catch (e) {}
  return JSON.stringify({ version: SERVER_VERSION, trigger: trigger,
    features: ['api', 'push', 'travel', 'pmr'] });
}


/* ------------------------------------------------------------------ */
/*  Fiabilité des lignes : { "E2": [ [mesures, à l'heure, en retard, somme retards s], ... 8 tranches ] } */
/* ------------------------------------------------------------------ */
const STATS_PROP = 'stats_v1';
function getStats() { return propGet_(PropertiesService.getScriptProperties().getProperties(), STATS_PROP) || '{}'; }
function saveStats(json) {
  const add = typeof json === 'string' ? JSON.parse(json) : json;
  if (!add || typeof add !== 'object') throw new Error('données invalides');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const cur = JSON.parse(propGet_(props.getProperties(), STATS_PROP) || '{}');
    Object.keys(add).slice(0, 100).forEach(function (line) {
      if (!/^[\w-]{1,8}$/.test(line) || !Array.isArray(add[line])) return;
      const row = cur[line] || (cur[line] = []);
      add[line].slice(0, 8).forEach(function (c, i) {
        if (!Array.isArray(c) || !(c[0] > 0)) return;
        const m = row[i];
        // le téléphone envoie ses compteurs complets : on garde le plus fourni (pas de double comptage)
        if (!m || c[0] > m[0]) row[i] = c.slice(0, 4).map(function (x) { return Math.max(0, Math.round(+x || 0)); });
      });
    });
    propPut_(props, STATS_PROP, JSON.stringify(cur));
  } finally { lock.releaseLock(); }
  return '1';
}


/* ------------------------------------------------------------------ */
/*  Signalements des voyageurs (anonymes, gardés 2 h)                  */
/* ------------------------------------------------------------------ */
const REPORT_KINDS = { full: 1, skip: 1, early: 1, moved: 1, ok: 1 };
function getReports() {
  const s = CacheService.getScriptCache().get('reports_v1');
  const lim = Date.now() - 2 * 3600e3;
  return JSON.stringify((s ? JSON.parse(s) : []).filter(function (r) { return r.at > lim; }));
}
function report(json) {
  const r = typeof json === 'string' ? JSON.parse(json) : json;
  if (!r || !REPORT_KINDS[r.kind] || !r.stop) throw new Error('signalement invalide');
  const clean = { stop: String(r.stop).slice(0, 80), line: String(r.line || '').slice(0, 8), sched: +r.sched || 0, kind: r.kind, at: Date.now() };
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const cache = CacheService.getScriptCache();
    const lim = Date.now() - 2 * 3600e3;
    const list = JSON.parse(cache.get('reports_v1') || '[]').filter(function (x) { return x.at > lim; });
    list.push(clean);
    cache.put('reports_v1', JSON.stringify(list.slice(-300)), 3 * 3600);
    if (clean.kind === 'full' || clean.kind === 'ok') crowdCount_(clean);
  } finally { lock.releaseLock(); }
  return '1';
}

/* ------------------------------------------------------------------ */
/*  👥 Fréquentation : « car bondé » / « il reste de la place », par ligne,  */
/*  type de jour (semaine, samedi, dimanche) et tranche de 1 h — gardé 8 semaines */
/* ------------------------------------------------------------------ */
function crowdSlot_(ms) {
  const d = new Date(ms + 4 * 3600e3);                    // heure de La Réunion
  const wd = (d.getUTCDay() + 6) % 7;
  return (wd <= 4 ? 'S' : wd === 5 ? 'A' : 'D') + d.getUTCHours();
}
function crowdCount_(r) {
  if (!r.line) return;
  const props = PropertiesService.getScriptProperties();
  let c = {};
  try { c = JSON.parse(props.getProperty('crowd_v1') || '{}'); } catch (e) {}
  const week = Math.floor(Date.now() / (7 * 864e5));
  if (c._w && week - c._w >= 8) c = {};                    // on repart de zéro toutes les 8 semaines
  c._w = c._w || week;
  const sl = crowdSlot_(r.sched || r.at), row = c[r.line] || (c[r.line] = {}), x = row[sl] || [0, 0];
  if (r.kind === 'full') x[0]++; else x[1]++;
  row[sl] = x;
  const txt = JSON.stringify(c);
  if (txt.length < 8500) props.setProperty('crowd_v1', txt);
}
function getCrowd() {
  return PropertiesService.getScriptProperties().getProperty('crowd_v1') || '{}';
}

/* ------------------------------------------------------------------ */
/*  🛠️ Pour le créateur : utilisation (anonyme), erreurs, idées / bugs     */
/* ------------------------------------------------------------------ */
function statsDay_() { return Utilities.formatDate(new Date(), 'Indian/Reunion', 'yyyyMMdd'); }
/** Une ouverture d'appli par jour et par téléphone (identifiant tiré au hasard, sans rien de personnel). */
function ping(json) {
  const p = typeof json === 'string' ? JSON.parse(json) : (json || {});
  const id = String(p.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 16);
  if (!id) return '0';
  const cache = CacheService.getScriptCache(), day = statsDay_(), ck = 'seen_' + day + '_' + id;
  if (cache.get(ck)) return '1';
  cache.put(ck, '1', 6 * 3600);
  const lock = LockService.getScriptLock(); lock.waitLock(5000);
  try {
    const props = PropertiesService.getScriptProperties();
    let st = {};
    try { st = JSON.parse(props.getProperty('usage_v1') || '{}'); } catch (e) {}
    const d = st[day] || (st[day] = { n: 0, ios: 0, and: 0, pc: 0, en: 0, inst: 0 });
    d.n++;
    const os = String(p.os || '');
    if (os === 'ios') d.ios++; else if (os === 'android') d.and++; else d.pc++;
    if (p.lang === 'en') d.en++;
    if (p.inst) d.inst++;
    Object.keys(st).sort().slice(0, -45).forEach(function (k) { delete st[k]; });   // 45 jours
    props.setProperty('usage_v1', JSON.stringify(st));
  } finally { lock.releaseLock(); }
  return '1';
}
function pushCapped_(key, item, max) {
  const lock = LockService.getScriptLock(); lock.waitLock(5000);
  try {
    const props = PropertiesService.getScriptProperties();
    let list = [];
    try { list = JSON.parse(props.getProperty(key) || '[]'); } catch (e) {}
    list.push(item);
    while (list.length > max || JSON.stringify(list).length > 8500) list.shift();
    props.setProperty(key, JSON.stringify(list));
  } finally { lock.releaseLock(); }
}
function logError(json) {
  const p = typeof json === 'string' ? JSON.parse(json) : (json || {});
  const msg = String(p.msg || '').slice(0, 160);
  if (!msg) return '0';
  const cache = CacheService.getScriptCache(), ck = 'err_' + Utilities.base64Encode(msg).slice(0, 60);
  if (cache.get(ck)) return '1';                              // même erreur : une fois par heure
  cache.put(ck, '1', 3600);
  pushCapped_('errors_v1', { at: Date.now(), msg: msg, where: String(p.where || '').slice(0, 60), v: String(p.v || '').slice(0, 10), os: String(p.os || '').slice(0, 10) }, 40);
  return '1';
}
function feedback(json) {
  const p = typeof json === 'string' ? JSON.parse(json) : (json || {});
  const text = String(p.text || '').trim().slice(0, 600);
  if (text.length < 3) throw new Error('message vide');
  pushCapped_('feedback_v1', { at: Date.now(), text: text, kind: String(p.kind || 'idee').slice(0, 10), v: String(p.v || '').slice(0, 10), os: String(p.os || '').slice(0, 10), lang: String(p.lang || '').slice(0, 3) }, 30);
  return '1';
}
function getCreatorStats() {
  const props = PropertiesService.getScriptProperties();
  const get = function (k, d) { try { return JSON.parse(props.getProperty(k) || d); } catch (e) { return JSON.parse(d); } };
  return JSON.stringify({ usage: get('usage_v1', '{}'), errors: get('errors_v1', '[]'), feedback: get('feedback_v1', '[]'), server: SERVER_VERSION, at: Date.now() });
}


/* ------------------------------------------------------------------ */
/*  ✈️ Vols de Roland Garros (via mon appli Roland Garros Live)        */
/* ------------------------------------------------------------------ */

const RGL_URL = 'https://script.google.com/macros/s/AKfycbxAbAzR-jX7m6emGEcwbGX7_hPZzHtNx8wY34S4p5nnuB6Wp2AB-yMhCznwk_asSULY_Q/exec';

/** Arrivées et départs (de -4 h à +14 h), en version courte, gardés 2 min pour tout le monde. */
function getFlights() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('flights');
  if (hit) return hit;
  const now = Date.now();
  const out = { at: now, arr: [], dep: [], err: null };
  const court = v => ({ n: v.numero, c: v.compagnie, v: v.ville, ts: v.ts, h: v.heure, hr: v.heureReelle || '',
                        st: v.statut || '', e: v.etat, r: v.retardMin });
  try {
    const res = UrlFetchApp.fetchAll(['arrivals', 'departures'].map(d => ({
      url: RGL_URL + '?api=vols&direction=' + d, muteHttpExceptions: true, followRedirects: true })));
    res.forEach((r, i) => {
      if (r.getResponseCode() !== 200) { out.err = 'Roland Garros Live injoignable (HTTP ' + r.getResponseCode() + ')'; return; }
      const o = JSON.parse(r.getContentText());
      if (o.erreur) out.err = o.erreur;
      out[i ? 'dep' : 'arr'] = (o.vols || []).filter(v => v.ts > now - 4 * 3600e3 && v.ts < now + 14 * 3600e3).map(court);
    });
  } catch (e) {
    out.err = 'Vols indisponibles : ' + e.message;
  }
  const s = JSON.stringify(out);
  if (out.arr.length || out.dep.length) {
    cache.put('flights', s, 120);
    cache.put('flights_ok', s, 21600);
    return s;
  }
  const ok = cache.get('flights_ok');            // panne : la dernière liste connue, avec l'erreur
  if (ok) { const o = JSON.parse(ok); o.err = out.err || o.err; return JSON.stringify(o); }
  return s;
}


/* ------------------------------------------------------------------ */
/*  📡 Suivi en direct : journal de trajet envoyé par l'appli            */
/*  Rangé dans le cache (6 h max) sous un code secret de 8 caractères.  */
/* ------------------------------------------------------------------ */
function liveCode_(code) {
  code = String(code || '').toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) throw new Error('code invalide');
  return code;
}
function liveDiag(code, lines) {
  code = liveCode_(code);
  const txt = String(lines || '');
  if (txt.length > 95000) throw new Error('trop long');
  JSON.parse(txt);                                              // doit être du JSON valide
  const lock = LockService.getScriptLock(); lock.waitLock(5000);
  try {
    const cache = CacheService.getScriptCache(), kn = 'live_' + code + '_n';
    const n = Number(cache.get(kn) || 0) + 1;
    if (n > 600) throw new Error('journal plein');
    cache.put('live_' + code + '_' + n, txt, 21600);
    cache.put(kn, String(n), 21600);
    return String(n);
  } finally { lock.releaseLock(); }
}
function getLiveDiag(code, from) {
  code = liveCode_(code);
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('live_' + code + '_n') || 0);
  const a = Math.max(1, Number(from) || 1), keys = [];
  for (let i = a; i <= n && keys.length < 200; i++) keys.push('live_' + code + '_' + i);
  const got = keys.length ? cache.getAll(keys) : {};
  let lines = [];
  keys.forEach(function (k) { if (got[k]) { try { lines = lines.concat(JSON.parse(got[k])); } catch (e) {} } });
  return JSON.stringify({ n: n, from: a, lines: lines, at: Date.now() });
}


/* ------------------------------------------------------------------ */
/*  ✈️ Avions en vol autour de l'île (via Roland Garros Live → OpenSky) */
/* ------------------------------------------------------------------ */
/** Positions des avions, gardées 25 s pour tout le monde (Roland Garros Live garde déjà 20 s de son côté). */
function getPlanes() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('planes');
  if (hit) return hit;
  const out = { at: Date.now(), avions: [], err: null };
  try {
    const r = UrlFetchApp.fetch(RGL_URL + '?api=avions', { muteHttpExceptions: true, followRedirects: true });
    if (r.getResponseCode() !== 200) throw new Error('HTTP ' + r.getResponseCode());
    const o = JSON.parse(r.getContentText());
    out.err = o.erreur || null;
    out.at = o.maj || out.at;
    out.avions = (o.avions || []).filter(a => isFinite(a.lat) && isFinite(a.lon)).map(a => ({
      cs: String(a.cs || '').trim(), lat: Math.round(a.lat * 1e5) / 1e5, lon: Math.round(a.lon * 1e5) / 1e5,
      alt: a.alt == null ? null : Math.round(a.alt), sol: !!a.sol, v: a.v == null ? null : Math.round(a.v), cap: a.cap == null ? null : Math.round(a.cap),
      vz: a.vz == null ? null : Math.round(a.vz * 10) / 10 }));
  } catch (e) {
    out.err = 'Avions indisponibles : ' + e.message;
  }
  const s = JSON.stringify(out);
  if (!out.err || out.avions.length) { cache.put('planes', s, 25); cache.put('planes_ok', s, 900); return s; }
  const ok = cache.get('planes_ok');
  if (ok) { const o = JSON.parse(ok); o.err = out.err; return JSON.stringify(o); }
  return s;
}
