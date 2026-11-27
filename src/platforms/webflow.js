// Webflow, as a source and as a target.

import { rule, ruleSet } from '../rules.js';
import { joinPath, slugify, stripExtension } from '../slug.js';

const S = {
  pageUrls: { title: 'Webflow Help Center: Page URLs (reserved slugs, supported characters)', url: 'https://help.webflow.com/hc/en-us/articles/33961362705171' },
  manageCollections: { title: 'Webflow Help Center: Manage CMS Collections (Collection URL)', url: 'https://help.webflow.com/hc/en-us/articles/33961244391059' },
  collectionPages: { title: 'Webflow Help Center: Structure and style Collection pages', url: 'https://help.webflow.com/hc/en-us/articles/33961277976467' },
  brix: { title: 'BRIX Templates: Webflow URL structure explained (26 Mar 2026)', url: 'https://brixtemplates.com/blog/webflow-url-structure-explained-what-you-can-and-cant-do' },
  setRedirects: { title: 'Webflow Help Center: How do I set up redirects in Webflow?', url: 'https://help.webflow.com/hc/en-us/articles/33961294898835' },
  redirectsTopic: { title: 'Webflow Help Center: Set 301 redirects to maintain SEO ranking', url: 'https://help.webflow.com/topic/redirects-and-forwarding' },
  importRedirects: { title: 'Webflow Help Center: Import/export 301 redirects', url: 'https://help.webflow.com/hc/en-us/articles/33961211526291' },
  realExport: { title: 'A real Webflow redirects export (format only), supplied to ITCrowd on 26 Nov 2026', url: null },
  escapeTest: { title: 'ITCrowd redirect tests on a Webflow site (webflow.io subdomain), 26 and 27 Nov 2026: unescaped then escaped paths, then non-ASCII letters and spaces', url: null },
};

