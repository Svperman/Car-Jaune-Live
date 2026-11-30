// Photographier une page web (téléphone) et lister ce qu'elle affiche — pour s'inspirer d'une interface.
// Usage : node tools/shot-url.mjs <url> <fichier.png>
import { chromium } from 'playwright';
const [url, out] = process.argv.slice(2);
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, geolocation: { latitude: -21.0094, longitude: 55.2697 }, permissions: ['geolocation'], locale: 'fr-FR' })).newPage();
await p.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(e => console.log('goto', e.message));
await p.waitForTimeout(8000);
await p.screenshot({ path: out });
console.log('TEXTE', (await p.evaluate('document.body.innerText')).slice(0, 2500).replace(/\n+/g, ' | '));
const els = await p.evaluate(`[...document.querySelectorAll('button, a, [role=button], input')].slice(0, 40).map(e => (e.tagName + ':' + (e.innerText || e.getAttribute('aria-label') || e.placeholder || '').trim()).slice(0, 50))`);
console.log('BOUTONS', els.join(' || '));
await p.mouse.click(195, 300).catch(() => {}); await p.waitForTimeout(2500); await p.screenshot({ path: out.replace('.png', '-2.png') });
await b.close();
