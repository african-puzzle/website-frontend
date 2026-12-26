// Pictures of the help pages from the test build: node scripts/help/shots.mjs <output folder>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launch, serve, testOut } from './browser.mjs';

const out = resolve(process.argv[2] ?? join(testOut, 'png'));
mkdirSync(out, { recursive: true });
const en = '/en/how-it-works/', fr = '/fr/comment-ca-marche/', pcm = '/pcm/how-it-works/';
const T = { start: en, tab: `${en}contacts/`, task: `${en}income-expenses/`, answers: `${en}problems/` };

const server = await serve(join(testOut, 'dist'), join(testOut, 'public'));
const browser = await launch();
const picture = async (name, url, options, { open = 0, full = true, footer = false } = {}) => {
  const page = await browser.page(options);
  await page.open(server.origin + url);
  if (open) await page.run(`[...document.querySelectorAll('.help-questions details')].slice(0, ${open}).forEach((d) => (d.open = true))`);
  // The footer is the existing one: left out of the pictures that are compared.
  if (!footer) await page.run(`document.querySelector('footer').style.display = 'none'; document.body.style.minHeight = '0'`);
  writeFileSync(join(out, `${name}.png`), await page.shot(full));
  await page.close();
};

for (const [code, url] of Object.entries(T)) {
  for (const dark of [false, true]) {
    await picture(`${code}-360-${dark ? 'dark' : 'light'}`, url, { width: 360, height: 800, dark }, { open: code === 'answers' ? 1 : 0 });
  }
}
for (const [lang, base] of Object.entries({ en, fr, pcm })) {
  const slug = { en: 'income-expenses', fr: 'revenus-et-depenses', pcm: 'income-expenses' }[lang];
  await picture(`H13-${lang}`, `${base}contacts/`, { width: 360 });
  await picture(`H12-${lang}`, `${base}${slug}/`, { width: 360 });
  for (const [tab, slugs] of Object.entries({ H3: ['album', 'album', 'album'], H5: ['appointments', 'rendez-vous', 'appointments'], H7: ['projects', 'programmes', 'projects'], H13: ['contacts', 'contacts', 'contacts'] })) {
    await picture(`first-screen-${tab}-${lang}`, `${base}${slugs[['en', 'fr', 'pcm'].indexOf(lang)]}/`, { width: 360, height: 560 }, { full: false });
  }
}
for (const [code, url] of [['wide-start', en], ['wide-tab', `${en}contacts/`], ['wide-task', `${en}income-expenses/`], ['wide-answers', `${en}problems/`]]) {
  await picture(code, url, { width: 1280, height: 900 }, { open: code === 'wide-answers' ? 1 : 0 });
}
await picture('footer-stays-H13-en', `${en}contacts/`, { width: 360 }, { footer: true });

// Whole pages with the site footer, the two notes, the narrowest wide screen.
for (const [code, url] of Object.entries(T)) await picture(`${code}-360-light-footer`, url, { width: 360 }, { open: code === 'answers' ? 1 : 0, footer: true });
for (const [code, url] of [['wide-start', en], ['wide-tab', `${en}contacts/`], ['wide-task', `${en}income-expenses/`], ['wide-answers', `${en}problems/`]]) {
  await picture(`${code}-footer`, url, { width: 1280, height: 900 }, { open: code === 'wide-answers' ? 1 : 0, footer: true });
}
await picture('wide-start-768', en, { width: 768, height: 900 }, { footer: true });
for (const dark of [false, true]) await picture(`notes-${dark ? 'dark' : 'light'}`, `${en}account/`, { width: 360, dark });
// The French tab page and task page with the most text.
const length = async (slug) => {
  const page = await browser.page({ width: 360 });
  await page.open(`${server.origin}${fr}${slug}/`);
  const n = await page.run(`document.querySelector('main').innerText.length`);
  await page.close();
  return [n, slug];
};
for (const [kind, slugs] of [['tab', ['album', 'rendez-vous', 'programmes', 'contacts']], ['task', ['revenus-et-depenses', 'compte']]]) {
  const [n, slug] = (await Promise.all(slugs.map(length))).sort((a, b) => b[0] - a[0])[0];
  await picture(`longest-fr-${kind}-${slug}`, `${fr}${slug}/`, { width: 360 }, { footer: true });
  console.log(`longest French ${kind} page: ${slug}, ${n} characters`);
}

await browser.close();
server.close();
console.log(`pictures: ${out}`);
