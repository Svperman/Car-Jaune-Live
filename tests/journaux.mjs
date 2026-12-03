// Car Jaune Live — scénarios tirés des journaux de trajet des 9, 10 et 12 novembre 2026.
// Usage : node tests/journaux.mjs (après smoke.mjs, dossier servi sur :8765)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const fails = [];
const t = async (label, fn) => {
  try { const r = await fn(); if (r === true) console.log('✓ ' + label); else { fails.push(label); console.log('✗ ' + label + ' : ' + r); } }
  catch (e) { fails.push(label); console.log('✗ ' + label + ' : ' + e.message.split('\n')[0]); }
};
const b = await chromium.launch();
const pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const errs = []; pg.on('pageerror', e => errs.push(e.message));
await pg.goto(BASE + '/_test.html'); await pg.waitForTimeout(2500);
await pg.evaluate("forceUntil = Date.now() + 3600e3; updateMode(); refresh(); document.querySelector('#geoSheet').hidden = true; 1"); await pg.waitForTimeout(1200);

// Arrêt « Campus » (terminus de l'O1X Express) ajouté au faux réseau, et mis dans les arrêts ignorés comme chez Samuel
const SETUP = `(() => {
  if (!S.stops.C){ S.stops.C = ['Campus', -20.900776, 55.486723]; stopGroups.push({ name:'Campus', key:'campus', ids:['C'], lat:-20.900776, lon:55.486723, wb:'' }); }
  if (!IGNORED.includes('Campus')) IGNORED.push('Campus');
  const st = (id, sec) => ({ id, sec, lat: S.stops[id][1], lon: S.stops[id][2] });
  tripGeomCache['TX'] = { stops: [st('A', 0), st('C', 12 * 60)] };
  window.__evs = []; shareEvent = ev => __evs.push(ev.k + '@' + (ev.stop || ''));
  shareCfg.auto = true; shareCfg.name = 'Samuel';
})()`;

await t('12/11 · terminus Campus : descendu dès qu’on s’éloigne du car garé (pas 4 min après), arrêt bien nommé', async () => {
  const r = await pg.evaluate(`(() => { ${SETUP};
    let T = Date.now(); const real = Date.now; Date.now = () => T;
    const v = Object.assign({}, vehicles[0], { id:'O1X', route:{ s:'O1X', c:'F6BE00', t:'222222' }, tripId:'TX', headsign:'St-Denis Express', lat:-20.900776, lon:55.486723, age: 5e3, bearing: 0, est:null, times:null });
    vehicles = [v]; onBus = 'O1X'; busLastOk = T; alightPos = null;
    ride = { phase:'ride', stop:'Gare de St-Denis', since: T - 15 * 60e3, sent:{}, veh:'O1X', info:{ to:'Campus' } };
    const log = [];
    for (let s = 0; s < 120; s++){                   // je marche lentement (1 m/s) vers le sud-ouest, le car reste garé
      T += 1000; myPos = { lat: -20.900776 - s * 0.6 / 111000, lon: 55.486723 - s * 0.6 / 104000, acc: 10, speed: 1 }; myFixAt = T;
      detectMyBus(); rideTick(); log.push(onBus ? 1 : 0);
    }
    Date.now = real;
    return [log.indexOf(0), __evs.slice()]; })()`);
  // à 1 m/s en diagonale (~0,85 m/s) : plus de 50 m après ~60 s
  return (r[0] > 0 && r[0] < 75 && r[1].some(e => e === 'arrive@Campus')) || JSON.stringify(r);
});

