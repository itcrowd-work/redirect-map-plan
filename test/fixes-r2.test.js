// One test per finding of the second QA round (27 Nov 2026). Made-up Harbor & Pine paths only.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildPlan } from '../src/plan.js';
import { PLATFORMS } from '../src/platforms/index.js';
import { tempDir } from './helpers/tmp.js';

const run = promisify(execFile);
const BIN = fileURLToPath(new URL('../bin/redirect-map-plan.js', import.meta.url));
const B = 'https://www.harborandpine.example';

async function files(map) {
  const dir = await tempDir('rmp-fix2-');
  const out = { dir };
  for (const [name, content] of Object.entries(map)) {
    out[name] = join(dir, name);
    await writeFile(out[name], Array.isArray(content) ? content.map((p) => (p.startsWith('http') ? p : `${B}${p}`)).join('\n') : content);
  }
  return out;
}
const rowsOf = (plan) => Object.fromEntries(plan.rows.map((r) => [r.from, r.to]));
const item = (plan, path) => plan.items.find((i) => i.path === path);

test('R2-B1: Webflow old paths are escaped as its help says; redirect-map.csv stays plain', async () => {
  const f = await files({ 'urls.txt': ['/', '/2024/05/oiling-a-pine-table/', '/old_page', '/events?month=may'], 'rules.csv': '/events?month=may,/events/may\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'webflow', rulesFile: f['rules.csv'] });
  const froms = plan.rows.map((r) => r.from);
  assert.ok(froms.includes('/2024/05/oiling%-a%-pine%-table'), froms.join(' '));
  assert.ok(froms.includes('/old%_page'));
  assert.ok(froms.includes('/events%?month%=may'), 'a pinned query URL: escaped as in Webflow\'s example');
  const unpinned = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'webflow' });
  assert.equal(unpinned.items.find((i) => i.query).outcome, 'decide', 'an unpinned query URL has nowhere to go but its own path');
  for (const x of froms) assert.doesNotMatch(x.replace(/%[%\-&*()=_+?]/g, ''), /[%\-&*()=_+?]/, `${x}: every listed character has a % before it`);
  const { checkerMapCsv } = await import('../src/write.js');
  const csv = checkerMapCsv(plan);
  assert.match(csv, /oiling-a-pine-table/);
  assert.doesNotMatch(csv, /%-/);
});

test('R2-B2: numeric permalinks go to decide even when a WordPress sitemap file lists them', async () => {
  const f = await files({
    'wp-sitemap.xml': '',
    'wp-sitemap-posts-post-1.xml': `<urlset><url><loc>${B}/archives/77</loc></url><url><loc>${B}/archives/78</loc></url></urlset>`,
  });
  await writeFile(f['wp-sitemap.xml'], `<sitemapindex><sitemap><loc>${f['wp-sitemap-posts-post-1.xml']}</loc></sitemap></sitemapindex>`);
  for (const to of ['shopify', 'webflow']) {
    const plan = await buildPlan({ sitemaps: [f['wp-sitemap.xml']], from: 'wordpress', to });
    assert.equal(plan.summary.decide, 2, to);
    assert.equal(plan.rows.length, 0, to);
  }
});

test('R2-B3: the Shopify rules that quote Shopify cite the page the words are on', () => {
  const { rules } = PLATFORMS.shopify;
  const routing = 'https://shopify.dev/docs/storefronts/hydrogen/routing';
  for (const id of ['shopify.url-shapes', 'shopify.blog-shapes', 'shopify.page-shape', 'shopify.native-paths']) {
    assert.equal(rules[id].source.url, routing, id);
    assert.equal(rules[id].status, 'confirmed', id);
  }
  assert.doesNotMatch(rules['shopify.blog-shapes'].text, /snowboard/);
});

