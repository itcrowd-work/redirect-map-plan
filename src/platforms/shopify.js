// Shopify (Online Store), as a source and as a target.

import { rule, ruleSet, SHARED } from '../rules.js';
import { slugify } from '../slug.js';

const S = {
  hydrogenRouting: { title: 'Shopify.dev: Configure route templates (Hydrogen)', url: 'https://shopify.dev/docs/storefronts/hydrogen/routing' },
  routeTemplates: { title: 'Shopify.dev: Route templates (Hydrogen API 2026-10)', url: 'https://shopify.dev/docs/api/hydrogen/latest/request-handling/route-templates' },
  partnersShapes: { title: 'Shopify Partners blog: How URLs map to Shopify templates (9 Feb 2016)', url: 'https://www.shopify.com/partners/blog/91564358-how-urls-map-to-shopify-templates' },
  blogTemplate: { title: 'Shopify.dev: Blog template (Filter articles by tag)', url: 'https://shopify.dev/docs/storefronts/themes/architecture/templates/blog' },
  tagFiltering: { title: 'Shopify.dev: Filter collections by tag', url: 'https://shopify.dev/docs/storefronts/themes/navigation-search/filtering/tag-filtering' },
  liquidRoutes: { title: 'Shopify.dev: Liquid objects: routes', url: 'https://shopify.dev/docs/api/liquid/objects/routes' },
  passwordTemplate: { title: 'Shopify.dev: Templates: password', url: 'https://shopify.dev/docs/storefronts/themes/architecture/templates/password' },
  policyObject: { title: 'Shopify.dev: Liquid objects: policy', url: 'https://shopify.dev/docs/api/liquid/objects/policy' },
  redirectHelp: { title: 'Shopify Help Center: Creating and managing URL redirects', url: 'https://help.shopify.com/en/manual/online-store/menus-and-links/url-redirect' },
  pagesHelp: { title: 'Shopify Help Center: Pages', url: 'https://help.shopify.com/en/manual/online-store/themes/theme-structure/pages' },
  blogHelp: { title: 'Shopify Help Center: Adding a blog to your online store', url: 'https://help.shopify.com/en/manual/online-store/blogs/adding-a-blog' },
  realExport: { title: 'A real Shopify URL redirects export (format only), supplied to ITCrowd on 26 Nov 2026', url: null },
  prefixThread: { title: 'Shopify Community: How to remove /pages from the url', url: 'https://community.shopify.com/t/how-to-remove-pages-from-the-url/411219' },
  nestedThread: { title: 'Shopify Community: How to change the URL of a child page from /pages/child to /pages/parent/child (24 Jul 2024)', url: 'https://community.shopify.com/t/how-to-change-the-url-of-a-child-page-from-pages-child-to-pages-parent-child/342095' },
  hierarchyThread: { title: 'Shopify Community: Page Hierarchy for SEO', url: 'https://community.shopify.com/t/page-hierarchy-for-seo/409270' },
  metaobjectGuide: { title: 'Shopify.dev: Use metaobject capabilities', url: 'https://shopify.dev/docs/apps/build/metaobjects/use-metaobject-capabilities' },
  metaobjectInput: { title: 'Shopify Admin GraphQL API: MetaobjectCapabilityDefinitionDataOnlineStoreInput', url: 'https://shopify.dev/docs/api/admin-graphql/latest/input-objects/MetaobjectCapabilityDefinitionDataOnlineStoreInput' },
};

