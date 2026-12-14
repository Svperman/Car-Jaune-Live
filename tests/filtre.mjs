// Car Jaune Live — test du filtre de lignes (14/12 : « je ne vois que le E2 ») : la barre du haut dit clairement
// que les autres cars sont cachés, et « Voir tous les cars » les remet.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const fails = [];
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(BASE + '/_test.html'); await page.waitForTimeout(2500);
await page.evaluate("backOpen().forEach(id => document.getElementById(id).hidden = true); setView('map'); 1");
const r = await page.evaluate(async () => {
  const all = vehicles.map(v => v.routeId), one = Object.keys(S.routes).find(r => !all.includes(r));   // une autre ligne que celle des cars en route
  selected = new Set([one]); savePrefs(); drawShapes(true); render(); await new Promise(r => setTimeout(r, 300));
  const bar = document.getElementById('focusBar'), txt = bar.hidden ? '' : bar.textContent, shown1 = markers.size;
  bar.querySelector('[data-focus="clear"]').click(); await new Promise(r => setTimeout(r, 300));
  return { routes: [...new Set(all)].length, txt, shown1, shown2: markers.size, sel: selected.size, saved: JSON.parse(localStorage.getItem('cj_prefs')).sel.length };
});
console.log('    ', JSON.stringify(r));
if (!(/Seulement/.test(r.txt) && /Voir tous les cars/.test(r.txt))) fails.push('la barre doit dire que le filtre cache les autres cars ' + JSON.stringify(r));
if (!(r.sel === 0 && r.saved === 0 && r.shown2 > r.shown1)) fails.push('« Voir tous les cars » doit remettre tous les cars ' + JSON.stringify(r));
if (errs.length) fails.push('erreurs JS : ' + errs.slice(0, 3).join(' | '));
await browser.close();
if (fails.length){ console.log('✗ ' + fails.join('\n✗ ')); process.exit(1); }
console.log('✓ Filtre de lignes : tout est bon.');
