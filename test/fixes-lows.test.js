// The Low findings of the full pre-release QA (27 Nov 2026) fixed after the first round:
// L1, L10, L15 and L17. Made-up Harbor & Pine data only.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildPlan } from '../src/plan.js';
import { tempDir } from './helpers/tmp.js';

const run = promisify(execFile);
const BIN = fileURLToPath(new URL('../bin/redirect-map-plan.js', import.meta.url));
const B = 'https://www.harborandpine.example';

async function cli(args) {
  try {
    const r = await run('node', [BIN, ...args]);
    return { code: 0, out: r.stdout, err: r.stderr };
  } catch (e) {
    return { code: e.code, out: e.stdout, err: e.stderr };
  }
}

test('L1: an unreadable child sitemap suggests flags the planner has', async () => {
  const dir = await tempDir('rmp-lows-');
  await writeFile(join(dir, 'pages.xml'), `<urlset><url><loc>${B}/about</loc></url></urlset>`);
  await writeFile(join(dir, 'index.xml'), '<sitemapindex><sitemap><loc>pages.xml</loc></sitemap><sitemap><loc>missing.xml</loc></sitemap></sitemapindex>');
  const r = await cli(['--sitemap', join(dir, 'index.xml'), '--from', 'other', '--to', 'shopify', '--out', join(dir, 'out')]);
  assert.equal(r.code, 1);
  assert.match(r.err, /child sitemap .* could not be read/);
  assert.doesNotMatch(r.err, /allow-partial-sitemaps/);
  assert.match(r.err, /--sitemap/);
  assert.match(r.err, /--urls/);
});

test('L15: numbers are digits only, one-value flags are given once, target-only settings fit the target', async () => {
  const dir = await tempDir('rmp-lows-');
  const urls = join(dir, 'urls.txt');
  await writeFile(urls, `${B}/\n${B}/about\n`);
  const base = ['--urls', urls, '--from', 'other', '--out', join(dir, 'out'), '-q'];
  for (const [flag, value] of [['--concurrency', '0x10'], ['--timeout', '1e3'], ['--delay', ' 5 '], ['--limit', '2.0']]) {
    const r = await cli([...base, '--to', 'webflow', flag, value]);
    assert.equal(r.code, 2, `${flag} ${JSON.stringify(value)}`);
    assert.match(r.err, /must be a whole number/);
  }
  assert.equal((await cli([...base, '--to', 'webflow', '--delay', '0', '--limit', '2'])).code, 0);
  const twice = await cli([...base, '--to', 'webflow', '--rules', urls, '--rules', urls]);
  assert.equal(twice.code, 2);
  assert.match(twice.err, /--rules was given 2 times; give it once/);
  assert.equal((await cli([...base, '--to', 'webflow', '--urls', urls])).code, 0, '--urls is repeatable');
  const handle = await cli([...base, '--to', 'webflow', '--blog-handle', 'news']);
  assert.equal(handle.code, 2);
  assert.match(handle.err, /--blog-handle only applies with --to shopify/);
  const coll = await cli([...base, '--to', 'shopify', '--posts-collection', 'blog']);
  assert.equal(coll.code, 2);
  assert.match(coll.err, /--posts-collection only applies with --to webflow/);
  assert.equal((await cli([...base, '--to', 'shopify', '--blog-handle', 'journal'])).code, 0);
  assert.equal((await cli([...base, '--to', 'webflow', '--posts-collection', 'journal'])).code, 0);
});

test('L17: a stopped test process removes its temp folder', { skip: process.platform === 'win32' && 'SIGTERM does not run JS exit handlers on Windows, so the exit-handler cleanup is POSIX-only' }, async () => {
  const helper = new URL('./helpers/tmp.js', import.meta.url).href;
  // Stopped with SIGTERM: the folder is removed and the process still ends by that signal.
  const child = spawn(process.execPath, ['--input-type=module', '-e', `const { tempDir } = await import(${JSON.stringify(helper)}); console.log(await tempDir('rmp-l17-')); setInterval(() => {}, 1000);`]);
  const dir = await new Promise((resolve) => child.stdout.once('data', (d) => resolve(String(d).trim())));
  assert.ok(existsSync(dir));
  const ended = new Promise((resolve) => child.once('exit', (code, signal) => resolve(signal)));
  child.kill('SIGTERM');
  assert.equal(await ended, 'SIGTERM');
  assert.equal(existsSync(dir), false);
});

test('L17: leftovers from a killed run are swept', async () => {
  const helper = new URL('./helpers/tmp.js', import.meta.url).href;
  // A marked folder older than a day is removed by the next run; an unmarked one is left alone.
  const stale = join(tmpdir(), `rmp-l17-stale-${process.pid}`);
  const other = join(tmpdir(), `rmp-l17-other-${process.pid}`);
  mkdirSync(stale);
  mkdirSync(other);
  writeFileSync(join(stale, '.redirect-map-test'), '');
  const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  utimesSync(join(stale, '.redirect-map-test'), old, old);
  writeFileSync(join(other, '.something-else'), '');
  const sweep = spawn(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(helper)});`]);
  await new Promise((resolve) => sweep.once('exit', resolve));
  assert.equal(existsSync(stale), false);
  assert.ok(existsSync(other));
  const { rmSync } = await import('node:fs');
  rmSync(other, { recursive: true, force: true });
});

test('L10: an old redirect to a case variant of a listed URL is named in Check these, not guessed', async () => {
  const dir = await tempDir('rmp-lows-');
  const urls = join(dir, 'urls.txt');
  await writeFile(urls, `${B}/about\n`);
  await writeFile(join(dir, 'old.csv'), 'source,target\n/case,/About\n/x,/about\n');
  await writeFile(join(dir, 'rules.csv'), 'old,new\n/about,/pages/our-story\n');
  const plan = await buildPlan({ urlLists: [urls], from: 'webflow', to: 'shopify', oldRedirects: join(dir, 'old.csv'), rulesFile: join(dir, 'rules.csv') });
  const rows = Object.fromEntries(plan.rows.map((r) => [r.from, r.to]));
  assert.equal(rows['/x'], '/pages/our-story', 'the exact URL follows the live page');
  assert.equal(rows['/case'], '/pages/about', 'planned for the address as written');
  const w = plan.warnings.filter((x) => x.kind === 'old-redirect-case');
  assert.equal(w.length, 1);
  assert.deepEqual(w[0].examples, ['/case']);
  assert.match(w[0].text, /\/case → \/About; listed: \/about/);
});

test('L10: Shopify serves /password itself (shopify.dev), so no row; /checkout is unsourced and unchanged', async () => {
  const dir = await tempDir('rmp-lows-');
  const urls = join(dir, 'urls.txt');
  await writeFile(urls, ['/password', '/password/reset', '/checkout'].map((p) => `${B}${p}`).join('\n'));
  const plan = await buildPlan({ urlLists: [urls], from: 'webflow', to: 'shopify' });
  const by = Object.fromEntries(plan.items.map((i) => [i.path, i]));
  assert.equal(by['/password'].outcome, 'blocked');
  assert.ok(by['/password'].rules.includes('shopify.password-page'));
  assert.equal(by['/password/reset'].outcome, 'changes');
  assert.equal(by['/checkout'].outcome, 'changes');
  assert.ok(!plan.rows.some((r) => r.from === '/password'));
});
