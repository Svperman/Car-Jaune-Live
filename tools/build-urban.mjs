// Car Jaune Live — préparation des réseaux urbains (Citalis, Kar'Ouest, Alternéo, Car'Sud, Estival, téléphérique Papang).
// Télécharge les horaires officiels (GTFS, transport.data.gouv.fr) et écrit des fichiers compacts dans data/urbain/,
// lus directement par l'appli (pas besoin du serveur Apps Script pour les horaires).
// Usage : node tools/build-urban.mjs            (lancé chaque semaine par .github/workflows/urban-data.yml)
//         node tools/build-urban.mjs dossier/   (fichiers GTFS locaux <id>.zip, pour les tests)
import { unzipSync, strFromU8 } from 'fflate';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const NETS = [
  { id: 'citalis',  name: 'Citalis',   zone: 'Nord · CINOR',   color: 'E30613', rt: true,
    url: 'https://www.data.gouv.fr/api/1/datasets/r/fc065c47-8644-4941-a8ca-4d8322a45749',
    // le direct Citalis (Pysae) numérote ses courses selon les horaires Pysae, pas ceux de data.gouv : on fait le lien course par course
    rtGtfs: 'https://pysae.com/api/v2/groups/citalis/gtfs/pub' },
  { id: 'karouest', name: 'Kar’Ouest', zone: 'Ouest · TCO',    color: '0081C6', rt: true,
    url: 'https://www.data.gouv.fr/api/1/datasets/r/c9c2f609-d0cd-4233-ad1b-cf86b9bf2dc8' },
  { id: 'alterneo', name: 'Alternéo',  zone: 'Sud · CIVIS',    color: '00A3A6', rt: true,
    url: 'https://transport.data.gouv.fr/resources/80676/download' },
  { id: 'carsud',   name: 'Car’Sud',   zone: 'Sud · CASUD',    color: '7AB51D', rt: true,
    url: 'https://www.data.gouv.fr/api/1/datasets/r/8f3642e3-9fc3-45ed-af46-8c532966ace3' },
  { id: 'estival',  name: 'Estival',   zone: 'Est · CIREST',   color: 'F39200',
    url: 'https://www.data.gouv.fr/api/1/datasets/r/3b659ebb-8c17-46f4-a8ac-78c4129a4a29' },
  // téléphérique Papang (Citalis) : son propre jeu de données ; adresse du fichier lue sur data.gouv.fr à chaque passage
  { id: 'papang',   name: 'Papang',    zone: 'Téléphérique · CINOR', color: '009FE3',
    dataset: 'citalis-telepherique-papang' }
];
/** Adresse du fichier GTFS d'un jeu de données data.gouv.fr (pour ceux dont le fichier change d'adresse à chaque mise à jour). */
async function datasetUrl(slug){
  const r = await fetch('https://www.data.gouv.fr/api/1/datasets/' + slug + '/', { headers: { 'User-Agent': 'CarJauneLive/1.0 (+github.com/Svperman/Car-Jaune-Live)' } });
  if (!r.ok) throw new Error('data.gouv HTTP ' + r.status);
  const res = ((await r.json()).resources || []).filter(x => /gtfs/i.test(x.format || '') || /\.zip(\?|$)/i.test(x.url || '') || /gtfs/i.test(x.title || ''));
  if (!res.length) throw new Error('pas de fichier GTFS dans ' + slug);
  res.sort((a, b) => String(b.last_modified || '').localeCompare(String(a.last_modified || '')));
  return res[0].latest || res[0].url;
}

