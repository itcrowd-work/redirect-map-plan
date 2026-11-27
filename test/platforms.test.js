// How each platform reads old URLs and places new ones. Made-up paths only.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildContext, toItem } from '../src/plan.js';
import { PLATFORMS } from '../src/platforms/index.js';

const B = 'https://www.harborandpine.example';
const items = (paths, extra = {}) => paths.map((p) => toItem(p, B, extra));
const ctxFor = (list, from) => buildContext(list, { from });
const classifyAll = (from, paths, extra) => {
  const list = items(paths, extra);
  const ctx = ctxFor(list, from);
  return list.map((i) => PLATFORMS[from].from.classify(i, ctx));
};
const place = (from, to, paths, opts = {}) => {
  const list = items(paths);
  const ctx = ctxFor(list, from);
  return list.map((i) => PLATFORMS[to].to.place(i, PLATFORMS[from].from.classify(i, ctx), { ...PLATFORMS[to].to.defaults, ...opts }, ctx));
};

test('Shopify source: pages, metaobject pages, products, collections, tag filters, blogs', () => {
  const t = classifyAll('shopify', ['/', '/pages/about', '/pages/team/marta-oak', '/products/pine-bookshelf', '/collections/storage', '/collections/storage/pine', '/collections/all', '/blogs/news', '/blogs/news/oiling', '/blogs/news/tagged/care', '/collections/storage/products/pine-bookshelf', '/apps/reviews/x', '/cart']).map((c) => c.type);
  assert.deepEqual(t, ['home', 'page', 'metaobject', 'product', 'category', 'tag', 'archive', 'blog-index', 'post', 'tag', 'product', 'unknown', 'system']);
});

test('Shopify target: pages are flat, posts go to the blog, products and collections keep their prefixes', () => {
  const [about, hours, post, product, category] = place('webflow', 'shopify', ['/about', '/visit/opening-hours', '/journal/a', '/product/pine-bookshelf', '/category/storage'].concat(['/journal/b', '/journal/c']));
  assert.equal(about.path, '/pages/about');
  assert.equal(hours.path, '/pages/visit-opening-hours');
  assert.ok(hours.rules.includes('shopify.pages-flat'));
  assert.equal(post.path, '/blogs/news/a');
  assert.ok(post.rules.includes('shopify.default-blog'));
  assert.equal(product.path, '/products/pine-bookshelf');
  assert.equal(category.path, '/collections/storage');
});

test('Shopify target: a folder of items gets flat handles and the metaobject option', () => {
  const placed = place('webflow', 'shopify', ['/team/marta-oak', '/team/ion-birch', '/team/ana-cedar']);
  assert.deepEqual(placed.map((p) => p.path), ['/pages/team-marta-oak', '/pages/team-ion-birch', '/pages/team-ana-cedar']);
  assert.ok(placed[0].rules.includes('shopify.metaobject-pages'));
  assert.match(placed[0].notes.join(' '), /metaobject definition with URL handle "team"/);
});

test('Shopify target: --blog-handle changes the blog; fixed paths are refused as sources', () => {
  const [post] = place('wordpress', 'shopify', ['/2024/05/oiling-a-pine-table'], { blogHandle: 'journal' });
  assert.equal(post.path, '/blogs/journal/oiling-a-pine-table');
  const shopify = PLATFORMS.shopify.to;
  assert.equal(shopify.sourceProblem('/shop').rule, 'shopify.fixed-paths');
  assert.equal(shopify.sourceProblem('/collections/all').rule, 'shopify.fixed-paths');
  assert.equal(shopify.sourceProblem('/shop/pine-shelf').rule, 'shopify.fixed-paths', 'Shopify: URLs that begin with /shop can\'t be redirected');
  assert.equal(shopify.sourceProblem('/a/app-proxy').rule, 'shopify.fixed-paths');
  assert.equal(shopify.sourceProblem('/collections/vendors').rule, 'shopify.fixed-paths');
  assert.equal(shopify.sourceProblem('/shopping-guide').outcome, 'decide', '"begin with /shop" may or may not cover it');
  assert.equal(shopify.sourceProblem('/about'), null, '/a is a folder prefix, not a letter');
  assert.equal(shopify.sourceProblem('/products/old-handle'), null, 'a renamed product can be redirected');
  assert.equal(shopify.sourceProblem('/collections/old-handle'), null);
  assert.equal(shopify.sourceProblem('/search').rule, 'shopify.native-paths');
  assert.equal(shopify.sourceProblem('/policies/refund-policy').rule, 'shopify.native-paths');
  assert.equal(shopify.sourceProblem('/old', { query: 'p=1' }).rule, 'shopify.query-sources');
});

