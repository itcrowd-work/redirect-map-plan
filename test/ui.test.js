// The local browser interface: it must only answer the page that has the token, only on our
// own address, never take writes from other sites, never read a local path the page names,
// never show its temp folder, and make plans end to end. Made-up Harbor & Pine sites only.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { webflowSite, wordpressSite } from '../demo/sites.js';
import { forPage, startUi } from '../src/ui/server.js';
import { tempDir } from './helpers/tmp.js';

let wp;
let wf;
let ui;
let outDir;
let rulesPath;

before(async () => {
  wp = await wordpressSite();
  wf = await webflowSite();
  outDir = join(await tempDir('rmp-ui-out-'), 'plan');
  const dir = await tempDir('rmp-ui-cli-');
  rulesPath = join(dir, 'my-rules.csv');
  await writeFile(rulesPath, 'old,new\n/about/,/our-story\n');
  ui = await startUi({
    open: false,
    outDir,
    version: 'test',
    userAgent: 'redirect-map-plan test',
    maxBody: 2 * 1024 * 1024,
    defaults: { sitemaps: [`${wp.origin}/wp-sitemap.xml`, join(dir, 'local-sitemap.xml')], rulesFile: rulesPath, from: 'wordpress', to: 'webflow', delay: 0 },
  });
});
after(async () => {
  await ui.close();
  await wp.close();
  await wf.close();
}, { timeout: 15_000 });

