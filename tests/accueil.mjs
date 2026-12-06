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
const a = await st();                                   // (le chargement de la page a déjà pris un moment)
await page.waitForFunction(() => { const el = document.getElementById('splash'); return !el || el.classList.contains('name'); }, null, { timeout: 4000 });
await page.waitForTimeout(650); const b = await st();
await page.waitForTimeout(1800); const c = await st();
console.log('    ', JSON.stringify([a, b, c]));
if (!(a.logo && !a.nom)) fails.push('au début : le logo seul ' + JSON.stringify(a));
if (!(b.nom && !b.logo)) fails.push('ensuite : le nom seul ' + JSON.stringify(b));
if (c !== 'parti') fails.push('à la fin : l’écran d’accueil laisse place à la carte ' + JSON.stringify(c));
if (errs.length) fails.push('erreurs JS : ' + errs.slice(0, 3).join(' | '));
await browser.close();
if (fails.length){ console.log('✗ ' + fails.join('\n✗ ')); process.exit(1); }
console.log('✓ Écran d’accueil : tout est bon.');
