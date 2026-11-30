// The whole plan: outcomes, redirect rows, old redirects, rules files, warnings, files.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildPlan, parseRulesFile } from '../src/plan.js';
import { writePlan } from '../src/write.js';
import { tempDir } from './helpers/tmp.js';

const run = promisify(execFile);
const BIN = fileURLToPath(new URL('../bin/redirect-map-plan.js', import.meta.url));
const B = 'https://www.harborandpine.example';

async function listFile(paths, name = 'urls.txt') {
  const dir = await tempDir('rmp-test-');
  const file = join(dir, name);
  await writeFile(file, paths.map((p) => (p.startsWith('http') ? p : `${B}${p}`)).join('\n'));
  return { dir, file };
}

test('outcomes add up and only changed URLs get redirect rows', async () => {
  const { file } = await listFile(['/', '/about', '/journal/a', '/journal/b', '/journal/c']);
  const plan = await buildPlan({ urlLists: [file], from: 'webflow', to: 'webflow' });
  assert.equal(plan.summary.urls, 5);
  assert.equal(plan.summary.keeps, 2);
  assert.equal(plan.summary.setting, 3);
  assert.equal(plan.rows.length, 0, 'a URL that keeps its address gets no row');
  assert.equal(plan.settings.length, 1);
  assert.equal(plan.settings[0].keeps, 3);
});

test('old redirects point straight at the final new address; loops are left out', async () => {
  const { dir, file } = await listFile(['/product/pine-bookshelf', '/journal/a', '/journal/b', '/journal/c']);
  const old = join(dir, 'old.csv');
  await writeFile(old, 'source,target\n/store/pine-shelf,/shelf-old\n/shelf-old,/product/pine-bookshelf\n/loop-a,/loop-b\n/loop-b,/loop-a\n/gone,https://elsewhere.example/page\n');
  const plan = await buildPlan({ urlLists: [file], from: 'webflow', to: 'shopify', oldRedirects: old });
  const rows = Object.fromEntries(plan.rows.map((r) => [r.from, r.to]));
  assert.equal(rows['/store/pine-shelf'], '/products/pine-bookshelf', 'two hops collapsed into one');
  assert.equal(rows['/shelf-old'], '/products/pine-bookshelf');
  assert.equal(rows['/gone'], 'https://elsewhere.example/page', 'another site keeps its full URL');
  assert.ok(!rows['/loop-a'] && !rows['/loop-b']);
  assert.ok(plan.notes.some((n) => /loop/.test(n)));
});

test('rules file: pins and prefix renames', async () => {
  const parsed = parseRulesFile('old,new\n/about,/pages/our-story\n/blog/,/journal/\nbad\n');
  assert.equal(parsed.pins.size, 1);
  assert.deepEqual(parsed.prefixes, [{ old: '/blog/', new: '/journal/' }]);
  assert.equal(parsed.problems.length, 1);

  const { dir, file } = await listFile(['/about', '/blog/a', '/blog/b']);
  const rules = join(dir, 'rules.csv');
  await writeFile(rules, '/about,/pages/our-story\n/blog/,/journal/\n');
  const custom = await buildPlan({ urlLists: [file], from: 'other', to: 'custom', rulesFile: rules });
  const rows = Object.fromEntries(custom.rows.map((r) => [r.from, r.to]));
  assert.equal(rows['/about'], '/pages/our-story');
  assert.equal(rows['/blog/a'], '/journal/a');
});

test('collisions: two old URLs that would land on one new address are flagged', async () => {
  const { file } = await listFile(['/visit/opening-hours', '/visit-opening-hours']);
  const plan = await buildPlan({ urlLists: [file], from: 'webflow', to: 'shopify' });
  assert.ok(plan.warnings.some((w) => w.kind === 'collision' && /\/pages\/visit-opening-hours/.test(w.text)));
});

test('Webflow target: hyphen and query sources are escaped, so /old-page and /oldpage are two plain rows', async () => {
  const { dir, file } = await listFile(['/old-page.html', '/oldpage.html', '/events?month=may']);
  await writeFile(join(dir, 'rules.csv'), '/events?month=may,/events/may\n');
  const plan = await buildPlan({ urlLists: [file], from: 'other', to: 'webflow', rulesFile: join(dir, 'rules.csv') });
  assert.ok(!plan.warnings.some((w) => w.kind === 'hyphens'), 'escaped hyphens match exactly (tested 27 Nov 2026)');
  assert.equal(plan.summary.blocked, 0);
  assert.ok(plan.rows.some((r) => r.from === '/oldpage.html'));
  const froms = plan.rows.map((r) => r.from);
  assert.ok(froms.includes('/old%-page.html'));
  assert.ok(froms.includes('/events%?month%=may'));
  assert.ok(plan.rules.some((r) => r.id === 'webflow.escape-old-path'));
});

