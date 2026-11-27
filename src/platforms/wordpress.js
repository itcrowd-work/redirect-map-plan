// WordPress (with or without WooCommerce), as a source.

import { rule, ruleSet } from '../rules.js';

const S = {
  permalinks: { title: 'WordPress.org documentation: Customize permalinks', url: 'https://wordpress.org/documentation/article/customize-permalinks/' },
  coreSitemapTests: { title: 'WordPress core changeset 48873 (sitemap URL tests: wp-sitemap-posts-post-1.xml, wp-sitemap-taxonomies-category-1.xml)', url: 'https://core.trac.wordpress.org/changeset/48873' },
  yoast: { title: 'Yoast SEO XML Sitemaps: Functional specification', url: 'https://developer.yoast.com/features/xml-sitemaps/functional-specification/' },
  woo: { title: 'WooCommerce documentation: Permalinks (modified 19 May 2026)', url: 'https://woocommerce.com/document/settings/permalinks/' },
};

export const rules = ruleSet([
  rule('wordpress.permalinks', 'Post permalinks are one of: Plain (/?p=N), Day and name, Month and name, Numeric (the post\'s ID), Post name, or a custom structure built from tags such as %year% and %postname%.', 'confirmed', S.permalinks),
  rule('wordpress.default-bases', 'Category and tag archives sit under /category/ and /tag/: "The default values for Category base and Tag base are category and tag." They can be changed but not removed.', 'confirmed', S.permalinks),
  rule('wordpress.core-sitemaps', 'Since WordPress 5.5 the sitemap index is /wp-sitemap.xml, with files such as wp-sitemap-posts-post-1.xml and wp-sitemap-taxonomies-category-1.xml. The planner uses the file a URL came from to tell posts, pages, categories and tags apart.', 'confirmed', S.coreSitemapTests),
  rule('wordpress.yoast-sitemaps', 'Yoast SEO\'s index is /sitemap_index.xml, with one file per type named {type}-sitemap{n}.xml: post-sitemap.xml, then post-sitemap2.xml and so on.', 'confirmed', S.yoast),
  rule('wordpress.post-or-page', 'With "Post name" permalinks, posts and pages can both sit at /{slug}/, so the URL alone doesn\'t say which. Without a sitemap file that says, the planner reads them as pages.', 'observed', S.permalinks),
  rule('wordpress.no-slug', 'Plain (/?p=N, /?page_id=N) and Numeric (/archives/N) permalinks carry the post\'s ID, not its slug, so the new address can\'t be worked out from the URL. These go to "decide": pin them in a rules file.', 'confirmed', S.permalinks),
  rule('woocommerce.permalinks', 'WooCommerce products sit at /product/{slug} by default, or under the shop base (/shop/{slug}), the shop base with category (/shop/{category}/{slug}) or a custom base; categories at /product-category/{slug}, tags at /product-tag/{slug}. Bases must be unique.', 'confirmed', S.woo),
]);

// Which sitemap file says what type its URLs are.
const SITEMAP_TYPES = [
  [/(?:^|[\\/])wp-sitemap-posts-post-\d+\.xml$|(?:^|[\\/])post-sitemap\d*\.xml$/i, 'post', 'wordpress.core-sitemaps'],
  [/(?:^|[\\/])wp-sitemap-posts-page-\d+\.xml$|(?:^|[\\/])page-sitemap\d*\.xml$/i, 'page', 'wordpress.core-sitemaps'],
  [/(?:^|[\\/])wp-sitemap-posts-product-\d+\.xml$|(?:^|[\\/])product-sitemap\d*\.xml$/i, 'product', 'woocommerce.permalinks'],
  [/(?:^|[\\/])wp-sitemap-taxonomies-category-\d+\.xml$|(?:^|[\\/])category-sitemap\d*\.xml$/i, 'category', 'wordpress.core-sitemaps'],
  [/(?:^|[\\/])wp-sitemap-taxonomies-post_tag-\d+\.xml$|(?:^|[\\/])post_tag-sitemap\d*\.xml$/i, 'tag', 'wordpress.core-sitemaps'],
  [/(?:^|[\\/])wp-sitemap-taxonomies-product_cat-\d+\.xml$|(?:^|[\\/])product_cat-sitemap\d*\.xml$/i, 'product-category', 'woocommerce.permalinks'],
  [/(?:^|[\\/])wp-sitemap-taxonomies-product_tag-\d+\.xml$|(?:^|[\\/])product_tag-sitemap\d*\.xml$/i, 'tag', 'woocommerce.permalinks'],
  [/(?:^|[\\/])wp-sitemap-users-\d+\.xml$|(?:^|[\\/])author-sitemap\d*\.xml$/i, 'author', 'wordpress.core-sitemaps'],
];

