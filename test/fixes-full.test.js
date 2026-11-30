// One test per finding of the full pre-release QA (27 Nov 2026), plus tests for the gaps its
// mutation run found (code that ran but nothing checked). Made-up Harbor & Pine data only.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseRedirectMap } from 'redirect-map-check/inputs';
import { buildPlan, detectSource } from '../src/plan.js';
import { renderHtml } from '../src/report/html.js';
import { renderSummary } from '../src/report/terminal.js';
import { checkCommand, redirectFileCsv, writePlan } from '../src/write.js';
import { tempDir } from './helpers/tmp.js';

const run = promisify(execFile);
const BIN = fileURLToPath(new URL('../bin/redirect-map-plan.js', import.meta.url));
const B = 'https://www.harborandpine.example';

async function files(map) {
  const dir = await tempDir('rmp-full-');
  const out = { dir };
  for (const [name, content] of Object.entries(map)) {
    out[name] = join(dir, name);
    await writeFile(out[name], Array.isArray(content) ? content.map((p) => (p.startsWith('http') ? p : `${B}${p}`)).join('\n') : content);
  }
  return out;
}
const rowsOf = (plan) => Object.fromEntries(plan.rows.map((r) => [r.from, r.to]));
const ESC = /\x1b\[/; // eslint-disable-line no-control-regex

// ---- Medium findings ----

test('M1: no colour codes when stdout is a pipe, with NO_COLOR, or by default in the library', async () => {
  const f = await files({ 'urls.txt': ['/', '/about'] });
  const piped = await run('node', [BIN, '--urls', f['urls.txt'], '--from', 'other', '--to', 'shopify', '--out', join(f.dir, 'out')]);
  assert.doesNotMatch(piped.stdout, ESC, 'stdout is a pipe here');
  const noColor = await run('node', [BIN, '--urls', f['urls.txt'], '--from', 'other', '--to', 'shopify', '--out', join(f.dir, 'out2')], { env: { ...process.env, NO_COLOR: '1' } });
  assert.doesNotMatch(noColor.stdout, ESC);
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify' });
  const paths = { redirects: 'r.csv', html: 'p.html', map: 'm.csv', command: 'npx x' };
  assert.doesNotMatch(renderSummary(plan, paths), ESC, 'colour is opt-in');
  assert.match(renderSummary(plan, paths, { color: true }), ESC);
});

test('M2: old redirects with %2F, %3F, %23 or a slash-only path never give a broken row', async () => {
  const f = await files({
    'urls.txt': ['/', '/about'],
    'old.csv': 'source,target\n/%2F,/about\n/q%3Fnot-a-query,/about\n/x%23y,/about\n/a%2Fb,/about\n/ok-old,/about\n',
  });
  for (const to of ['shopify', 'webflow', 'custom']) {
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to, oldRedirects: f['old.csv'] });
    for (const r of plan.rows) {
      assert.ok(r.from && r.from.startsWith('/'), `${to}: empty or odd source ${JSON.stringify(r.from)}`);
      assert.doesNotMatch(r.from.replace(/%\?/g, ''), /[?#]/, `${to}: ${r.from}`);
    }
    assert.equal(plan.rows.filter((r) => r.origin === 'old-redirect').length, 1, `${to}: only /ok-old gets a row from the old redirects`);
    assert.equal(plan.notes.filter((n) => /is left out: its old path has an encoded/.test(n)).length, 4, to);
    const csv = redirectFileCsv(plan);
    assert.equal(parseRedirectMap(csv).problems.length, 0, `${to}: the checker reads the file`);
  }
  const g = await files({ 'urls.txt': [`${B}//`, `${B}/`] });
  const plan = await buildPlan({ urlLists: [g['urls.txt']], from: 'other', to: 'shopify' });
  assert.ok(plan.items.every((i) => i.path === '/'), 'a slash-only path is the home page');
  assert.equal(plan.summary.changes, plan.rows.length, 'every "must change" has its row');
});

test('M3: rules-file pins must be a path from the root or an http(s) URL', async () => {
  const f = await files({
    'urls.txt': ['/', '/about', '/team', '/visit'],
    'rules.csv': 'old,new\n/about,pages/our-story\n/team,//evil.example/x\n/visit,javascript:alert(1)\n/about,/pages/our story\n',
  });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify', rulesFile: f['rules.csv'] });
  for (const r of plan.rows) assert.match(r.to, /^\/(?!\/)\S*$|^https?:\/\//, r.to);
  const problems = plan.notes.filter((n) => /^Rules file line \d+: .* isn't a path starting with \/ or an http\(s\) URL; ignored\./.test(n));
  assert.equal(problems.length, 4, plan.notes.join('\n'));
  assert.ok(plan.notes.some((n) => /^Rules file line 2:/.test(n)), 'line numbers are file lines');
});

test('M4: control characters in old URLs never reach the terminal or the CSVs', async () => {
  const f = await files({ 'urls.txt': ['/', '/cart/%1B]0;PWNED%07', '/a%0Ab', '/e%00f', '/apps/%1B[31mFAKE'] });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify' });
  assert.equal(plan.summary.decide, 4);
  assert.equal(plan.rows.length, 0);
  const out = renderSummary(plan, { redirects: 'r', html: 'h', map: 'm', command: 'c' });
  assert.doesNotMatch(out, /[\u0000-\u0008\u000b-\u001f\u007f]/, 'only newlines and tabs of our own'); // eslint-disable-line no-control-regex
  const text = renderSummary({ ...plan, warnings: [{ text: 'evil \u001b]0;x\u0007 title' }] }, { redirects: 'r', html: 'h', map: 'm', command: 'c' });
  assert.match(text, /evil \\u001b\]0;x\\u0007 title/, 'shown as visible escapes');
});

test('M5: WordPress sitemap file names are recognised in Windows paths', async () => {
  const { PLATFORMS } = await import('../src/platforms/index.js');
  const ctx = { groupCount: new Map(), sitemapFiles: new Set(), isBlogGroup: () => false, categoryBase: 'category' };
  for (const file of ['C:\\Users\\Ana Pop\\site\\wp-sitemap-posts-post-1.xml', '/home/ana/site/post-sitemap2.xml', 'wp-sitemap-posts-post-1.xml']) {
    const cls = PLATFORMS.wordpress.from.classify({ path: '/oiling-a-pine-table', segments: ['oiling-a-pine-table'], query: '', sitemapFile: file }, ctx);
    assert.equal(cls.type, 'post', file);
  }
});

test('M6: every blocked row is listed in plan.html, old redirects included', async () => {
  const f = await files({ 'urls.txt': ['/', '/about'], 'old.csv': 'source,target\n/cart/old,/about\n/shop/pine,/about\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify', oldRedirects: f['old.csv'] });
  assert.equal(plan.summary.blocked, 2);
  const html = renderHtml(plan);
  const section = html.slice(html.indexOf("Can&#39;t get a redirect") > -1 ? html.indexOf("Can&#39;t get a redirect") : html.indexOf("Can't get a redirect"));
  assert.match(section, /\/cart\/old/);
  assert.match(section, /\/shop\/pine/);
});

test('M6: an exact repeat in the old redirects is one row and a note, not a block', async () => {
  const f = await files({ 'urls.txt': ['/', '/about'], 'old.csv': 'source,target\n/old-about,/about\n/old-about,/about\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify', oldRedirects: f['old.csv'] });
  assert.equal(plan.rows.filter((r) => r.origin === 'old-redirect').length, 1);
  assert.equal(plan.summary.blocked, 0);
  assert.ok(plan.notes.some((n) => /line 3 repeats line 2/.test(n)));
});

test('M7: the homepage, --help and the User-Agent link to a page that exists (the README section)', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.homepage, 'https://itcrowd.work/tools/redirect-map-plan/');
  const help = (await run('node', [BIN, '--help'])).stdout;
  assert.match(help, /redirect-map-plan\/\d+\.\d+\.\d+ \(\+https:\/\/itcrowd\.work\/tools\/redirect-map-plan\/#for-site-owners\)/);
  assert.doesNotMatch(help, /github\.com\/itcrowd-work\/redirect-map-plan#for-site-owners/);
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /^## For site owners$/m, 'the #for-site-owners anchor exists');
  assert.match(readme, /User-agent: redirect-map-plan\n\s*Disallow: \//);
});

// ---- Low findings worth a test ----

test('L2: old-redirect sources that differ only by a trailing slash give one row', async () => {
  const f = await files({ 'urls.txt': ['/', '/journal', '/stories'], 'old.csv': 'source,target\n/blog/,/journal\n/blog,/stories\n' });
  for (const to of ['shopify', 'custom']) {
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to, oldRedirects: f['old.csv'] });
    assert.equal(plan.rows.filter((r) => r.item.path === '/blog').length, 1, to);
    assert.ok(plan.blocked.some((b) => /differ only by a trailing slash/.test(b.problem.text)), to);
  }
});

test('L3: a path of 200,000 slashes is planned quickly', async () => {
  const f = await files({ 'urls.txt': [`${B}/${'/'.repeat(200_000)}`, `${B}/x${'/'.repeat(200_000)}`] });
  const t = Date.now();
  await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify' });
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});

test('L4: a run removes redirect files for other targets from its folder, and keeps (and names) an old old-pages.json', async () => {
  const f = await files({ 'urls.txt': ['/', '/about'] });
  const out = join(f.dir, 'out');
  await writePlan(await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'webflow' }), out);
  await writeFile(join(out, 'old-pages.json'), '{"version":1,"pages":{}}');
  const files2 = await writePlan(await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify' }), out);
  const names = await readdir(out);
  assert.ok(!names.includes('webflow-redirects.csv'));
  assert.ok(names.includes('shopify-redirects.csv'));
  assert.ok(names.includes('old-pages.json'), 'never deleted: it may be the only copy of the old titles');
  assert.equal(files2.stalePages, join(out, 'old-pages.json'));
});

test('L5: the printed next command quotes paths with spaces', async () => {
  const cmd = checkCommand({ inputs: { sitemaps: [], urlLists: ['/tmp/with space/urls.txt'] } }, 'C:\\Users\\Ana Pop\\plan');
  assert.match(cmd, /--urls "\/tmp\/with space\/urls\.txt"/);
  assert.match(cmd, /--map "C:\\Users\\Ana Pop\\plan[\\/]redirect-map\.csv"/);
});

test('L8: a CSV that can\'t be read exits 2; a sitemap that can\'t be fetched exits 1', async () => {
  const f = await files({ 'urls.txt': ['/', '/about'], 'old.csv': 'source,target\n"/unclosed,/about\n' });
  const bad = await run('node', [BIN, '--urls', f['urls.txt'], '--from', 'other', '--to', 'shopify', '--old-redirects', f['old.csv'], '--out', join(f.dir, 'o')]).then(() => null, (e) => e);
  assert.equal(bad?.code, 2, bad?.stderr);
  const server = createServer((req, res) => res.writeHead(500).end());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${server.address().port}/sitemap.xml`;
    const down = await run('node', [BIN, '--sitemap', url, '--from', 'other', '--to', 'shopify', '--out', join(f.dir, 'o2')]).then(() => null, (e) => e);
    assert.equal(down?.code, 1, down?.stderr);
  } finally {
    server.close();
  }
});

test('L9: a rules file with a from,to header is read as a header, and repeated pins are named', async () => {
  const f = await files({ 'urls.txt': ['/', '/team'], 'rules.csv': 'from,to\n/team,/pages/crew\n/team,/pages/people\n' });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify', rulesFile: f['rules.csv'] });
  assert.ok(!plan.rows.some((r) => r.item.path === '/from'));
  assert.equal(rowsOf(plan)['/team'], '/pages/people');
  assert.ok(plan.notes.some((n) => /line 3: \/team is pinned twice/.test(n)));
});

// ---- Mutation gaps: behaviour that ran in tests but nothing checked ----

test('gap: without --titles, no page is fetched (only the sitemap)', async () => {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.url);
    if (req.url === '/sitemap.xml') return res.writeHead(200, { 'content-type': 'application/xml' }).end(`<urlset><url><loc>http://127.0.0.1:${server.address().port}/about</loc></url></urlset>`);
    res.writeHead(200, { 'content-type': 'text/html' }).end('<title>x</title>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    await buildPlan({ sitemaps: [`${base}/sitemap.xml`], from: 'other', to: 'custom', delayMs: 0 });
    assert.deepEqual(seen.filter((u) => u !== '/robots.txt'), ['/sitemap.xml']);
    seen.length = 0;
    await buildPlan({ sitemaps: [`${base}/sitemap.xml`], from: 'other', to: 'custom', delayMs: 0, titles: true });
    assert.ok(seen.includes('/about'), 'with --titles the page is fetched');
  } finally {
    server.close();
  }
});

test('gap: --limit plans only the first N URLs', async () => {
  const f = await files({ 'urls.txt': ['/', '/a', '/b', '/c', '/d'] });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify', limit: 2 });
  assert.equal(plan.summary.urls, 2);
  assert.equal(plan.items.length, 2);
});

test('gap: Webflow warns past its recommended 1,000 redirects, and not at 1,000', async () => {
  const many = (n) => Array.from({ length: n }, (_, i) => `/old-page-${i}?x=1`);
  for (const [n, warned] of [[1000, false], [1001, true]]) {
    const f = await files({ 'urls.txt': ['/', ...Array.from({ length: n }, (_, i) => `/Old_Page_${i}`)] });
    const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'webflow' });
    assert.equal(plan.rows.length, n);
    assert.equal(plan.warnings.some((w) => w.kind === 'limit' && w.rule === 'webflow.redirect-limit'), warned, `${n} rows`);
  }
  assert.ok(many(1));
});