test('Shopify target: a redirect from a fixed path is blocked, not written', async () => {
  const { file } = await listFile(['/shop', '/product/pine-bookshelf']);
  const plan = await buildPlan({ urlLists: [file], from: 'wordpress', to: 'shopify' });
  const shop = plan.items.find((p) => p.path === '/shop');
  assert.equal(shop.outcome, 'blocked');
  assert.equal(shop.problem.rule, 'shopify.fixed-paths');
  assert.ok(!plan.rows.some((r) => r.from === '/shop'));
});

test('files: the redirect file uses the platform header; the map feeds redirect-map-check', async () => {
  const { dir, file } = await listFile(['/about', '/journal/a', '/journal/b', '/journal/c']);
  const shopify = await buildPlan({ urlLists: [file], from: 'webflow', to: 'shopify' });
  const out = join(dir, 'out');
  const files = await writePlan(shopify, out);
  const csv = await readFile(files.redirects, 'utf8');
  assert.match(csv, /^Redirect from,Redirect to\r?\n\/about,\/pages\/about/);
  const map = await readFile(files.map, 'utf8');
  assert.match(map, /^old,new\r?\nhttps:\/\/www\.harborandpine\.example\/about,\/pages\/about/);
  const html = await readFile(files.html, 'utf8');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /Rules this plan used/);
  assert.match(files.command, /npx redirect-map-check --urls .* --map "?.*redirect-map\.csv"? --base/);

  const webflow = await buildPlan({ urlLists: [file], from: 'webflow', to: 'webflow' });
  const wf = await writePlan(webflow, join(dir, 'wf'));
  assert.equal(wf.redirects.endsWith('webflow-redirects.csv'), true);
  assert.match(await readFile(wf.redirects, 'utf8'), /^source,target/);
});

test('hostile URLs are escaped in plan.html', async () => {
  const { dir, file } = await listFile(['/%3Cscript%3Ealert(1)%3C%2Fscript%3E', '/a%22onmouseover%3D%22x']);
  const plan = await buildPlan({ urlLists: [file], from: 'other', to: 'shopify' });
  const files = await writePlan(plan, join(dir, 'out'));
  const html = await readFile(files.html, 'utf8');
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!/"onmouseover=/.test(html));
});

test('CLI: without --from it suggests a platform with evidence and exits 2', async () => {
  const { file } = await listFile(['/products/a', '/products/b', '/collections/c', '/pages/about', '/blogs/news/x']);
  const err = await run(process.execPath, [BIN, '--urls', file]).catch((e) => e);
  assert.equal(err.code, 2);
  assert.match(err.stderr, /look most like Shopify/);
  assert.match(err.stderr, /URLs under \/products\//);
  assert.match(err.stderr, /--from shopify/);
});

test('CLI: unsupported pairs and bad flags are refused plainly', async () => {
  const { file } = await listFile(['/a']);
  const wp = await run(process.execPath, [BIN, '--urls', file, '--from', 'webflow', '--to', 'wordpress']).catch((e) => e);
  assert.equal(wp.code, 2);
  assert.match(wp.stderr, /WordPress as the new platform isn't supported yet/);
  const bad = await run(process.execPath, [BIN, '--urls', file, '--from', 'webflow', '--to', 'shopify', '--blog-handle', 'My Blog']).catch((e) => e);
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /--blog-handle must be lowercase/);
  const none = await run(process.execPath, [BIN, '--from', 'webflow', '--to', 'shopify']).catch((e) => e);
  assert.equal(none.code, 2);
});

test('CLI: a full run writes the files and prints the next command', async () => {
  const { dir, file } = await listFile(['/about', '/journal/a', '/journal/b', '/journal/c']);
  const out = join(dir, 'cli-out');
  const { stdout } = await run(process.execPath, [BIN, '--urls', file, '--from', 'webflow', '--to', 'shopify', '--out', out, '--no-color']);
  assert.match(stdout, /Webflow → Shopify, 4 old URLs/);
  assert.match(stdout, /npx redirect-map-check/);
  assert.match(await readFile(join(out, 'shopify-redirects.csv'), 'utf8'), /\/journal\/a,\/blogs\/news\/a/);
});

test('language prefixes: a prefix used by 2+ URLs is noted; below the threshold it is not', async () => {
  const many = await listFile(['/fr/a', '/fr/b', '/fr/c', '/de/x', '/de/y']);
  const planMany = await buildPlan({ urlLists: [many.file], from: 'other', to: 'custom' });
  const note = planMany.notes.find((n) => /Language prefixes found/.test(n));
  assert.ok(note, 'expected a language-prefix note');
  assert.match(note, /\/fr\/ ×3, \/de\/ ×2/);

  const few = await listFile(['/fr/only']);
  const planFew = await buildPlan({ urlLists: [few.file], from: 'other', to: 'custom' });
  assert.ok(!planFew.notes.some((n) => /Language prefixes found/.test(n)), 'one /fr/ URL is below the 2-URL threshold');
});
