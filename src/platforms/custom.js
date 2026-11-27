// Custom code (Next.js, Astro, any host) as the target: every URL can stay as it was.

import { rule, ruleSet } from '../rules.js';

export const rules = ruleSet([
  rule('custom.keep-any-url', 'An assumption about your build: custom code can serve any path, so every old URL can keep its address. A redirect is only needed where you change one (a rules file) or where a page goes away.', 'unconfirmed', { title: 'redirect-map-plan: custom-code target', url: null }),
  rule('custom.query-urls', 'A custom site routes by path, so an old URL with a query string (/?p=123) would get the page at its path (often the homepage), not the old content. The planner lists these for you to decide.', 'unconfirmed', { title: 'redirect-map-plan: custom-code target', url: null }),
  rule('custom.csv-format', 'Redirect file: a plain old,new CSV, which redirect-map-check reads as it is (tested on every generated file). Most hosts and frameworks import or convert it (Next.js redirects, vercel.json, Netlify _redirects, nginx maps).', 'observed', { title: 'redirect-map-check: redirect map format', url: 'https://github.com/itcrowd-work/redirect-map-check#inputs' }),
]);

const DROP = new Set(['pagination', 'feed', 'attachment']);

export const to = {
  defaults: {},
  redirectFile: { name: 'redirects.csv', header: ['old', 'new'], rule: 'custom.csv-format' },
  limit: null,
  rowsRule: 'custom.keep-any-url',
  place(item, cls) {
    if (cls.type === 'system') return { outcome: 'skip', path: null, rules: [], notes: ['A platform system page (cart, account, search); nothing to plan.'] };
    if (item.query) {
      if (DROP.has(cls.type)) return { outcome: 'drop', path: null, rules: ['shared.removed-pages'], notes: [] };
      return { outcome: 'decide', path: null, rules: ['custom.query-urls'], notes: ['This old URL has a query string: decide where it should go (pin it in a rules file).'] };
    }
    return { path: item.path, rules: ['custom.keep-any-url'], notes: [], setting: null };
  },
  sourceProblem: () => null,
  formatSource: (path, item) => `${path}${item?.trailingSlash && path.length > 1 ? '/' : ''}${item?.query ? `?${item.query}` : ''}`,
  formatTarget: (path) => path,
  keepsQuery: true,
};

export default { id: 'custom', name: 'Custom code', rules, to };