test('R2-B4: the --titles tally tells robots.txt, the private-network guard and failures apart', async () => {
  const other = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>x</title>'));
  await new Promise((r) => other.listen(0, '127.0.0.1', r));
  const server = createServer((req, res) => {
    if (req.url === '/robots.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end('User-agent: *\nDisallow: /private\n');
    if (req.url === '/hop') return res.writeHead(302, { location: `http://localhost:${other.address().port}/page` }).end();
    res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Harbor &amp; Pine</title>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const f = await files({ 'urls.txt': '/\n/about\n/private/x\n/hop\n' });
    const plan = await buildPlan({ urlLists: [f['urls.txt']], oldBase: base, from: 'other', to: 'custom', titles: true, delayMs: 0 });
    const note = plan.notes.find((n) => n.startsWith('Titles:'));
    assert.match(note, /2 of 4 pages read/);
    assert.match(note, /1 blocked by robots\.txt/);
    assert.match(note, /1 redirected to a host you didn't name/);
  } finally {
    server.close();
    other.close();
  }
});

test('R2-B5: a prefix rename to the root that Webflow can\'t apply says so', async () => {
  const f = await files({ 'urls.txt': ['/', '/blog/a', '/blog/b', '/blog/c'], 'rules.csv': '/blog/,/\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'webflow', rulesFile: f['rules.csv'] });
  const notes = item(plan, '/blog/a').notes.join(' ');
  assert.doesNotMatch(notes, /renamed to/);
  assert.match(notes, /Webflow decides this part of the address/);
  const custom = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'custom', rulesFile: f['rules.csv'] });
  assert.equal(rowsOf(custom)['/blog/a'], '/a');
});

test('R2: a collapsed pin shows its final address in the plan, not only in the file', async () => {
  const f = await files({ 'urls.txt': ['/', '/about', '/team/a', '/team/b', '/team/c'], 'rules.csv': '/team/,/people/\n/about,/team/a\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'webflow', rulesFile: f['rules.csv'] });
  assert.equal(rowsOf(plan)['/about'], '/people/a');
  assert.equal(item(plan, '/about').newPath, '/people/a');
});

test('R2-B6: trailing-slash rows get one "Check these" line per plan, not a note on every row', async () => {
  const f = await files({ 'urls.txt': ['/', '/about/', '/visit/hours/', '/2024/05/a/'] });
  const wf = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'webflow' });
  const w = wf.warnings.find((x) => x.kind === 'trailing-slash');
  assert.match(w.text, /two hops/);
  const shop = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'shopify' });
  assert.equal(shop.warnings.filter((x) => x.kind === 'trailing-slash').length, 1);
  assert.ok(!item(shop, '/about').notes.some((n) => /trailing slash/.test(n)));
  assert.ok(item(shop, '/about').rules.includes('shopify.trailing-slash'), 'the rule is still cited');
});

test('R2-B7: Shopify reserved folders block only what is under them; prefixes stay "begin with"', () => {
  const sp = (p) => PLATFORMS.shopify.to.sourceProblem(p);
  assert.equal(sp('/toolshed'), null);
  assert.equal(sp('/community-events'), null);
  assert.equal(sp('/tools'), null);
  assert.equal(sp('/tools/planner').rule, 'shopify.fixed-paths');
  assert.equal(sp('/a/proxy').rule, 'shopify.fixed-paths');
  assert.equal(sp('/services/kitchens').rule, 'shopify.fixed-paths');
  assert.equal(sp('/shopping-guide').outcome, 'decide');
  assert.doesNotMatch(sp('/services/kitchens').text, /own page/);
});

test('R2-B8: an old redirect to a blocked page follows the page; a pin to a dropped URL warns', async () => {
  const f = await files({ 'urls.txt': ['/', '/shop', '/tag/oak'], 'old.csv': 'source,target\n/x,/shop\n', 'rules.csv': '/about,/tag/oak\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify', oldRedirects: f['old.csv'] });
  assert.equal(rowsOf(plan)['/x'], '/pages/shop');
  const g = await files({ 'urls.txt': ['/', '/about', '/tag/oak/'], 'rules.csv': '/about,/tag/oak\n' });
  const pinned = await buildPlan({ urlLists: [g['urls.txt']], from: 'wordpress', to: 'shopify', rulesFile: g['rules.csv'] });
  assert.ok(pinned.warnings.some((w) => w.kind === 'pin' && /doesn't carry over/.test(w.text)));
});

test('R2-B9: account paths are blocked on Shopify; site files are skipped everywhere', async () => {
  const f = await files({ 'urls.txt': ['/', '/account', '/account/login', '/robots.txt', '/sitemap.xml', '/post-sitemap2.xml'] });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify' });
  assert.equal(plan.rows.length, 0, plan.rows.map((r) => r.from).join(', '));
  assert.equal(item(plan, '/account').problem.rule, 'shopify.account-paths');
  assert.equal(item(plan, '/robots.txt').outcome, 'skip');
  assert.equal(item(plan, '/post-sitemap2.xml').outcome, 'skip');
});

test('R2-B10: an encoded ?, # or slash in a path goes to decide instead of becoming a query', async () => {
  const f = await files({ 'urls.txt': ['/', '/q%3Fnot-a-query', '/tag%23x', '/a%2Fb'] });
  for (const to of ['shopify', 'webflow', 'custom']) {
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to });
    assert.equal(plan.summary.decide, 3, to);
    assert.ok(!plan.rows.some((r) => /[?#]/.test(r.from.replace(/%\?/g, ''))), to);
  }
});

test('R2-B11: wording and reserved Collection URLs', async () => {
  const f = await files({ 'urls.txt': ['/', '/a', '/c'], 'rules.csv': '/c,/a\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'custom', rulesFile: f['rules.csv'] });
  assert.ok(!JSON.stringify(plan).includes('On Custom code'));
  const g = await files({ 'urls.txt': ['/', '/product/pine-bookshelf', '/blog/a', '/blog/b', '/blog/c'] });
  const wf = await buildPlan({ urlLists: [g['urls.txt']], from: 'wordpress', to: 'webflow', postsCollection: 'product' });
  assert.ok(wf.warnings.some((w) => /reserved for Ecommerce/.test(w.text)));
});

test('R2-A: a folder given as an input file exits 2 with a plain message', async () => {
  const dir = await tempDir('rmp-dir-');
  const err = await run('node', [BIN, '--urls', dir, '--from', 'other', '--to', 'custom']).then(() => null, (e) => e);
  assert.equal(err?.code, 2);
  assert.match(err.stderr, /is a folder, not a file/);
});

// Round 3 (27 Nov 2026).

test('R3-1: an escaped Webflow export is read as plain URLs, never escaped twice', async () => {
  const f = await files({
    'urls.txt': ['/', '/about-us', '/new-page'],
    'old.csv': 'source,target\n/old%-page,/new-page\n/about%-us,/about-us\n/%?p%=1,/new-page\n',
  });
  const wf = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'webflow', oldRedirects: f['old.csv'] });
  assert.equal(rowsOf(wf)['/old%-page'], '/new-page', 'escaped once, as Webflow needs');
  assert.ok(!wf.rows.some((r) => r.from.includes('%%')));
  assert.equal(rowsOf(wf)['/%?p%=1'], '/new-page');
  assert.ok(wf.notes.some((n) => /\/about-us is still a live page/.test(n)), 'the escaped form of a live page is recognised');
  const shop = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'shopify', oldRedirects: f['old.csv'] });
  assert.equal(rowsOf(shop)['/old-page'], '/pages/new-page');
  assert.ok(!shop.rows.some((r) => r.from.includes('%')));
  assert.ok(shop.rules.some((r) => r.id === 'webflow.export-escaped'));
  const custom = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'custom', oldRedirects: f['old.csv'] });
  assert.equal(rowsOf(custom)['/old-page'], '/new-page');
  assert.equal(rowsOf(custom)['/?p=1'], '/new-page');
});

