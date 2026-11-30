// Made-up demo sites for Harbor & Pine, a small furniture shop. No real site or client data.
//
// Old sites:
//   webflowSite()   – the shop on Webflow: pages, a Journal collection, a Team collection,
//                     Ecommerce products and categories, one sitemap.xml
//   wordpressSite() – the shop's journal on WordPress: dated posts, pages, categories,
//                     WordPress 5.5 core sitemaps (wp-sitemap.xml and its children)
// New site:
//   newSite(pages, redirects) – a stand-in for the new platform's staging site: it serves
//                     the planned pages and answers the planned redirects with a 301.
//                     It is a test double, not a model of Shopify or Webflow.

import { createServer } from 'node:http';

const TITLES = {
  '/': 'Harbor & Pine: furniture from the coast',
  '/about': 'About Harbor & Pine',
  '/contact': 'Contact Harbor & Pine',
  '/visit/opening-hours': 'Opening hours at the workshop',
  '/journal/oiling-a-pine-table': 'Oiling a pine table, step by step',
  '/journal/choosing-oak-or-pine': 'Choosing oak or pine for a dining table',
  '/journal/workshop-open-day': 'Workshop open day in May',
  '/team/marta-oak': 'Marta Oak, cabinet maker',
  '/team/ion-birch': 'Ion Birch, finisher',
  '/team/ana-cedar': 'Ana Cedar, workshop manager',
  '/product/pine-bookshelf': 'Pine bookshelf, five shelves',
  '/product/oak-dining-table': 'Oak dining table for six',
  '/category/storage': 'Storage furniture',
  '/category/tables': 'Tables',
};

const WP = {
  '/': 'Harbor & Pine Journal',
  '/about/': 'About the journal',
  '/2024/05/oiling-a-pine-table/': 'Oiling a pine table, step by step',
  '/2024/06/choosing-oak-or-pine/': 'Choosing oak or pine for a dining table',
  '/2025/01/workshop-open-day/': 'Workshop open day in May',
  '/category/care-guides/': 'Care guides',
  '/category/workshop/': 'Workshop news',
};

const html = (title) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1></body></html>`;
const urlset = (origin, paths) => `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`;

function serve(handler) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://demo.invalid');
    handler(url, res, req);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ origin: `http://127.0.0.1:${port}`, close: () => { const closed = new Promise((r) => server.close(r)); server.closeAllConnections(); return closed; } });
    });
  });
}

const send = (res, status, body, type = 'text/html; charset=utf-8', headers = {}) => {
  res.writeHead(status, { 'content-type': type, ...headers });
  res.end(body);
};

export async function webflowSite() {
  let origin = '';
  const site = await serve((url, res) => {
    if (url.pathname === '/robots.txt') return send(res, 200, 'User-agent: *\nAllow: /\n', 'text/plain');
    if (url.pathname === '/sitemap.xml') return send(res, 200, urlset(origin, Object.keys(TITLES)), 'application/xml');
    const title = TITLES[url.pathname];
    return title ? send(res, 200, html(title)) : send(res, 404, html('Not found'));
  });
  origin = site.origin;
  return { ...site, titles: TITLES };
}

export async function wordpressSite() {
  let origin = '';
  const files = {
    '/wp-sitemap-posts-post-1.xml': Object.keys(WP).filter((p) => /^\/\d{4}\//.test(p)),
    '/wp-sitemap-posts-page-1.xml': ['/', '/about/'],
    '/wp-sitemap-taxonomies-category-1.xml': Object.keys(WP).filter((p) => p.startsWith('/category/')),
  };
  const site = await serve((url, res) => {
    if (url.pathname === '/robots.txt') return send(res, 200, 'User-agent: *\nAllow: /\n', 'text/plain');
    if (url.pathname === '/wp-sitemap.xml') {
      return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(files).map((f) => `<sitemap><loc>${origin}${f}</loc></sitemap>`).join('')}</sitemapindex>`, 'application/xml');
    }
    if (files[url.pathname]) return send(res, 200, urlset(origin, files[url.pathname]), 'application/xml');
    const title = WP[url.pathname];
    return title ? send(res, 200, html(title)) : send(res, 404, html('Not found'));
  });
  origin = site.origin;
  return { ...site, titles: WP };
}

/**
 * A stand-in staging site for the new platform. `pages` maps new paths to titles; `redirects`
 * maps old paths (no trailing slash) to new paths. Trailing slashes are ignored when matching.
 */
export async function newSite(pages, redirects) {
  return serve((url, res) => {
    if (url.pathname === '/robots.txt') return send(res, 200, 'User-agent: *\nAllow: /\n', 'text/plain');
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/';
    if (pages.has(path)) return send(res, 200, html(pages.get(path)));
    const to = redirects.get(path);
    if (to) return send(res, 301, '', 'text/plain', { location: to });
    return send(res, 404, html('Not found'));
  });
}
