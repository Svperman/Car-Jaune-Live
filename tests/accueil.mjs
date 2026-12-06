// Car Jaune Live — test de l'écran d'accueil (06/12) : le logo, puis le nom « Car Jaune Live », puis la carte
// Usage : node tests/accueil.mjs  (après smoke.mjs qui crée _test.html, dossier servi sur http://localhost:8765)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const fails = [];
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(BASE + '/_test.html?splash=1');
const st = () => page.evaluate(() => { const el = document.getElementById('splash'); if (!el) return 'parti';
  const o = x => +getComputedStyle(el.querySelector(x)).opacity; return { logo: o('.sp-logo') > .9, nom: o('.sp-name') > .9, out: el.classList.contains('out') }; });
await page.waitForFunction(() => window.__appRunAt > 0, null, { timeout: 3000 }).catch(() => {});
const paint = await page.evaluate(() => { const f = performance.getEntriesByName('first-contentful-paint')[0]; return [f ? Math.round(f.startTime) : null, Math.round(window.__appRunAt || -1)]; });
console.log('     1er affichage', paint[0], 'ms · code de l’appli lancé à', paint[1], 'ms');
if (!(paint[0] != null && paint[1] > 0 && paint[0] <= paint[1])) fails.push('l’écran d’accueil s’affiche AVANT le code de l’appli ' + JSON.stringify(paint));
const a = await st();
const bg = () => page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, document.querySelector('meta[name=theme-color]').content]);
const bg0 = await bg();
if (!(bg0[0] === 'rgb(246, 190, 0)' && bg0[1] === '#F6BE00')) fails.push('pas d’écran blanc : fond jaune dès l’ouverture ' + JSON.stringify(bg0));
const imgs = await page.evaluate(async () => { const l = [...document.querySelectorAll('link[rel=apple-touch-startup-image]')];
  const r = await Promise.all(l.map(x => fetch(x.href).then(r => r.ok).catch(() => false))); return [l.length, r.every(Boolean)]; });
if (!(imgs[0] >= 10 && imgs[1])) fails.push('images de lancement iPhone ' + JSON.stringify(imgs));                                   // (le chargement de la page a déjà pris un moment)
await page.waitForFunction(() => { const el = document.getElementById('splash'); return !el || el.classList.contains('name'); }, null, { timeout: 4000 });
await page.waitForTimeout(650); const b = await st();
await page.waitForTimeout(1800); const c = await st();
console.log('    ', JSON.stringify([a, b, c]));
if (!(a.logo && !a.nom)) fails.push('au début : le logo seul ' + JSON.stringify(a));
if (!(b.nom && !b.logo)) fails.push('ensuite : le nom seul ' + JSON.stringify(b));
const bg1 = await bg();
if (bg1[0] === 'rgb(246, 190, 0)' || bg1[1] === '#F6BE00') fails.push('après l’accueil : fond et barre d’état normaux ' + JSON.stringify(bg1));
if (c !== 'parti') fails.push('à la fin : l’écran d’accueil laisse place à la carte ' + JSON.stringify(c));
if (errs.length) fails.push('erreurs JS : ' + errs.slice(0, 3).join(' | '));
await browser.close();
if (fails.length){ console.log('✗ ' + fails.join('\n✗ ')); process.exit(1); }
console.log('✓ Écran d’accueil : tout est bon.');
