// Car Jaune Live — test de l'itinéraire « Où vas-tu ? » (bus de ville + cars jaunes, de porte à porte)
// Usage : node tests/itineraire.mjs  (dossier servi sur http://localhost:8765, après smoke.mjs qui crée _test.html)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const fails = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, geolocation: { latitude: -20.902, longitude: 55.484 }, permissions: ['geolocation'] });
await ctx.addInitScript('window.__testBack = 1');
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message));
await page.route(/zenbus\.net|proxy\.transport\.data\.gouv|pysae\.com|api-adresse\.data\.gouv/, r => r.abort());
await page.goto(BASE + '/_test.html');
await page.waitForTimeout(2500);
const t = async (label, fn) => { try { const r = await fn(); if (r !== true) fails.push(label + ' : ' + r); else console.log('✓ ' + label); } catch(e){ fails.push(label + ' : ' + e.message.split('\n')[0]); } };

await t('Menu › Itinéraire ouvre l’itinéraire, départ = ma position (le bouton « Où vas-tu ? » est caché)', async () => {
  if (await page.isVisible('#nsSearch')) return '« Où vas-tu ? » encore visible';
  await page.click('#nsMenu'); await page.click('[data-mn="itin"]');
  await page.waitForSelector('#planOv:not([hidden])', { timeout: 3000 });
  await page.waitForFunction('pl.from && pl.from.me', null, { timeout: 8000 }); await page.waitForTimeout(300);
  return (await page.evaluate('document.activeElement && document.activeElement.id')) === 'plTo' || 'le champ destination n’a pas le focus';
});
await t('suggestions : arrêts Car Jaune et bus de ville', async () => {
  await page.waitForFunction("!!urb.nets.citalis", null, { timeout: 20000 });
  await page.fill('#plTo', 'hotel de ville st denis');
  await page.waitForSelector('#plSug:not([hidden]) li[data-pls]', { timeout: 4000 });
  const r = await page.evaluate('[...document.querySelectorAll("#plSug li")].map(li => li.textContent).slice(0, 4)');
  console.log('    ', JSON.stringify(r));
  return r.some(x => /Hôtel de Ville de St Denis/i.test(x)) || JSON.stringify(r);
});
await t('Moufia → Hôtel de Ville de St-Denis (mardi 10 h) : un bus Citalis, marche comprise', async () => {
  await page.click('#plSug li[data-pls]');
  const r = await page.evaluate(`(async () => {
    let d = midnightMs(Date.now()); do d += 864e5; while (reuDate(d).wd !== 1);
    pl.at = d + 10 * 3600e3; await plRun();
    const o = pl.res.list[0]; if (!o) return null;
    return { n: pl.res.list.length, legs: o.legs.map(l => l.m === 'walk' ? 'à pied ' + l.min : l.net + ' ' + l.route.s + ' ' + fmtHM(l.dep) + '→' + fmtHM(l.arr)), leave: fmtHM(o.leave), arr: fmtHM(o.arr), ok: o.leave >= pl.at && o.arr > o.leave };
  })()`);
  console.log('    ', JSON.stringify(r));
  return (r && r.ok && r.legs.some(x => /^Citalis /.test(x))) || JSON.stringify(r);
});
await t('les trajets s’affichent, le 1er est détaillé', async () => {
  const r = await page.evaluate('[document.querySelectorAll(".pl-opt").length, document.querySelectorAll(".pl-steps li").length]');
  return (r[0] > 0 && r[1] >= 3) || JSON.stringify(r);
});
await t('arrêts les plus proches du départ et de l’arrivée (bus et cars jaunes)', async () => {
  const r = await page.evaluate('[...document.querySelectorAll(".pl-near .pl-ns b")].map(b => b.textContent)');
  console.log('    ', JSON.stringify(r));
  return (r.length >= 2 && r.some(x => /Moufia/i.test(x)) && r.some(x => /Ville de St Denis/i.test(x))) || JSON.stringify(r);
});
await t('vue simple : le prochain bus Citalis de l’itinéraire', async () => {
  const r = await page.evaluate(`(() => { pl.resAt = Date.now(); const at = pl.at; pl.at = null;
    const d = simpleData(); pl.at = at; openSimple(); const txt = document.getElementById('simpleBox').innerText; document.getElementById('simpleOv').hidden = true;
    return [d && d.plan, d && d.rows[0].net, txt.slice(0, 500)]; })()`);
  console.log('    ', JSON.stringify(r));
  return (r[0] && r[1] === 'Citalis' && /Citalis/.test(r[2]) && /à pied/.test(r[2])) || JSON.stringify(r);
});
await t('vue simple : arrêt de bus de ville choisi dans Horaires', async () => {
  const r = await page.evaluate(`(async () => { const sv = { res: pl.res }; pl.res = null;
    const g = (await urbStopsLoad()).find(x => x.urb.net === 'citalis' && /Station Moufia/.test(x.stop));
    await urbSelectStop(g); const d = simpleData(); pl.res = sv.res;
    return [d && d.from, d && d.rows.length, d && d.rows[0].net, d && d.rows[0].route.s]; })()`);
  console.log('    ', JSON.stringify(r));
  return (r[1] > 0 && r[2] === 'Citalis') || JSON.stringify(r);
});
await t('vue simple : arrêt Car Jaune choisi → cars jaunes ET bus de ville du même endroit', async () => {
  const r = await page.evaluate(`(async () => { const sv = pl.res; pl.res = null;
    const g = stopGroups.find(x => x.name === 'Gare de St-Denis'); selectStop(g); myPos = { lat: -20.8795, lon: 55.4485, acc: 10 }; myFixAt = Date.now();
    for (let i = 0; i < 40 && !(board.data && urbStopGroups && urb.nets.citalis); i++) await new Promise(r => setTimeout(r, 200));
    const d = simpleData(); openSimple(); const html = document.getElementById('simpleBox').innerHTML; document.getElementById('simpleOv').hidden = true; pl.res = sv;
    return [d && d.mix, d ? [...new Set(d.rows.map(x => x.net))] : null, /sv-list/.test(html)]; })()`);
  console.log('    ', JSON.stringify(r));
  return (r[0] && r[1].includes('Car Jaune') && r[1].includes('Citalis') && r[2]) || JSON.stringify(r);
});
await t('vue simple « je rentre » : choisir sa commune, puis loin de chez soi → le car qui y ramène', async () => {
  const r = await page.evaluate(`(async () => { const sv = { res: pl.res, g: board.group }; pl.res = null; board.group = null;
    localStorage.removeItem('cj_sv_dest'); svDest = {}; svPlan = { key: '', res: null, at: 0, busy: false, pos: null };
    myPos = { lat: -20.8792, lon: 55.4482, acc: 10 }; myFixAt = Date.now();            // je suis à la gare de St-Denis
    openSimple(); const ask = !!document.querySelector('[data-svdest]') && /Où rentres-tu/.test(document.getElementById('simpleBox').textContent);
    document.querySelector('[data-svdest]').click();
    const iP = SV_PLACES.findIndex(p => p[0] === 'Saint-Pierre');
    document.querySelector('[data-svp="' + iP + '"]').click(); document.querySelector('[data-svp="done"]').click();
    for (let i = 0; i < 50 && !(svPlan.res); i++) await new Promise(r => setTimeout(r, 200));
    renderSimple(); const d = simpleData(), txt = document.getElementById('simpleBox').textContent;
    // vice-versa : maison = St-Denis, 2e lieu = St-Pierre ; à St-Denis → vers St-Pierre
    svDest = { home: { label: 'Saint-Denis', lat: -20.8789, lon: 55.4481, r: 6000 }, other: { label: 'Saint-Pierre', lat: -21.3393, lon: 55.4781, r: 6000 } };
    const tg = svTarget();
    document.getElementById('simpleOv').hidden = true; pl.res = sv.res; board.group = sv.g; localStorage.removeItem('cj_sv_dest'); svDest = {};
    return [ask, JSON.parse(localStorage.getItem('cj_sv_dest') || 'null'), d && d.plan, d && d.rows[0].route.s, /Vers Saint-Pierre/.test(txt), tg && tg.dest.label]; })()`);
  console.log('    ', JSON.stringify(r));
  return (r[0] && r[2] && r[3] === 'O1' && r[4] && r[5] === 'Saint-Pierre') || JSON.stringify(r);
});
await t('vue simple : jamais le car d’une autre ville — toujours ce qui part près de moi', async () => {
  const r = await page.evaluate(`(async () => { const sv = { res: pl.res, g: board.group }; pl.res = null; board.group = null; svDest = {};
    setTripPair('Gare de St-Denis', 'Gare de St-Benoît'); await loadTripBoard();
    myPos = { lat: -20.8792, lon: 55.4482, acc: 10 }; myFixAt = Date.now(); const atSD = simpleData();          // à St-Denis : Mon trajet OK
    myPos = { lat: -21.0096, lon: 55.2695, acc: 10 }; myFixAt = Date.now(); svNear = { pos: null, at: 0, rows: [], busy: false };
    simpleData(); for (let i = 0; i < 50 && !svNear.pos; i++) await new Promise(r => setTimeout(r, 200));
    const atSP = simpleData();                                                                             // à St-Paul : pas le car de St-Denis
    pl.res = sv.res; board.group = sv.g;
    return [atSD && atSD.from, atSP && (atSP.from || (atSP.none ? 'rien' : atSP.wait ? 'attente' : '?')), atSP && atSP.rows ? [...new Set(atSP.rows.map(x => x.net))] : null]; })()`);
  console.log('    ', JSON.stringify(r));
  return (r[0] === 'Gare de St-Denis' && r[1] !== 'Gare de St-Denis' && r[1] !== 'attente') || JSON.stringify(r);
});
await t('voir sur la carte : tracé + bouton pour revenir', async () => {
  await page.click('[data-plmap="0"]');
  await page.waitForTimeout(400);
  const r = await page.evaluate('[document.getElementById("planOv").hidden, itLayer && itLayer.getLayers().length, !!document.querySelector(".pl-ctl")]');
  if (!(r[0] && r[1] >= 3 && r[2])) return JSON.stringify(r);
  await page.click('.pl-ctl [data-plback]');
  return (await page.evaluate('!document.getElementById("planOv").hidden')) || 'ne rouvre pas';
});
await t('Gare de St-Denis → St-Pierre : car jaune O1 direct (maintenant)', async () => {
  const r = await page.evaluate(`(async () => {
    pl.from = { label: 'Gare de St-Denis', lat: -20.8792, lon: 55.4482 }; pl.to = { label: 'Gare de St-Pierre', lat: -21.3412, lon: 55.4783 }; pl.at = null;
    await plRun(); return pl.res.list.map(o => o.legs.filter(l => l.m !== 'walk').map(l => l.m + ':' + l.route.s).join('+'));
  })()`);
  console.log('    ', JSON.stringify(r));
  return r.some(x => x === 'cj:O1') || JSON.stringify(r);
});
await t('rien trouvé : message clair, pas d’erreur', async () => {
  const r = await page.evaluate(`(async () => { pl.from = { label: 'Piton des Neiges', lat: -21.0992, lon: 55.4783 }; pl.to = { label: 'Mafate', lat: -21.05, lon: 55.39 }; await plRun(); return document.querySelector('#plRes').textContent; })()`);
  return /Aucun bus ni car jaune/.test(r) || r.slice(0, 120);
});
await t('retour : ferme l’itinéraire', async () => {
  await page.goBack(); await page.waitForTimeout(300);
  return (await page.evaluate('document.getElementById("planOv").hidden')) || 'toujours ouvert';
});
if (errs.length) fails.push('erreurs JS : ' + errs.slice(0, 3).join(' | '));
await browser.close();
if (fails.length){ console.log('✗ ' + fails.join('\n✗ ')); process.exit(1); }
console.log('✓ Itinéraire : tout est bon.');
