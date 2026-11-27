// Non-ASCII letters and spaces in Webflow old paths (live test on a webflow.io site, 27 Nov 2026):
// Webflow refuses /café and /a b as they are and matches the percent-encoded, escaped form.
// Made-up Harbor & Pine data only.

import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildPlan } from '../src/plan.js';
import { PLATFORMS } from '../src/platforms/index.js';
import { encodeForRequest, readOldPath } from '../src/platforms/webflow.js';
import { redirectFileCsv } from '../src/write.js';
import { tempDir } from './helpers/tmp.js';

const B = 'https://www.harborandpine.example';
const fmt = (path, item) => PLATFORMS.webflow.to.formatSource(path, item);

test('Webflow file: the exact forms that redirected in the live test', () => {
  // The four rows Webflow accepted and that redirected, built from the decoded paths.
  assert.equal(fmt('/rmp-café2'), '/rmp%-caf%%C3%%A92');
  assert.equal(fmt('/rmp-a c'), '/rmp%-a%%20c');
  assert.equal(fmt('/rmp-q2', { query: 'q=caf%C3%A9' }), '/rmp%-q2%?q%=caf%%C3%%A9');
  // No raw non-ASCII or space is left in a Webflow old path (Webflow refuses those rows).
  for (const p of ['/rmp-café1', '/rmp-a b', '/rmp-șantier', '/ș/ţ/ă/î/â', '/日本', '/emoji-🌲']) {
    assert.doesNotMatch(fmt(p), /[^\x21-\x7e]/, p);
  }
  assert.equal(fmt('/rmp-șantier'), '/rmp%-%%C8%%99antier', 'ș with comma below is U+0219');
  assert.equal(fmt('/emoji-🌲'), '/emoji%-%%F0%%9F%%8C%%B2', 'a character outside the BMP is one code point');
  assert.equal(fmt('/café/'), '/caf%%C3%%A9', 'trailing slash still dropped');
  assert.equal(fmt('/'), '/');
});

test('Webflow file: ASCII paths are unchanged by the encoding step', () => {
  assert.equal(encodeForRequest('/old-page_2(a)+b*c&d=e%f'), '/old-page_2(a)+b*c&d=e%f');
  assert.equal(fmt('/old-page_2(a)+b*c&d=e%f'), '/old%-page%_2%(a%)%+b%*c%&d%=e%%f');
  assert.equal(encodeForRequest('/a"b<c>d`e{f}g'), '/a%22b%3Cc%3Ed%60e%7Bf%7Dg', 'what browsers encode in a path');
});

test('Webflow export: encoded rows read back as the decoded old URL', () => {
  assert.deepEqual(readOldPath('/rmp%-caf%%C3%%A92'), { path: '/rmp-caf%C3%A92', pattern: false });
  // The unescaped form (also accepted and matched in the live test) reads the same way.
  assert.deepEqual(readOldPath('/rmp%-caf%C3%A93'), { path: '/rmp-caf%C3%A93', pattern: false });
});

test('A plan to Webflow writes encoded rows the import accepts, and they round-trip', async () => {
  const dir = await tempDir('rmp-wfenc-');
  const urls = join(dir, 'urls.txt');
  const rules = join(dir, 'rules.csv');
  await writeFile(urls, ['/', '/café-menu', '/a%20b', '/șantier', '/search?q=café'].map((p) => `${B}${p}`).join('\n'));
  await writeFile(rules, 'old,new\n/café-menu,/menu\n/a%20b,/a-b\n/șantier,/santier\n/search?q=café,/menu\n');
  const plan = await buildPlan({ urlLists: [urls], from: 'other', to: 'webflow', rulesFile: rules });
  const csv = redirectFileCsv(plan);
  const lines = csv.trim().split(/\r?\n/).slice(1);
  assert.deepEqual(lines.sort(), [
    '/%%C8%%99antier,/santier',
    '/a%%20b,/a-b',
    '/caf%%C3%%A9%-menu,/menu',
    '/search%?q%=caf%%C3%%A9,/menu',
  ]);
  for (const line of lines) assert.doesNotMatch(line, /[^\x21-\x7e]/, `no raw non-ASCII or space: ${line}`);
  // Read back as a Webflow export, each source is the old URL it came from.
  const decoded = lines.map((line) => {
    const raw = readOldPath(line.split(',')[0]).path;
    const u = new URL(raw, B);
    return decodeURIComponent(u.pathname) + (u.search ? `?${decodeURIComponent(u.search.slice(1))}` : '');
  });
  assert.deepEqual(decoded.sort(), ['/a b', '/café-menu', '/search?q=café', '/șantier'].sort());
});