/** Raw HTTP so we can set Host/Origin headers that fetch() wouldn't let us forge. */
function raw(path, { method = 'GET', headers = {}, body, timeoutMs = 20_000 } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let gotResponse = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const req = request({ host: '127.0.0.1', port: ui.port, path, method, headers: { host: `127.0.0.1:${ui.port}`, ...headers } }, (res) => {
      gotResponse = true;
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => finish(resolve, { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', (err) => finish(reject, err));
    });
    const timer = setTimeout(() => {
      req.destroy();
      finish(reject, new Error(`${method} ${path}: no response after ${timeoutMs} ms`));
    }, timeoutMs);
    // EPIPE/ECONNRESET while sending can still be followed by the response, so wait for it;
    // but if the connection closes with no response at all, fail now instead of waiting forever.
    req.on('error', (err) => {
      if (err.code !== 'EPIPE' && err.code !== 'ECONNRESET') finish(reject, err);
    });
    req.on('close', () => {
      if (!gotResponse) finish(reject, new Error(`${method} ${path}: connection closed without a response`));
    });
    if (body) req.write(body);
    req.end();
  });
}
const get = (path, headers = {}) => raw(path, { headers: { 'x-rmp-token': ui.token, ...headers } });
const b64 = (text) => Buffer.from(text).toString('base64');
const post = (path, data, headers = {}) =>
  raw(path, {
    method: 'POST',
    body: JSON.stringify(data ?? {}),
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${ui.port}`, 'x-rmp-token': ui.token, ...headers },
  });
/** Wait until the previous plan has fully stopped (cancelling one takes a moment). */
async function idle() {
  for (let i = 0; i < 200; i += 1) {
    if (!JSON.parse((await get('/api/status')).body).busy) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('the previous plan never stopped');
}

/** Collect server-sent events until one of the given types arrives. */
function waitForEvent(types, timeoutMs = 60_000) {
  const since = Date.now();
  return new Promise((resolve, reject) => {
    let events = [];
    const timer = setTimeout(() => reject(new Error(`no ${types} event; got ${events.map((e) => e.type)}`)), timeoutMs);
    const req = request({ host: '127.0.0.1', port: ui.port, path: `/api/events?t=${ui.token}`, headers: { host: `127.0.0.1:${ui.port}` } }, (res) => {
      let buffer = '';
      res.on('data', (chunk) => {
        buffer += chunk;
        let i;
        while ((i = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          const line = block.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          const event = JSON.parse(line.slice(6));
          // The stream first replays the previous run; only count the one we start now.
          if (event.type === 'start') events = event.at >= since ? [event] : [];
          else if (events.length) events.push(event);
          if (types.includes(event.type) && events.length) {
            clearTimeout(timer);
            req.destroy();
            resolve(events);
          }
        }
      });
    });
    req.on('error', () => {});
    req.end();
  });
}
const run = async (form, until = ['done', 'error', 'cancelled', 'suggested']) => {
  await idle();
  const events = waitForEvent(until);
  const res = await post('/api/run', form);
  assert.equal(res.status, 202, res.body);
  return events;
};
const TMP = tmpdir();

test('the page holds no data; the API needs the token; strict CSP', async () => {
  const page = await raw('/');
  assert.equal(page.status, 200);
  assert.ok(!page.body.includes(rulesPath) && !page.body.includes('my-rules.csv') && !page.body.includes(wp.origin), 'no defaults or paths in the page');
  const csp = page.headers['content-security-policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'nonce-[A-Za-z0-9+/=]+'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(page.headers['x-frame-options'], 'DENY');
  for (const path of ['/api/defaults', '/api/results', '/api/status', '/api/download/plan.json']) {
    assert.equal((await raw(path)).status, 403, path);
    assert.equal((await raw(`${path}?t=${ui.token}`)).status, 403, `${path}: the token only works in a header`);
  }
  assert.equal((await raw('/api/events?t=wrong')).status, 403);
  const defaults = JSON.parse((await get('/api/defaults')).body);
  assert.equal(defaults.rulesFile, 'my-rules.csv', 'a file name, never the path');
  assert.deepEqual(defaults.localOld, ['local-sitemap.xml']);
  assert.deepEqual(defaults.sitemaps, [`${wp.origin}/wp-sitemap.xml`], 'web addresses are prefilled');
  assert.equal(defaults.from, 'wordpress');
  assert.equal(defaults.numbers.delay, '0');
  assert.ok(!JSON.stringify(defaults).includes(TMP) && !JSON.stringify(defaults).includes('/home/'));
});

test('a foreign Host header is refused (DNS rebinding)', async () => {
  assert.equal((await raw(`/?t=${ui.token}`, { headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await raw(`/?t=${ui.token}`, { headers: { host: `evil.example:${ui.port}` } })).status, 403);
});

test('writes need the token header, our Origin and JSON (no cross-site requests)', async () => {
  assert.equal((await post('/api/cancel', {}, { 'x-rmp-token': '' })).status, 403);
  assert.equal((await post('/api/cancel', {}, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await post('/api/cancel', {}, { origin: `https://localhost:${ui.port}` })).status, 403);
  assert.equal((await post('/api/cancel', {}, { origin: 'null' })).status, 403);
  assert.equal((await post('/api/cancel', {}, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await raw('/api/cancel', { method: 'PUT' })).status, 405);
});

test('the page can never make the server read a local path, and bad choices are refused', async () => {
  const base = { from: 'wordpress', to: 'webflow' };
  for (const sitemaps of [['/etc/passwd'], ['file:///etc/passwd'], ['C:\\Windows\\win.ini']]) {
    const res = await post('/api/run', { ...base, sitemaps });
    assert.equal(res.status, 400, sitemaps[0]);
    assert.match(res.body, /must be an http\(s\) URL/);
  }
  const url = `${wp.origin}/wp-sitemap.xml`;
  assert.equal((await post('/api/run', { ...base, sitemaps: [url], oldBase: 'file:///etc' })).status, 400);
  assert.equal((await post('/api/run', { ...base, oldFiles: 5 })).status, 400);
  assert.equal((await post('/api/run', [])).status, 400);
  assert.match((await post('/api/run', { from: 'wordpress', to: 'webflow' })).body, /Add the old sitemap URL/);
  assert.match((await post('/api/run', { sitemaps: [url], from: 'joomla', to: 'webflow' })).body, /Pick the platform the old site is on/);
  assert.match((await post('/api/run', { sitemaps: [url], from: 'wordpress', to: 'wordpress' })).body, /Pick where the site is going/);
  assert.match((await post('/api/run', { sitemaps: [url], from: 'wordpress', to: 'shopify', blogHandle: 'News Posts' })).body, /lowercase letters/);
  for (const [field, value] of [['concurrency', '0x10'], ['timeout', '1e3'], ['delay', ' 5 '], ['limit', '0']]) {
    const res = await post('/api/run', { sitemaps: [url], ...base, [field]: value });
    assert.equal(res.status, 400, `${field} ${JSON.stringify(value)}`);
    assert.match(res.body, /whole number/);
  }
});

test('uploads are size-capped', async () => {
  const res = await post('/api/run', { from: 'wordpress', to: 'webflow', oldFiles: [{ name: 'big.txt', data: Buffer.alloc(3 * 1024 * 1024, 65).toString('base64') }] });
  assert.equal(res.status, 413);
});

test('a full plan through the page: progress, titles, results, downloads, save', async () => {
  const events = await run({ sitemaps: [`${wp.origin}/wp-sitemap.xml`], from: 'wordpress', to: 'webflow', titles: true, delay: '0' });
  const types = events.map((e) => e.type);
  assert.equal(types.at(-1), 'done', JSON.stringify(events.at(-1)));
  for (const phase of ['read', 'place', 'titles']) assert.ok(events.some((e) => e.type === 'phase' && e.name === phase), phase);
  const pages = events.filter((e) => e.type === 'page');
  assert.equal(pages.length, 7);
  assert.ok(pages.every((p) => p.status === 200 && p.title));
  assert.deepEqual(events.filter((e) => e.type === 'progress').at(-1), { type: 'progress', done: 7, total: 7 });

  const data = JSON.parse((await get('/api/results')).body);
  assert.equal(data.summary.urls, 7);
  assert.equal(data.redirectFile, 'webflow-redirects.csv');
  assert.deepEqual(data.files, ['plan.html', 'webflow-redirects.csv', 'redirect-map.csv', 'plan.json', 'old-pages.json']);
  assert.ok(data.settings.length >= 1 && data.settings[0].effect);
  assert.equal(data.items.length, 7);
  assert.equal(data.command, `npx redirect-map-check --sitemap ${wp.origin}/wp-sitemap.xml --map redirect-map.csv --base https://staging.example.com`);

  const csv = await get('/api/download/webflow-redirects.csv');
  assert.equal(csv.status, 200);
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.match(csv.headers['content-disposition'], /attachment; filename="webflow-redirects.csv"/);
  assert.match(csv.body, /^source,target\r?\n/);
  assert.match(csv.body, /\/2024\/05\/oiling%-a%-pine%-table/, 'Webflow escaping');
  const html = await get('/api/download/plan.html');
  assert.match(html.headers['content-security-policy'], /sandbox/);
  assert.match(html.body, /3 of 7 URLs need a redirect/);
  const pagesJson = JSON.parse((await get('/api/download/old-pages.json')).body);
  assert.equal(Object.keys(pagesJson.pages).length, 7);
  for (const bad of ['report.html', 'shopify-redirects.csv', '..%2Fplan.json', '%2Fetc%2Fpasswd', 'in', '']) {
    assert.equal((await get(`/api/download/${bad}`)).status, 404, bad);
  }

  // Save: writes the folder, then asks before replacing it.
  const saved = JSON.parse((await post('/api/save', {})).body);
  assert.equal(saved.ok, true);
  assert.equal(saved.path, outDir);
  assert.match(saved.command, new RegExp(`--map "?${join(outDir, 'redirect-map.csv').replace(/[/\\]/g, '.')}`));
  assert.match(await readFile(join(outDir, 'webflow-redirects.csv'), 'utf8'), /^source,target/);
  const again = JSON.parse((await post('/api/save', {})).body);
  assert.equal(again.exists, true);
  assert.equal(JSON.parse((await post('/api/save', { overwrite: true })).body).ok, true);
});

test('the temp folder never reaches the page or the files it hands over', async () => {
  const pages = ['/about', '/journal/oiling-a-pine-table'].map((p) => `${wf.origin}${p}`).join('\n');
  const events = await run({
    from: 'webflow', to: 'shopify',
    oldFiles: [{ name: 'my urls.txt', data: b64(`${pages}\n`) }],
    oldRedirectsFile: { name: 'old.csv', data: b64('source,target\n/store/pine-shelf,/product/pine-bookshelf\n') },
    rulesFile: { name: 'rules.csv', data: b64('old,new\n/about,/pages/our-story\nnot a url,/x\n') },
  });
  assert.equal(events.at(-1).type, 'done', JSON.stringify(events.at(-1)));
  const results = (await get('/api/results')).body;
  assert.ok(!results.includes(TMP) && !results.includes('rmp-ui-'), 'results');
  assert.match(JSON.parse(results).command, /--urls "my urls\.txt" /, 'the dropped file by its own name, quoted');
  for (const name of JSON.parse(results).files) {
    const body = (await get(`/api/download/${name}`)).body;
    assert.ok(!body.includes(TMP) && !body.includes('rmp-ui-'), name);
  }
});

test('Not sure: the suggestion shows the evidence and makes no plan', async () => {
  const events = await run({ sitemaps: [`${wp.origin}/wp-sitemap.xml`], from: 'suggest' });
  const last = events.at(-1);
  assert.equal(last.type, 'suggested');
  assert.equal(last.suggestions[0].id, 'wordpress');
  assert.ok(last.suggestions[0].evidence.some((e) => /wp-sitemap/.test(e)));
  assert.equal((await get('/api/results')).status, 404, 'no plan until a platform is picked');
});

test('a dropped sitemap index can only reach files dropped with it', async () => {
  const outside = join(await tempDir('rmp-ui-secret-'), 'secret.xml');
  await writeFile(outside, '<urlset><url><loc>https://www.harborandpine.example/from-elsewhere</loc></url></urlset>');
  const index = `<sitemapindex><sitemap><loc>pages.xml</loc></sitemap><sitemap><loc>${outside}</loc></sitemap></sitemapindex>`;
  const pages = '<urlset><url><loc>https://www.harborandpine.example/about</loc></url></urlset>';
  const events = await run({ from: 'wordpress', to: 'webflow', oldFiles: [{ name: 'index.xml', data: b64(index) }, { name: 'pages.xml', data: b64(pages) }] });
  const last = events.at(-1);
  assert.equal(last.type, 'error');
  assert.match(last.message, /outside the files you picked/);
  assert.ok(!last.message.includes(TMP) && !last.message.includes('rmp-ui-'), last.message);
  // The same files without the outside child plan fine (index and child found each other).
  const ok = await run({ from: 'wordpress', to: 'webflow', oldFiles: [{ name: 'index.xml', data: b64('<sitemapindex><sitemap><loc>pages.xml</loc></sitemap></sitemapindex>') }, { name: '../../pages.xml', data: b64(pages) }] });
  assert.equal(ok.at(-1).type, 'done', JSON.stringify(ok.at(-1)));
});

test('one plan at a time; cancel stops a slow run at once', async () => {
  const slow = createServer((req, res) => {
    const base = `http://127.0.0.1:${slow.address().port}`;
    if (req.url === '/sitemap.xml') return res.writeHead(200, { 'content-type': 'application/xml' }).end(`<urlset>${Array.from({ length: 20 }, (_, i) => `<url><loc>${base}/p${i}</loc></url>`).join('')}</urlset>`);
    if (req.url === '/robots.txt') return res.writeHead(404).end();
    const t = setTimeout(() => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Slow</title>'), 2000);
    res.on('close', () => clearTimeout(t));
    return;
  });
  await new Promise((r) => slow.listen(0, '127.0.0.1', r));
  try {
    await idle();
    const done = waitForEvent(['cancelled', 'done', 'error']);
    const form = { sitemaps: [`http://127.0.0.1:${slow.address().port}/sitemap.xml`], from: 'other', to: 'custom', titles: true, delay: '0', concurrency: '1', timeout: '60000' };
    const [a, b] = await Promise.all([post('/api/run', form), post('/api/run', form)]);
    assert.deepEqual([a.status, b.status].sort(), [202, 409], 'exactly one starts');
    await new Promise((r) => setTimeout(r, 300));
    const started = Date.now();
    assert.equal((await post('/api/cancel', {})).status, 200);
    const events = await done;
    assert.equal(events.at(-1).type, 'cancelled');
    assert.ok(Date.now() - started < 3000, 'stopped without waiting for the slow pages');
    await idle();
  } finally {
    slow.closeAllConnections?.();
    slow.close();
  }
});

test('the browser script never uses innerHTML', async () => {
  const js = (await readFile(new URL('../src/ui/client.js', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});

test('page wording: flags become form labels, URLs are left alone', () => {
  assert.equal(forPage('pass --old-base to name it'), 'pass “Old site’s address” to name it'.replace('’', "'"));
  assert.equal(forPage('/summer-sale--limit stays'), '/summer-sale--limit stays');
  assert.equal(
    forPage('Its URLs would go unplanned. Re-run, or save the child sitemaps that load and pass each one with --sitemap, or plan from a URL list with --urls.'),
    'Its URLs would go unplanned. Run it again, or drop the child sitemaps that load as files, or drop a list of URLs instead.',
  );
});

test('redirect-map-plan ui starts, prints the address with its token, and stops on Ctrl+C', async () => {
  const bin = fileURLToPath(new URL('../bin/redirect-map-plan.js', import.meta.url));
  const child = spawn(process.execPath, [bin, 'ui', '--no-open', '--port', '0', '--from', 'webflow']);
  const address = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`no address: ${out}`)), 10_000);
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]{48}/);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
  });
  const res = await fetch(address);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Plan a migration's redirects before the move/);
  const exited = new Promise((r) => child.once('exit', (code) => r(code)));
  if (process.platform === 'win32') {
    // Windows has no console Ctrl+C deliverable via kill('SIGINT'); stop it another way and confirm it exits.
    child.kill();
    const code = await exited;
    assert.ok(code === 0 || code === null, `the server stopped (exit ${code})`);
  } else {
    child.kill('SIGINT');
    assert.equal(await exited, 0);
  }
});

