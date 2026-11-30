// Diagnostic ponctuel : un flux GTFS-RT correspond-il aux courses d'un réseau urbain de l'appli ?
// Usage : node tools/diag-rt.mjs <url-gtfs-rt> <fichier data/urbain/x.json>
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { readFileSync } from 'node:fs';
const [url, file] = process.argv.slice(2);
const r = await fetch(url, { headers: { 'User-Agent': 'CarJauneLive/1.0 (+github.com/Svperman/Car-Jaune-Live)' } });
console.log('HTTP', r.status, r.headers.get('content-type'), r.headers.get('content-length'));
const buf = new Uint8Array(await r.arrayBuffer());
const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(buf);
const ents = feed.entity || [];
const vp = ents.filter(e => e.vehicle && e.vehicle.position), tu = ents.filter(e => e.tripUpdate), al = ents.filter(e => e.alert);
console.log('horodatage', new Date(+feed.header.timestamp * 1000).toISOString(), 'entités', ents.length, 'positions', vp.length, 'trip_updates', tu.length, 'alertes', al.length);
const N = JSON.parse(readFileSync(file, 'utf8'));
const ids = new Set(N.tripIds || []), routes = new Set(N.routes.map(x => x[0]));
const tripsVu = [...vp, ...tu].map(e => (e.vehicle && e.vehicle.trip) || (e.tripUpdate && e.tripUpdate.trip)).filter(Boolean);
console.log('trip_id connus de l\'appli :', tripsVu.filter(t => ids.has(t.tripId)).length, '/', tripsVu.length, ids.size ? '' : '(appli sans liste tripIds pour ce réseau)');
console.log('route_id connus :', tripsVu.filter(t => routes.has(t.routeId)).length, '/', tripsVu.length);
vp.slice(0, 5).forEach(e => console.log('  ex. position', JSON.stringify({ trip: e.vehicle.trip && e.vehicle.trip.tripId, route: e.vehicle.trip && e.vehicle.trip.routeId, lat: e.vehicle.position.latitude.toFixed(4), lon: e.vehicle.position.longitude.toFixed(4), cap: e.vehicle.position.bearing, t: e.vehicle.timestamp && new Date(+e.vehicle.timestamp * 1000).toISOString().slice(11, 19) })));
tu.slice(0, 3).forEach(e => console.log('  ex. trip_update', JSON.stringify({ trip: e.tripUpdate.trip.tripId, route: e.tripUpdate.trip.routeId, n: (e.tripUpdate.stopTimeUpdate || []).length, delay: e.tripUpdate.stopTimeUpdate && e.tripUpdate.stopTimeUpdate[0] && (e.tripUpdate.stopTimeUpdate[0].departure || e.tripUpdate.stopTimeUpdate[0].arrival || {}).delay })));
console.log('  ex. trip_id appli :', [...ids].slice(0, 3).join(' '), '| route_id appli :', [...routes].slice(0, 5).join(' '));
const inZone = vp.filter(e => { const p = e.vehicle.position; return p.latitude >= N.bbox[0] - .05 && p.latitude <= N.bbox[2] + .05 && p.longitude >= N.bbox[1] - .05 && p.longitude <= N.bbox[3] + .05; }).length;
console.log('positions dans la zone du réseau :', inZone, '/', vp.length);
