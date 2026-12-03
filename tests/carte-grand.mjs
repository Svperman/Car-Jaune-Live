// Car Jaune Live — test « carte en grand » (03/12) : sur téléphone, la carte prend tout l'écran,
// les boutons se cachent et reviennent 5 s quand on touche la carte ; le panneau du bas n'est qu'une languette.
// Usage : node tests/carte-grand.mjs  (après smoke.mjs qui crée _test.html, dossier servi sur http://localhost:8765)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const fails = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message));
await page.goto(BASE + '/_test.html?imm=1');
await page.waitForTimeout(2000);
await page.evaluate(() => document.querySelectorAll('[role=dialog]:not([hidden]), .sheet:not([hidden])').forEach(d => { if (d.id !== 'nearSheet') d.hidden = true; }));
const t = async (label, fn) => { try { const r = await fn(); if (r !== true) fails.push(label + ' : ' + r); else console.log('✓ ' + label); } catch(e){ fails.push(label + ' : ' + e.message.split('\n')[0]); } };
const state = () => page.evaluate(() => {
  const h = document.documentElement, hd = document.querySelector('header.top').getBoundingClientRect(), tb = document.querySelector('.tabs').getBoundingClientRect();
  const mc = document.getElementById('mapCard').getBoundingClientRect(), ctl = document.querySelector('#mapCard .leaflet-top .leaflet-control');
  return { imm: h.classList.contains('imm'), ui: h.classList.contains('ui'), hdBottom: Math.round(hd.bottom), tbTop: Math.round(tb.top), H: innerHeight,
    mapH: Math.round(mc.height), ctlOp: ctl ? +getComputedStyle(ctl).opacity : null, sheetH: Math.round(document.getElementById('nearSheet').getBoundingClientRect().height), snap: ns.snap };
});
await t('au départ : la carte prend tout l’écran, la liste n’est qu’une languette', async () => {
  const s = await state(); console.log('    ', JSON.stringify(s));
  return (s.imm && s.mapH >= s.H - 2 && s.snap === 'tab' && s.sheetH <= 40) || JSON.stringify(s);
});
await t('après quelques secondes : en-tête, onglets et boutons cachés', async () => {
  await page.waitForTimeout(6500);
  const s = await state(); console.log('    ', JSON.stringify(s));
  return (!s.ui && s.hdBottom <= 0 && s.tbTop >= s.H - 2 && s.ctlOp === 0) || JSON.stringify(s);
});
await t('je touche la carte : tout revient… puis repart 5 s après', async () => {
  await page.mouse.click(200, 400); await page.waitForTimeout(450);
  const a = await state();
  await page.waitForTimeout(5600);
  const b = await state(); console.log('    ', JSON.stringify([a, b]));
  return (a.ui && a.hdBottom > 30 && a.tbTop < a.H - 40 && a.ctlOp === 1 && !b.ui && b.hdBottom <= 0) || JSON.stringify([a, b]);
});
await t('je retouche la carte pendant que les boutons sont là : ils disparaissent tout de suite', async () => {
  await page.mouse.click(200, 400); await page.waitForTimeout(450); const a = await state();
  await page.mouse.click(220, 420); await page.waitForTimeout(450); const b = await state();
  console.log('    ', JSON.stringify([a.ui, b.ui, b.hdBottom]));
  return (a.ui && !b.ui && b.hdBottom <= 0) || JSON.stringify([a, b]);
});
await t('les onglets restent utilisables quand ils sont là', async () => {
  await page.mouse.click(200, 400); await page.waitForTimeout(400);
  await page.click('.tab[data-view="board"]'); await page.waitForTimeout(400);
  const v = await page.evaluate('view'); await page.click('.tab[data-view="map"]').catch(() => page.evaluate("setView('map')")); await page.waitForTimeout(300);
  return v === 'board' || v;
});
await t('tirer la languette vers le haut ouvre la liste', async () => {
  await page.waitForTimeout(5600);
  const g = await page.locator('#nsGrab').boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2 - i * 35);
  await page.mouse.up(); await page.waitForTimeout(400);
  const s = await state(); console.log('    ', JSON.stringify(s));
  return (s.snap !== 'tab' && s.sheetH > 150) || JSON.stringify(s);
});
await t('réglage « Carte en grand » éteint : tout redevient comme avant', async () => {
  const r = await page.evaluate(() => { const c = document.getElementById('immOn'); c.checked = false; c.dispatchEvent(new Event('change')); return 1; });
  await page.waitForTimeout(500);
  const s = await state(); console.log('    ', JSON.stringify(s));
  await page.evaluate(() => { localStorage.removeItem('cj_imm'); });
  return (!s.imm && s.ui && s.hdBottom > 30 && s.mapH < s.H - 60) || JSON.stringify(s);
});
if (errs.length) fails.push('erreurs JS : ' + errs.slice(0, 3).join(' | '));
await browser.close();
if (fails.length){ console.log('✗ ' + fails.join('\n✗ ')); process.exit(1); }
console.log('✓ Carte en grand : tout est bon.');