export const rules = ruleSet([
  rule('shopify.url-shapes', 'Products live at /products/{handle} and collections at /collections/{handle} ("Shopify storefronts have standard URLs, such as /products/{handle} and /collections/{handle}").', 'confirmed', S.hydrogenRouting),
  rule('shopify.blog-shapes', 'Blogs live at /blogs/{blog} and posts at /blogs/{blog}/{article} (Shopify\'s standard paths /blogs/:blogHandle and /blogs/:blogHandle/:articleHandle).', 'confirmed', S.hydrogenRouting),
  rule('shopify.page-shape', 'Pages live at /pages/{handle} (Shopify\'s standard path /pages/:pageHandle).', 'confirmed', S.hydrogenRouting),
  rule('shopify.collection-tags', 'A collection filtered by a product tag is /collections/{handle}/{tag}.', 'confirmed', S.tagFiltering),
  rule('shopify.blog-tags', 'Shopify filters a blog\'s posts by tag by "appending /tagged/[tag-handle] to the blog URL". The planner places old blog categories there, at /blogs/{blog}/tagged/{category}: tag the posts to match.', 'confirmed', S.blogTemplate),
  rule('shopify.fixed-prefixes', 'The /products/, /collections/, /pages/ and /blogs/ prefixes can\'t be renamed or removed; only the handle after them can be edited. No Shopify help page says so directly.', 'observed', S.prefixThread),
  rule('shopify.fixed-paths', 'Shopify\'s help says it can\'t redirect "URLs that use fixed Shopify paths: /products, /collections, /collections/all", "URLs that begin with the following prefixes: /apps, /application, /cart, /carts, /orders, /services, or /shop", or its reserved paths /collections/vendors, /collections/types and the folders /apps/, /a/, /community/ and /tools/. Rows from those paths are blocked, as the help says; we haven\'t tested them on a store. Whether "begin with /shop" also covers a path like /shopping isn\'t stated; those go to "decide".', 'confirmed', S.redirectHelp),
  rule('shopify.redirect-broken-only', '"You can redirect only from broken URLs." If the URL still loads a valid webpage, the redirect won\'t work. URLs that keep their address get no row, and a row from an address a new page uses is blocked.', 'confirmed', S.redirectHelp),
  rule('shopify.native-paths', 'Shopify\'s standard paths include /search, /cart and /policies/:policyHandle, so it serves those pages itself. That a redirect from them won\'t fire follows from "redirect only from broken URLs"; the rows are blocked. Old Shopify policy URLs keep their address on Shopify.', 'confirmed', S.hydrogenRouting),
  rule('shopify.password-page', 'Shopify serves the store\'s password page at /password ("logged-in visitors can navigate to https://your-store-name.myshopify.com/password"), so a row from /password won\'t fire and is blocked. /checkout gets no such rule: we found no Shopify page that says Shopify serves it.', 'confirmed', S.passwordTemplate),
  rule('shopify.account-paths', 'Shopify\'s Liquid routes include /account (with /account/login, /account/register…), /recommendations/products and /customer_authentication/…, so it answers those paths itself and rows from them are blocked.', 'confirmed', S.liquidRoutes),
  rule('shopify.redirect-limit', 'A store can have "a maximum of 100,000 URL redirects", or 20,000,000 on Shopify Plus.', 'confirmed', S.redirectHelp),
  rule('shopify.one-row-per-url', 'Shopify\'s redirect help describes no wildcard or pattern redirects, so the planner writes one row per URL.', 'observed', S.redirectHelp),
  rule('shopify.handles', 'A handle "can\'t contain any spaces" (use dashes between words). Changing a page\'s address offers a "pre-selected option to Create a URL redirect".', 'confirmed', S.pagesHelp),
  rule('shopify.handle-format', 'The planner writes handles in lowercase a–z, 0–9 and hyphens, with accents folded (é → e). That\'s our convention; Shopify\'s help only rules out spaces.', 'unconfirmed', S.pagesHelp),
  rule('shopify.csv-format', 'Redirect file: header row "Redirect from,Redirect to"; "from" is a path with a leading slash, "to" a path or a full URL. The header is from a real export; that the import takes exactly these columns is unconfirmed until you import it (Shopify\'s help points to its sample file).', 'observed', S.realExport),
  rule('shopify.query-sources', 'Shopify says "URLs containing query strings" "might not work as expected with URL redirects". So the planner writes no rows for old URLs with a query string (/?p=123): it lists them for you to handle.', 'confirmed', S.redirectHelp),
  rule('shopify.trailing-slash', 'The planner writes each "Redirect from" exactly as the old path, trailing slash included. Shopify\'s help doesn\'t say whether /path and /path/ match the same redirect: test one after import.', 'unconfirmed', S.redirectHelp),
  rule('shopify.pages-flat', 'A regular page lives at /pages/{handle}, one level only; a slash typed into a page handle was reported to come out as a hyphen. Folders like /team/{name} therefore become /pages/team-{name}.', 'observed', S.nestedThread),
  rule('shopify.pages-nested-not-native', 'Nested regular pages such as /pages/race/sprint can\'t be created ("It is not possible to create a hierarchy of pages"; a merchant\'s feature request, not Shopify staff).', 'observed', S.hierarchyThread),
  rule('shopify.metaobject-pages', 'Metaobject entries published as web pages get nested URLs, /pages/{url handle}/{entry handle}: "The urlHandle is set to content resulting in the following URL for metaobject entries: /pages/content/{entry-handle}." Setting one up takes a metaobject definition with web pages turned on, entries and a theme template, so the planner only names it as an option.', 'confirmed', S.metaobjectGuide),
  rule('shopify.metaobject-redirects', 'When a metaobject definition\'s URL handle changes, Shopify can redirect its published entries ("Whether to redirect published metaobjects automatically when the URL handle changes").', 'confirmed', S.metaobjectInput),
  rule('shopify.default-blog', 'Every store has "a default blog called News". Its handle, news (/blogs/news), comes from Shopify\'s examples and community answers, not a stated rule. Use --blog-handle if yours differs.', 'observed', S.blogHelp),
]);

