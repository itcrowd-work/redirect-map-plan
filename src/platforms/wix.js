// Wix, as a source.

import { rule, ruleSet } from '../rules.js';

const S = {
  urlStructure: { title: 'Wix Help Center: Customizing your pages\' URL structure in SEO Patterns', url: 'https://support.wix.com/en/article/customizing-your-pages-url-structure-in-seo-patterns' },
  blogUrls: { title: 'Wix Help Center: Wix Blog: About Blog Web Addresses (URLs)', url: 'https://support.wix.com/en/article/wix-blog-about-blog-post-web-addresses-urls' },
  categories: { title: 'Wix Help Center: Wix Blog: Updating the URL of a Blog Category', url: 'https://support.wix.com/en/article/wix-blog-updating-the-url-of-a-blog-category' },
};

export const rules = ruleSet([
  rule('wix.blog-urls', 'Posts are at /post/{slug} by default and the blog at /blog. "It is not possible to remove the "post" prefix entirely, but you can rename it", and the two prefixes can\'t match.', 'confirmed', S.blogUrls),
  rule('wix.blog-categories', 'Blog category pages are at /blog/categories/{slug} (Wix\'s example: /blog/categories/classes); the slug is editable.', 'confirmed', S.categories),
  rule('wix.blog-tags', 'Blog tag pages at /blog/tags/{slug}: not documented by Wix; read from the URL shape.', 'unconfirmed', S.categories),
  rule('wix.product-urls', 'Store products are at /product-page/{slug} by default; the structure, prefix included, can be changed in SEO Settings.', 'confirmed', S.urlStructure),
]);

export const from = {
  classify(item, ctx) {
    const s = item.segments;
    const last = s[s.length - 1];
    if (s.length === 0) return { type: 'home', rule: 'wix.blog-urls' };
    const postPrefix = ctx.wixPostPrefix ?? 'post';
    const blogPrefix = ctx.wixBlogPrefix ?? 'blog';
    if (s[0] === postPrefix && s.length === 2) return { type: 'post', group: [], slug: last, rule: 'wix.blog-urls' };
    if (s[0] === blogPrefix) {
      if (s.length === 1) return { type: 'blog-index', rule: 'wix.blog-urls' };
      if (s[1] === 'categories' && s.length === 3) return { type: 'category', taxonomy: 'blog', slug: last, rule: 'wix.blog-categories' };
      if (s[1] === 'tags' && s.length === 3) return { type: 'tag', slug: last, rule: 'wix.blog-tags' };
      if (s[1] === 'page' && /^\d+$/.test(last)) return { type: 'pagination', rule: 'wix.blog-urls' };
    }
    if (s[0] === 'product-page' && s.length === 2) return { type: 'product', slug: last, rule: 'wix.product-urls' };
    return { type: 'page', rule: 'wix.blog-urls' };
  },
  evidence(items) {
    const n = (re) => items.filter((i) => re.test(i.path)).length;
    const hits = [
      ['/post/', n(/^\/post\/[^/]+$/)],
      ['/product-page/', n(/^\/product-page\/[^/]+$/)],
      ['/blog/categories/', n(/^\/blog\/categories\/[^/]+$/)],
    ].filter(([, c]) => c > 0);
    return { score: hits.reduce((a, [, c]) => a + c, 0) * 1.5, evidence: hits.map(([p, c]) => `${c} URL${c === 1 ? '' : 's'} under ${p}`) };
  },
};

export default { id: 'wix', name: 'Wix', rules, from };
