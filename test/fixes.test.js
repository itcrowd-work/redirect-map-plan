// One test per finding of the first independent QA round (27 Nov 2026), so they stay fixed.
// Made-up Harbor & Pine paths only.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildPlan } from '../src/plan.js';
import { allRules } from '../src/platforms/index.js';
import { tempDir } from './helpers/tmp.js';

const run = promisify(execFile);
const BIN = fileURLToPath(new URL('../bin/redirect-map-plan.js', import.meta.url));
const B = 'https://www.harborandpine.example';

async function files(map) {
  const dir = await tempDir('rmp-fix-');
  const out = {};
  for (const [name, content] of Object.entries(map)) {
    out[name] = join(dir, name);
    await writeFile(out[name], Array.isArray(content) ? content.map((p) => (p.startsWith('http') ? p : `${B}${p}`)).join('\n') : content);
  }
  return { dir, ...out };
}
const rowsOf = (plan) => Object.fromEntries(plan.rows.map((r) => [r.from, r.to]));
const item = (plan, path) => plan.items.find((i) => i.path === path);

/** The invariant behind "no chains": no row points at another row's source, and sources are unique. */
function assertNoChains(plan) {
  // Compare plain old paths (row sources may be in the target's syntax, e.g. Webflow's % escapes).
  const plain = (r) => `${r.item.path}${r.item.query ? `?${r.item.query}` : ''}`.replace(/\/$/, '').toLowerCase();
  const froms = plan.rows.map(plain);
  assert.equal(new Set(plan.rows.map((r) => r.from)).size, plan.rows.length, 'every source appears once');
  for (const r of plan.rows) {
    if (!r.to.startsWith('/')) continue;
    assert.ok(!froms.includes(r.to.replace(/\/$/, '').toLowerCase()), `${r.from} → ${r.to} points at another row's source`);
  }
}

test('B1: query-string URLs never become homepage rows; a pin gives a row on custom code and (escaped) on Webflow', async () => {
  const f = await files({ 'urls.txt': ['/', '/?p=123', '/?page_id=7', '/about'], 'rules.csv': '/?p=123,/journal/oiling-a-pine-table\n' });
  for (const to of ['shopify', 'webflow', 'custom']) {
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to, rulesFile: f['rules.csv'] });
    assert.ok(!plan.rows.some((r) => r.from === '/' && r.item.query), `${to}: no row from / for a query URL`);
    assert.equal(item(plan, '/').outcome, 'keeps');
    assert.equal(plan.items.find((i) => i.query === 'page_id=7').outcome, 'decide', `${to}: /?page_id=7 has no slug to build from`);
    const pinned = plan.items.find((i) => i.query === 'p=123');
    if (to === 'custom') assert.equal(rowsOf(plan)['/?p=123'], '/journal/oiling-a-pine-table');
    else if (to === 'webflow') assert.equal(rowsOf(plan)['/%?p%=123'], '/journal/oiling-a-pine-table', 'Webflow: escaped, as its help shows');
    else assert.equal(pinned.outcome, 'blocked', `${to}: Shopify says query redirects might not work`);
    assertNoChains(plan);
  }
});

test('B1: an old redirect from a query URL is blocked on Shopify, not written as its bare path', async () => {
  const f = await files({ 'urls.txt': ['/', '/about'], 'old.csv': 'source,target\n/old-with-query?x=1,/about\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'shopify', oldRedirects: f['old.csv'] });
  assert.ok(!plan.rows.some((r) => r.from === '/old-with-query'));
  assert.ok(plan.blocked.some((b) => b.problem.rule === 'shopify.query-sources'));
});

test('B2: an old redirect stops at a page that is still live', async () => {
  const f = await files({ 'urls.txt': ['/', '/about', '/journal/a'], 'old.csv': 'source,target\n/x3,/about\n/about,/journal/a\n' });
  for (const to of ['webflow', 'shopify', 'custom']) {
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to, oldRedirects: f['old.csv'] });
    const expected = item(plan, '/about').newPath;
    assert.equal(rowsOf(plan)['/x3'], expected, `${to}: /x3 goes where /about goes`);
    assert.ok(plan.notes.some((n) => /\/about → \/journal\/a is ignored/.test(n)), `${to}: the shadowed old redirect is named`);
  }
});