test('R3-2: Webflow pattern rows in an export are named, not written as literal rows', async () => {
  const f = await files({ 'urls.txt': ['/', '/news'], 'old.csv': 'source,target\n/blog/(.*),/news/%1\n/lit%(1%),/news\n' });
  for (const to of ['webflow', 'shopify', 'custom']) {
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to, oldRedirects: f['old.csv'] });
    assert.ok(!plan.rows.some((r) => r.from.includes('blog')), to);
    assert.ok(plan.notes.some((n) => /Old pattern redirect \/blog\/\(\.\*\)/.test(n)), to);
    assert.ok(plan.rows.some((r) => r.item.path === '/lit(1)'), `${to}: an escaped ( is a literal character`);
  }
});

test('R3-3: the Webflow trailing-slash line says "may", and redirect-map-check can show it', async () => {
  const f = await files({ 'urls.txt': ['/', '/2024/05/a/'] });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'webflow' });
  const w = plan.warnings.find((x) => x.kind === 'trailing-slash');
  assert.match(w.text, /may take two hops/);
  assert.doesNotMatch(w.text, /can't avoid/);
});

test('R3-4: ads.txt and llms.txt are site files', async () => {
  const f = await files({ 'urls.txt': ['/', '/ads.txt', '/llms.txt'] });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify' });
  assert.equal(plan.rows.length, 0);
});
