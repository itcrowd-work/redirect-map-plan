// The demo end to end: plan two made-up migrations, then redirect-map-check tests each plan
// against a stand-in new site that serves exactly what the plan says.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { runDemo } from '../demo/run.js';
import { tempDir } from './helpers/tmp.js';

test('demo: both plans pass redirect-map-check with no errors or warnings', async () => {
  const out = await tempDir('rmp-demo-');
  const results = await runDemo({ quiet: true, out });
  assert.equal(results.length, 2);
  for (const { route, plan, check } of results) {
    assert.equal(check.summary.urlsWithErrors, 0, `${route}: errors`);
    assert.equal(check.summary.urlsWithWarnings, 0, `${route}: warnings`);
    assert.ok(plan.rows.length > 0, `${route}: has redirects`);
  }
  const shop = results.find((r) => r.route === 'shop');
  assert.equal(shop.check.summary.urlsChecked, shop.plan.summary.urls + shop.plan.summary.oldRedirectRows);
  const rows = Object.fromEntries(shop.plan.rows.map((r) => [r.from, r.to]));
  assert.equal(rows['/team/marta-oak'], '/pages/team-marta-oak');
  assert.equal(rows['/journal/oiling-a-pine-table'], '/blogs/news/oiling-a-pine-table');
  assert.equal(rows['/store/pine-shelf'], '/products/pine-bookshelf');

  const journal = results.find((r) => r.route === 'journal');
  assert.equal(journal.plan.summary.setting, 2, 'two categories keep their URLs with one Collection setting');
  const pages = JSON.parse(await readFile(join(out, 'journal', 'old-pages.json'), 'utf8'));
  assert.equal(Object.keys(pages.pages).length, 7, 'old titles for every planned URL, in the checker format');
});