test('B3: no row points at another row\'s source, and a source a new page uses is blocked', async () => {
  // Webflow /about → Shopify /pages/about, while the old /pages/about is a page of its own.
  const f = await files({ 'urls.txt': ['/', '/about', '/pages/about', '/journal/a', '/journal/b', '/journal/c'], 'rules.csv': '/blog-old,/journal/a\n', 'old.csv': 'source,target\n/blog-old,/journal/a\n' });
  const shop = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'shopify' });
  assert.equal(rowsOf(shop)['/about'], '/pages/about');
  assert.ok(!rowsOf(shop)['/pages/about'], 'the row from /pages/about could never fire');
  assert.equal(item(shop, '/pages/about').outcome, 'blocked');
  assertNoChains(shop);

  const custom = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'custom', rulesFile: f['rules.csv'], oldRedirects: f['old.csv'] });
  assertNoChains(custom);
  const pinnedChain = await buildPlan({ urlLists: [f['urls.txt']], from: 'webflow', to: 'shopify', oldRedirects: f['old.csv'] });
  assert.equal(rowsOf(pinnedChain)['/blog-old'], rowsOf(pinnedChain)['/journal/a'], 'collapsed to the final address');
  assertNoChains(pinnedChain);
});

test('B4: a prefix rename applies on every target, or the note says it can\'t', async () => {
  const f = await files({ 'urls.txt': ['/', '/blog/oiling', '/blog/sanding', '/blog/waxing'], 'rules.csv': '/blog/,/journal/\n' });
  const wf = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'webflow', rulesFile: f['rules.csv'] });
  assert.equal(rowsOf(wf)['/blog/oiling'], '/journal/oiling');
  assert.match(wf.settings[0].text, /"journal"/);
  const custom = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'custom', rulesFile: f['rules.csv'] });
  assert.equal(rowsOf(custom)['/blog/oiling'], '/journal/oiling');
  const shop = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'shopify', rulesFile: f['rules.csv'] });
  assert.equal(rowsOf(shop)['/blog/oiling'], '/blogs/news/oiling');
  const notes = item(shop, '/blog/oiling').notes.join(' ');
  assert.doesNotMatch(notes, /renamed to/);
  assert.match(notes, /Shopify decides this part of the address.*--blog-handle/);
});

test('B5: numeric and plain permalinks go to decide instead of an invented slug', async () => {
  const f = await files({ 'urls.txt': ['/', '/archives/77', '/?page_id=42', '/?cat=3'] });
  for (const to of ['shopify', 'webflow']) {
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to });
    for (const i of plan.items.filter((x) => x.path !== '/' || x.query)) assert.equal(i.outcome, 'decide', `${to}: ${i.url}`);
    assert.ok(!plan.rows.some((r) => /\/77$|page-42|cat-3/.test(r.to)));
  }
});

test('B6: blog categories become blog tag filters on Shopify; product categories stay collections', async () => {
  const f = await files({ 'urls.txt': ['/', '/category/care', '/product-category/shelves', '/blog/categories/finishes', '/product-page/pine-bookshelf'] });
  const wp = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'shopify' });
  assert.equal(rowsOf(wp)['/category/care'], '/blogs/news/tagged/care');
  assert.equal(rowsOf(wp)['/product-category/shelves'], '/collections/shelves');
  assert.ok(item(wp, '/category/care').rules.includes('shopify.blog-tags'));
  const wix = await buildPlan({ urlLists: [f['urls.txt']], from: 'wix', to: 'shopify' });
  assert.equal(rowsOf(wix)['/blog/categories/finishes'], '/blogs/news/tagged/finishes');
});

test('B7: a confirmed rule always links to its source; third-party and own-test sources are never confirmed', () => {
  for (const r of allRules()) {
    if (r.status === 'confirmed') assert.match(r.source.url ?? '', /^https:\/\//, `${r.id} is confirmed but has no source link`);
    if (/BRIX|ITCrowd|redirect-map-(plan|check)/.test(r.source.title)) assert.notEqual(r.status, 'confirmed', r.id);
  }
});

test('B8: Shopify → Shopify writes no rows for addresses Shopify still serves', async () => {
  const f = await files({ 'urls.txt': ['/', '/pages/about', '/products/pine-bookshelf', '/collections/storage', '/collections/storage/products/pine-bookshelf', '/blogs/news', '/blogs/news/oiling', '/blogs/news/tagged/care', '/policies/refund-policy', '/pages/team/marta-oak'] });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'shopify', to: 'shopify' });
  assert.equal(plan.rows.length, 0, plan.rows.map((r) => r.from).join(', '));
  assert.ok(!plan.warnings.some((w) => w.kind === 'collision'));
});

test('B9: Shopify policy pages get a home on other targets', async () => {
  const f = await files({ 'urls.txt': ['/', '/policies/refund-policy', '/policies/privacy-policy'] });
  for (const to of ['webflow', 'custom']) {
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'shopify', to });
    assert.equal(item(plan, '/policies/refund-policy').outcome, 'keeps', to);
  }
});

test('B10: rows from paths Shopify serves itself are blocked', async () => {
  const f = await files({ 'urls.txt': ['/', '/search', '/policies/terms'], 'rules.csv': '/search,/pages/find\n/policies/terms,/pages/terms\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify', rulesFile: f['rules.csv'] });
  assert.ok(!plan.rows.some((r) => r.from === '/search' || r.from.startsWith('/policies/')));
  assert.equal(plan.blocked.filter((b) => b.problem.rule === 'shopify.native-paths').length, 2);
});