await t('10/11 · appli ouverte dans le car à 80 km/h : car reconnu en 2 min (et non plus jamais)', async () => {
  const r = await pg.evaluate(`(() => {
    let T = Date.now() + 3600e3; const real = Date.now; Date.now = () => T;
    gpsLastAt = 0; gpsStartAt = 0; onBus = null; busCand = null; lastWait = null; ride = { phase:'idle', stop:'', since:0, sent:{}, veh:'', info:null };
    const v = Object.assign({}, vehicles[0], { id:'O3', route:{ s:'O3', c:'F6BE00', t:'222222' }, headsign:'St-Paul', bearing: 200, est:null, times:null, tripId:null });
    let first = -1;
    for (let s = 0; s < 200; s++){
      T += 1000;
      const lat = -20.9713 - s * 22 * 0.94 / 111000, lon = 55.2983 - s * 22 * 0.34 / 104000;     // 80 km/h vers le sud-sud-ouest
      myPos = { lat, lon, acc: 8, speed: 22 }; myFixAt = T;
      const j = (s % 7) * 40 - 120;                                                                // position estimée du car qui saute (±120 m)
      Object.assign(v, { lat: lat + j * 0.94 / 111000, lon: lon + j * 0.34 / 104000, age: 15e3 }); vehicles = [v];
      detectMyBus(); if (onBus && first < 0) first = s;
    }
    Date.now = real; return first; })()`);
  return (r >= 110 && r <= 140) || 'reconnu à ' + r + ' s';
});

await t('10/11 · même situation mais GPS déjà actif avant (voiture qui suit un car) : pas reconnu avant 6 min', async () => {
  const r = await pg.evaluate(`(() => {
    let T = Date.now() + 7200e3; const real = Date.now; Date.now = () => T;
    onBus = null; busCand = null; lastWait = null;
    gpsLastAt = T - 1000; gpsStartAt = T - 20 * 60e3;                // GPS allumé depuis 20 min
    const v = Object.assign({}, vehicles[0], { id:'S4', route:{ s:'S4', c:'F6BE00', t:'222222' }, headsign:'St-Pierre', bearing: 200, est:null, times:null, tripId:null });
    let first = -1;
    for (let s = 0; s < 200; s++){
      T += 1000; const lat = -20.9713 - s * 22 * 0.94 / 111000, lon = 55.2983 - s * 22 * 0.34 / 104000;
      myPos = { lat, lon, acc: 8, speed: 22 }; myFixAt = T;
      Object.assign(v, { lat: lat + 30 / 111000, lon, age: 10e3 }); vehicles = [v];
      detectMyBus(); if (onBus && first < 0) first = s;
    }
    Date.now = real; onBus = null; return first; })()`);
  return r === -1 || 'reconnu à tort à ' + r + ' s';
});

await t('09/11 · dans le car, pas d’alertes « Gare de St-Paul » quand on roule loin (Saint-Denis)', async () => {
  const r = await pg.evaluate(`(async () => {
    window.__n = []; const n0 = notify; notify = (t, b) => __n.push(t);
    setAlertsOn(true, true); setView('board'); await selectStop(findGroup('Gare de St-Pierre'));
    for (const k in alertSent) delete alertSent[k];
    __n.length = 0;                                   // (seulement ce qui arrive dans le car)
    onBus = 'bus1'; myPos = { lat: -20.8916, lon: 55.4755, acc: 8, speed: 8 };
    checkAlerts(); const inBus = __n.length;
    onBus = null; for (const k in alertSent) delete alertSent[k]; checkAlerts(); const after = __n.length - inBus;
    notify = n0; return [inBus, after]; })()`);
  return (r[0] === 0) || JSON.stringify(r);
});

