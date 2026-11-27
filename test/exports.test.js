// The public API is exactly what the README documents. Adding an export is a decision, not a
// side effect: change PUBLIC and the README's "As a library" section together.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const PUBLIC = ['PLATFORMS', 'buildPlan', 'writePlan'];

test('the package exports exactly the documented API', async () => {
  const api = await import('redirect-map-plan');
  assert.deepEqual(Object.keys(api).sort(), PUBLIC);
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  const section = readme.slice(readme.indexOf('## As a library'), readme.indexOf('## Development'));
  for (const name of PUBLIC) assert.match(section, new RegExp(`\\b${name}\\b`), `${name} is documented`);
});

test('internal files cannot be imported from outside', async () => {
  for (const deep of ['redirect-map-plan/src/plan.js', 'redirect-map-plan/src/platforms/index.js']) {
    await assert.rejects(import(deep), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, deep);
  }
});

test('the documented example runs', async () => {
  const { buildPlan, PLATFORMS } = await import('redirect-map-plan');
  assert.equal(typeof buildPlan, 'function');
  const r = Object.values(PLATFORMS.webflow.rules)[0];
  assert.ok(r.id && r.status && r.source);
});
