// Size, contrast and first screen of the help pages, measured on built pages.
//   node scripts/help/measure.mjs            the test build (run test-build.mjs first)
//   node scripts/help/measure.mjs dist       the public build
// Sizes: at 360 px, no horizontal scroll, text 16 px or more, tap target 44 px or more, contrast 4.5 to 1 or more.
// First screen: at 360 x 560 px the title, the recording card and step 1 of each tab page show with no scroll.
// The site footer is measured apart: the help pages use it as it is.
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launch, serve, testOut } from './browser.mjs';

const dist = process.argv[2] ? resolve(process.argv[2]) : join(testOut, 'dist');
const pagesOf = (folder) => ['fr/comment-ca-marche', 'en/how-it-works', 'pcm/how-it-works'].flatMap((base) =>
  readdirSync(join(folder, base), { recursive: true }).filter((f) => f.endsWith('index.html'))
    .map((f) => `/${base}/${f.slice(0, -'index.html'.length)}`));
const pages = pagesOf(dist);

const AUDIT = `(() => {
  // Any CSS colour (rgb, oklch, ...) as [r, g, b, a]: paint one pixel and read it.
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (s) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = s; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const over = (top, under) => under.map((v, i) => (i === 3 ? 1 : top[i] * top[3] + v * (1 - top[3])));
  const backgrounds = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage.includes('gradient')) {
        const stops = [...s.backgroundImage.matchAll(/rgba?\\([^)]+\\)/g)].map((m) => rgba(m[0]));
        return stops.map((stop) => layers.reduceRight((under, l) => over(l, under), stop));
      }
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return [layers.reduceRight((under, l) => over(l, under), [255, 255, 255, 1])];
  };
  const audit = (root) => {
    const out = { small: [], targets: [], contrast: [], texts: 0, controls: 0, min: 99 };
    for (const d of root.querySelectorAll('details')) d.open = true;
    const name = (e) => e.tagName.toLowerCase() + '.' + [...e.classList].join('.') + ' "' + e.textContent.trim().slice(0, 30) + '"';
    for (const e of root.querySelectorAll('*')) {
      if (!e.checkVisibility() || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const s = getComputedStyle(e);
      const fg = rgba(s.color);
      out.texts++;
      if (parseFloat(s.fontSize) < 16) out.small.push(s.fontSize + ' ' + name(e));
      for (const bg of backgrounds(e)) {
        const [a, b] = [lum(over(fg, bg)), lum(bg)].sort((x, y) => y - x);
        const ratio = (a + 0.05) / (b + 0.05);
        out.min = Math.min(out.min, ratio);
        if (ratio < 4.5) out.contrast.push(ratio.toFixed(2) + ' ' + name(e));
      }
    }
    for (const e of root.querySelectorAll('a, button, summary, input, select')) {
      if (!e.checkVisibility()) continue;
      // The link of the recording card is stretched over the card.
      const r = (e.classList.contains('help-rec-go') ? e.closest('.help-card') : e).getBoundingClientRect();
      const b = e.getBoundingClientRect();
      out.controls++;
      if (Math.min(r.width, r.height) < 43.5 || Math.min(b.width, b.height) < 43.5) out.targets.push(Math.round(b.width) + 'x' + Math.round(b.height) + ' ' + name(e));
    }
    return out;
  };
  const scroll = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  return { scroll, main: audit(document.querySelector('main')), footer: audit(document.querySelector('footer')) };
})()`;

const FOLD = `(() => {
  const bottom = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().bottom) : null; };
  return { title: bottom('.help-head h1'), card: bottom('.help-rec .help-card'), step: bottom('.help-steps li') };
})()`;