// From Shopify's redirect help: exact fixed paths, prefixes and reserved folders.
const FIXED_EXACT = new Set(['/products', '/collections', '/collections/all', '/collections/vendors', '/collections/types']);
// "URLs that begin with the following prefixes" (a whole first segment, or more).
const BEGIN_PREFIXES = ['apps', 'application', 'cart', 'carts', 'orders', 'services', 'shop'];
// Reserved folders (listed with a trailing slash): anything under them.
const RESERVED_FOLDERS = ['apps', 'a', 'community', 'tools'];
// Paths Shopify serves itself (redirects from them never fire).
const NATIVE = (segs) => segs[0] === 'search' || (segs[0] === 'policies' && segs.length === 2);
const ACCOUNT = new Set(['account', 'recommendations', 'customer_authentication']);
const SYSTEM = new Set(['search', 'cart', 'account', 'checkout', 'checkouts', 'password', 'challenge']);

/** Shopify as the old platform. */
export const from = {
  classify(item) {
    const s = item.segments;
    if (s.length === 0) return { type: 'home', rule: 'shopify.url-shapes' };
    if (s[0] === 'policies' && s.length === 2) return { type: 'page', policy: true, slug: s[1], rule: 'shopify.native-paths' };
    if (SYSTEM.has(s[0])) return { type: 'system', rule: s[0] === 'search' || s[0] === 'cart' ? 'shopify.native-paths' : 'shopify.url-shapes' };
    if (s[0] === 'pages') {
      if (s.length === 2) return { type: 'page', slug: s[1], rule: 'shopify.page-shape' };
      if (s.length === 3) return { type: 'metaobject', group: [s[1]], slug: s[2], rule: 'shopify.metaobject-pages' };
      return { type: 'unknown', rule: 'shopify.page-shape', note: 'Deeper than any Shopify page shape: an app, proxy or headless route.' };
    }
    if (s[0] === 'products' && s.length === 2) return { type: 'product', slug: s[1], rule: 'shopify.url-shapes' };
    if (s[0] === 'collections') {
      if (s.length === 1 || (s.length === 2 && s[1] === 'all')) return { type: 'archive', rule: 'shopify.url-shapes' };
      if (s.length === 2) return { type: 'category', taxonomy: 'product', slug: s[1], rule: 'shopify.url-shapes' };
      if (s.length === 4 && s[2] === 'products') return { type: 'product', scoped: true, slug: s[3], rule: 'shopify.url-shapes', note: 'A product shown inside a collection; the product itself lives at /products/{handle}.' };
      if (s.length === 3) return { type: 'tag', slug: s[2], group: [s[1]], rule: 'shopify.collection-tags' };
    }
    if (s[0] === 'blogs') {
      if (s.length === 2) return { type: 'blog-index', group: [s[1]], rule: 'shopify.blog-shapes' };
      if (s.length === 3) return { type: 'post', group: ['blogs', s[1]], slug: s[2], rule: 'shopify.blog-shapes' };
      if (s.length === 4 && s[2] === 'tagged') return { type: 'tag', slug: s[3], group: ['blogs', s[1]], rule: 'shopify.blog-tags' };
    }
    return { type: 'unknown', rule: 'shopify.url-shapes', note: 'Not a Shopify URL shape: an app, proxy or custom route.' };
  },
  evidence(items) {
    const n = (re) => items.filter((i) => re.test(i.path)).length;
    const hits = [
      ['/products/', n(/^\/products\/[^/]+$/)],
      ['/collections/', n(/^\/collections\/[^/]+/)],
      ['/pages/', n(/^\/pages\/[^/]+/)],
      ['/blogs/{blog}/', n(/^\/blogs\/[^/]+\/[^/]+$/)],
    ].filter(([, c]) => c > 0);
    return { score: hits.reduce((a, [, c]) => a + c, 0) * (hits.length >= 2 ? 1.5 : 1), evidence: hits.map(([p, c]) => `${c} URL${c === 1 ? '' : 's'} under ${p}`) };
  },
};