test('B11: trailing slashes are kept on Shopify rows and cited wherever they matter', async () => {
  const f = await files({ 'urls.txt': ['/', '/about/', '/visit/hours/'] });
  const shop = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'shopify' });
  assert.equal(rowsOf(shop)['/about/'], '/pages/about');
  assert.ok(item(shop, '/about').rules.includes('shopify.trailing-slash'));
  const wf = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'webflow' });
  assert.equal(item(wf, '/about').outcome, 'keeps');
  assert.ok(item(wf, '/about').rules.includes('webflow.trailing-slash'));
});

test('B12: www and the bare domain are one site; other hosts warn; encoded slashes go to decide', async () => {
  const f = await files({
    'urls.txt': ['https://harborandpine.example/', 'https://www.harborandpine.example/about', 'https://www.harborandpine.example/a%2Fb', 'https://shop.harborandpine.example/x'],
    'old.csv': 'source,target\n/old-about,https://harborandpine.example/about\n',
  });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify', oldRedirects: f['old.csv'] });
  assert.equal(rowsOf(plan)['/old-about'], '/pages/about', 'the apex target is the same site, not an external URL');
  assert.ok(plan.warnings.some((w) => w.kind === 'hosts'), 'a second host is in "Check these"');
  assert.equal(plan.items.find((i) => i.url.includes('%2F')).outcome, 'decide');
  assertNoChains(plan);
});

test('B13: a missing input file exits 2 with a plain message; examples fit the flag', async () => {
  for (const args of [['--urls', '/nonexistent.txt'], ['--sitemap', 'nope.xml'], ['--urls', BIN, '--old-redirects', '/nonexistent.csv'], ['--urls', BIN, '--rules', '/nonexistent.csv']]) {
    const err = await run('node', [BIN, ...args, '--from', 'other', '--to', 'custom']).then(() => null, (e) => e);
    assert.equal(err?.code, 2, args.join(' '));
    assert.match(err.stderr, /there's no file at/);
    assert.doesNotMatch(err.stderr, /ENOENT|stat/);
  }
  const err = await run('node', [BIN, '--urls', BIN, '--from', 'other', '--to', 'webflow', '--posts-collection', '../x']).then(() => null, (e) => e);
  assert.match(err.stderr, /e\.g\. blog\)/);
});

test('B14: a --titles run says how many titles it read and why the rest were missed', async () => {
  const { createServer } = await import('node:http');
  const server = createServer((req, res) => {
    if (req.url === '/robots.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end('User-agent: *\nDisallow: /private\n');
    if (req.url === '/file') return res.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF');
    if (req.url === '/gone') return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Harbor &amp; Pine</title><h1>Hello</h1>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const f = await files({ 'urls.txt': ['/', '/about', '/private/x', '/file', '/gone'].map((p) => base + p) });
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'custom', titles: true, delayMs: 0, allowPrivateNetwork: true });
    const note = plan.notes.find((n) => n.startsWith('Titles:'));
    assert.match(note, /2 of 5 pages read/);
    assert.match(note, /1 blocked by robots\.txt/);
    assert.match(note, /1 not HTML/);
    assert.match(note, /1 answered with an error status/);
  } finally {
    server.close();
  }
});

test('B15: nested blog categories are flattened on Webflow; clashing settings are flagged; /search is a system page on a Webflow source', async () => {
  const f = await files({ 'urls.txt': ['/', '/category/furniture/shelves', '/category/furniture/tables', '/category/care', '/product/pine-bookshelf'] });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'wordpress', to: 'webflow' });
  assert.ok(plan.settings.length <= 1, plan.settings.map((s) => s.text).join(' | '));
  assert.equal(rowsOf(plan)['/category/furniture/shelves'], '/blog-category/shelves');
  assert.match(item(plan, '/category/furniture/shelves').notes.join(' '), /flattened/);

  const wix = await files({ 'urls.txt': ['/', '/blog', '/post/oiling', '/blog/categories/care', '/blog/categories/finishes'] });
  const w = await buildPlan({ urlLists: [wix['urls.txt']], from: 'wix', to: 'webflow' });
  assert.ok(w.warnings.some((x) => x.kind === 'settings' && x.rule === 'webflow.folder-vs-collection'), 'a /blog folder and a "blog" Collection URL clash');

  const wf = await files({ 'urls.txt': ['/', '/search', '/about'] });
  const same = await buildPlan({ urlLists: [wf['urls.txt']], from: 'webflow', to: 'webflow' });
  assert.equal(item(same, '/search').outcome, 'skip');
  assert.equal(same.summary.decide, 0);
});