export const rules = ruleSet([
  rule('webflow.static-folders', 'Static pages can sit at any path, organised in folders; Webflow documents no depth limit.', 'observed', S.brix),
  rule('webflow.cms-item-url', 'A CMS item lives at /{Collection URL}/{item slug}, and the Collection URL can be changed ("if you have a Blog Posts Collection with the Collection URL post, the URL structure for a blog post would be: yourdomain.com/post/your-blog-post"). So old items at /{folder}/{slug} keep their URLs when the Collection URL is set to that folder name.', 'confirmed', S.manageCollections),
  rule('webflow.cms-template-folder', 'A Collection template page can sit in a parent folder ("the URL can be website.com/content/blog/example-post"), giving /{folder}/{Collection URL}/{item slug}. Webflow\'s "Page URLs" article still says only static pages can be in folders; we follow the more specific article.', 'confirmed', S.collectionPages),
  rule('webflow.folder-vs-collection', '"Folders can\'t have the same URL as a Collection." The planner warns when two settings would need that.', 'confirmed', S.pageUrls),
  rule('webflow.one-dynamic-segment', 'An item URL has one dynamic part, the item slug: no category or date in it. Old URLs like /category/{post} or /2024/05/{post} can\'t be kept as they are.', 'observed', S.brix),
  rule('webflow.ecommerce-reserved', 'With Ecommerce, /product and /category are reserved for its folders and Collections.', 'confirmed', S.pageUrls),
  rule('webflow.ecommerce-urls', 'Ecommerce products live at /product/{slug} and categories at /category/{slug} (seen in a real export; Webflow\'s help names the reserved folders, not the item URLs).', 'observed', S.realExport),
  rule('webflow.slug-characters', 'Page URLs use "lowercase Latin alphabet characters (a-z) and numbers (0-9)"; uppercase is converted, special characters removed, and non-Latin characters "converted to their sound/pronunciation". How Webflow transliterates isn\'t documented: our version is an approximation.', 'confirmed', S.pageUrls),
  rule('webflow.slug-hyphens', 'Slugs also take hyphens between words (seen in every real export; the character rule above doesn\'t mention them).', 'observed', S.realExport),
  rule('webflow.reserved-slugs', 'Reserved paths: /images, /css, /js, /index, /manifest, /static-manifest; Ecommerce /checkout, /paypal-checkout, /order-confirmation, /sku, /detail_*; user pages /log-in, /sign-up, /reset-password, /update-password, /access-denied, /user-account; utility pages /401, /404, /search.', 'confirmed', S.pageUrls),
  rule('webflow.redirect-not-while-live', 'To redirect an existing page "you\'ll need to delete or save the page as a draft, or change its slug before setting the redirect". So URLs that keep their address get no row, and a row from an address a new page uses is blocked.', 'confirmed', S.setRedirects),
  rule('webflow.redirect-limit', 'Webflow has no hard limit but recommends "1,000 maximum as best practice".', 'confirmed', S.redirectsTopic),
  rule('webflow.import-replaces', '"New imports overwrite all existing redirects" (in our 27 Nov 2026 test the earlier rows stopped working after the import), and the help says a file with an invalid redirect will fail. In that test Webflow imported the valid rows and returned a file listing the others ("Invalid redirect source"). The file can be up to 16 MB.', 'confirmed', S.importRedirects),
  rule('webflow.csv-format', 'Redirect file: header row "source,target", paths with a leading slash and no trailing slash. Webflow\'s help asks for two columns, old path then new path; the header and path style are from a real export.', 'observed', S.realExport),
  rule('webflow.escape-old-path', 'Old paths must escape % - & * ( ) = _ + ? with a % before each character ("You\'ll need to escape the following special characters in all Old path URLs"); a query example is %?category%=food, and "The % signs before the ? and = are required". The planner escapes them in the Webflow file only; redirect-map.csv keeps plain URLs. Tested on a webflow.io site on 27 Nov 2026: /rmp%-esc redirected /rmp-esc and not /rmpesc; /%?rmpq%=1 redirected /?rmpq=1 and not /?rmpq=2.', 'confirmed', S.setRedirects),
  rule('webflow.trailing-slash', 'Webflow answers /path/ with a redirect to /path (26 Nov test), so an old URL that differs only by a trailing slash keeps its page. A slashed URL that moves reaches its new address (27 Nov test: /rmp-esc/ ended on /rmp-landing/esc), but we couldn\'t see how many hops it took: it may be two (/path/ → /path → new). redirect-map-check on staging shows each hop.', 'observed', S.escapeTest),
  rule('webflow.export-escaped', 'In a Webflow redirects export, old paths are stored as they were entered, so a working site\'s export has them escaped (/old%-page, /%?p%=1). The planner reads them back as plain URLs (/old-page, /?p=1), and treats an unescaped ( as a capture group: a pattern row, which it can\'t carry over one URL at a time.', 'observed', S.setRedirects),
  rule('webflow.query-rows', 'A query row matches only that exact query: /%?rmpq%=1 redirected /?rmpq=1 but not /?rmpq=1&x=2. A plain row drops the visitor\'s query string when it redirects (/rmp-esc?keep=1 went to /rmp-landing/esc).', 'observed', S.escapeTest),
  rule('webflow.encoded-characters', 'Old paths with non-ASCII letters or spaces go in percent-encoded, then escaped: /café is written /caf%%C3%%A9 and /a b is /a%%20b. Tested on a webflow.io site on 27 Nov 2026: Webflow refused /rmp%-café1, /rmp%-a b and /rmp%-șantier on import ("Invalid redirect source"), and the encoded rows redirected /rmp-caf%C3%A92 (also with lowercase hex or a trailing slash) and /rmp-a%20c. They did not match é written as e plus a combining accent, capital É, or plain e. In a query the encoded form matched only uppercase hex (?q=caf%C3%A9, the form browsers send), and the planner keeps the query as the old site listed it. Other punctuation (" < > and so on) is encoded the way browsers send it, untested on Webflow.', 'observed', S.escapeTest),
  rule('webflow.unescaped-hyphens', 'Why the escaping matters: on 26 Nov 2026, with paths not escaped, Webflow matched old paths with their hyphens removed (a rule for /rmp-plain also caught /rmpplain) and ignored query strings. With the paths escaped (27 Nov 2026), hyphens and queries matched exactly. The planner still writes one row per URL, never pattern rows.', 'observed', S.escapeTest),
]);