/** Shopify as the new platform. */
export const to = {
  defaults: { blogHandle: 'news' },
  redirectFile: { name: 'shopify-redirects.csv', header: ['Redirect from', 'Redirect to'], rule: 'shopify.csv-format' },
  limit: { rows: 100_000, rule: 'shopify.redirect-limit', text: 'Shopify allows up to 100,000 URL redirects (20,000,000 on Plus).' },
  rowsRule: 'shopify.redirect-broken-only',
  trailingSlash: {
    rule: 'shopify.trailing-slash',
    keeps: null,
    row: null,
    warning: (n) => `${n} redirect row${n === 1 ? ' keeps' : 's keep'} the old URL's trailing slash. Shopify doesn't document whether /path/ and /path match the same redirect: after import, test one of each.`,
  },

  place(item, cls, opts, ctx) {
    const blog = opts.blogHandle || 'news';
    const handle = (segs) => slugify(segs.join('-'));
    const via = (path, ruleId, extra = {}) => ({ path, rules: [ruleId, ...(extra.rules ?? [])], notes: extra.notes ?? [], setting: extra.setting ?? null, outcome: extra.outcome });
    const fromShopify = ctx.from === 'shopify';
    const drop = () => ({ outcome: 'drop', path: null, rules: ['shared.removed-pages'], notes: [] });
    switch (cls.type) {
      case 'home':
        return via('/', 'shopify.url-shapes');
      case 'system':
        return { outcome: 'skip', path: null, rules: ['shopify.native-paths'], notes: ['A store system page; Shopify has its own.'] };
      case 'page': {
        if (cls.policy && fromShopify) return via(item.path, 'shopify.native-paths');
        const segs = fromShopify ? [cls.slug] : item.segments.map(slugify);
        const h = handle(segs) || 'page';
        const notes = [];
        if (!fromShopify && item.segments.length > 1) notes.push(`Shopify pages are one level deep, so the folders become part of the handle: ${h}.`);
        return via(`/pages/${h}`, 'shopify.page-shape', { rules: item.segments.length > 1 ? ['shopify.pages-flat'] : [], notes });
      }
      case 'metaobject':
        if (fromShopify) return via(item.path, 'shopify.metaobject-pages', { setting: { key: `shopify:metaobject:${cls.group[0]}`, text: `Recreate the metaobject definition with web pages turned on and URL handle "${cls.group[0]}"` } });
        return via(`/pages/${handle([...cls.group, cls.slug])}`, 'shopify.pages-flat');
      case 'cms': {
        // An item of a collection that isn't a blog (e.g. /team/{name}): a flat page, with the
        // metaobject option named when there are several.
        const h = handle([...cls.group, cls.slug]);
        const notes = [];
        const folder = slugify(cls.group[cls.group.length - 1]);
        if ((ctx.groupCount.get(cls.group.join('/')) ?? 0) >= 3) {
          notes.push(`Option: a metaobject definition with URL handle "${folder}" would keep these together at /pages/${folder}/{name} (still a redirect from the old address).`);
        }
        return via(`/pages/${h}`, 'shopify.pages-flat', { rules: notes.length ? ['shopify.metaobject-pages'] : [], notes });
      }
      case 'post': {
        const slug = slugify(cls.slug) || 'post';
        if (fromShopify && cls.group[1] && cls.group[1] !== blog) {
          return via(`/blogs/${cls.group[1]}/${slug}`, 'shopify.blog-shapes', { setting: { key: `shopify:blog:${cls.group[1]}`, text: `Keep a blog with the handle "${cls.group[1]}"` } });
        }
        return via(`/blogs/${blog}/${slug}`, 'shopify.blog-shapes', { rules: ['shopify.default-blog'] });
      }
      case 'blog-index':
        if (fromShopify && cls.group?.[0]) return via(item.path, 'shopify.blog-shapes');
        return via(`/blogs/${blog}`, 'shopify.blog-shapes', { rules: ['shopify.default-blog'] });
      case 'archive':
        if (fromShopify) return via(item.path, 'shopify.url-shapes');
        return { outcome: 'drop', path: null, rules: ['shared.removed-pages'], notes: ['A listing page the new store builds itself; nothing to redirect one by one.'] };
      case 'product':
        // The same store still serves /collections/{c}/products/{p}: no row.
        if (fromShopify && cls.scoped) return via(item.path, 'shopify.url-shapes', { notes: ['Shopify serves this collection-scoped address itself; its canonical is /products/' + slugify(cls.slug) + '.'] });
        return via(`/products/${slugify(cls.slug) || 'product'}`, 'shopify.url-shapes');
      case 'category': {
        if (cls.taxonomy === 'blog') {
          return via(`/blogs/${blog}/tagged/${slugify(cls.slug) || 'tag'}`, 'shopify.blog-tags', {
            rules: ['shopify.default-blog'],
            notes: [`Blog categories become tag filters: tag the posts of this category "${slugify(cls.slug)}".`, ...(item.segments.length > 2 ? ['Nested categories are flattened: check that two don\'t end up with the same tag.'] : [])],
          });
        }
        return via(`/collections/${slugify(cls.slug) || 'collection'}`, 'shopify.url-shapes', {
          notes: item.segments.length > 2 && !fromShopify ? ['Nested categories become one flat collection handle: check that two categories don\'t end up with the same one.'] : [],
        });
      }
      case 'tag':
        if (fromShopify) return via(item.path, cls.rule);
        return drop();
      case 'author':
      case 'pagination':
      case 'feed':
      case 'attachment':
      case 'date-archive':
        return drop();
      default:
        return { outcome: 'decide', path: null, rules: [], notes: [cls.note ?? 'We can\'t tell what this URL is from its address. Decide where it should go (pin it in a rules file).'] };
    }
  },

  /** Problems with a redirect row that Shopify won't accept or won't fire. */
  sourceProblem(oldPath, item) {
    if (item?.query) {
      return { rule: 'shopify.query-sources', text: `Shopify says redirects from URLs with a query string might not work, so ${oldPath}?${item.query} gets no row. Handle it before Shopify (at your DNS or proxy), or leave it.` };
    }
    const bare = oldPath.replace(/\/+$/, '') || '/';
    const segs = bare.split('/').filter(Boolean);
    if (FIXED_EXACT.has(bare) || (segs.length && BEGIN_PREFIXES.includes(segs[0])) || (segs.length >= 2 && RESERVED_FOLDERS.includes(segs[0]))) {
      return { rule: 'shopify.fixed-paths', text: `Shopify's help says it can't redirect from ${oldPath} (a fixed path, a listed prefix or a reserved folder), so it gets no row. Handle it before Shopify (at your DNS or a proxy) if it matters.` };
    }
    if (NATIVE(segs)) {
      return { rule: 'shopify.native-paths', text: `Shopify serves ${oldPath} itself, so a redirect from it won't fire.` };
    }
    if (segs.length === 1 && segs[0] === 'password') {
      return { rule: 'shopify.password-page', text: `Shopify serves its password page at ${oldPath}, so a redirect from it won't fire.` };
    }
    if (segs.length && ACCOUNT.has(segs[0])) {
      return { rule: 'shopify.account-paths', text: `Shopify answers ${oldPath} itself (customer accounts, recommendations), so a redirect from it won't fire.` };
    }
    const prefix = BEGIN_PREFIXES.find((p) => segs.length && segs[0].startsWith(p) && segs[0] !== p && p.length >= 4);
    if (prefix) {
      return { outcome: 'decide', rule: 'shopify.fixed-paths', text: `Shopify can't redirect URLs that "begin with" /${prefix}; whether that covers ${oldPath} isn't stated. Try one after import, or give it another address.` };
    }
    return null;
  },
  formatSource: (path, item) => (item?.trailingSlash && path.length > 1 ? `${path}/` : path),
  formatTarget: (path) => path,
};

export default { id: 'shopify', name: 'Shopify', rules, from, to };
