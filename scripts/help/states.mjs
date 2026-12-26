// The recording states of the help pages, on the test build and the public build.
//   node scripts/help/states.mjs [folder for pictures]     (run test-build.mjs and `astro build` first)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launch, root, serve, sleep, testOut } from './browser.mjs';

const out = resolve(process.argv[2] ?? join(testOut, 'png'));
mkdirSync(out, { recursive: true });
const server = await serve(join(testOut, 'dist'), join(testOut, 'public'));
const publicSite = await serve(join(root, 'dist'));
const browser = await launch();
let failures = 0;
const check = (ok, text) => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${text}`);
};
const H13 = '/en/how-it-works/contacts/';
const open = async (path, options, origin = server.origin) => {
  const page = await browser.page(options);
  await page.open(origin + path);
  return page;
};
const save = async (page, name) => writeFileSync(join(out, `${name}.png`), await page.shot(false));
const state = (page) => page.run(`(() => {
  const q = (s) => document.querySelector(s);
  const v = q('video');
  const seen = (s) => !!q(s)?.checkVisibility();
  return {
    videos: document.querySelectorAll('video').length, poster: seen('.help-poster'), stop: seen('.help-rec-stop'),
    loading: seen('.help-card-loading') ? q('.help-card-loading').textContent.trim() : null,
    error: seen('.help-card-error') ? q('.help-card-error').textContent.replace(/\\s+/g, ' ').trim() : null,
    full: !!document.fullscreenElement?.classList.contains('help-rec'),
    playing: !!v && !v.paused && v.currentTime > 0,
    height: v ? Math.round(v.getBoundingClientRect().height) : 0, screen: innerHeight,
    focus: document.activeElement?.tagName === 'VIDEO' ? 'VIDEO' : (document.activeElement?.className ?? ''),
  };
})()`);
const until = async (page, test) => {
  for (let i = 0; i < 100; i++) {
    const s = await state(page);
    if (test(s)) return s;
    await sleep(100);
  }
  return state(page);
};
const media = (page) => page.requests.filter((u) => u.includes('help/recordings')).map((u) => u.split('/').pop());

// Before the tap: before the tap, only the poster.
let page = await open(H13);
await sleep(1000);
check(media(page).join() === 'sample-help.webp' && (await state(page)).videos === 0,
  `Before the tap: recording requests = [${media(page)}], no <video> element`);
check(page.requests.every((u) => u.startsWith(server.origin) || u.startsWith('data:')),
  `Before the tap: no outside host: ${page.requests.length} requests, all from the site`);
check((await page.run('document.cookie')) === '', 'Before the tap: no cookie');
const label = await page.run(`document.querySelector('.help-rec-go').getAttribute('aria-label')`);
check(label === 'Watch: add a contact', `Before the tap: the button name for a screen reader is "${label}"`);
await save(page, 'before-tap');

// Playing: a tap on the picture (any part of the card) loads the file and opens full screen.
await page.tap('.help-poster');
let s = await until(page, (x) => x.playing && x.full);
check(media(page).includes('sample-help.mp4'), 'Playing: the file loads after the tap');
check(s.full && s.playing, `Playing: full screen ${s.full}, playing ${s.playing}`);
const fit = () => page.run(`(() => { const v = document.querySelector('video'); return [v.clientHeight, innerHeight, getComputedStyle(v).objectFit]; })()`);
let f = await fit();
check(f[0] === f[1] && f[2] === 'contain', `Playing: fits the height: video ${f[0]} px, screen ${f[1]} px, ${f[2]}`);
await save(page, 'full-screen');
await page.run('document.exitFullscreen()');
s = await until(page, (x) => !x.videos);
check(!s.videos && s.poster, 'Playing: leaving full screen goes back to the steps');
await page.tap('.help-poster');
s = await until(page, (x) => x.playing && x.full);
await page.tap('.help-rec-close');
s = await until(page, (x) => !x.videos);
check(!s.videos && s.poster && !s.full && s.focus.includes('help-rec-go'), 'Playing: the cross closes, full screen ends, focus back');
await page.close();

// The first frame comes after 8 seconds: full screen was asked in the tap, so it holds.
server.delayVideo(8000);
page = await open(H13);
const t0 = Date.now();
await page.tap('.help-rec-go');
await sleep(6000);
s = await state(page);
check(s.full && s.stop && s.loading !== null && !s.playing, `Late frame, 6 s after the tap: full screen ${s.full}, Stop ${s.stop}, "${s.loading}"`);
await save(page, 'loading');
s = await until(page, (x) => x.playing);
f = await fit();
check(s.playing && s.full && f[0] === f[1], `Late frame, plays after ${((Date.now() - t0) / 1000).toFixed(1)} s: full screen ${s.full}, video ${f[0]} of ${f[1]} px`);
await page.close();

// Stop in full screen.
page = await open(H13);
await page.tap('.help-rec-go');
await sleep(500);
await page.tap('.help-rec-stop');
s = await until(page, (x) => !x.videos && !x.full);
check(!s.videos && !s.full && !s.stop && s.poster, 'Loading: Stop removes the video, ends full screen, goes back to the card');
await page.close();

// Full screen refused: loading in the page, then the video in the page at most 80 % of the screen height.
page = await open(H13);
await page.run(`Element.prototype.requestFullscreen = () => Promise.reject(new Error('refused'))`);
server.delayVideo(2000);
await page.tap('.help-rec-go');
await sleep(800);
s = await state(page);
check(s.stop && !s.full && /^Loading: \d\.\d of 0\.8 MB$/.test(s.loading ?? ''), `Loading: in the page: "${s.loading}", Stop shows`);
await save(page, 'loading-in-page');
s = await until(page, (x) => x.playing);
check(s.playing && !s.full && s.height <= s.screen * 0.8 + 1, `Playing: refused full screen: in the page, ${s.height} px of ${s.screen} px`);
await save(page, 'playing-in-page');
await page.tap('.help-rec-close');
s = await until(page, (x) => !x.videos);
check(!s.videos && s.poster && s.focus.includes('help-rec-go'), 'Playing: Close removes the video and gives the focus back');
await page.close();

// iPhone Safari, imitated: no full screen for an element, webkitEnterFullscreen on the video.
page = await open(H13);
await page.run(`window.calls = []; Element.prototype.requestFullscreen = undefined; HTMLVideoElement.prototype.requestFullscreen = undefined;
  HTMLVideoElement.prototype.webkitEnterFullscreen = function () { window.calls.push(this.readyState); }`);
await page.tap('.help-rec-go');
await sleep(800);
s = await state(page);
const early = await page.run('window.calls.length');
check(s.stop && early === 0, `iPhone imitation: the card loads in the page with Stop, ${early} full screen calls before metadata`);
s = await until(page, (x) => x.playing);
const calls = await page.run('window.calls');
check(calls.length === 1 && calls[0] >= 1, `iPhone imitation: webkitEnterFullscreen called ${calls.length} time, readyState ${calls[0]} (1 or more = metadata)`);
server.delayVideo(0);
await page.close();

// The browser refuses to play. The focus goes to the video and its controls.
page = await open(H13);
await page.run(`HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('no', 'NotAllowedError'))`);
await page.tap('.help-rec-go');
s = await until(page, (x) => x.focus === 'VIDEO');
check(s.focus === 'VIDEO' && !s.stop && (await page.run(`document.querySelector('video').controls`)), `Refused play: focus on ${s.focus}, controls on`);
await page.close();

// While the card loads, Tab does not reach the video and its Close button, which are out of view.
page = await open(H13);
await page.run(`for (const t of ['canplay', 'playing', 'pause']) document.addEventListener(t, (e) => e.stopImmediatePropagation(), true)`); // hold the loading state
await page.tap('.help-rec-go');
s = await until(page, (x) => x.stop);
const reached = [];
for (let i = 0; i < 6; i++) {
  await page.key('Tab', 'Tab', 9);
  reached.push(await page.run(`!!document.activeElement.closest('.help-player')`));
}
s = await state(page);
check(s.stop && s.videos === 1 && !reached.includes(true), `Loading: ${reached.length} Tab presses, ${reached.filter(Boolean).length} stops on the hidden video or Close`);
await page.close();

// The browser pauses the video that it cannot see: play() resolves, pause() follows, "playing" never comes.
// The second run holds "canplay" back too, and only the pause is left.
for (const held of [false, true]) {
  page = await open(H13);
  await page.run(`window.asked = 0; const real = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      window.asked++;
      if (!this.closest('.help-player-waiting')) return real.call(this);
      setTimeout(() => { this.pause(); this.dispatchEvent(new Event('pause')); }, 500);
      return Promise.resolve();
    };
    if (${held}) document.addEventListener('canplay', (e) => e.stopImmediatePropagation(), true)`);
  await page.tap('.help-rec-go');
  s = await until(page, (x) => x.playing);
  const seen = await page.run(`(() => { const v = document.querySelector('video'); const r = v.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), waiting: !!v.closest('.help-player-waiting'), controls: v.controls, asked: window.asked }; })()`);
  check(s.playing && s.full && !s.stop && !seen.waiting && seen.w > 100 && seen.controls && s.focus === 'VIDEO',
    `Hidden video paused${held ? ', no canplay' : ''}: video ${seen.w} x ${seen.h} px, playing ${s.playing}, full screen ${s.full}, play asked ${seen.asked} times`);
  await page.close();
}

// Slow data, with real progress numbers.
page = await open(H13);
await page.call('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 40_000, uploadThroughput: 40_000 });
await page.run(`for (const t of ['canplay', 'playing']) document.addEventListener(t, (e) => e.stopImmediatePropagation(), true)`); // hold the loading state
await page.tap('.help-rec-go');
s = await until(page, (x) => x.loading && !x.loading.startsWith('Loading: 0.0'));
check(s.stop && /^Loading: \d\.\d of 0\.8 MB$/.test(s.loading ?? ''), `Loading: slow data: "${s.loading}"`);
await page.close();

// Load failed: the file does not load. The steps stay. Try again works.
page = await open(H13);
await page.call('Network.setBlockedURLs', { urls: ['*sample-help.mp4'] });
await page.tap('.help-rec-go');
s = await until(page, (x) => x.error && !x.full); // full screen ends a moment after the message
check(!!s.error && !s.full && (await page.run(`document.querySelector('.help-steps').checkVisibility()`)), `Load failed: "${s.error}"; steps show`);
await save(page, 'did-not-load');
await page.call('Network.setBlockedURLs', { urls: [] });
await page.tap('.help-rec-retry');
s = await until(page, (x) => x.playing);
check(s.playing && !s.error, 'Load failed: Try again plays the recording');
await page.close();

// Own language only, and no recording.
page = await open('/pcm/how-it-works/contacts/');
check(!(await page.run("!!document.querySelector('.help-rec')")), 'Own language only: pcm with no Pidgin recording shows no card');
await save(page, 'own-language-only');
await page.close();
page = await open(H13, {}, publicSite.origin);
check(await page.run(`!document.querySelector('.help-rec, .help-aside, video') && !!document.querySelector('.help-steps')`),
  'No recording: public build, no recording: no card, no empty field, steps present');
await save(page, 'no-recording');
await page.close();

// Keyboard: Tab reaches the button, Enter starts, Escape closes.
page = await open(H13);
await page.run(`Element.prototype.requestFullscreen = () => Promise.reject(new Error('refused'))`);
let tabs = 0;
while (tabs < 8 && !(await page.run(`document.activeElement.classList.contains('help-rec-go')`))) {
  await page.key('Tab', 'Tab', 9);
  tabs++;
}
await page.key('Enter', 'Enter', 13);
s = await until(page, (x) => x.playing);
check(s.playing, `Keyboard: ${tabs} Tab presses, Enter plays`);
await page.key('Escape', 'Escape', 27);
s = await until(page, (x) => !x.videos);
check(!s.videos && s.focus.includes('help-rec-go'), 'Keyboard: Escape closes, focus back on the button');
await page.close();

// Reduced motion: the help pages have no animation and no transition of their own.
page = await open(H13);
const moving = await page.run(`[...document.querySelectorAll('main *')].filter((e) => { const s = getComputedStyle(e); return s.animationName !== 'none' || parseFloat(s.transitionDuration) > 0; }).length`);
check(moving === 0, `Reduced motion: ${moving} elements with animation or transition; nothing plays before a tap`);
await page.close();

// Wide: the recording plays in the page, 300 x 667, and stays in view.
page = await open(H13, { width: 1280, height: 900 });
await page.tap('.help-rec-go');
s = await until(page, (x) => x.playing);
const box = await page.run(`(() => { scrollTo({ top: 200, behavior: 'instant' }); const r = document.querySelector('video').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.top)]; })()`);
check(!s.full && box[0] === 300 && box[1] === 667 && box[2] === 16, `Wide: in the page ${box[0]} x ${box[1]} px; after a scroll its top is at ${box[2]} px`);
await save(page, 'wide-playing');
await page.close();

// A wide screen: 300 x 667 where it fits, else 80 % of the height, with Close in view. No touch: in the page.
for (const [width, height, touch] of [[1366, 768, false], [1024, 600, false], [915, 412, false], [915, 412, true], [1024, 768, true]]) {
  page = await open(H13, { width, height });
  if (touch) {
    await page.call('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.call('Emulation.setEmitTouchEventsForMouse', { enabled: false });
    await page.open(server.origin + H13);
  }
  await page.tap('.help-rec-go');
  s = await until(page, (x) => x.playing);
  await sleep(500);
  const at = () => page.run(`(() => { const v = document.querySelector('video').getBoundingClientRect(); const c = document.querySelector('.help-rec-close').getBoundingClientRect();
    return { w: Math.round(v.width), h: Math.round(v.height), top: Math.round(v.top), close: Math.round(c.bottom), closeTop: Math.round(c.top), coarse: matchMedia('(pointer: coarse)').matches }; })()`);
  const first = await at();
  await save(page, `wide-${width}x${height}${touch ? '-touch' : ''}`);
  const name = `${width} x ${height}${touch ? ' touch' : ''}`;
  if (touch && height <= 500) {
    check(first.coarse && s.full && first.h === height && first.closeTop >= 0 && first.close <= height, `${name}: full screen ${s.full}, video ${first.w} x ${first.h} px, Close ${first.closeTop} to ${first.close}`);
  } else {
    await page.run(`scrollTo({ top: 200, behavior: 'instant' })`);
    const after = await at();
    const want = height >= 740 ? 667 : Math.round(height * 0.8);
    check(!s.full && Math.abs(first.h - want) <= 1 && first.close <= height && after.close <= height && after.top >= 0,
      `${name}: in the page ${first.w} x ${first.h} px, Close ends at ${first.close} (at the tap) and ${after.close} (after a scroll) of ${height}`);
  }
  await page.close();
}

// The language list closes on Escape, with the focus back on its button, and on a tap outside it.
page = await open(H13);
const listOpen = () => page.run(`document.querySelector('.help-lang').open`);
await page.tap('.help-lang summary');
const opened = await listOpen();
await page.key('Escape', 'Escape', 27);
check(opened && !(await listOpen()) && (await page.run(`document.activeElement.matches('.help-lang summary')`)), 'Language list: Escape closes it, focus back on its button');
await page.tap('.help-lang summary');
await page.tap('.help-head h1');
check(!(await listOpen()), 'Language list: a tap outside closes it');
await page.close();
page = await open(H13, { js: false });
await page.tap('.help-lang summary');
const withoutScript = await page.run(`document.querySelector('.help-lang').open`);
await page.tap('.help-lang summary');
check(withoutScript && !(await page.run(`document.querySelector('.help-lang').open`)), 'Language list, JavaScript off: its button opens and closes it');
await page.close();

// JavaScript off: texts, steps and a link to the file.
const h13Steps = JSON.parse(readFileSync(join(root, 'src/content/help/en/h13.json'), 'utf8')).tasks.reduce((n, t) => n + t.steps.length, 0);
page = await open(H13, { js: false });
const plain = await page.run(`({ steps: document.querySelectorAll('.help-steps li').length, result: !!document.querySelector('.help-steps + .help-result')?.checkVisibility(), href: document.querySelector('.help-rec-go').getAttribute('href'), extra: [...document.querySelectorAll('.help-rec-stop, .help-card-error, .help-player')].filter((e) => e.checkVisibility()).length })`);
check(plain.steps === h13Steps && plain.result && plain.href.endsWith('.mp4') && plain.extra === 0, `JavaScript off: ${plain.steps} step rows, result shows ${plain.result}, link ${plain.href}`);
await page.tap('.help-poster');
await sleep(1500);
check(page.requests.some((u) => u.endsWith('.mp4')), 'JavaScript off: a tap on the card opens the file');
await page.close();

// A query does not change the page.
for (const base of ['/en/how-it-works/contacts/', '/fr/comment-ca-marche/contacts/', '/pcm/how-it-works/income-expenses/']) {
  const seen = [];
  for (const q of ['', '?lang=wolof', '?lang=french']) {
    const p = await open(base + q, {}, publicSite.origin);
    seen.push(await p.run('document.body.innerText + document.documentElement.lang'));
    await p.close();
  }
  check(seen[0].length > 200 && seen[1] === seen[0] && seen[2] === seen[0], `Query: ${base} is the same with ?lang=wolof and ?lang=french`);
}

await browser.close();
server.close();
publicSite.close();
console.log(failures ? `FAIL: ${failures}` : 'all states PASS');
process.exit(failures ? 1 : 0);
