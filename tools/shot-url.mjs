// Photographier une page web (téléphone) et lister ce qu'elle affiche — pour s'inspirer d'une interface.
// Usage : node tools/shot-url.mjs <url> <fichier.png>
import { chromium } from 'playwright';
const [url, out] = process.argv.slice(2);
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, geolocation: { latitude: -21.0094, longitude: 55.2697 }, permissions: ['geolocation'], locale: 'fr-FR' })).newPage();
await p.goto(url, { waitUntil: 'load', timeout: 60000 }).catch(e => console.log('goto', e.message));
await p.waitForTimeout(8000);
await p.screenshot({ path: out });
console.log('TEXTE', (await p.evaluate('document.body.innerText')).slice(0, 2500).replace(/\n+/g, ' | '));
const els = await p.evaluate(`[...document.querySelectorAll('button, a, [role=button], input')].slice(0, 40).map(e => (e.tagName + ':' + (e.innerText || e.getAttribute('aria-label') || e.placeholder || '').trim()).slice(0, 50))`);
console.log('BOUTONS', els.join(' || '));
// une ligne ouverte (ex. la 1) puis la carte
const l = p.locator('a', { hasText: /^1$/ }).first(); await l.click({ timeout: 5000 }).catch(() => p.mouse.click(60, 200)); await p.waitForTimeout(6000);
await p.screenshot({ path: out.replace('.png', '-2.png') });
console.log('TEXTE2', (await p.evaluate('document.body.innerText')).slice(0, 1500).replace(/\n+/g, ' | '));
await p.mouse.click(195, 500).catch(() => {}); await p.waitForTimeout(4000); await p.screenshot({ path: out.replace('.png', '-3.png') });
console.log('TEXTE3', (await p.evaluate('document.body.innerText')).slice(0, 800).replace(/\n+/g, ' | '));
await b.close();