test('Webflow target: folders shared by items keep their URLs with one Collection setting', () => {
  const placed = place('webflow', 'webflow', ['/journal/a', '/journal/b', '/journal/c', '/resources/guides/x', '/resources/guides/y', '/resources/guides/z']);
  assert.equal(placed[0].path, '/journal/a');
  assert.match(placed[0].setting.text, /Collection URL of the Blog Posts Collection to "journal"/);
  assert.equal(placed[3].path, '/resources/guides/x');
  assert.match(placed[3].setting.text, /folder \/resources and set its Collection URL to "guides"/);
  assert.ok(placed[3].rules.includes('webflow.cms-template-folder'));
});

test('Webflow target: WordPress dated posts move to one Collection; categories clash with Ecommerce', () => {
  const placed = place('wordpress', 'webflow', ['/2024/05/oiling-a-pine-table', '/category/care-guides', '/product/pine-bookshelf']);
  assert.equal(placed[0].path, '/blog/oiling-a-pine-table');
  assert.ok(placed[0].rules.includes('webflow.one-dynamic-segment'));
  assert.equal(placed[1].path, '/blog-category/care-guides', 'with products on the site, /category belongs to Ecommerce');
  const noShop = place('wordpress', 'webflow', ['/category/care-guides']);
  assert.equal(noShop[0].path, '/category/care-guides');
});

test('Webflow target: reserved slugs, URL characters, dropped listings, query strings', () => {
  const [search, upper, tag, feed] = place('other', 'webflow', ['/search', '/About-Us', '/tag/pine', '/feed']);
  assert.equal(search.outcome, 'decide');
  assert.ok(search.rules.includes('webflow.reserved-slugs'));
  assert.equal(upper.path, '/about-us');
  assert.ok(upper.rules.includes('webflow.slug-characters'));
  assert.equal(feed.outcome, 'drop');
  assert.equal(tag.outcome, undefined, 'Other reads /tag/pine as a plain page');
  assert.equal(PLATFORMS.webflow.to.sourceProblem('/', { query: 'p=123' }), null, 'query rows are written escaped');
  assert.equal(PLATFORMS.webflow.to.formatSource('/', { query: 'p=123' }), '/%?p%=123', 'Webflow\'s help: %?category%=food');
  assert.equal(PLATFORMS.webflow.to.formatSource('/about/'), '/about');
  assert.equal(PLATFORMS.webflow.to.formatSource('/old-page_2(a)+b*c&d=e%f'), '/old%-page%_2%(a%)%+b%*c%&d%=e%%f');
});

test('WordPress source: the sitemap file decides between post and page', () => {
  const posts = classifyAll('wordpress', ['/oiling-a-pine-table'], { sitemapFile: 'https://x.example/wp-sitemap-posts-post-1.xml' });
  assert.equal(posts[0].type, 'post');
  const pages = classifyAll('wordpress', ['/about'], { sitemapFile: 'https://x.example/page-sitemap.xml' });
  assert.equal(pages[0].type, 'page');
  const none = classifyAll('wordpress', ['/about']);
  assert.equal(none[0].type, 'page');
  assert.equal(none[0].rule, 'wordpress.post-or-page');
});

test('WordPress source: permalink shapes, archives and WooCommerce', () => {
  const t = classifyAll('wordpress', ['/', '/2024/05/31/post-a', '/2024/05/post-b', '/2024/05', '/2024', '/archives/123', '/?p=123', '/?page_id=9', '/category/care', '/tag/pine', '/author/marta', '/page/2', '/feed', '/post-a/attachment/photo', '/product/pine-bookshelf', '/product-category/storage', '/product-tag/pine', '/shop/pine-bookshelf']);
  assert.deepEqual(t.map((c) => c.type), ['home', 'post', 'post', 'date-archive', 'date-archive', 'post', 'post', 'page', 'category', 'tag', 'author', 'pagination', 'feed', 'attachment', 'product', 'category', 'tag', 'product']);
  assert.equal(t[15].taxonomy, 'product');
  assert.equal(t[8].taxonomy, 'blog');
  assert.equal(t[14].rule, 'woocommerce.permalinks');
});

test('Wix source: blog, categories, tags, products', () => {
  const t = classifyAll('wix', ['/', '/blog', '/post/oiling', '/blog/categories/care', '/blog/tags/pine', '/blog/page/2', '/product-page/pine-bookshelf', '/about']).map((c) => c.type);
  assert.deepEqual(t, ['home', 'blog-index', 'post', 'category', 'tag', 'pagination', 'product', 'page']);
});

test('Custom target: every path keeps its address; query-string URLs go to decide (B1)', () => {
  const placed = place('wordpress', 'custom', ['/2024/05/post-a', '/tag/pine', '/?p=123', '/events?month=may']);
  assert.equal(placed[0].path, '/2024/05/post-a');
  assert.equal(placed[1].path, '/tag/pine');
  assert.equal(placed[2].outcome, 'decide', 'a custom site would serve the homepage, not the old post');
  assert.equal(placed[3].outcome, 'decide');
  assert.ok(PLATFORMS.custom.to.keepsQuery, 'a pinned query URL still gets its own row');
});
