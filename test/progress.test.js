// Progress, cancel and the dropped-files folder: what the browser interface relies on.
// Made-up Harbor & Pine paths on a local server only.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildPlan, detectSource } from '../src/plan.js';
import { tempDir } from './helpers/tmp.js';

const PATHS = ['/', '/about', '/blog/spring-menu', '/blog/summer-menu', '/blog/autumn-menu', '/contact'];

async function site({ slow = 0 } = {}) {
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === '/sitemap.xml') {
      return res.writeHead(200, { 'content-type': 'application/xml' }).end(`<urlset>${PATHS.map((p) => `<url><loc>${base}${p}</loc></url>`).join('')}</urlset>`);
    }
    if (req.url === '/robots.txt') return res.writeHead(404).end();
    setTimeout(() => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<title>Harbor &amp; Pine ${req.url}</title><h1>${req.url}</h1>`), slow);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections?.();
      return new Promise((r) => server.close(r));
    },
  };
}

test('onPhase and onProgress report each step, and every page once when titles are read', async () => {
  const s = await site();
  try {
    const phases = [];
    const progress = [];
    const pages = [];
    const plan = await buildPlan({
      sitemaps: [`${s.base}/sitemap.xml`], from: 'wordpress', to: 'webflow', titles: true, delayMs: 0,
      onPhase: (name, detail) => phases.push([name, detail]),
      onProgress: (done, total) => progress.push([done, total]),
      onPage: (p) => pages.push(p),
    });
    assert.deepEqual(phases.map(([n]) => n), ['read', 'place', 'titles']);
    assert.equal(phases[1][1].urls, PATHS.length);
    const total = phases[2][1].pages;
    assert.ok(total > 0);
    assert.deepEqual(progress[0], [0, total]);
    assert.deepEqual(progress.at(-1), [total, total]);
    assert.equal(pages.length, total);
    assert.ok(pages.every((p) => p.status === 200 && /Harbor & Pine/.test(p.title)));
    assert.equal(Object.keys(plan.pages).length, total);
  } finally {
    await s.close();
  }
});

test('a fired signal stops the plan with ECANCELLED, also in the middle of reading titles', async () => {
  const s = await site({ slow: 300 });
  try {
    const before = AbortSignal.abort();
    await assert.rejects(buildPlan({ sitemaps: [`${s.base}/sitemap.xml`], from: 'wordpress', to: 'webflow', signal: before }), { code: 'ECANCELLED' });

    const controller = new AbortController();
    let seen = 0;
    const started = Date.now();
    await assert.rejects(
      buildPlan({
        sitemaps: [`${s.base}/sitemap.xml`], from: 'wordpress', to: 'webflow', titles: true, delayMs: 0, concurrency: 1, timeoutMs: 60_000, signal: controller.signal,
        onProgress: (done) => {
          seen = done;
          if (done === 1) controller.abort();
        },
      }),
      { code: 'ECANCELLED' },
    );
    assert.ok(seen < PATHS.length, `stopped after ${seen} pages`);
    assert.ok(Date.now() - started < 5000);
    await assert.rejects(detectSource({ sitemaps: [`${s.base}/sitemap.xml`], signal: AbortSignal.abort() }), { code: 'ECANCELLED' });
  } finally {
    await s.close();
  }
});

test('confineTo: a dropped sitemap index can only point at files dropped with it', async () => {
  const dir = await tempDir('rmp-confine-');
  const dropped = join(dir, 'in');
  await mkdir(dropped);
  await writeFile(join(dir, 'private.xml'), '<urlset><url><loc>https://www.harborandpine.example/from-elsewhere</loc></url></urlset>');
  await writeFile(join(dropped, 'pages.xml'), '<urlset><url><loc>https://www.harborandpine.example/about</loc></url></urlset>');
  await writeFile(join(dropped, 'index.xml'), `<sitemapindex><sitemap><loc>${join(dropped, 'pages.xml')}</loc></sitemap><sitemap><loc>${join(dir, 'private.xml')}</loc></sitemap></sitemapindex>`);
  const opts = { sitemaps: [join(dropped, 'index.xml')], from: 'wordpress', to: 'webflow' };
  await assert.rejects(buildPlan({ ...opts, confineTo: dropped }), /outside the files you picked/);
  await assert.rejects(detectSource({ sitemaps: opts.sitemaps, confineTo: dropped }), /outside the files you picked/);
  // Without it (the command line, where you named the file yourself) the index is followed.
  const plan = await buildPlan(opts);
  assert.ok(plan.items.some((i) => i.path === '/from-elsewhere'));
});
