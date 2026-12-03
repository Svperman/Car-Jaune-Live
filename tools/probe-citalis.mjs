// Pourquoi les courses Citalis en direct (Pysae) ne correspondent pas aux horaires (data.gouv) ? Compare les identifiants.
// Usage : node tools/probe-citalis.mjs   (lancé à la demande par .github/workflows/probe-citalis.yml)
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { unzipSync, strFromU8 } from 'fflate';
const UA = { 'User-Agent': 'CarJauneLive/1.0 (+github.com/Svperman/Car-Jaune-Live)' };
const csv = t => { const L = t.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean); const h = L[0].split(','); return L.slice(1).map(l => { const c = l.split(','); const o = {}; h.forEach((k, i) => o[k.replace(/"/g, '')] = (c[i] || '').replace(/"/g, '')); return o; }); };
const r = await fetch('https://pysae.com/api/v2/groups/citalis/gtfs-rt', { headers: UA });
const f = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(await r.arrayBuffer()));
const rtTrips = new Set(), rtStops = new Set(), rtRoutes = new Set(); let ex = [];
f.entity.forEach(e => {
  const tr = (e.vehicle && e.vehicle.trip) || (e.tripUpdate && e.tripUpdate.trip);
  if (tr){ if (tr.tripId) rtTrips.add(tr.tripId); if (tr.routeId) rtRoutes.add(tr.routeId); }
  if (e.vehicle && e.vehicle.stopId) rtStops.add(e.vehicle.stopId);
  if (e.tripUpdate) (e.tripUpdate.stopTimeUpdate || []).forEach(s => s.stopId && rtStops.add(s.stopId));
  if (ex.length < 2 && e.vehicle) ex.push(JSON.stringify(e.vehicle).slice(0, 500));
  if (ex.length < 3 && e.tripUpdate) ex.push(JSON.stringify(e.tripUpdate).slice(0, 700));
});
console.log('RT :', f.entity.length, 'entités ·', rtTrips.size, 'courses ·', rtStops.size, 'arrêts ·', rtRoutes.size, 'lignes');
console.log('ex trips', [...rtTrips].slice(0, 5)); console.log('ex stops', [...rtStops].slice(0, 8)); console.log('ex routes', [...rtRoutes].slice(0, 8));
ex.forEach(x => console.log('  ', x));
const cands = {
  datagouv: 'https://www.data.gouv.fr/api/1/datasets/r/fc065c47-8644-4941-a8ca-4d8322a45749',
  pysae1: 'https://pysae.com/api/v2/groups/citalis/gtfs/pub',
  pysae2: 'https://pysae.com/api/v2/groups/citalis/gtfs',
  pysae3: 'https://pysae.com/api/v2/groups/citalis/gtfs.zip'
};
for (const [k, u] of Object.entries(cands)){
  try {
    const g = await fetch(u, { headers: UA, redirect: 'follow' });
    if (!g.ok){ console.log(k, 'HTTP', g.status); continue; }
    const z = unzipSync(new Uint8Array(await g.arrayBuffer()));
    const trips = csv(strFromU8(z['trips.txt'])), stops = csv(strFromU8(z['stops.txt'])), routes = csv(strFromU8(z['routes.txt']));
    const tid = new Set(trips.map(t => t.trip_id)), sid = new Set(stops.map(s => s.stop_id)), rid = new Set(routes.map(x => x.route_id));
    const hit = s => [...s.src].filter(x => s.dst.has(x)).length;
    console.log(k, 'OK', trips.length, 'courses · ex', trips.slice(0, 3).map(t => t.trip_id).join(' | '), '· ex arrêts', stops.slice(0, 3).map(s => s.stop_id).join(' | '));
    console.log('   correspondances : courses', hit({ src: rtTrips, dst: tid }) + '/' + rtTrips.size, '· arrêts', hit({ src: rtStops, dst: sid }) + '/' + rtStops.size, '· lignes', hit({ src: rtRoutes, dst: rid }) + '/' + rtRoutes.size);
    const cal = z['calendar.txt'] ? csv(strFromU8(z['calendar.txt'])) : [], cd = z['calendar_dates.txt'] ? csv(strFromU8(z['calendar_dates.txt'])) : [];
    const ds = [...cal.flatMap(c => [c.start_date, c.end_date]), ...cd.map(c => c.date)].filter(Boolean).sort();
    console.log('   fichiers', Object.keys(z).join(','), '· calendrier', cal.length, 'lignes,', cd.length, 'dates · du', ds[0], 'au', ds[ds.length - 1], '· tracés', z['shapes.txt'] ? strFromU8(z['shapes.txt']).split('\n').length : 0);
    console.log('   lignes', routes.map(x => x.route_short_name + ':' + x.route_color).join(' '));
    console.log('   colonnes trips', Object.keys(trips[0] || {}).join(','));
  } catch(e){ console.log(k, 'erreur', e.message); }
}
