// The CMS form: each key of each help page file, and each help word, has a field in .pages.yml.
import { readdirSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'yaml';
import { root } from './browser.mjs';

const config = parse(readFileSync(`${root}/.pages.yml`, 'utf8'), { maxAliasCount: -1 });
const flat = config.content.flatMap((e) => (e.type === 'group' ? e.items.flatMap((i) => (i.type === 'group' ? i.items : [i])) : [e]));
const problems = [];
const KEPT = ['code', 'slug', 'built']; // not in the form on purpose
const walk = (value, fields, path) => {
  for (const [key, v] of Object.entries(value)) {
    const field = fields.find((f) => f.name === key);
    if (!field && path.endsWith(': ') && KEPT.includes(key)) continue;
    if (!field) problems.push(`${path}${key}: no field`);
    else if (field.fields) for (const item of [v].flat()) walk(item, field.fields, `${path}${key}.`);
  }
};
let files = 0;
for (const lang of ['fr', 'en', 'pcm']) {
  const collection = flat.find((e) => e.name === `help-${lang}`);
  for (const dir of [`src/content/help/${lang}`, `test/help/content/${lang}`]) {
    for (const f of readdirSync(`${root}/${dir}`)) {
      walk(JSON.parse(readFileSync(`${root}/${dir}/${f}`, 'utf8')), collection.fields, `${dir}/${f}: `);
      files++;
    }
  }
  const words = JSON.parse(readFileSync(`${root}/src/i18n/translations/${lang}.json`, 'utf8')).help;
  walk(words, config.components.help.fields, `${lang}.json help.`);
  for (const { name } of config.components.help.fields) {
    if (!(name in words)) problems.push(`${lang}.json help.${name}: a field with no text`);
  }
}
// A save, imitated after the save code of Pages CMS with "merge: true":
// - a key of the file that has no field stays;
// - a key that has a field comes from the form only, so a key that the form does not send is gone;
// - a list is written whole from the form, and its items keep the fields of the list only.
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const project = (fields, value) => Object.fromEntries(fields.filter((f) => f.name in value).map((f) => {
  const v = value[f.name];
  if (!f.fields) return [f.name, v];
  return [f.name, Array.isArray(v) ? v.map((item) => project(f.fields, item)) : project(f.fields, v)];
}));
const save = (fields, file, form) => {
  const names = new Set(fields.map((f) => f.name));
  const out = { ...Object.fromEntries(Object.entries(file).filter(([k]) => !names.has(k))), ...project(fields, form) };
  for (const f of fields) if (f.fields && isObject(out[f.name])) out[f.name] = save(f.fields, file[f.name] ?? {}, form[f.name]);
  return out;
};
// What an editor can do with a list. Each returns false when the file has nothing to edit.
const withSteps = (form) => form.tasks?.find((t) => t.steps.length > 1);
const EDITS = {
  'remove a step': (form) => !!withSteps(form)?.steps.shift(),
  'reorder steps': (form) => !!withSteps(form)?.steps.reverse(),
  'clear steps': (form) => !!form.tasks?.[0]?.steps.splice(0).length,
  'remove a task': (form) => !!form.tasks?.shift(),
  'reorder tasks': (form) => form.tasks?.length > 1 && !!form.tasks.reverse(),
  'clear tasks': (form) => !!form.tasks?.splice(0).length,
  'remove a link': (form) => !!form.links?.shift(),
  'reorder links': (form) => form.links?.length > 1 && !!form.links.reverse(),
  'clear links': (form) => !!form.links?.splice(0).length,
  'clear links, key not sent': (form) => !!form.links?.length && delete form.links,
};
const done = Object.fromEntries(Object.keys(EDITS).map((k) => [k, 0]));
let saves = 0;
for (const lang of ['fr', 'en', 'pcm']) {
  const { fields } = flat.find((e) => e.name === `help-${lang}`);
  for (const key of KEPT) if (fields.some((f) => f.name === key)) problems.push(`help-${lang}: ${key} is in the form`);
  const files = readdirSync(`${root}/src/content/help/${lang}`)
    .map((f) => [f, JSON.parse(readFileSync(`${root}/src/content/help/${lang}/${f}`, 'utf8'))]);
  // No page has two tasks today: a made one, so that the order of tasks is tested too.
  const [, one] = files.find(([, file]) => file.tasks.length);
  files.push(['two-tasks', { ...one, tasks: [one.tasks[0], { ...one.tasks[0], heading: 'Second task' }] }]);
  for (const [f, file] of files) {
    for (const [name, edit] of Object.entries({ 'no list edit': () => true, ...EDITS })) {
      const form = project(fields, structuredClone(file));
      if (!edit(form)) continue;
      form.lead = 'A new sentence from the editor.';
      const saved = save(fields, structuredClone(file), form);
      const kept = KEPT.every((k) => saved[k] === file[k]);
      const same = fields.every((field) => isDeepStrictEqual(saved[field.name], form[field.name]));
      if (!kept || !same) problems.push(`${lang}/${f}: ${name}: the save keeps an old value or loses a key`);
      if (name in done) done[name]++;
      saves++;
    }
  }
}
for (const [name, count] of Object.entries(done)) if (!count) problems.push(`no file to test "${name}"`);
const offered = flat.filter((e) => e.path?.includes('recordings') || e.path === 'src/content/help');
if (offered.length || config.media.some((m) => m.input.includes('recording'))) problems.push('the recordings are offered in the CMS');
if (config.settings.content.merge !== true) problems.push('settings.content.merge is not true');
console.log(problems.length ? problems.join('\n') : `PASS: ${files} page files and the help words of 3 languages have fields; recordings not offered; merge on; code, slug, built not in the form, kept in ${saves} imitated saves with removed, reordered and cleared lists`);
process.exit(problems.length ? 1 : 0);
