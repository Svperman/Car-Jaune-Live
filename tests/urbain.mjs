// Car Jaune Live — test des bus urbains (Citalis, Kar'Ouest, Alternéo, Car'Sud, Estival)
// Usage : node tests/urbain.mjs  (dossier servi sur http://localhost:8765, après smoke.mjs qui crée _test.html)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const fails = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message));
// pas d'accès direct aux flux en test : l'appli doit passer par le serveur (faux serveur ici)
await page.route(/zenbus\.net|proxy\.transport\.data\.gouv/, r => r.abort());
await page.goto(BASE + '/_test.html');
await page.waitForTimeout(2500);
const t = async (label, fn) => { try { const r = await fn(); if (r !== true) fails.push(label + ' : ' + r); else console.log('✓ ' + label); } catch(e){ fails.push(label + ' : ' + e.message.split('\n')[0]); } };

await t('index des 5 réseaux', async () => { const n = await page.evaluate('urb.index && urb.index.nets.map(n => n.id).join(",")'); return /^citalis,karouest,alterneo,carsud,estival(,papang)?$/.test(n) || n; });
await t('réglages : 5 cases', async () => { const n = await page.evaluate('document.querySelectorAll("#urbNets [data-urb]").length'); return n === await page.evaluate('urb.index.nets.length') || n; });
for (const [id, ll] of [['citalis', [-20.8789, 55.4481]], ['karouest', [-21.0094, 55.2697]], ['alterneo', [-21.3393, 55.4781]], ['carsud', [-21.2776, 55.5177]], ['estival', [-21.0341, 55.7124]]]){
  await t(id + ' : lignes et arrêts à l’écran', async () => {
    await page.evaluate(`map.setView([${ll}], 16, { animate:false }); 1`);
    await page.waitForFunction(`!!urb.nets['${id}']`, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    const r = await page.evaluate('[urbLineLayer.getLayers().length, urbStopLayer.getLayers().length]');
    return (r[0] > 0 && r[1] > 0) || ('lignes ' + r[0] + ' arrêts ' + r[1]);
  });
  await t(id + ' : départs un mardi matin', async () => {
    const r = await page.evaluate(`(() => { const N = urb.nets['${id}'];
      const tue = midnightMs(Date.now()); let d = tue; while (reuDate(d).wd !== 1) d += 864e5;   // prochain mardi
      urbIndexStops(N);
      const busiest = Object.keys(N.at).sort((a, b) => N.at[b].length - N.at[a].length)[0];
      const rows = urbDepartures(N, [+busiest], d + 8 * 3600e3, 6);
      return [N.stops[busiest][0], rows.length, rows[0] && fmtHM(rows[0].eff), rows[0] && rows[0].route.s, rows[0] && rows[0].dest]; })()`);
    console.log('   ', id, JSON.stringify(r));
    return r[1] > 0 || 'aucun départ à ' + r[0];
  });
}
// ---------- 🕒 Horaires : chercher un arrêt de bus de ville ----------
await t('Horaires : un arrêt Citalis dans la recherche', async () => {
  await page.evaluate("setView('board'); 1");
  await page.waitForFunction('!!urbStopGroups', null, { timeout: 15000 });
  await page.fill('#stopInput', 'hotel de ville ste marie');
  await page.dispatchEvent('#stopInput', 'input');
  await page.waitForTimeout(200);
  const r = await page.evaluate('[...document.querySelectorAll("#suggest li")].map(li => li.innerText.replace(/\\s+/g, " "))');
  return r.some(x => /Citalis/.test(x)) || JSON.stringify(r);
});
await t('Horaires : départs de l’arrêt urbain (un mardi matin)', async () => {
  const r = await page.evaluate(`(async () => {
    const g = urbStopGroups.find(x => x.urb.net === 'citalis' && /Hôtel de Ville de Ste Marie/.test(x.stop));
    let d = midnightMs(Date.now()); while (reuDate(d).wd !== 1) d += 864e5;
    const real = Date.now; Date.now = () => d + 8 * 3600e3;
    try { await selectStop(g); renderBoard(); } finally { Date.now = real; }
    return [document.querySelectorAll('#boardCard table.board tbody tr:not(.sep)').length, document.querySelectorAll('#boardCard [data-urbline]').length, document.querySelector('#boardCard h2').innerText, localStorage.getItem('cj_stop')];
  })()`);
  console.log('   ', JSON.stringify(r));
  return (r[0] > 3 && r[1] > 0 && /Ste Marie/.test(r[2]) && /· Citalis$/.test(r[3])) || JSON.stringify(r);
});
await t('Horaires : favori ★ sur un arrêt urbain', async () => {
  await page.click('#favBtn');
  const r = await page.evaluate('[...document.querySelectorAll("#favs [data-stop]")].map(b => b.dataset.stop)');
  return r.some(x => /· Citalis$/.test(x)) || JSON.stringify(r);
});
// ---------- 📄 Fiches : une fiche par ligne ----------
await t('Fiches : la fiche d’une ligne depuis l’arrêt', async () => {
  await page.evaluate(`(async () => { const b = document.querySelector('#boardCard [data-urbline]'); const [n, ri] = b.dataset.urbline.split('|'); await openUrbFiche(n, +ri, 'sem'); })()`);
  await page.waitForTimeout(200);
  const r = await page.evaluate('[!document.querySelector("#ficheModal").hidden, document.querySelectorAll("#ficheModalBox .dir-h").length, document.querySelectorAll("#ficheModalBox table.fiche td").length, document.querySelectorAll("#ficheModalBox tr.here").length]');
  return (r[0] && r[1] >= 1 && r[2] > 20 && r[3] >= 1) || JSON.stringify(r);
});
await t('Fiches : dimanche (ou pas de service) sans erreur', async () => {
  await page.click('#ficheModalBox [data-urbday="dim"]');
  await page.waitForTimeout(200);
  const r = await page.evaluate('[document.querySelectorAll("#ficheModalBox .dir-h").length, !!document.querySelector("#ficheModalBox .placeholder"), document.querySelector("#ficheModalBox .chip.on").innerText]');
  await page.evaluate("document.querySelector('#ficheModal').hidden = true; 1");
  return ((r[0] > 0 || r[1]) && r[2] === 'Dimanche') || JSON.stringify(r);
});
await t('Fiches : tous les réseaux et leurs lignes', async () => {
  await page.evaluate("setView('fiches'); 1");
  const n = await page.evaluate('document.querySelectorAll("#urbFiches details.urb-fc").length');
  await page.evaluate(`document.querySelector('#urbFiches details[data-net="karouest"] summary').click(); 1`);
  await page.waitForFunction('document.querySelectorAll("#urbFiches details[data-net=karouest] .urb-line").length > 10', null, { timeout: 15000 });
  await page.evaluate(`document.querySelector('#urbFiches details[data-net="karouest"] .urb-line').click(); 1`);
  await page.waitForTimeout(300);
  const r = await page.evaluate('[document.querySelectorAll("#urbFiches details[data-net=karouest] .urb-line").length, !document.querySelector("#ficheModal").hidden, /Kar/.test(document.querySelector("#ficheModalBox").innerText)]');
  await page.evaluate("document.querySelector('#ficheModal').hidden = true; 1");
  return (n === await page.evaluate('urb.index.nets.length') && r[1] && r[2]) || JSON.stringify([n, r]);
});
// ---------- ≈ bus estimés d'après l'horaire ----------
await t('≈ bus estimés : Estival un mardi à 8 h, sur le tracé', async () => {   // (Citalis a son direct depuis le 30/11)
  await page.evaluate("urbLoad('estival')");
  const r = await page.evaluate(`(() => {
    let d = midnightMs(Date.now()); while (reuDate(d).wd !== 1) d += 864e5;
    const real = Date.now; Date.now = () => d + 8 * 3600e3;
    urbEstOn = true;   // (coupés par défaut depuis le 25/11)
    try { setView('map'); map.invalidateSize(); map.setView([-21.0341, 55.7124], 14, { animate:false }); urbEstTick(); } finally { Date.now = real; }
    const list = [...urbEstMk.values()];
    // chaque bus estimé est à moins de 1,5 km d'un arrêt de sa course
    const far = list.filter(mk => { const { N, ti } = mk._u, ll = mk.getLatLng();
      return !N.pats[N.trips[ti][3]].some(si => distM(ll.lat, ll.lng, N.stops[si][1], N.stops[si][2]) < 1500); }).length;
    return [list.length, far, document.querySelectorAll('.bus-mk.urb.est').length];
  })()`);
  console.log('   ', JSON.stringify(r));
  return (r[0] > 3 && r[1] === 0 && r[2] === r[0]) || JSON.stringify(r);
});
await t('≈ bus estimés : popup « position estimée »', async () => {
  const h = await page.evaluate(`(() => { const mk = [...urbEstMk.values()][0]; mk.openPopup(); return document.querySelector('.leaflet-popup-content').innerText; })()`);
  return /estimée/.test(h) && /Prochain arrêt|terminée/.test(h) || h;
});
await t('≈ bus estimés : se coupent dans les réglages', async () => {
  const r = await page.evaluate(`(() => { const c = document.querySelector('#urbEst'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles:true }));
    const n = urbEstMk.size; c.checked = true; c.dispatchEvent(new Event('change', { bubbles:true })); return [n, localStorage.getItem('cj_urb_est')]; })()`);
  return (r[0] === 0 && r[1] === '1') || JSON.stringify(r);
});
await t('popup d’un arrêt urbain', async () => {
  await page.evaluate(`(() => { const N = urb.nets.citalis; urbStopPopup(N, 0); })()`);
  await page.waitForTimeout(300);
  const h = await page.evaluate('document.querySelector(".leaflet-popup-content").innerText');
  return /Citalis/.test(h) || h;
});
await t('Estival : bouton « Voir en direct dans Transit » (arrêt + tableau), absent sur Alternéo', async () => {
  const r = await page.evaluate(`(async () => {
    let q = null; openTransit = x => { q = x; };
    const N = await urbLoad('estival'); urbStopPopup(N, 0);
    await new Promise(r => setTimeout(r, 200));
    const b = document.querySelector('.leaflet-popup-content [data-transit]');
    if (!b) return 'pas de bouton dans la popup';
    b.click();
    const A = await urbLoad('alterneo'); map.closePopup(); urbStopPopup(A, 0);
    await new Promise(r => setTimeout(r, 200));
    const surAlt = !!document.querySelector('.leaflet-popup-content [data-transit]');
    map.closePopup();
    return [q, surAlt];
  })()`);
  return (Array.isArray(r) && /^-2\d\.\d{5},55\.\d{5}$/.test(r[0]) && r[1] === false) || JSON.stringify(r);
});
await t('horaires périmés : message clair au lieu de « aucun départ »', async () => {
  const r = await page.evaluate(`(() => { const N = { name: 'Citalis', to: '20200101' };
    return [urbNoDep(N, Date.now(), 'Aucun départ prévu dans les prochaines heures.'), urbNoDep({ name: 'X', to: '20991231' }, Date.now(), 'Aucun départ prévu dans les prochaines heures.')]; })()`);
  return (/s’arrêtent au 01\/01\/2020/.test(r[0]) && /^Aucun départ/.test(r[1])) || JSON.stringify(r);
});
await t('Alternéo : bus en direct (via serveur)', async () => {
  await page.evaluate("map.setView([-21.3393, 55.4781], 14, { animate:false }); urb.rtAt = {}; 1");
  await page.evaluate("urbRtFetch('alterneo')");
  const r = await page.evaluate("[urb.mode.alterneo, urb.veh.alterneo && urb.veh.alterneo.list.length, urbVehLayer.getLayers().length, urb.veh.alterneo && urb.veh.alterneo.list[0].delay, urb.veh.alterneo && urb.veh.alterneo.list[0].route.s]");
  console.log('    ', JSON.stringify(r));
  return (r[0] === 'srv' && r[1] === 1 && r[2] >= 1 && r[3] === 240) || JSON.stringify(r);
});
await t('Kar’Ouest : bus en direct, reconnu par son numéro de course, sans bouton Transit', async () => {
  // le vrai flux est bloqué : l'appli passe par le serveur (simulé), le résultat ne dépend pas de l'heure ni d'internet
  await page.route(/semto-2\/gtfs-rt/, r => r.abort());
  await page.evaluate("urb.rtBusy = {}; urb.veh = {}; urb.mode.karouest = ''; map.setView([-21.0094, 55.2697], 14, { animate:false }); urb.rtAt = {}; 1");
  await page.waitForTimeout(800);
  await page.evaluate("urbRtFetch('karouest')");
  const r = await page.evaluate(`(async () => { const v = urb.veh.karouest && urb.veh.karouest.list[0]; const N = await urbLoad('karouest'); map.closePopup(); urbStopPopup(N, 0);
    await new Promise(r => setTimeout(r, 200)); const tb = !!document.querySelector('.leaflet-popup-content [data-transit]'); map.closePopup();
    return [N.rt, (N.tripIds || []).length > 100, urb.veh.karouest && urb.veh.karouest.list.length, v && v.delay, v && v.route && v.route.s, tb]; })()`);
  return (r[0] === true && r[1] && r[2] === 1 && r[3] === 240 && !!r[4] && r[5] === false) || JSON.stringify(r);
});
await t('bus urbain en direct : glisse vers sa nouvelle position (même marqueur, pas de saut)', async () => {
  const r = await page.evaluate(`(async () => {
    const v = urb.veh.karouest.list[0], k = [...urbMk.keys()].find(x => x.startsWith('karouest|')), mk = urbMk.get(k);
    const a = mk.getLatLng(), to = [a.lat + 0.003, a.lng + 0.003];
    urb.veh.karouest = { list: [Object.assign({}, v, { lat: to[0], lon: to[1], ti: null })], byTrip: {} }; urbDrawVeh();   // course inconnue : simple glissement
    await new Promise(r => setTimeout(r, 2500)); const mid = urbMk.get(k).getLatLng();
    await new Promise(r => setTimeout(r, 4500)); const fin = urbMk.get(k).getLatLng();
    return [urbMk.get(k) === mk, mid.lat > a.lat + 0.0003 && mid.lat < to[0] - 0.0003, Math.abs(fin.lat - to[0]) < 1e-6]; })()`);
  return (r[0] && r[1] && r[2]) || JSON.stringify(r);
});
await t('bus Kar’Ouest en direct : avance en continu sur sa ligne entre deux positions (comme l’appli Kar’Ouest)', async () => {
  const r = await page.evaluate(`(async () => {
    const v0 = urb.veh.karouest.list[0], N = v0.net;
    const ti = N.trips.findIndex((t, i) => { const P = urbPath(N, i); return P && P.len > 3000; });
    const P = urbPath(N, ti), p1 = urbPathAt(P, 1000), now = Date.now();
    const v = Object.assign({}, v0, { ti, lat: p1[0], lon: p1[1], ts: now - 30000 });
    urb.veh.karouest = { list: [v], byTrip: {} }; urbDrawVeh();
    const k = [...urbMk.keys()].find(x => x.startsWith('karouest|')), mk = urbMk.get(k);
    const sAt = () => { const ll = mk.getLatLng(); return urbPathProj(P, ll.lat, ll.lng); };
    const a = sAt(); await new Promise(r => setTimeout(r, 1500)); const b = sAt();
    // nouvelle position un peu derrière celle affichée : pas de recul
    const p2 = urbPathAt(P, a.s - 50); urb.veh.karouest = { list: [Object.assign({}, v, { lat: p2[0], lon: p2[1], ts: Date.now() - 5000 })], byTrip: {} }; urbDrawVeh();
    await new Promise(r => setTimeout(r, 600)); const c = sAt();
    return [!!mk._trk, Math.round(a.s), Math.round(b.s), Math.round(c.s), Math.round(Math.max(a.off, b.off, c.off))]; })()`);
  console.log('    ', JSON.stringify(r));
  return (r[0] && r[1] > 1050 && r[2] > r[1] + 3 && r[3] >= r[2] - 1 && r[4] < 5) || JSON.stringify(r);
});
await t('dans un bus Kar’Ouest : « je suis dans ce bus », mode GO avec ses arrêts, alerte de descente', async () => {
  const r = await page.evaluate(`(async () => {
    const V = urbRideVehicles().filter(x => x.urb.net === 'karouest'); if (!V.length) return 'aucun bus Kar’Ouest utilisable';
    const v = V[0]; const inDet = detVeh().includes(v);
    // le bouton de la popup du bus
    const k = [...urbMk.keys()].find(x => x.startsWith('karouest|')); urbMk.get(k).openPopup(); await new Promise(r => setTimeout(r, 200));
    const btn = document.querySelector('.leaflet-popup-content [data-imin]'); if (!btn) return 'pas de bouton dans la popup';
    btn.click(); map.closePopup(); setView('map'); nsRender();
    const go = document.querySelector('#nearSheet').classList.contains('go');
    const stops = [...document.querySelectorAll('.go-stops button')].map(b => b.dataset.goStop);
    [...document.querySelectorAll('.go-stops button')].pop().click();
    const ds = descState(rideVeh(onBus));
    const tgt = document.querySelector('.go-tgt') ? document.querySelector('.go-tgt').innerText.replace(/\\s+/g, ' ') : '';
    const res = [inDet, onBus === v.id, go, stops.length, stops.every(x => x && x.length > 1), ds && ds.name === stops[stops.length - 1], ds && ds.left >= 0, /descends/i.test(tgt)];
    leftBus(); setDescPick(null); nsRender();
    return res.concat([onBus, document.querySelector('#nearSheet').classList.contains('go')]); })()`);
  return (r[0] && r[1] && r[2] && r[3] >= 2 && r[4] && r[5] && r[6] && r[7] && r[8] === null && r[9] === false) || JSON.stringify(r);
});
await t('dans un bus Kar’Ouest : montée détectée toute seule (attente à l’arrêt puis départ avec le bus)', async () => {
  const r = await page.evaluate(`(() => {
    const v = urbRideVehicles().find(x => x.urb.net === 'karouest'); if (!v) return 'aucun bus';
    const real = Date.now; let t = real(); Date.now = () => t;
    try {
      onBus = null; busCand = null; manualBus = null; gpsStartAt = 0;
      lastWait = { lat: v.lat, lon: v.lon, t: t - 20e3, stop: 'arrêt' };          // j'attendais là
      for (let i = 0; i < 5; i++){ t += 10e3; v.age = 5e3; myPos = { lat: v.lat + 0.0001, lon: v.lon, acc: 10, speed: 8 }; myFixAt = t; detectMyBus(); }
    } finally { Date.now = real; }
    const res = [onBus === v.id, onBus]; leftBus(); return res; })()`);
  return r[0] === true || JSON.stringify(r);
});
await t('décocher un réseau le masque', async () => {
  await page.evaluate("setView('map'); 1");
  await page.evaluate(`(() => { const c = document.querySelector('[data-urb="alterneo"]'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles:true })); })()`);
  await page.waitForTimeout(200);
  // plus aucun bus Alternéo sur la carte (les autres réseaux en direct, Car’Sud et Kar’Ouest, peuvent rester)
  const r = await page.evaluate('[urbVehLayer.getLayers().filter(m => /Altern/.test((m.options && (m.options.title || (m.options.icon && m.options.icon.options && m.options.icon.options.html))) || "")).length, JSON.parse(localStorage.getItem("cj_urb")).alterneo]');
  return (r[0] === 0 && r[1] === false) || JSON.stringify(r);
});
await page.screenshot({ path: 'test-urbain.png' });
errs.forEach(e => fails.push('erreur JS : ' + e));
await browser.close();
if (fails.length){ console.error('✗ ' + fails.length + ' problème(s) :\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('✓ Bus urbains : tout est bon.');
