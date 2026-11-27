// Any other platform as a source: URL patterns only, no platform rules.

import { rule, ruleSet } from '../rules.js';

export const rules = ruleSet([
  rule('other.patterns', 'No platform rules: the planner reads the URLs themselves. A folder shared by three or more URLs reads as a collection of items; /page/{n} and ?page={n} as pagination; /feed and /rss as feeds; everything else as a page.', 'unconfirmed', { title: 'redirect-map-plan: URL patterns', url: null }),
]);

export const from = {
  classify(item, ctx) {
    const s = item.segments;
    const q = new URLSearchParams(item.query);
    const last = s[s.length - 1];
    if (s.length === 0 && !q.has('page')) return { type: 'home', rule: 'other.patterns' };
    if ((s.length >= 2 && s[s.length - 2] === 'page' && /^\d+$/.test(last)) || q.has('page')) return { type: 'pagination', rule: 'other.patterns' };
    if (last === 'feed' || last === 'rss' || /\.(rss|atom)$/i.test(last ?? '')) return { type: 'feed', rule: 'other.patterns' };
    if (s.length >= 2) {
      const group = s.slice(0, -1);
      if ((ctx.groupCount.get(group.join('/')) ?? 0) >= 3) {
        return { type: ctx.isBlogGroup(group) ? 'post' : 'cms', group, slug: last, rule: 'other.patterns', extraRules: ['shared.folder-heuristic'] };
      }
    }
    return { type: 'page', rule: 'other.patterns' };
  },
  evidence() {
    return { score: 0.1, evidence: ['URL patterns only'] };
  },
};

export default { id: 'other', name: 'Other', rules, from };