/* ---------- CSV (guillemets gérés) ---------- */
function parseCsv(text){
  if (!text) return [];
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++){
    const c = text[i];
    if (q){
      if (c === '"'){ if (text[i + 1] === '"'){ f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ','){ row.push(f); f = ''; }
    else if (c === '\n' || c === '\r'){
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = [];
    } else f += c;
  }
  if (f !== '' || row.length){ row.push(f); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim());
  return rows.slice(1).map(r => { const o = {}; head.forEach((h, j) => o[h] = (r[j] || '').trim()); return o; });
}
const toMin = t => { if (!t) return null; const p = t.split(':'); return +p[0] * 60 + +p[1] + Math.round((+p[2] || 0) / 60); };
const r5 = v => Math.round(parseFloat(v) * 1e5) / 1e5;
// « HOTEL DE VILLE DE SAINT-DENIS » → « Hotel de Ville de Saint-Denis » (seulement les noms tout en majuscules)
const SMALL = new Set(['d', 'l', 'de', 'du', 'des', 'la', 'le', 'les', 'et', 'à', 'au', 'aux', 'en', 'sur']);
const nice = s => {
  s = (s || '').trim();
  if (!/[A-ZÀ-Ý]/.test(s) || s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/[^\s\-'’()\/]+/g, (w, i) => {
    if (i > 0 && SMALL.has(w)) return w;
    if (/^(ii|iii|iv|zac|zi|za|cfa|ces|edf|cgss|caf|chu|chor|gr|rn\d*|rd\d*)$/.test(w)) return w.toUpperCase();
    return w[0].toUpperCase() + w.slice(1);
  }).replace(/'/g, '’');
};
const hex = (c, d) => (/^[0-9a-f]{6}$/i.test((c || '').replace('#', '')) ? c.replace('#', '').toUpperCase() : d);

/* ---------- tracés : simplification + polyligne encodée (format Google, 5 décimales) ---------- */
function simplify(pts, tol){
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length){
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1e-12;
    for (let i = a + 1; i < b; i++){
      const t = Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / L));
      const ex = ax + t * dx - pts[i][0], ey = ay + t * dy - pts[i][1], d = ex * ex + ey * ey;
      if (d > md){ md = d; mi = i; }
    }
    if (md > tol * tol){ keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((p, i) => keep[i]);
}
function encode(pts){
  let out = '', pa = 0, pb = 0;
  const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20){ s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  pts.forEach(([a, b]) => { const ia = Math.round(a * 1e5), ib = Math.round(b * 1e5); out += enc(ia - pa) + enc(ib - pb); pa = ia; pb = ib; });
  return out;
}

/* ---------- un réseau ---------- */
export function buildNet(net, zipBytes, today = new Date(), rtZip = null){
  const files = {};
  const z = unzipSync(zipBytes);
  Object.keys(z).forEach(k => { files[k.split('/').pop()] = strFromU8(z[k]); });
  const need = ['routes.txt', 'trips.txt', 'stops.txt', 'stop_times.txt'];
  need.forEach(n => { if (!files[n]) throw new Error(net.id + ' : ' + n + ' absent du GTFS'); });

  // lignes (triées : 1, 2, 10, A…)
  const rr = parseCsv(files['routes.txt']).filter(r => !r.route_type || ['3', '700', '702', '704', '715'].includes(r.route_type) || +r.route_type < 8);
  rr.sort((a, b) => (a.route_short_name || a.route_id).localeCompare(b.route_short_name || b.route_id, 'fr', { numeric: true }));
  const routeIdx = {}, routes = [];
  rr.forEach(r => {
    routeIdx[r.route_id] = routes.length;
    const c = hex(r.route_color, net.color);
    const lum = h => parseInt(h.slice(0, 2), 16) * .3 + parseInt(h.slice(2, 4), 16) * .59 + parseInt(h.slice(4), 16) * .11;
    const auto = lum(c) > 160 ? '1A1A1A' : 'FFFFFF';
    let tc = hex(r.route_text_color, auto);
    if (Math.abs(lum(tc) - lum(c)) < 90) tc = auto;            // texte illisible fourni (ex. noir sur rouge) : on choisit
    routes.push([r.route_id, r.route_short_name || r.route_id, nice(r.route_long_name), c, tc]);
  });

  // trajets
  const svcIdx = {}, svcs = [], heads = [], headIdx = {};
  const tripInfo = {};
  parseCsv(files['trips.txt']).forEach(t => {
    if (!(t.route_id in routeIdx)) return;
    if (!(t.service_id in svcIdx)){ svcIdx[t.service_id] = svcs.length; svcs.push(t.service_id); }
    const h = /^\d*$/.test(t.trip_headsign || '') ? '' : nice(t.trip_headsign);   // numéro de course (Car’Sud) : on prendra le terminus
    if (!(h in headIdx)){ headIdx[h] = heads.length; heads.push(h); }
    tripInfo[t.trip_id] = { r: routeIdx[t.route_id], h: headIdx[h], s: svcIdx[t.service_id], d: t.direction_id === '1' ? 1 : 0, sh: t.shape_id || '' };
  });

  // arrêts utilisés
  const allStops = {};
  parseCsv(files['stops.txt']).forEach(s => { allStops[s.stop_id] = s; });
  const seq = {};
  parseCsv(files['stop_times.txt']).forEach(st => {
    if (!tripInfo[st.trip_id]) return;
    (seq[st.trip_id] = seq[st.trip_id] || []).push([+st.stop_sequence, st.stop_id, toMin(st.departure_time || st.arrival_time), toMin(st.arrival_time || st.departure_time), st.pickup_type === '1']);
  });
  // courses « à fréquence » (téléphérique : une cabine par minute) : une course modèle + frequencies.txt → toutes les courses
  const freq = {};
  parseCsv(files['frequencies.txt']).forEach(f => {
    if (!tripInfo[f.trip_id]) return;
    const a = toMin(f.start_time), b = toMin(f.end_time), h = Math.max(1, Math.round((+f.headway_secs || 600) / 60));
    if (a != null && b != null && b > a) (freq[f.trip_id] = freq[f.trip_id] || []).push([a, b, h]);
  });
  const stopIdx = {}, stops = [];
  const addStop = id => {
    if (id in stopIdx) return stopIdx[id];
    const s = allStops[id]; if (!s) return -1;
    stopIdx[id] = stops.length;
    const row = [nice(s.stop_name), r5(s.stop_lat), r5(s.stop_lon)];
    if (s.wheelchair_boarding === '1' || s.wheelchair_boarding === '2') row[3] = +s.wheelchair_boarding;
    stops.push(row);
    return stopIdx[id];
  };

  // motifs (suite d'arrêts) + profils horaires (minutes depuis le 1er départ), partagés entre courses
  const pats = [], patIdx = {}, tps = [], tpIdx = {}, trips = [], tripIds = [];
  const routeDirPats = {};   // r|d -> {pat: nombre}
  const shapeUse = {};       // r|d -> {shape: nombre}
  Object.keys(seq).forEach(tid => {
    const list = seq[tid].sort((a, b) => a[0] - b[0]).filter(x => x[2] != null || x[3] != null);
    if (list.length < 2) return;
    const sids = list.map(x => addStop(x[1]));
    if (sids.some(x => x < 0)) return;
    const pk = sids.join(',') + (list.some(x => x[4]) ? '|' + list.map(x => x[4] ? 1 : 0).join('') : '');
    if (!(pk in patIdx)){ patIdx[pk] = pats.length; pats.push(sids); }
    let t0 = list[0][2] != null ? list[0][2] : list[0][3];
    const off = list.map(x => (x[2] != null ? x[2] : x[3]) - t0);
    for (let i = 1; i < off.length; i++) if (off[i] < off[i - 1]) off[i] = off[i - 1];
    const tk = off.join(',');
    if (!(tk in tpIdx)){ tpIdx[tk] = tps.length; tps.push(off); }
    const ti = tripInfo[tid];
    const starts = [];
    if (freq[tid]) freq[tid].forEach(([a, b, h]) => { for (let m = a; m < b; m += h) starts.push(m); });
    else starts.push(t0);
    starts.forEach(m => { trips.push([ti.r, ti.h, ti.s, patIdx[pk], tpIdx[tk], m, ti.d]); if (net.rt) tripIds.push(tid); });
    const k = ti.r + '|' + ti.d;
    (routeDirPats[k] = routeDirPats[k] || {})[patIdx[pk]] = (routeDirPats[k][patIdx[pk]] || 0) + 1;
    if (ti.sh) (shapeUse[k] = shapeUse[k] || {})[ti.sh] = (shapeUse[k][ti.sh] || 0) + 1;
  });
  // tri des courses par ligne puis heure (plus lisible, et compresse mieux)
  const order = trips.map((t, i) => i).sort((a, b) => trips[a][0] - trips[b][0] || trips[a][5] - trips[b][5]);
  const tripsS = order.map(i => trips[i]), tripIdsS = net.rt ? order.map(i => tripIds[i]) : undefined;

  // tracés : celui du GTFS (le plus utilisé par ligne et sens), sinon la suite d'arrêts la plus longue
  const shapePts = {};
  if (files['shapes.txt']){
    const wanted = {};
    Object.values(shapeUse).forEach(c => { wanted[Object.keys(c).sort((a, b) => c[b] - c[a])[0]] = 1; });
    parseCsv(files['shapes.txt']).forEach(p => { if (wanted[p.shape_id]) (shapePts[p.shape_id] = shapePts[p.shape_id] || []).push([+p.shape_pt_sequence, r5(p.shape_pt_lat), r5(p.shape_pt_lon)]); });
  }
  const shapes = {};
  Object.keys(routeDirPats).forEach(k => {
    const [r] = k.split('|');
    let pts = null;
    const su = shapeUse[k];
    if (su){
      const best = Object.keys(su).sort((a, b) => su[b] - su[a])[0];
      if (shapePts[best] && shapePts[best].length > 1) pts = shapePts[best].sort((a, b) => a[0] - b[0]).map(p => [p[1], p[2]]);
    }
    if (!pts){
      const c = routeDirPats[k];
      const best = Object.keys(c).sort((a, b) => pats[b].length - pats[a].length || c[b] - c[a])[0];
      pts = pats[best].map(i => [stops[i][1], stops[i][2]]);
    }
    (shapes[r] = shapes[r] || []).push(encode(simplify(pts, 0.00004)));
  });

  // calendriers (seulement ce qui reste utile : à partir d'hier)
  const iso = d => d.toISOString().slice(0, 10).replace(/-/g, '');
  const from = iso(new Date(today.getTime() - 864e5));
  const cal = {};
  parseCsv(files['calendar.txt']).forEach(c => {
    if (!(c.service_id in svcIdx) || c.end_date < from) return;
    cal[svcIdx[c.service_id]] = [[c.monday, c.tuesday, c.wednesday, c.thursday, c.friday, c.saturday, c.sunday].map(x => x === '1' ? 1 : 0).join(''), c.start_date, c.end_date];
  });
  const dates = {};
  let maxDate = '', minDate = '99999999';
  parseCsv(files['calendar_dates.txt']).forEach(d => {
    if (!(d.service_id in svcIdx) || d.date < from) return;
    const o = dates[d.date] || (dates[d.date] = [[], []]);
    o[d.exception_type === '1' ? 0 : 1].push(svcIdx[d.service_id]);
    if (d.exception_type === '1'){ if (d.date > maxDate) maxDate = d.date; if (d.date < minDate) minDate = d.date; }
  });
  Object.values(cal).forEach(c => { if (c[2] > maxDate) maxDate = c[2]; if (c[1] < minDate) minDate = c[1]; });

  // courses dont le service ne circule plus (calendrier terminé, aucune date à venir) : inutiles, on les retire
  const alive = new Set(Object.keys(cal).map(Number));
  Object.values(dates).forEach(o => o[0].forEach(x => alive.add(x)));
  const keep = tripsS.map((t, i) => alive.has(t[2]) ? i : -1).filter(i => i >= 0);
  const tripsK = keep.map(i => tripsS[i]), tripIdsK = tripIdsS ? keep.map(i => tripIdsS[i]) : undefined;

  let s = 90, w = 180, n = -90, e = -180;
  stops.forEach(p => { s = Math.min(s, p[1]); n = Math.max(n, p[1]); w = Math.min(w, p[2]); e = Math.max(e, p[2]); });

  const out = { v: 1, id: net.id, name: net.name, zone: net.zone, color: net.color, rt: !!net.rt,
    from: minDate, to: maxDate, bbox: [r5(s), r5(w), r5(n), r5(e)],
    routes, stops, pats, tps, trips: tripsK, heads, cal, dates, shapes };
  if (net.rt) out.tripIds = tripIdsK;
  if (net.rt && rtZip){ try { out.alias = rtAlias(rtZip, files, tripIdsK, today); } catch(e){ console.log('  (lien avec les courses du direct impossible : ' + e.message + ')'); } }
  return out;
}

/* ---------- lien « course du direct » → course des horaires, quand le direct utilise d'autres numéros (Citalis / Pysae) ----------
   Même ligne, même premier et dernier arrêt, même heure de départ (à 3 min près), et qui roule les mêmes jours. */
function gtfsFiles(zipBytes){ const f = {}, z = unzipSync(zipBytes); Object.keys(z).forEach(k => { f[k.split('/').pop()] = strFromU8(z[k]); }); return f; }
function svcDays(files, today, span = 21){
  const iso = d => d.toISOString().slice(0, 10).replace(/-/g, '');
  const days = []; for (let i = -1; i < span; i++) days.push(new Date(today.getTime() + i * 864e5));
  const out = {}, add = (sid, d) => (out[sid] = out[sid] || new Set()).add(d);
  parseCsv(files['calendar.txt']).forEach(c => {
    const wk = [c.sunday, c.monday, c.tuesday, c.wednesday, c.thursday, c.friday, c.saturday];
    days.forEach(d => { const k = iso(d); if (k >= c.start_date && k <= c.end_date && wk[d.getUTCDay()] === '1') add(c.service_id, k); });
  });
  parseCsv(files['calendar_dates.txt']).forEach(d => { if (d.exception_type === '1') add(d.service_id, d.date); else if (out[d.service_id]) out[d.service_id].delete(d.date); });
  return out;
}
function tripKeys(files){
  const rs = {}; parseCsv(files['routes.txt']).forEach(r => rs[r.route_id] = (r.route_short_name || r.route_id).toLowerCase());
  const tr = {}; parseCsv(files['trips.txt']).forEach(t => tr[t.trip_id] = t);
  const first = {}, last = {};
  parseCsv(files['stop_times.txt']).forEach(st => {
    const q = +st.stop_sequence, m = toMin(st.departure_time || st.arrival_time);
    if (!first[st.trip_id] || q < first[st.trip_id][0]) first[st.trip_id] = [q, st.stop_id, m];
    if (!last[st.trip_id] || q > last[st.trip_id][0]) last[st.trip_id] = [q, st.stop_id];
  });
  const out = {};
  Object.keys(first).forEach(id => { const t = tr[id]; if (t && last[id]) out[id] = { r: rs[t.route_id], a: first[id][1], b: last[id][1], m: first[id][2], s: t.service_id }; });
  return out;
}
export function rtAlias(rtZip, files, tripIds, today){
  const R = gtfsFiles(rtZip), rk = tripKeys(R), gk = tripKeys(files), rd = svcDays(R, today), gd = svcDays(files, today);
  const idx = {}; tripIds.forEach((t, i) => { if (!(t in idx)) idx[t] = i; });
  const by = {};
  Object.keys(gk).forEach(id => { if (!(id in idx)) return; const k = gk[id]; (by[k.r + '|' + k.a + '|' + k.b] = by[k.r + '|' + k.a + '|' + k.b] || []).push(id); });
  const alias = {}; let n = 0, tot = 0;
  Object.keys(rk).forEach(id => {
    const k = rk[id], days = rd[k.s]; if (!days || !days.size) return;
    tot++;
    let best = null, bs = 0;
    (by[k.r + '|' + k.a + '|' + k.b] || []).forEach(g => {
      const dm = Math.abs(gk[g].m - k.m); if (dm > 3) return;
      const gs = gd[gk[g].s]; if (!gs) return;
      let c = 0; days.forEach(d => { if (gs.has(d)) c++; });
      const sc = c * 10 - dm; if (c && sc > bs){ bs = sc; best = g; }
    });
    if (best != null){ alias[id] = idx[best]; n++; }
  });
  console.log(`  lien direct → horaires : ${n}/${tot} courses`);
  return alias;
}

/* ---------- index des arrêts pour la recherche (onglet Horaires) ----------
   même nom à moins de 600 m = un seul arrêt ; deux arrêts du même nom ailleurs = on précise la commune */
function inPoly(geo, lat, lon){
  const polys = geo.type === 'MultiPolygon' ? geo.coordinates : [geo.coordinates];
  return polys.some(rings => {
    let inside = false;
    rings.forEach(ring => {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++){
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
      }
      if (c) inside = !inside;
    });
    return inside;
  });
}
export async function loadCommunes(){
  try {
    const r = await fetch('https://geo.api.gouv.fr/communes?codeDepartement=974&fields=nom,contour&format=json');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const list = (await r.json()).filter(c => c.contour);
    console.log(`✓ ${list.length} communes`);
    return (lat, lon) => { const c = list.find(c => inPoly(c.contour, lat, lon)); return c ? c.nom : ''; };
  } catch(e){ console.log('✗ communes : ' + e.message); return () => ''; }
}
export function stopGroupsOf(d, communeOf){
  communeOf = communeOf || (() => '');
  const by = new Map();
  d.stops.forEach((s, i) => {
    const k = s[0].trim(); if (!k) return;
    let list = by.get(k); if (!list) by.set(k, list = []);
    let g = list.find(g => Math.abs(g.lat - s[1]) < .0055 && Math.abs(g.lon - s[2]) < .0058);
    if (!g) list.push(g = { lat: s[1], lon: s[2], ids: [] });
    g.ids.push(i);
  });
  const out = [];
  by.forEach((list, name) => {
    list.sort((a, b) => a.lon - b.lon);
    list.forEach(g => g.com = communeOf(g.lat, g.lon));
    list.forEach((g, j) => {
      let n = name;
      if (list.length > 1){
        const same = list.filter(x => x.com === g.com);
        n = g.com ? `${name} (${g.com}${same.length > 1 ? ' ' + (same.indexOf(g) + 1) : ''})` : `${name} (${j + 1})`;
      }
      out.push([n, +g.lat.toFixed(5), +g.lon.toFixed(5), g.ids, g.com]);
    });
  });
  return out.sort((a, b) => a[0].localeCompare(b[0], 'fr'));
}

