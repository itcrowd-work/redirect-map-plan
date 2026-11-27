// npm run demo: plan two made-up migrations, then test each plan with redirect-map-check.
//   1. Harbor & Pine's shop: Webflow → Shopify (with an old Webflow redirects export)
//   2. Harbor & Pine's journal: WordPress → Webflow
// The new sites are stand-ins that serve exactly what the plan says (see demo/sites.js), so
// this shows the two tools working together; it doesn't test Shopify or Webflow themselves.

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCheck } from 'redirect-map-check';
import { buildPlan } from '../src/plan.js';
import { renderSummary } from '../src/report/terminal.js';
import { writePlan } from '../src/write.js';
import { newSite, webflowSite, wordpressSite } from './sites.js';

const OUT = fileURLToPath(new URL('../demo-output/', import.meta.url));
const OLD_REDIRECTS = 'source,target\n/store/pine-shelf,/product/pine-bookshelf\n/blog/oiling,/journal/oiling-a-pine-table\n';

export async function runDemo({ quiet = false, out = OUT } = {}) {
  const log = (s) => !quiet && process.stdout.write(s);
  await mkdir(out, { recursive: true });
  const results = [];
  const routes = [
    { name: 'shop', from: 'webflow', to: 'shopify', site: webflowSite, sitemap: '/sitemap.xml', oldRedirects: true },
    { name: 'journal', from: 'wordpress', to: 'webflow', site: wordpressSite, sitemap: '/wp-sitemap.xml' },
  ];
  for (const route of routes) {
    const old = await route.site();
    const dir = join(out, route.name);
    let oldRedirects;
    if (route.oldRedirects) {
      oldRedirects = join(out, `${route.name}-old-redirects.csv`);
      await writeFile(oldRedirects, OLD_REDIRECTS);
    }
    try {
      const plan = await buildPlan({ sitemaps: [`${old.origin}${route.sitemap}`], from: route.from, to: route.to, oldRedirects, delayMs: 0, titles: true, userAgent: 'redirect-map-plan demo' });
      const files = await writePlan(plan, dir, { version: 'demo' });
      log(`\n── ${route.from} → ${route.to} ─────────────────────────────\n`);
      log(renderSummary(plan, files, { color: false }));

      // A stand-in new site that serves the plan: pages at their new addresses, redirect rows as 301s.
      const pages = new Map();
      for (const p of plan.items) {
        if (['keeps', 'setting', 'changes'].includes(p.outcome) && p.newPath) pages.set(p.newPath, old.titles[p.path] ?? old.titles[`${p.path}/`] ?? p.path);
      }
      // Keyed by the old path itself: the stand-in doesn't model platform syntax (Webflow's %
      // escapes) or Webflow's extra /path/ → /path hop, so it proves the two tools fit, not
      // how a real Webflow or Shopify site answers.
      const redirects = new Map(plan.rows.map((r) => [r.item.path, r.to]));
      const staging = await newSite(pages, redirects);
      try {
        const check = await runCheck({
          sitemaps: [`${old.origin}${route.sitemap}`],
          map: files.map,
          base: staging.origin,
          snapshot: files.pages,
          delayMs: 0,
          userAgent: 'redirect-map-plan demo',
        });
        const s = check.summary;
        log(`\n  redirect-map-check on the stand-in new site: ${s.urlsChecked} URLs, ${s.urlsWithErrors} with errors, ${s.urlsWithWarnings} with warnings, ${s.clean} clean\n`);
        results.push({ route: route.name, plan, check });
      } finally {
        await staging.close();
      }
    } finally {
      await old.close();
    }
  }
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runDemo();
}
