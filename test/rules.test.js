// Every rule must say where it comes from, how sure we are and when we checked it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLATFORMS, SOURCES, TARGETS, allRules, findRule, pairProblem } from '../src/platforms/index.js';
import { STATUSES } from '../src/rules.js';

test('every rule has a status, a source title and a checked date', () => {
  const rules = allRules();
  assert.ok(rules.length > 30);
  for (const r of rules) {
    assert.ok(STATUSES.includes(r.status), `${r.id}: status ${r.status}`);
    assert.ok(r.source.title && r.source.title.length > 10, `${r.id}: source title`);
    assert.match(r.checked, /^\d{4}-\d{2}-\d{2}$/, `${r.id}: checked date`);
    assert.ok(r.text.length > 30, `${r.id}: text`);
    if (r.source.url) assert.match(r.source.url, /^https:\/\//, `${r.id}: source url`);
  }
});

test('rule ids are unique across platforms', () => {
  const ids = allRules().map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('every rule a platform refers to exists', async () => {
  const { readFile, readdir } = await import('node:fs/promises');
  const dir = new URL('../src/platforms/', import.meta.url);
  for (const file of await readdir(dir)) {
    const text = await readFile(new URL(file, dir), 'utf8');
    for (const [, id] of text.matchAll(/['"]((?:shared|shopify|webflow|wordpress|woocommerce|wix|other|custom)\.[a-z0-9-]+)['"]/g)) {
      assert.ok(findRule(id), `${file} refers to ${id}, which doesn't exist`);
    }
  }
});

test('version 1 platforms: from Webflow, WordPress, Shopify, Wix, Other; to Shopify, Webflow, custom code', () => {
  assert.deepEqual(SOURCES.sort(), ['other', 'shopify', 'webflow', 'wix', 'wordpress']);
  assert.deepEqual(TARGETS.sort(), ['custom', 'shopify', 'webflow']);
  for (const f of SOURCES) for (const t of TARGETS) assert.equal(pairProblem(f, t), null, `${f} → ${t}`);
  assert.match(pairProblem('webflow', 'wordpress'), /isn't supported yet/);
  assert.match(pairProblem('drupal', 'shopify'), /--from drupal isn't supported/);
  assert.ok(PLATFORMS.custom.to && !PLATFORMS.custom.from);
});

test('rules about our own tests and real exports are never marked confirmed', () => {
  for (const r of allRules()) {
    if (/real .*export|ITCrowd redirect tests|Community/i.test(r.source.title)) assert.notEqual(r.status, 'confirmed', r.id);
  }
});