/* ---------- tous les réseaux ---------- */
async function main(){
  const local = process.argv[2];
  mkdirSync('data/urbain', { recursive: true });
  const index = { builtAt: Date.now(), nets: [] }, allStops = {};
  let prev = {};
  try { prev = JSON.parse(readFileSync('data/urbain/index.json', 'utf8')); } catch(e){}
  let ok = 0;
  const communeOf = await loadCommunes();
  for (const net of NETS){
    try {
      let bytes;
      if (local) bytes = new Uint8Array(readFileSync(local + '/' + net.id + '.zip'));
      else {
        const r = await fetch(net.url || await datasetUrl(net.dataset), { redirect: 'follow', headers: { 'User-Agent': 'CarJauneLive/1.0 (+github.com/Svperman/Car-Jaune-Live)' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        bytes = new Uint8Array(await r.arrayBuffer());
      }
      let rtZip = null;
      if (net.rtGtfs && !local){
        try { const g = await fetch(net.rtGtfs, { redirect: 'follow', headers: { 'User-Agent': 'CarJauneLive/1.0 (+github.com/Svperman/Car-Jaune-Live)' } }); if (g.ok) rtZip = new Uint8Array(await g.arrayBuffer()); else console.log('  horaires du direct : HTTP ' + g.status); }
        catch(e){ console.log('  horaires du direct : ' + e.message); }
      } else if (net.rtGtfs && local && existsSync(local + '/' + net.id + '-rt.zip')) rtZip = new Uint8Array(readFileSync(local + '/' + net.id + '-rt.zip'));
      const d = buildNet(net, bytes, new Date(), rtZip);
      const json = JSON.stringify(d);
      writeFileSync(`data/urbain/${net.id}.json`, json);
      allStops[net.id] = stopGroupsOf(d, communeOf);
      index.nets.push({ id: net.id, name: net.name, zone: net.zone, color: net.color, rt: !!net.rt, bbox: d.bbox,
        from: d.from, to: d.to, lines: d.routes.length, stops: d.stops.length, trips: d.trips.length, kb: Math.round(json.length / 1024), v: createHash('sha1').update(json).digest('hex').slice(0, 10) });
      console.log(`✓ ${net.name} : ${d.routes.length} lignes, ${d.stops.length} arrêts, ${d.trips.length} courses, ${Math.round(json.length / 1024)} Ko (${d.from} → ${d.to})`);
      ok++;
    } catch(e){
      console.log(`✗ ${net.name} : ${e.message}`);
      const old = (prev.nets || []).find(x => x.id === net.id);
      if (old && existsSync(`data/urbain/${net.id}.json`)){ index.nets.push(Object.assign(old, { err: e.message })); allStops[net.id] = stopGroupsOf(JSON.parse(readFileSync(`data/urbain/${net.id}.json`, 'utf8')), communeOf); console.log('  → version précédente gardée'); }
    }
  }
  const stopsJson = JSON.stringify(allStops);
  writeFileSync('data/urbain/stops.json', stopsJson);
  index.sv = createHash('sha1').update(stopsJson).digest('hex').slice(0, 10);
  writeFileSync('data/urbain/index.json', JSON.stringify(index, null, 1));
  if (!ok) process.exit(1);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) main();
