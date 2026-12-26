// Builds the site with the test content of test/help/ and grey sample recordings. Not the public build.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, 'node_modules/.cache/help-test');
const content = `${out}/content`;
const media = `${out}/public/help/recordings`;

rmSync(out, { recursive: true, force: true });
mkdirSync(media, { recursive: true });
cpSync(`${root}/src/content/help`, content, { recursive: true });
cpSync(`${root}/test/help/content`, content, { recursive: true });
// The test content keeps H17 as a page that is not built, for the link check below.
for (const lang of ['fr', 'en', 'pcm']) {
  const file = `${content}/${lang}/h17.json`;
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), built: false }, null, 2));
}
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
// Plain grey field, 540 x 1200, with a moving bar. No app picture.
ffmpeg(
  '-f', 'lavfi', '-i', 'color=c=0x8a8a8a:s=540x1200:r=24:d=15',
  '-f', 'lavfi', '-i', 'color=c=0x444444:s=540x60:r=24:d=15',
  '-filter_complex', "[0][1]overlay=y='mod(t*140,1200)'", '-an',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast',
  '-b:v', '430k', '-minrate', '430k', '-maxrate', '430k', '-bufsize', '430k', '-x264-params', 'nal-hrd=cbr',
  '-movflags', '+faststart', `${media}/sample-help.mp4`,
);
ffmpeg('-f', 'lavfi', '-i', 'color=c=0xbdbdbd:s=540x1200', '-frames:v', '1', `${media}/sample-help.webp`);

// H13 and H12 have no Pidgin recording. H3, H5, H7, H18 have the 3 languages.
const rows = [['H13', 'en'], ['H13', 'fr'], ['H12', 'en'], ['H12', 'fr']];
for (const page of ['H3', 'H5', 'H7', 'H18']) for (const lang of ['fr', 'en', 'pcm']) rows.push([page, lang]);
const recordings = rows.map(([page, lang]) => ({
  page, lang, date: '2026-12-25', seconds: 15,
  bytes: statSync(`${media}/sample-help.mp4`).size,
  file: '/help/recordings/sample-help.mp4',
  poster: '/help/recordings/sample-help.webp',
}));
writeFileSync(`${content}/recordings.json`, JSON.stringify({ recordings }, null, 2));

const build = (from, to) => execFileSync(`${root}/node_modules/.bin/astro`, ['build', '--force', '--outDir', to], {
  cwd: root,
  env: { ...process.env, HELP_CONTENT: from },
  stdio: ['ignore', 'ignore', 'inherit'],
});
build(content, `${out}/dist`);
// A page with "built": false gets no link: the start page and the problems page list H17, which is not built.
const json = (file) => JSON.parse(readFileSync(`${content}/${file}`, 'utf8'));
for (const [lang, base] of [['fr', 'comment-ca-marche'], ['en', 'how-it-works'], ['pcm', 'how-it-works']]) {
  const draft = json(`${lang}/h17.json`);
  for (const code of ['h1', 'h18']) {
    const page = json(`${lang}/${code}.json`);
    if (![...page.tiles, ...page.links, ...page.questions].some((x) => x.page === 'H17')) {
      throw new Error(`test build: ${lang}/${code}.json has no link to H17, so the check below proves nothing.`);
    }
    const html = readFileSync(`${out}/dist/${lang}/${base}/${page.slug ? `${page.slug}/` : ''}index.html`, 'utf8');
    if (html.includes(`/${lang}/${base}/${draft.slug}/`)) throw new Error(`test build: ${lang} ${code} links to H17, a page that is not built.`);
  }
}
// A page description is plain text: the French Album lead has a bold label.
for (const file of readdirSync(`${out}/dist`, { recursive: true }).filter((f) => /^(fr\/comment-ca-marche|en\/how-it-works|pcm\/how-it-works)\/.*index\.html$/.test(f))) {
  const html = readFileSync(`${out}/dist/${file}`, 'utf8');
  for (const [, d] of html.matchAll(/<meta[^>]+(?:name|property)="(?:og:|twitter:)?description"[^>]+content="([^"]*)"/g)) {
    if (d.includes('**') || d.includes('{yellow}') || d.includes('{no icon}')) throw new Error(`test build: ${file} has a description with marks: ${d}`);
  }
}
// The name of a tab in bold has its icon; with "{no icon}" it has none.
const account = readFileSync(`${out}/dist/en/how-it-works/account/index.html`, 'utf8');
const lead = /<p class="help-lead">([\s\S]*?)<\/p>/.exec(account)?.[1] ?? '';
if (lead.split('help-tab-icon').length !== 2 || lead.split('Contacts</strong>').length !== 3 || lead.includes('{no icon}')) {
  throw new Error('test build: the account lead must show 2 bold "Contacts", the first with the icon, the second without.');
}
// A page with no recording in its own language shows no player: H13 has French and English recordings only.
const pcmContacts = readFileSync(`${out}/dist/pcm/how-it-works/contacts/index.html`, 'utf8');
if (pcmContacts.includes('class="help-rec"')) throw new Error('test build: the Pidgin contacts page shows a recording of another language.');
if (!readFileSync(`${out}/dist/fr/comment-ca-marche/contacts/index.html`, 'utf8').includes('class="help-rec"')) throw new Error('test build: the French contacts page lost its recording.');
// For the first-screen and large-text measures: the real texts, and a recording for each page with steps in
// each language. A page that is not built is built here, so that it is measured too.
const real = `${out}/content-real`;
cpSync(`${root}/src/content/help`, real, { recursive: true });
const all = [];
for (const lang of ['fr', 'en', 'pcm']) {
  for (const file of readdirSync(`${real}/${lang}`)) {
    const page = JSON.parse(readFileSync(`${real}/${lang}/${file}`, 'utf8'));
    if (!page.tasks.some((task) => task.steps.length)) continue;
    writeFileSync(`${real}/${lang}/${file}`, JSON.stringify({ ...page, built: true }));
    all.push({ ...recordings[0], page: page.code, lang });
  }
}
writeFileSync(`${real}/recordings.json`, JSON.stringify({ recordings: all }));
build(real, `${out}/dist-real`);
console.log(`test build: ${out}/dist and ${out}/dist-real (media ${out}/public)`);