const YEAR = /^(19|20)\d{2}$/;
const MONTH = /^(0[1-9]|1[0-2])$/;
const DAY = /^(0[1-9]|[12]\d|3[01])$/;

export const from = {
  classify(item, ctx) {
    const s = item.segments;
    const q = new URLSearchParams(item.query);
    const last = s[s.length - 1];
    if (s.length === 0 && !item.query) return { type: 'home', rule: 'wordpress.permalinks' };
    if (q.has('p')) return { type: 'post', slugUnknown: true, rule: 'wordpress.no-slug', note: 'A plain permalink (/?p=…): the post\'s slug isn\'t in the URL. Pin its new address in a rules file (--titles can show the old title to help).' };
    if (q.has('page_id')) return { type: 'page', slugUnknown: true, rule: 'wordpress.no-slug', note: 'A plain permalink (/?page_id=…): the page\'s slug isn\'t in the URL. Pin its new address in a rules file.' };
    if (q.has('attachment_id')) return { type: 'attachment', rule: 'wordpress.permalinks' };
    if (q.has('cat')) return { type: 'category', taxonomy: 'blog', slugUnknown: true, rule: 'wordpress.no-slug', note: 'A plain category link (/?cat=…): the category\'s slug isn\'t in the URL. Pin its new address in a rules file, or let it go.' };
    if (q.has('s')) return { type: 'system', rule: 'wordpress.permalinks' };
    if (last === 'feed' || (s.length >= 2 && s[s.length - 2] === 'feed')) return { type: 'feed', rule: 'wordpress.permalinks' };
    if (s.length >= 2 && s[s.length - 2] === 'page' && /^\d+$/.test(last)) return { type: 'pagination', rule: 'wordpress.permalinks' };
    if (s.length >= 2 && s[s.length - 2] === 'attachment') return { type: 'attachment', rule: 'wordpress.permalinks' };

    // Numeric permalinks carry the ID, not the slug, whichever sitemap file lists them.
    if (s[0] === 'archives' && s.length === 2 && /^\d+$/.test(last)) return { type: 'post', slugUnknown: true, rule: 'wordpress.no-slug', note: 'A numeric permalink (/archives/N): the post\'s slug isn\'t in the URL. Pin its new address in a rules file (--titles can show the old title to help).' };

    // The sitemap file a URL came from is the strongest signal.
    const file = item.sitemapFile ?? '';
    for (const [re, type, ruleId] of SITEMAP_TYPES) {
      if (re.test(file)) {
        if (type === 'post') return { type: 'post', group: postGroup(s, ctx), slug: last, rule: ruleId };
        if (type === 'product-category') return { type: 'category', taxonomy: 'product', slug: last, rule: ruleId };
        if (type === 'category') return { type: 'category', taxonomy: 'blog', slug: last, rule: ruleId, ...(s.length > 2 ? { base: s[0] } : {}) };
        return { type, slug: last, rule: ruleId };
      }
    }

    if (s[0] === 'category' || s[0] === ctx.categoryBase) return { type: 'category', taxonomy: 'blog', slug: last, rule: 'wordpress.default-bases', ...(s.length > 2 ? { base: s[0] } : {}) };
    if (s[0] === 'tag' || s[0] === ctx.tagBase) return { type: 'tag', slug: last, rule: 'wordpress.default-bases' };
    if (s[0] === 'author') return { type: 'author', slug: last, rule: 'wordpress.default-bases' };
    if (s[0] === 'product' && s.length === 2) return { type: 'product', slug: last, rule: 'woocommerce.permalinks' };
    if (s[0] === 'product-category') return { type: 'category', taxonomy: 'product', slug: last, rule: 'woocommerce.permalinks' };
    if (s[0] === 'product-tag') return { type: 'tag', slug: last, rule: 'woocommerce.permalinks' };
    if (s[0] === 'shop' && s.length >= 2 && ctx.woo) return { type: 'product', slug: last, rule: 'woocommerce.permalinks' };

    if (YEAR.test(s[0])) {
      const dated = s.length >= 3 && MONTH.test(s[1]) && (s.length === 3 || (s.length === 4 && DAY.test(s[2])));
      if (dated && !DAY.test(last)) return { type: 'post', slug: last, rule: 'wordpress.permalinks' };
      if (s.length <= 3 && s.slice(1).every((x) => MONTH.test(x) || DAY.test(x))) return { type: 'date-archive', rule: 'wordpress.permalinks' };
    }

    // A folder shared by several posts (custom structure such as /blog/%postname%/).
    if (s.length === 2 && (ctx.groupCount.get(s[0]) ?? 0) >= 3 && ctx.isBlogGroup([s[0]])) {
      return { type: 'post', group: [s[0]], slug: last, rule: 'wordpress.permalinks', extraRules: ['shared.folder-heuristic'] };
    }
    if (s.length === 1 && ctx.isBlogGroup([s[0]]) && ctx.groupCount.get(s[0]) >= 3) return { type: 'blog-index', rule: 'wordpress.permalinks' };
    return { type: 'page', rule: s.length === 1 ? 'wordpress.post-or-page' : 'wordpress.permalinks' };
  },
  evidence(items, ctx) {
    const evidence = [];
    let score = 0;
    const files = [...ctx.sitemapFiles].filter((f) => /wp-sitemap|sitemap_index\.xml|(?:post|page|category|author)-sitemap\d*\.xml/i.test(f));
    if (files.length) {
      evidence.push(`WordPress sitemap files: ${files.slice(0, 3).map((f) => f.split(/[\\/]/).pop()).join(', ')}${files.length > 3 ? '…' : ''}`);
      score += 50;
    }
    const n = (re) => items.filter((i) => re.test(i.path)).length;
    for (const [label, re] of [
      ['/category/', /^\/category\//],
      ['/tag/', /^\/tag\//],
      ['/author/', /^\/author\//],
      ['dated post URLs (/YYYY/MM/…)', /^\/(19|20)\d{2}\/(0[1-9]|1[0-2])\/[^/]+/],
      ['/product-category/', /^\/product-category\//],
      ['/wp-content/', /^\/wp-content\//],
    ]) {
      const c = n(re);
      if (c) {
        evidence.push(`${c} URL${c === 1 ? '' : 's'} under ${label}`);
        score += c;
      }
    }
    const plain = items.filter((i) => /(^|&)(p|page_id)=\d+/.test(i.query)).length;
    if (plain) {
      evidence.push(`${plain} plain permalink${plain === 1 ? '' : 's'} (?p=, ?page_id=)`);
      score += plain * 2;
    }
    return { score, evidence };
  },
};

function postGroup(segments, ctx) {
  const prefix = segments.slice(0, -1).filter((x) => !YEAR.test(x) && !MONTH.test(x) && !DAY.test(x));
  return prefix.length === 1 && ctx.isBlogGroup(prefix) ? prefix : [];
}

export default { id: 'wordpress', name: 'WordPress', rules, from };
