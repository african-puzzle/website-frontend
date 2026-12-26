import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getCollection, type CollectionEntry } from 'astro:content';
import { TAB_ICONS } from './help-icons';

export const HELP_LANGS = ['fr', 'en', 'pcm'] as const;
export type HelpLang = (typeof HELP_LANGS)[number];
export type HelpPageData = CollectionEntry<'help'>['data'];

/** One row of recordings.json. Not offered in Pages CMS: recordings come in through the repository. */
export interface Recording {
  page: string;
  lang: HelpLang;
  date: string;
  seconds: number;
  bytes: number;
  file: string;
  poster: string;
}

/**
 * The start page of each language. The installed app opens these addresses: do not change them.
 * It also opens the 4 tab pages (H3, H5, H7, H13) in the 3 languages: do not change the `slug` in their page files.
 */
export const HELP_BASE: Record<HelpLang, string> = { fr: 'comment-ca-marche', en: 'how-it-works', pcm: 'how-it-works' };

// The installed app opens these pages by their address: see the comment above HELP_BASE.
/** The 4 tab pages, in the order of the app. */
export const TABS = ['H3', 'H5', 'H7', 'H13'];
const PARENT: Record<string, string> = {
  H4: 'H3', H6: 'H5', H8: 'H7', H9: 'H7', H10: 'H7', H11: 'H7', H12: 'H7', H14: 'H13', H15: 'H13',
};

export function template(code: string): 'start' | 'tab' | 'task' | 'answers' {
  if (code === 'H1') return 'start';
  if (code === 'H18') return 'answers';
  return TABS.includes(code) ? 'tab' : 'task';
}

export const parentOf = (code: string) => PARENT[code] ?? 'H1';

export interface HelpSite {
  lang: HelpLang;
  /** All pages of the language, built or not, by code. */
  pages: Map<string, HelpPageData>;
  /** The address of a page. It exists only when the page is built. */
  url: (code: string, lang?: HelpLang) => string;
}

/** Stops the build for a link to a code that has no file in the language. A page that is not built is allowed. */
function checkLinks(files: CollectionEntry<'help'>[], pages: Map<string, HelpPageData>) {
  const dir = process.env.HELP_CONTENT ?? 'src/content/help';
  for (const { id, data } of files) {
    const stop = (field: string, message: string) => {
      throw new Error(`Help pages: ${dir}/${id}.json, field ${field}: ${message}`);
    };
    for (const list of ['tiles', 'links', 'questions'] as const) {
      data[list].forEach(({ page }, i) => {
        const field = `${list}[${i}].page`;
        if (list === 'questions' && !page) return; // a question can have no link
        if (!pages.has(page)) stop(field, `there is no page "${page}" in this language. A page code is "H" and a number, for example "H13".`);
        if (list === 'tiles' && !TABS.includes(page)) stop(field, `"${page}" is not a tab page, so it has no icon. Use one of ${TABS.join(', ')}.`);
      });
    }
  }
}

/** Stops the build for a recording row with a file outside the recordings folder, or a size or length of 0 or less. */
function checkRecordings() {
  const local = /^\/help\/recordings(\/[\w-][\w.-]*)+$/;
  (JSON.parse(readFileSync(MANIFEST, 'utf8')).recordings as Recording[]).forEach((row, i) => {
    const stop = (field: string, message: string) => {
      const file = `${process.env.HELP_CONTENT ?? 'src/content/help'}/recordings.json`;
      throw new Error(`Help pages: ${file}, field recordings[${i}].${field}: ${message}`);
    };
    for (const key of ['file', 'poster'] as const) {
      if (typeof row[key] !== 'string' || !local.test(row[key])) stop(key, `"${row[key]}" is not a file in /help/recordings/.`);
    }
    for (const key of ['seconds', 'bytes'] as const) {
      if (!(Number.isFinite(row[key]) && row[key] > 0)) stop(key, `"${row[key]}" is not a number above 0.`);
    }
  });
}

