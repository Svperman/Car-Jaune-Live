// Car Jaune Live — test « pas d'écran blanc » (06/12) : la page gardée sur le téléphone s'ouvre tout de suite,
// même quand le réseau traîne ; la nouvelle version est gardée en arrière-plan pour l'ouverture suivante.
// Usage : node tests/sw-ouverture.mjs  (dossier servi sur http://localhost:8765)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, rmSync, symlinkSync, copyFileSync } from 'node:fs';
// copie de l'appli dans _swtest/ (on y publie une « nouvelle version » sans toucher au vrai index.html)
rmSync('_swtest', { recursive: true, force: true }); mkdirSync('_swtest');
['index.html', 'sw.js', 'manifest.webmanifest'].forEach(f => copyFileSync(f, '_swtest/' + f));
['lib', 'icons', 'data'].forEach(d => symlinkSync('../' + d, '_swtest/' + d));
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const fails = [];
const t = async (label, fn) => { try { const r = await fn(); if (r !== true) fails.push(label + ' : ' + r); else console.log('✓ ' + label); } catch(e){ fails.push(label + ' : ' + e.message.split('\n')[0]); } };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.route(/script\.google|zenbus|pysae|transport\.data\.gouv|overpass|api-adresse|openfreemap|arcgisonline|fonts\.g/, r => r.abort());
const page = await ctx.newPage();
const build = async () => { await page.waitForFunction(() => typeof APP_BUILD === 'string', null, { timeout: 5000 }).catch(() => {}); return page.evaluate(() => typeof APP_BUILD === 'string' ? APP_BUILD : null); };
await page.goto(BASE + '/_swtest/');
await page.evaluate(async () => { await navigator.serviceWorker.ready; });
await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 });
const v0 = await build();
// le réseau devient très lent et une nouvelle version est publiée
writeFileSync('_swtest/index.html', readFileSync('index.html', 'utf8').replace(/const APP_BUILD = '[^']*'/, "const APP_BUILD = 'NOUVELLE'"));
let served = 0;
await ctx.route(u => /\/_swtest\/(index\.html)?$/.test(new URL(u).pathname), async r => { served++; await new Promise(x => setTimeout(x, 4000)); r.continue(); });   // (réseau lent, quand l'outil de test peut le simuler)
await t('réseau lent : la page gardée s’ouvre tout de suite (pas d’attente, pas d’écran blanc)', async () => {
  const t0 = Date.now(); await page.reload({ waitUntil: 'domcontentloaded' }); const ms = Date.now() - t0;
  const b = await build(); console.log('     ouverte en', ms, 'ms · version', b);
  return (ms < 2000 && b === v0) || JSON.stringify({ ms, b, v0 });
});
await t('la nouvelle version est gardée en arrière-plan et s’ouvre la fois suivante', async () => {
  await page.waitForTimeout(5000);
  rmSync('_swtest/index.html');                                    // hors ligne / page disparue : seule la copie gardée peut s'ouvrir
  await page.reload({ waitUntil: 'domcontentloaded' });
  const b = await build(); console.log('     version', b, '· téléchargements', served);
  return b === 'NOUVELLE' || JSON.stringify({ b, served });
});
await browser.close();
rmSync('_swtest', { recursive: true, force: true });
if (fails.length){ console.log('✗ ' + fails.join('\n✗ ')); process.exit(1); }
console.log('✓ Ouverture sans attente : tout est bon.');
