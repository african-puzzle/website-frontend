import { defineCollection, z } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { APP_SCREENS } from './lib/appScreens';

const team = defineCollection({
  loader: glob({ pattern: '*.md', base: 'src/content/team' }),
  schema: z.object({
    name: z.string(),
    role: z.object({ fr: z.string(), en: z.string(), pcm: z.string(), hi: z.string(), ar: z.string() }),
    linkedin: z.string().default(''),
    photo: z.string().default(''),
    order: z.number(),
  }),
});

const media = defineCollection({
  loader: glob({ pattern: '*.md', base: 'src/content/media' }),
  schema: z.object({
    title: z.string(),
    description: z.string().default(''),
    // Pages CMS writes the date unquoted; YAML then reads it as a Date.
    date: z.union([z.string(), z.date().transform((d) => d.toISOString().slice(0, 10))]),
    category: z.enum(['radio', 'press-release', 'articles', 'videos', 'social']),
    image: z.string(),
    link: z.string(),
  }),
});

const features = defineCollection({
  loader: glob({ pattern: '*.md', base: 'src/content/features' }),
  schema: z.object({
    titleKey: z.string(),
    descKey: z.string(),
    screen: z.enum(APP_SCREENS),
    cardBg: z.string(),
    order: z.number(),
  }),
});

const countries = defineCollection({
  loader: file('src/content/countries/countries.json', { parser: (text) => JSON.parse(text).countries }),
  schema: z.object({
    emoji: z.string(),
    fr: z.string(),
    en: z.string(),
    pcm: z.string(),
    hi: z.string(),
    ar: z.string(),
  }),
});

const contact = defineCollection({
  loader: file('src/content/contact/contact.json', {
    parser: (text) => JSON.parse(text).contact_methods.map((m: { icon: string }, i: number) => ({ id: `${m.icon}-${i}`, ...m })),
  }),
  schema: z.object({
    label: z.string(),
    icon: z.enum(['whatsapp', 'facebook', 'instagram', 'telegram', 'twitter', 'linkedin', 'youtube', 'email', 'phone', 'address', 'website']),
    value: z.string(),
    url: z.string().default(''),
    order: z.number(),
    showInFooter: z.boolean().default(false),
    showInContact: z.boolean().default(false),
  }),
});

const instagram = defineCollection({
  // The CMS saves `{ "posts": [...] }`; accept the bare array too.
  loader: file('src/content/settings/instagram.json', {
    parser: (text) => { const d = JSON.parse(text); return Array.isArray(d) ? d : d.posts; },
  }),
  schema: z.object({
    image: z.string(),
    link: z.string(),
    order: z.number(),
  }),
});

const privacy = defineCollection({
  loader: glob({ pattern: '*.md', base: 'src/content/privacy' }),
  schema: z.object({
    title: z.string(),
    effectiveDate: z.string(),
    locale: z.enum(['fr', 'en', 'pcm', 'hi', 'ar']),
  }),
});

// Help pages ("how it works"). HELP_CONTENT points a test build at a test content set.
const HELP_DIR = process.env.HELP_CONTENT ?? 'src/content/help';
const text = z.string().default('');
const helpLink = z.object({ page: z.string(), line: text });

const help = defineCollection({
  // One file for each page and language: <lang>/<code>.json
  loader: glob({
    pattern: '{fr,en,pcm}/*.json',
    base: HELP_DIR,
    generateId: ({ entry }) => entry.replace(/\.json$/, ''), // not the slug field
  }),
  // code, slug and built are not in the Pages CMS form. A file that the CMS makes has none of them: no page.
  schema: z.object({
    code: z.string().regex(/^(H\d+)?$/, 'Help page code: "H" and a number, for example H13.').default(''),
    built: z.boolean().default(false),
    title: z.string(),
    slug: z
      .string()
      .regex(/^([a-z0-9]+(-[a-z0-9]+)*)?$/, 'Help page address (slug): one segment with a to z, 0 to 9 and single hyphens. No "/", no "..", no space, no capital.')
      .default(''),
    lead: text,
    recordingTask: text,
    linksHeading: text,
    tasks: z.array(z.object({ heading: text, steps: z.array(z.object({ text: z.string() })).default([]), result: text })).default([]),
    blocks: z.array(z.object({ kind: z.enum(['note', 'care', 'text']), heading: text, body: text })).default([]),
    tiles: z.array(helpLink).default([]),
    links: z.array(helpLink).default([]),
    questions: z.array(z.object({ question: z.string(), answer: z.string(), page: text })).default([]),
  }).superRefine((page, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (page.built && !page.code) fail('code', 'A help page with "built": true needs its code.');
    if (page.built && page.code !== 'H1' && !page.slug) fail('slug', 'A help page with "built": true needs an address (slug). Only H1 has none.');
  }),
});

export const collections = { team, media, features, countries, contact, instagram, privacy, help };