export async function helpSite(lang: HelpLang): Promise<HelpSite> {
  const all = await getCollection('help');
  const byLang = (l: HelpLang) => {
    const files = all.filter((e) => e.id.startsWith(`${l}/`) && e.data.code);
    for (const key of ['code', 'slug'] as const) {
      const seen = new Map<string, string>();
      for (const e of files) {
        const first = seen.get(e.data[key]);
        if (first) throw new Error(`Help pages: ${first}.json and ${e.id}.json have the same ${key} "${e.data[key]}". It must be unique in one language.`);
        seen.set(e.data[key], e.id);
      }
    }
    return new Map(files.map((e) => [e.data.code, e.data]));
  };
  const maps = Object.fromEntries(HELP_LANGS.map((l) => [l, byLang(l)])) as Record<HelpLang, Map<string, HelpPageData>>;
  checkRecordings();
  for (const l of HELP_LANGS) checkLinks(all.filter((e) => e.id.startsWith(`${l}/`) && e.data.code), maps[l]);
  const url = (code: string, l: HelpLang = lang) => {
    const page = maps[l].get(code);
    if (!page) throw new Error(`Help pages: there is no page "${code}" in the language "${l}".`);
    const slug = page.slug;
    return `/${l}/${HELP_BASE[l]}/${slug ? `${slug}/` : ''}`;
  };
  return { lang, pages: maps[lang], url };
}

/** Every address that a page links to, for the "no page yet" list of the build. */
function targets(page: HelpPageData): string[] {
  const t = template(page.code);
  const auto = t === 'start' ? [...TABS, 'H2'] : [parentOf(page.code)];
  if (t === 'tab') auto.push('H2', ...TABS.filter((c) => c !== page.code));
  if (t === 'tab' || t === 'task') auto.push('H18');
  return [...auto, ...page.tiles.map((l) => l.page), ...page.links.map((l) => l.page), ...page.questions.map((q) => q.page)].filter(Boolean);
}

export async function helpPaths(lang: HelpLang) {
  const site = await helpSite(lang);
  const built = [...site.pages.values()].filter((p) => p.built);
  const missing = [...new Set(built.flatMap(targets))].filter((c) => !site.pages.get(c)?.built).sort();
  // The language choice of a built page links to the same page in the other languages.
  const all = await getCollection('help');
  const other = HELP_LANGS.flatMap((l) =>
    built.filter((p) => !all.find((e) => e.id === `${l}/${p.code.toLowerCase()}`)?.data.built).map((p) => `${p.code} ${site.url(p.code, l)}`),
  );
  if (other.length) console.warn(`[help] ${lang}: language links with no page yet: ${other.join(', ')}`);
  if (missing.length) {
    console.warn(`[help] ${lang}: links with no page yet: ${missing.map((c) => `${c} ${site.url(c)}`).join(', ')}`);
  }
  return built.map((p) => ({ params: { slug: p.slug || undefined }, props: { code: p.code } }));
}

const MANIFEST = resolve(process.env.HELP_CONTENT ?? 'src/content/help', 'recordings.json');

/** The recording of the page language only. With none, the page shows its steps and no player. */
export function recordingFor(code: string, lang: HelpLang): Recording | undefined {
  const rows = (JSON.parse(readFileSync(MANIFEST, 'utf8')).recordings as Recording[]).filter((r) => r.page === code);
  return rows.find((r) => r.lang === lang);
}

export const megabytes = (bytes: number, lang: HelpLang) => {
  const v = (bytes / 1_000_000).toFixed(1);
  return lang === 'fr' ? v.replace('.', ',') : v;
};

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const PLUS =
  '<span class="help-fab" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 4v16M4 12h16"/></svg></span>';

/** The icon of a tab (Album, Appointments, Projects, Contacts), to put before its name. Empty for another page. */
export const tabIcon = (code: string) =>
  Object.hasOwn(TAB_ICONS, code) ? `<span class="help-tab-icon" aria-hidden="true">${TAB_ICONS[code]}</span>` : '';

/** The names of the 4 tabs, as the texts write them in the 3 languages. */
const TAB_NAMES = new Map([
  ['Album', 'H3'], ['Appointments', 'H5'], ['Rendez-vous', 'H5'], ['RDV', 'H5'],
  ['Projects', 'H7'], ['Programmes', 'H7'], ['Contacts', 'H13'],
]);

/** A bold name. The name of a tab has its icon, on the same line; "{no icon}" after it leaves the icon out. */
const label = (_: string, name: string, noIcon: string | undefined, mark: string) => {
  const icon = noIcon ? '' : tabIcon(TAB_NAMES.get(name) ?? '');
  const bold = `<strong class="help-lbl">${icon}${name}</strong>${mark}`;
  return icon ? `<span class="help-tab-name">${bold}</span>` : bold;
};

/** Text of a page file: **label** is a control name, {yellow} is the picture of the yellow button. */
export function rich(s: string): string {
  return escape(s)
    .replace(/\*\*(.+?)\*\*( ?\{no icon\})?([.,;:!?]?)/g, label)
    .replace(/ ?\{yellow\}([.,;:!?]?)/g, '&nbsp;<span class="help-keep">' + PLUS + '$1</span>');
}