// Open the questions, then look for text that leaves the screen or its box, and for texts on top of each other.
const LARGE = `(() => {
  for (const d of document.querySelectorAll('main details')) d.open = !d.matches('.help-lang');
  const bad = [];
  const scroll = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (scroll > 0) bad.push('horizontal scroll ' + scroll + ' px');
  const texts = [];
  const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const e = n.parentElement;
    if (!n.textContent.trim() || !e.checkVisibility() || e.closest('.help-player, .help-lang ul')) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const name = e.tagName.toLowerCase() + ' "' + n.textContent.trim().slice(0, 25) + '"';
    for (const r of range.getClientRects()) {
      if (r.width < 1) continue;
      if (r.left < -0.5 || r.right > document.documentElement.clientWidth + 0.5) bad.push('off the screen: ' + name);
      for (let box = e; box; box = box.parentElement) {
        const s = getComputedStyle(box), b = box.getBoundingClientRect();
        const clips = s.overflow !== 'visible' || box.classList.contains('help-num') || box.classList.contains('help-btn');
        if (clips && (r.left < b.left - 0.5 || r.right > b.right + 0.5)) { bad.push('cut by its box: ' + name); break; }
      }
      texts.push({ n, name, r });
    }
  }
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i].r, b = texts[j].r;
      // Line boxes of text are taller than the letters: allow a quarter of the height.
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (texts[i].n !== texts[j].n && x > 1 && y > Math.min(a.height, b.height) / 4) bad.push('overlap: ' + texts[i].name + ' and ' + texts[j].name);
    }
  }
  // The open language list lies on top of the page on purpose: it must stay on the screen.
  const list = document.querySelector('.help-lang');
  if (list) {
    list.open = true;
    const r = list.querySelector('ul').getBoundingClientRect();
    if (r.left < -0.5 || r.right > document.documentElement.clientWidth + 0.5) bad.push('open language list off the screen: ' + Math.round(r.left) + ' to ' + Math.round(r.right) + ' px');
    list.open = false;
  }
  return { root: getComputedStyle(document.documentElement).fontSize, bad: [...new Set(bad)] };
})()`;

const server = await serve(dist, join(testOut, 'public'));
const browser = await launch();
let failures = 0;
const footer = { small: new Set(), targets: new Set(), contrast: new Set() };

console.log(`Sizes and contrast, ${pages.length} pages at 360 px, light and dark (all questions opened)`);
for (const dark of [false, true]) {
  const page = await browser.page({ width: 360, height: 640, dark });
  let texts = 0, controls = 0, min = 99;
  for (const path of pages) {
    await page.open(server.origin + path);
    const r = await page.run(AUDIT);
    texts += r.main.texts; controls += r.main.controls; min = Math.min(min, r.main.min);
    const bad = [...(r.scroll > 0 ? [`horizontal scroll ${r.scroll} px`] : []), ...r.main.small, ...r.main.targets, ...r.main.contrast];
    for (const k of Object.keys(footer)) for (const v of r.footer[k]) footer[k].add(v);
    if (bad.length) { failures += bad.length; console.log(`FAIL ${dark ? 'dark' : 'light'} ${path}\n  ${bad.join('\n  ')}`); }
  }
  console.log(`${dark ? 'dark ' : 'light'}: ${texts} texts, ${controls} controls, lowest contrast ${min.toFixed(2)} to 1`);
  await page.close();
}
console.log(`Sizes and contrast: ${failures ? `FAIL, ${failures} findings` : 'PASS (page content)'}`);
console.log('Site footer (existing component, not changed), findings:');
for (const [k, v] of Object.entries(footer)) console.log(`  ${k}: ${v.size}${v.size ? ` — ${[...v].slice(0, 4).join(' | ')}` : ''}`);

// The next two measures use the real texts with a recording on each page with steps (or the folder of the argument).
const realDist = process.argv[2] ? dist : join(testOut, 'dist-real');
const realServer = await serve(realDist, join(testOut, 'public'));
const realPages = pagesOf(realDist);
console.log('First screen, 360 x 560 px: bottom of the title, the recording card and step 1 (560 or less)');
const page = await browser.page({ width: 360, height: 560 });
let measured = 0;
for (const path of realPages) {
  await page.open(realServer.origin + path);
  const r = await page.run(FOLD);
  if (r.step === null) continue; // no steps
  measured++;
  const over = Math.max(r.step, r.card ?? 0) - 560;
  if (over > 0) failures++;
  console.log(`${over > 0 ? `FAIL ${over} px too low` : 'PASS'} ${path} title ${r.title}, card ${r.card ?? 'none'}, step 1 ${r.step}`);
}
console.log(`First screen: ${measured} pages with steps`);
await page.close();

// The reader sets the text size of the browser to 200 %: nothing overlaps, nothing is cut.
for (const [width, height] of [[360, 640], [768, 900], [1280, 900]]) {
  const large = await browser.page({ width, height });
  await large.call('Page.enable');
  await large.call('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  let found = 0;
  for (const path of realPages) {
    await large.open(realServer.origin + path);
    const r = await large.run(LARGE);
    if (r.root !== '32px') throw new Error(`text at 200 %: the root size is ${r.root}`);
    if (r.bad.length) { found += r.bad.length; console.log(`FAIL ${width} px, text at 200 % ${path}\n  ${r.bad.join('\n  ')}`); }
  }
  failures += found;
  console.log(`Text at 200 %, ${width} px, ${realPages.length} pages: ${found ? `FAIL, ${found} findings` : 'PASS'}`);
  await large.close();
}
realServer.close();

await browser.close();
server.close();
process.exit(failures ? 1 : 0);
