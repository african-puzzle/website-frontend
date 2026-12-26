// Gate before the publish step: fails when a built page links to a page of this site that is not built.
//   astro build && node scripts/help/link-check.mjs [dist]
// Not part of `npm run check`: until all help pages exist, it fails.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { root } from './browser.mjs';

const dist = resolve(process.argv[2] ?? join(root, 'dist'));
const pages = readdirSync(dist, { recursive: true }).filter((f) => f.endsWith('.html'));
const HELP = /^\/(fr\/comment-ca-marche|en\/how-it-works|pcm\/how-it-works)(\/|$)/;
const isHelp = (file) => HELP.test(`/${file}`);
const built = (path) => {
  const file = join(dist, path);
  return existsSync(file) && (statSync(file).isFile() || existsSync(join(file, 'index.html')));
};
const missing = new Map();
let links = 0;
for (const page of pages) {
  for (const [, href] of readFileSync(join(dist, page), 'utf8').matchAll(/<a\s[^>]*?href="(\/(?!\/)[^"#?]*)/g)) {
    // Every link of a help page, and every link from another page to a help page.
    if (!isHelp(page) && !HELP.test(href)) continue;
    links++;
    if (!built(decodeURIComponent(href))) missing.set(href, (missing.get(href) ?? new Set()).add(`/${page.replace(/index\.html$/, '')}`));
  }
}
if (!pages.some(isHelp)) missing.set('(no help page in the build)', new Set([dist]));
for (const [href, from] of [...missing].sort()) console.log(`MISSING ${href}  <- ${[...from].join(' ')}`);
console.log(missing.size ? `FAIL: ${missing.size} addresses with no page (${links} links checked)` : `PASS: ${links} links, each has its page`);
process.exit(missing.size ? 1 : 0);