test('gap: platform detection ranks the platform with the strongest evidence first', async () => {
  const f = await files({
    'wp.txt': ['/', '/category/care', '/tag/pine', '/author/marta', '/2024/05/oiling-a-pine-table', '/products/x'],
    'shop.txt': ['/', '/products/pine-bookshelf', '/products/oak-stool', '/collections/storage', '/pages/about', '/blogs/news/oiling'],
  });
  const wp = await detectSource({ urlLists: [f['wp.txt']] });
  assert.equal(wp[0].id, 'wordpress');
  const shop = await detectSource({ urlLists: [f['shop.txt']] });
  assert.equal(shop[0].id, 'shopify');
  assert.ok(shop[0].score > (shop[1]?.score ?? 0));
  assert.ok(shop[0].evidence.length > 0);
});

test('gap: plan.json holds the plan without internal fields, and the version', async () => {
  const f = await files({ 'urls.txt': ['/', '/about', '/old_page'] });
  const plan = await buildPlan({ urlLists: [f['urls.txt']], from: 'other', to: 'shopify' });
  const out = join(f.dir, 'out');
  const written = await writePlan(plan, out, { version: '9.9.9' });
  const json = JSON.parse(await readFile(written.json, 'utf8'));
  assert.equal(json.version, '9.9.9');
  assert.equal(json.from.id, 'other');
  assert.equal(json.to.id, 'shopify');
  assert.equal(json.rows.length, plan.rows.length);
  assert.ok(json.rows.every((r) => !('item' in r) && r.from && r.to && r.oldUrl));
  assert.deepEqual(json.summary.urls, 3);
  assert.ok(Array.isArray(json.rules) && json.rules.every((r) => r.id && r.status));
});