/**
 * Puts a decoded path back in the form a browser requests it: non-ASCII characters as UTF-8
 * percent-encoding (é → %C3%A9) and the characters browsers always encode in a path (space
 * " < > ` { }) the same way. Webflow refuses old paths with é or a space as they are, and
 * matches the encoded form (webflow.encoded-characters). % is left alone (untested).
 */
export function encodeForRequest(path) {
  let out = '';
  for (const ch of String(path)) {
    const cp = ch.codePointAt(0);
    out += cp > 0x7e || cp <= 0x20 || '"<>`{}'.includes(ch) ? encodeURIComponent(ch) : ch;
  }
  return out;
}

/** Webflow's escape rule for old paths: a % before each of % - & * ( ) = _ + ? */
export const escapeOldPath = (value) => String(value).replace(/[%\-&*()=_+?]/g, (c) => `%${c}`);

const ESCAPABLE = new Set(['%', '-', '&', '*', '(', ')', '=', '_', '+', '?']);

/**
 * Reads one old path from a Webflow redirects export. A working Webflow site stores its old
 * paths escaped (that's the only form that matches), so `/old%-page` is the page /old-page and
 * `/%?p%=1` is /?p=1. An unescaped `(` starts a capture group: a pattern row, not one URL.
 * Unescaped paths (from a site set up before escaping) read as they are.
 */
export function readOldPath(raw) {
  let out = '';
  let pattern = false;
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];
    if (c === '%' && ESCAPABLE.has(raw[i + 1])) {
      out += raw[i + 1];
      i += 1;
    } else {
      if (c === '(') pattern = true;
      out += c;
    }
  }
  return { path: out, pattern };
}

const RESERVED = new Set(['images', 'css', 'js', 'index', 'manifest', 'static-manifest', 'checkout', 'paypal-checkout', 'order-confirmation', 'sku', 'log-in', 'sign-up', 'reset-password', 'update-password', 'access-denied', 'user-account', '401', '404', 'search']);
const reservedSegment = (seg) => RESERVED.has(seg) || seg.startsWith('detail_');

/** Webflow as the old platform. */
export const from = {
  readOldRedirect: readOldPath,
  classify(item, ctx) {
    const s = item.segments;
    if (s.length === 0) return { type: 'home', rule: 'webflow.static-folders' };
    if (s.length === 1 && ['401', '404', 'search'].includes(s[0])) return { type: 'system', rule: 'webflow.reserved-slugs' };
    if (s[0] === 'product' && s.length === 2) return { type: 'product', slug: s[1], rule: 'webflow.ecommerce-urls' };
    if (s[0] === 'category' && s.length === 2) return { type: 'category', taxonomy: 'product', slug: s[1], rule: 'webflow.ecommerce-urls' };
    // A folder shared by several URLs one level below it reads as a Collection.
    if (s.length >= 2 && s.length <= 3) {
      const group = s.slice(0, -1);
      if ((ctx.groupCount.get(group.join('/')) ?? 0) >= 3) {
        return { type: ctx.isBlogGroup(group) ? 'post' : 'cms', group, slug: s[s.length - 1], rule: s.length === 3 ? 'webflow.cms-template-folder' : 'webflow.cms-item-url', extraRules: ['shared.folder-heuristic'], note: 'Read as a Collection item because several URLs share this folder.' };
      }
    }
    return { type: 'page', rule: 'webflow.static-folders' };
  },
  evidence(items) {
    const hosts = items.filter((i) => /\.webflow\.io$/i.test(i.host)).length;
    const shop = items.filter((i) => /^\/(product|category)\/[^/]+$/.test(i.path)).length;
    const evidence = [];
    if (hosts) evidence.push(`${hosts} URL${hosts === 1 ? '' : 's'} on a webflow.io address`);
    if (shop) evidence.push(`${shop} URL${shop === 1 ? '' : 's'} under /product/ or /category/ (Webflow Ecommerce, also WooCommerce)`);
    return { score: hosts * 3 + shop * 0.5, evidence };
  },
};

