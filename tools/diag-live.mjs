// Diagnostic : la vraie appli en ligne montre-t-elle des bus urbains qui bougent ?
// Usage : node tools/diag-live.mjs <lat> <lon> <zoom>
import { chromium } from 'playwright';
const [lat, lon, z] = process.argv.slice(2).map(Number);
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
const reqs = []; p.on('response', r => { if (/semto|gtfs-rt|exec/.test(r.url())) reqs.push(r.status() + ' ' + r.url().slice(0, 90)); });
await p.goto('https://svperman.github.io/Car-Jaune-Live/', { waitUntil: 'load' }); await p.waitForTimeout(6000);
await p.evaluate(`try{document.querySelector('#geoSheet').hidden=true}catch(e){}; setView('map'); map.setView([${lat}, ${lon}], ${z}, { animate:false }); 1`);
const snap = () => p.evaluate(`(() => { const v = urb.veh.karouest; return { mode: urb.mode.karouest, n: v ? v.list.length : 0, layers: urbVehLayer.getLayers().length,
  ages: v ? v.list.slice(0, 3).map(x => Math.round(x.age / 1000) + 's') : [], pos: v ? v.list.slice(0, 4).map(x => x.id + '@' + x.lat.toFixed(5) + ',' + x.lon.toFixed(5)) : [],
  idx: (urb.index && urb.index.nets.find(n => n.id === 'karouest') || {}).rt, on: urbOn.karouest, rtAt: urb.rtAt.karouest ? Math.round((Date.now() - urb.rtAt.karouest) / 1000) + 's' : null }; })()`);
for (let i = 0; i < 5; i++){ await p.waitForTimeout(i ? 25000 : 8000); console.log('t+' + (8 + i * 25) + 's', JSON.stringify(await snap())); }
console.log('requêtes', reqs.slice(0, 12).join('\n  '));
console.log('erreurs', errs.slice(0, 5));
await b.close();
