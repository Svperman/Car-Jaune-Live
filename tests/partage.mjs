// Car Jaune Live — référencement et partage : balises Open Graph, titre qui suit la vue, bouton Partager d'un arrêt,
// lien direct ?arret=, impression propre.  Usage : node tests/partage.mjs (après smoke.mjs, dossier servi sur :8765)
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const fails = [];
const t = async (label, fn) => { try { const r = await fn(); if (r === true) console.log('✓ ' + label); else { fails.push(label); console.log('✗ ' + label + ' : ' + r); } } catch(e){ fails.push(label); console.log('✗ ' + label + ' : ' + e.message.split('\n')[0]); } };

await t('robots.txt et sitemap.xml présents et cohérents', () => {
  const r = readFileSync('robots.txt', 'utf8'), m = readFileSync('sitemap.xml', 'utf8');
  return (/Sitemap: https:\/\/svperman\.github\.io\/Car-Jaune-Live\/sitemap\.xml/.test(r) && /Disallow: \/_test\.html/.test(r) && /<loc>https:\/\/svperman\.github\.io\/Car-Jaune-Live\/<\/loc>/.test(m)) || 'contenu inattendu';
});
await t('balises Open Graph + image 1200×630', () => {
  const h = readFileSync('index.html', 'utf8');
  const need = ['og:title', 'og:description', 'og:image', 'og:url', 'twitter:card', 'name="description"', 'rel="canonical"'];
  const miss = need.filter(k => !h.includes(k));
  return (!miss.length && existsSync('icons/og-image.png')) || 'manque : ' + miss.join(', ');
});

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
await ctx.addInitScript(() => { window.__shared = null; navigator.share = d => { window.__shared = d; return Promise.resolve(); }; });
const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(BASE + '/_test.html?arret=' + encodeURIComponent('Gare de St-Denis')); await page.waitForTimeout(3500);

await t('lien ?arret= : ouvre directement les horaires de cet arrêt', async () => {
  const r = await page.evaluate('[view, board.group && board.group.name, location.search]');
  return (r[0] === 'board' && r[1] === 'Gare de St-Denis' && r[2] === '') || JSON.stringify(r);
});
await t('titre de l’onglet : suit l’arrêt affiché, puis la carte', async () => {
  const a = await page.evaluate('updateTitle(); document.title');
  const b = await page.evaluate("setView('map'); document.title");
  await page.evaluate("setView('board'); 1");
  return (/^Gare de St-Denis · prochains passages · Car Jaune Live$/.test(a) && /^Carte en direct · Car Jaune Live$/.test(b)) || JSON.stringify([a, b]);
});
await t('📤 Partager : nom de l’arrêt, prochains passages et lien direct', async () => {
  await page.evaluate("renderBoard(); document.querySelector('[data-share-stop]').click(); 1"); await page.waitForTimeout(400);
  const d = await page.evaluate('window.__shared');
  return (d && /Gare de St-Denis/.test(d.text) && /\d{1,2}:\d{2}/.test(d.text) && /\?arret=Gare%20de%20St-Denis$/.test(d.url)) || JSON.stringify(d);
});
await t('impression : ni barre d’onglets, ni boutons, ni carte', async () => {
  await page.emulateMedia({ media: 'print' });
  const r = await page.evaluate(`[getComputedStyle(document.querySelector('.tabs')).display, getComputedStyle(document.querySelector('[data-share-stop]')).display, getComputedStyle(document.querySelector('#boardCard')).display, getComputedStyle(document.querySelector('#view-map') || document.body).display, [...document.querySelectorAll('.view')].filter(v => getComputedStyle(v).display !== 'none').map(v => v.id).join(',')]`);
  await page.emulateMedia({ media: 'screen' });
  return (r[0] === 'none' && r[1] === 'none' && r[2] !== 'none' && r[3] === 'none' && r[4] === 'view-board') || JSON.stringify(r);   // seule la vue ouverte s'imprime
});
await t('aucune erreur JavaScript', async () => errs.length === 0 || errs.join(' | '));
await browser.close();
if (fails.length){ console.log(`✗ ${fails.length} problème(s)`); process.exit(1); }
console.log('✓ Référencement et partage : tout est bon');