/** Webflow as the new platform. */
export const to = {
  defaults: { postsCollection: 'blog' },
  redirectFile: { name: 'webflow-redirects.csv', header: ['source', 'target'], rule: 'webflow.csv-format' },
  limit: { rows: 1000, rule: 'webflow.redirect-limit', text: 'Webflow recommends 1,000 redirects as a maximum.' },
  rowsRule: 'webflow.redirect-not-while-live',
  warnings: ['webflow.import-replaces'],

  place(item, cls, opts, ctx) {
    const posts = opts.postsCollection || 'blog';
    const via = (path, ruleId, extra = {}) => ({ path, rules: [ruleId, ...(extra.rules ?? [])], notes: extra.notes ?? [], setting: extra.setting ?? null, outcome: extra.outcome });
    const clean = (segs) => segs.map((seg) => slugify(stripExtension(seg))).filter(Boolean);
    const collection = (group, slug, label) => {
      const g = clean(group);
      const itemSlug = slugify(slug) || 'item';
      const coll = g[g.length - 1];
      const folder = g.slice(0, -1);
      if (!coll || reservedSegment(g[0])) return null;
      const which = label ? `the ${label} Collection` : `the Collection for the /${g.join('/')}/… items`;
      const text = folder.length
        ? `Put the template page of ${which} in the folder /${folder.join('/')} and set its Collection URL to "${coll}"`
        : `Set the Collection URL of ${which} to "${coll}"`;
      return via(joinPath([...g, itemSlug]), folder.length ? 'webflow.cms-template-folder' : 'webflow.cms-item-url', {
        rules: g.join('/') !== group.join('/') ? ['webflow.slug-characters'] : [],
        setting: { key: `webflow:collection:${g.join('/')}`, text, collection: `/${g.join('/')}`, folder: folder.length ? `/${folder.join('/')}` : null },
      });
    };
    const page = (segs) => {
      const c = clean(segs);
      if (c.length && reservedSegment(c[0]) && ctx.from !== 'webflow') {
        return { outcome: 'decide', path: null, rules: ['webflow.reserved-slugs'], notes: [`/${c[0]} is reserved on Webflow: choose another address for this page.`] };
      }
      const changed = c.join('/') !== segs.join('/');
      return via(joinPath(c), 'webflow.static-folders', { rules: changed ? ['webflow.slug-characters', 'webflow.slug-hyphens'] : [], notes: changed ? ['The address changes to fit Webflow\'s URL characters.'] : [] });
    };

    // A query URL can have an (escaped) row, but nothing tells us where it should go.
    if (item.query && !['pagination', 'feed', 'attachment', 'system'].includes(cls.type)) {
      return { outcome: 'decide', path: null, rules: ['webflow.escape-old-path', 'webflow.query-rows'], notes: ['This old URL has a query string. Webflow can take a redirect from it (escaped, for this exact query), but the URL doesn\'t say where it should go: pin it in a rules file.'] };
    }
    switch (cls.type) {
      case 'home':
        return via('/', 'webflow.static-folders');
      case 'system':
        return { outcome: 'skip', path: null, rules: [], notes: ['A platform system page (cart, account, search); nothing to plan.'] };
      case 'page':
      case 'blog-index':
        return page(item.segments);
      case 'metaobject':
        return collection(['pages', ...cls.group], cls.slug) ?? page(item.segments);
      case 'cms':
        return collection(cls.group, cls.slug) ?? page(item.segments);
      case 'post': {
        // Shopify /blogs/{blog}/{post}: a template page in the folder /blogs works.
        if (cls.group?.length) {
          const kept = collection(cls.group, cls.slug, 'Blog Posts');
          if (kept) return kept;
        }
        const placed = collection([posts], cls.slug, 'Blog Posts');
        placed.rules.push('webflow.one-dynamic-segment');
        return placed;
      }
      case 'product':
        return via(`/product/${slugify(cls.slug) || 'product'}`, 'webflow.ecommerce-urls', { rules: ['webflow.ecommerce-reserved'] });
      case 'category': {
        if (cls.taxonomy === 'blog') {
          // WordPress nests child categories (/category/{parent}/{child}): one Collection,
          // flattened. Other sources keep their folder (Wix: /blog/categories/{slug}).
          const folder = cls.base ? [cls.base] : item.segments.length > 1 ? item.segments.slice(0, -1) : ['category'];
          const base = folder[folder.length - 1];
          const slug = item.segments[item.segments.length - 1];
          const nested = cls.base ? ['Nested categories are flattened to one level: check that two don\'t end up with the same slug.'] : [];
          // /category belongs to Ecommerce on a site that sells products: blog categories
          // need another Collection URL there.
          if (ctx.hasProducts && slugify(base) === 'category') {
            const moved = collection(['blog-category'], slug, 'Blog Categories');
            moved.rules.push('webflow.ecommerce-reserved');
            moved.notes.push('/category is reserved for Ecommerce on a site that sells products, so blog categories move to /blog-category/.', ...nested);
            return moved;
          }
          const placed = collection(folder, slug, 'Categories') ?? page(item.segments);
          placed.notes.push(...nested);
          return placed;
        }
        return via(`/category/${slugify(cls.slug) || 'category'}`, 'webflow.ecommerce-urls', { rules: ['webflow.ecommerce-reserved'] });
      }
      case 'tag':
      case 'author':
      case 'pagination':
      case 'feed':
      case 'attachment':
      case 'date-archive':
      case 'archive':
        return { outcome: 'drop', path: null, rules: ['shared.removed-pages'], notes: [] };
      default:
        return { outcome: 'decide', path: null, rules: [], notes: [cls.note ?? 'We can\'t tell what this URL is from its address. Decide where it should go (pin it in a rules file).'] };
    }
  },

  sourceProblem: () => null,
  // Webflow sources have no trailing slash (it redirects /path/ to /path itself), and the
  // characters its help lists are escaped with % (webflow.escape-old-path). Non-ASCII
  // characters and spaces are percent-encoded first (webflow.encoded-characters), so the
  // escaping then doubles their % signs: /café → /caf%%C3%%A9. Queries are already encoded.
  formatSource: (path, item) => {
    let end = path.length;
    while (end > 1 && path[end - 1] === '/') end -= 1;
    const bare = path.slice(0, end);
    return `${escapeOldPath(encodeForRequest(bare))}${item?.query ? `%?${escapeOldPath(item.query)}` : ''}`;
  },
  formatRules: ['webflow.escape-old-path', 'webflow.encoded-characters', 'webflow.unescaped-hyphens'],
  formatTarget: (path) => path,
  trailingSlash: {
    rule: 'webflow.trailing-slash',
    keeps: 'The old URL ends in a slash; Webflow redirects /path/ to /path, so it still reaches its page.',
    row: 'The old URL ends in a slash; Webflow redirects /path/ to /path first, so the row has no slash.',
    warning: (n) => `${n} redirect row${n === 1 ? ' comes' : 's come'} from old URLs that end in a slash. Webflow redirects /path/ to /path, so these may take two hops (/path/ → /path → new address), which redirect-map-check would report as a chain. Run it against staging to see.`,
  },
};

export default { id: 'webflow', name: 'Webflow', rules, from, to };