test('cancel also stops a sitemap that is still loading', async () => {
  const slow = createServer((req, res) => {
    if (req.url === '/robots.txt') return res.writeHead(404).end();
    const t = setTimeout(() => res.writeHead(200, { 'content-type': 'application/xml' }).end('<urlset></urlset>'), 30_000);
    res.on('close', () => clearTimeout(t));
    return;
  });
  await new Promise((r) => slow.listen(0, '127.0.0.1', r));
  try {
    await idle();
    const done = waitForEvent(['cancelled', 'done', 'error']);
    assert.equal((await post('/api/run', { sitemaps: [`http://127.0.0.1:${slow.address().port}/sitemap.xml`], from: 'other', to: 'custom', timeout: '60000' })).status, 202);
    await new Promise((r) => setTimeout(r, 300));
    const started = Date.now();
    await post('/api/cancel', {});
    const events = await done;
    assert.equal(events.at(-1).type, 'cancelled', JSON.stringify(events.at(-1)));
    assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
    await idle();
  } finally {
    slow.closeAllConnections?.();
    slow.close();
  }
});

test('when the usual port is taken, ui uses a free one; a port you chose that is taken is an error', async () => {
  const bin = fileURLToPath(new URL('../bin/redirect-map-plan.js', import.meta.url));
  const { DEFAULT_PORT } = await import('../src/ui/server.js');
  const blocker = createServer();
  const blocked = await new Promise((r) => {
    blocker.once('error', () => r(false));
    blocker.listen(DEFAULT_PORT, '127.0.0.1', () => r(true));
  });
  const start = (args) => {
    const child = spawn(process.execPath, [bin, 'ui', '--no-open', ...args]);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    return { child, output: () => out, exit: new Promise((r) => child.once('exit', (code) => r(code))) };
  };
  try {
    const a = start([]);
    for (let i = 0; i < 100 && !/127\.0\.0\.1:\d+/.test(a.output()); i += 1) await new Promise((r) => setTimeout(r, 50));
    const port = Number(a.output().match(/127\.0\.0\.1:(\d+)/)?.[1]);
    assert.ok(port > 0, a.output());
    if (blocked) assert.notEqual(port, DEFAULT_PORT);
    if (process.platform === 'win32') {
      // Windows has no console Ctrl+C deliverable via kill('SIGINT'); stop it another way and confirm it exits.
      a.child.kill();
      const code = await a.exit;
      assert.ok(code === 0 || code === null, `the server stopped (exit ${code})`);
    } else {
      a.child.kill('SIGINT');
      assert.equal(await a.exit, 0);
    }
    if (blocked) {
      const b = start(['--port', String(DEFAULT_PORT)]);
      assert.equal(await b.exit, 2);
      assert.match(b.output(), new RegExp(`port ${DEFAULT_PORT} is in use; pick another with --port`));
    }
  } finally {
    blocker.close();
  }
});