await t('🛎️ arrêt habituel : sans choix ni Mon trajet, l’appli reprend l’arrêt où je descends d’habitude sur cette ligne', async () => {
  const r = await pg.evaluate(`(() => {
    const st = (id, sec) => ({ id, sec, lat: S.stops[id][1], lon: S.stops[id][2] });
    tripGeomCache['T1'] = { stops: [st('A', 0), st('B', 15 * 60), st('Z', 45 * 60)] };
    const v = Object.assign({}, vehicles[0], { id:'bus1', route:{ s:'E1', c:'F6BE00', t:'222222' }, tripId:'T1', est:{ next: 1, base: Date.now() - 5 * 60e3, delay: 0 } }); vehicles = [v];
    descPick = null; tripReady = () => false;
    rides = [{ t0: 1, t1: 2, l: v.route.s, to: 'Sainte-Marie Duparc', km: 9 }, { t0: 3, t1: 4, l: v.route.s, to: 'Sainte-Marie Duparc', km: 9 }];
    const s = descState(v); return s && [s.name, s.habit]; })()`);
  return (r && r[0] === 'Sainte-Marie Duparc' && r[1] === true) || JSON.stringify(r);
});
await t('14/11 · « Tu es dans le … ? » après 20 s collé au car, « Oui » → le car se met sur ma position', async () => {
  const r = await pg.evaluate(`(async () => {
    let T = Date.now() + 9000e3; const real = Date.now; Date.now = () => T;
    onBus = null; busCand = null; lastWait = null; manualBus = null; busNo = {}; askSeen = {}; document.querySelector('#busAsk').hidden = true;
    gpsLastAt = T - 1000; gpsStartAt = T - 20 * 60e3;
    const v = Object.assign({}, vehicles[0], { id:'O1X', route:{ s:'O1X', c:'F6BE00', t:'222222' }, headsign:'St-Denis Express', bearing: 90, est:null, times:null, tripId:null });
    let asked = -1;
    for (let s = 0; s < 40; s++){
      T += 1000; const lat = -20.8916, lon = 55.4755 + s * 12 / 104000;
      myPos = { lat, lon, acc: 8, speed: 12 }; myFixAt = T;
      Object.assign(v, { lat, lon: lon - 250 / 104000 + 0.0006, age: 30e3 }); vehicles = [v];      // le flux le place ~200 m derrière moi
      detectMyBus(); if (!document.querySelector('#busAsk').hidden && asked < 0) asked = s;
    }
    const dbg = [busCand && busCand.n, busCand && busCand.minD, document.querySelector('#busAsk').dataset.id];
    document.querySelector('#busAskYes') && document.querySelector('#busAskYes').click();
    const ok = onBus === 'O1X';
    // le car garde ma position même si le flux le met 1 km derrière, tant que je roule
    for (let s = 0; s < 120; s++){ T += 1000; myPos = { lat: -20.8916, lon: 55.4755 + (40 + s) * 12 / 104000, acc: 8, speed: 12 }; myFixAt = T;
      Object.assign(v, { lon: myPos.lon - 1000 / 104000, age: 40e3 }); detectMyBus(); }
    const kept = onBus === 'O1X';
    Date.now = real; setView('map'); motion['O1X'] = motion['O1X'] || { t0: Date.now(), lat: v.lat, lon: v.lon, bearing: 90, speed: 0 };
    vehicles = [v]; render();      // (une actualisation du flux de test a pu remplacer la liste entre-temps)
    myFixAt = Date.now(); lastMove = 0; await new Promise(r => setTimeout(r, 1900));
    if (!markers.has('O1X')){ vehicles = [v]; render(); myFixAt = Date.now(); await new Promise(r => setTimeout(r, 1900)); }
    // (ordinateur de test lent : on laisse jusqu'à 8 s au car pour rejoindre ma position)
    let d = null;
    for (let i = 0; i < 40; i++){ const m = markers.get('O1X'), ll = m ? m.getLatLng() : null;
      d = ll ? Math.round(distM(ll.lat, ll.lng, myPos.lat, myPos.lon)) : null; if (d != null && d < 15) break;
      onBus = 'O1X'; myFixAt = Date.now(); await new Promise(r => setTimeout(r, 200)); }   // (« kept » vérifie déjà que je reste dans le car ; ici : l'icône me rejoint)
    onBus = null; manualBus = null;
    return [asked, ok, kept, d, dbg]; })()`);
  return (r[0] >= 12 && r[0] <= 25 && r[1] && r[2] && r[3] != null && r[3] < 15) || JSON.stringify(r);
});
await t('14/11 · dans l’E2 en ville, un autre car plus proche qui passe : la question porte quand même sur l’E2', async () => {
  const r = await pg.evaluate(`(() => {
    let T = Date.now() + 12000e3; const real = Date.now; Date.now = () => T;
    onBus = null; busCand = null; manualBus = null; busNo = {}; askSeen = {}; document.querySelector('#busAsk').hidden = true;
    gpsLastAt = T - 1000; gpsStartAt = T - 20 * 60e3;
    const mk = (id, s) => Object.assign({}, vehicles[0], { id, route:{ s, c:'F6BE00', t:'222222' }, headsign:'St-Benoît', bearing: 90, est:null, times:null, tripId:null });
    const e2 = mk('E2', 'E2'), o3 = mk('O3x', 'O3');
    let asked = '';
    for (let s = 0; s < 40; s++){
      T += 1000; const lat = -20.8916, lon = 55.4755 + s * 10 / 104000;
      myPos = { lat, lon, acc: 8, speed: 10 }; myFixAt = T;
      Object.assign(e2, { lat, lon: lon - 350 / 104000, age: 30e3 });                       // mon E2, 350 m derrière (retard du flux)
      Object.assign(o3, { lat: lat + 0.0003, lon: lon + (s % 10 < 5 ? 40 : 900) / 104000, age: 10e3 });   // un autre car qui passe et repasse
      vehicles = [e2, o3]; detectMyBus();
      if (!document.querySelector('#busAsk').hidden) asked = document.querySelector('#busAsk').dataset.id;
    }
    Date.now = real; document.querySelector('#busAsk').hidden = true; return asked; })()`);
  return r === 'E2' || 'question sur : ' + r;
});
await t('14/11 · appli rouverte en plein trajet dans le O2 : le car est repris tout de suite', async () => {
  const r = await pg.evaluate(`(() => {
    let T = Date.now() + 12000e3; const real = Date.now; Date.now = () => T;
    const v = Object.assign({}, vehicles[0], { id:'O2a', route:{ s:'O2', c:'F6BE00', t:'222222' }, headsign:'St-Paul', bearing: 180, est:null, times:null, tripId:null });
    // avant la fermeture : dans le O2
    onBus = 'O2a'; busLastOk = T; manualBus = null; detectMyBus.saved = 0;
    myPos = { lat: -20.945, lon: 55.294, acc: 6, speed: 18 }; myFixAt = T; Object.assign(v, { lat: -20.944, lon: 55.294, age: 10e3 }); vehicles = [v];
    detectMyBus();
    // réouverture 3 min plus tard : tout est oublié en mémoire, sauf ce que l'appli a gardé
    T += 3 * 60e3; onBus = null; busCand = null; gpsLastAt = 0; gpsStartAt = 0;
    myPos = { lat: -20.953, lon: 55.2943, acc: 9, speed: 8 }; myFixAt = T; Object.assign(v, { lat: -20.9519, lon: 55.2943, age: 20e3 });
    detectMyBus(); const back = onBus;
    // un autre jour (plus de 10 min) : on ne reprend pas un vieux car
    T += 30 * 60e3; onBus = null; detectMyBus(); const old = onBus;
    Date.now = real; onBus = null; try { localStorage.removeItem('cj_ride'); } catch(e){}
    return [back, old]; })()`);
  return (r[0] === 'O2a' && r[1] === null) || JSON.stringify(r);
});
await t('14/11 · car croisé sorti d’un rond-point : il n’y reste pas affiché (retard du flux rattrapé)', async () => {
  const r = await pg.evaluate(`(() => {
    const la = -20.95, lo = 55.29, k = 1 / 111000;
    const pts = []; for (let i = 0; i <= 20; i++) pts.push([la - i * 100 * k, lo]);    // 2 km tout droit vers le sud
    const cum = pts.map((p, i) => i * 100 * 111000 / 110540);
    const line = { pts, cum, len: cum[cum.length - 1] };
    const rl = routeLines; routeLines = () => [line];
    const T = Date.now();
    // position précédente 20 s avant, 300 m plus haut ; puis le car signale 2 m/s (il est dans le rond-point)
    delete motion['X']; updateMotion({ id:'X', routeId:'R', lat: la - 200 * k, lon: lo, ts: T - 40e3, age: 40e3, speed: 15, bearing: 180 });
    updateMotion({ id:'X', routeId:'R', lat: la - 500 * k, lon: lo, ts: T - 20e3, age: 20e3, speed: 2, bearing: 180 });
    routeLines = rl;
    const p = predictedPos(motion['X'], T);
    const ahead = Math.round(distM(la - 500 * k, lo, p[0], p[1]));
    delete motion['X']; return ahead; })()`);
  // 20 s de retard : il est ressorti du rond-point depuis longtemps → au moins 150 m plus loin (avant : ~35 m)
  return (r >= 150 && r <= 600) || 'avance affichée : ' + r + ' m';
});
await t('16/11 · descendu au Campus : l’E2 repart, l’appli le voit en moins d’une minute (et plus 2 min après)', async () => {
  const r = await pg.evaluate(`(() => {
    let T = Date.now() + 9000e3; const real = Date.now; Date.now = () => T;
    const v = Object.assign({}, vehicles[0], { id:'E2c', route:{ s:'E2', c:'F6BE00', t:'222222' }, headsign:'St-André', bearing: 90, tripId:null });
    onBus = 'E2c'; manualBus = null; busCand = null; busLastOk = T; detectMyBus.track = null; alightPos = null;
    const me = { lat: -20.90077, lon: 55.48672 }; let off = -1;
    for (let s = 0; s < 150; s++){
      T += 1000;
      myPos = { lat: me.lat, lon: me.lon + s * 1.1 / 104000, acc: 8, speed: s < 5 ? 0 : 1.1 }; myFixAt = T;   // descendu puis à pied
      if (s % 20 === 0){ const dx = 80 + s * 9; Object.assign(v, { lat: me.lat, lon: me.lon + dx / 104000, ts: T - 15e3, age: 15e3 }); }   // le car s’éloigne (flux toutes les 20 s)
      vehicles = [v]; detectMyBus(); if (!onBus && off < 0) off = s;
    }
    Date.now = real; onBus = null; return off; })()`);
  return (r > 0 && r <= 60) || 'descente vue à ' + r + ' s';
});
await t('16/11 · dans le car arrêté (feu, bouchon) : ses positions en retard se rapprochent → je reste dedans', async () => {
  const r = await pg.evaluate(`(() => {
    let T = Date.now() + 9900e3; const real = Date.now; Date.now = () => T;
    const v = Object.assign({}, vehicles[0], { id:'E2d', route:{ s:'E2', c:'F6BE00', t:'222222' }, headsign:'St-André', bearing: 90, tripId:null });
    onBus = 'E2d'; manualBus = null; busCand = null; busLastOk = T; detectMyBus.track = null; alightPos = null;
    const me = { lat: -20.90077, lon: 55.48672 }; let lost = -1;
    for (let s = 0; s < 80; s++){
      T += 1000; myPos = { lat: me.lat, lon: me.lon, acc: 8, speed: 0 }; myFixAt = T;
      if (s % 20 === 0){ const dx = Math.max(10, 300 - s * 5); Object.assign(v, { lat: me.lat, lon: me.lon - dx / 104000, ts: T - 25e3, age: 25e3 }); }
      vehicles = [v]; detectMyBus(); if (!onBus && lost < 0) lost = s;
    }
    Date.now = real; onBus = null; return lost; })()`);
  return r === -1 || 'perdu à ' + r + ' s';
});
await t('16/11 · dans l’E2 : pas d’alerte « E2 arrive à Cafés de Chine » ni de changement d’arrêt suivi', async () => {
  const r = await pg.evaluate(`(async () => {
    window.__n = []; const n0 = notify; notify = (t, b) => __n.push(t);
    setAlertsOn(true, true); setView('board'); await selectStop(findGroup('Gare de St-Denis'));
    for (const k in alertSent) delete alertSent[k];
    const g = findGroup('Gare de St-Denis');
    onBus = 'bus1'; myPos = { lat: g.lat, lon: g.lon, acc: 8, speed: 8 };
    const n1 = __n.length; checkAlerts(); const a = __n.slice(n1);
    notify = n0; onBus = null; return a; })()`);
  return r.length === 0 || 'dans le car : ' + r.join(' / ');
});
await t('aucune erreur JavaScript', async () => errs.length === 0 || errs.join(' / '));
await b.close();
if (fails.length){ console.log(`✗ ${fails.length} problème(s)`); process.exit(1); }
console.log('✓ Scénarios des journaux : tout est bon.');
