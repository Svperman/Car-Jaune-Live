// Cherche chez Pysae les flux temps réel (GTFS-RT) qui existent, et dit où roulent leurs véhicules.
// Usage : node tools/probe-pysae.mjs nom1 nom2 …   (noms de « groupes » Pysae à essayer)
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
const noms = process.argv.slice(2);
const UA = { 'User-Agent': 'CarJauneLive/1.0 (+github.com/Svperman/Car-Jaune-Live)' };
for (const g of noms){
  const url = `https://pysae.com/api/v2/groups/${g}/gtfs-rt`;
  try {
    const r = await fetch(url, { headers: UA });
    if (!r.ok){ console.log(`${g.padEnd(18)} HTTP ${r.status}`); continue; }
    const buf = new Uint8Array(await r.arrayBuffer());
    let f; try { f = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(buf); } catch(e){ console.log(`${g.padEnd(18)} 200 mais pas un GTFS-RT (${buf.length} o)`); continue; }
    const vp = (f.entity || []).filter(e => e.vehicle && e.vehicle.position);
    const tu = (f.entity || []).filter(e => e.tripUpdate).length;
    const la = vp.map(e => e.vehicle.position.latitude), lo = vp.map(e => e.vehicle.position.longitude);
    const box = vp.length ? `lat ${Math.min(...la).toFixed(2)}…${Math.max(...la).toFixed(2)} lon ${Math.min(...lo).toFixed(2)}…${Math.max(...lo).toFixed(2)}` : '';
    const routes = [...new Set(vp.map(e => e.vehicle.trip && e.vehicle.trip.routeId).filter(Boolean))].slice(0, 12).join(',');
    const trips = vp.slice(0, 2).map(e => e.vehicle.trip && e.vehicle.trip.tripId).join(' | ');
    console.log(`${g.padEnd(18)} OK ${buf.length} o · ${vp.length} positions · ${tu} trip_updates · ${box} · lignes ${routes} · ex ${trips}`);
  } catch(e){ console.log(`${g.padEnd(18)} erreur ${e.message}`); }
}
