// Every platform rule the planner applies carries where it comes from:
//   confirmed   – the platform's own documentation says it
//   observed    – seen in a real export, a real test, or a dated third-party source
//   unconfirmed – an assumption; the report says so wherever it is used
// The report prints the status, the source and the date we last checked it, because
// platforms change their rules without notice.

export const STATUSES = ['confirmed', 'observed', 'unconfirmed'];
export const CHECKED = '2026-11-26';

/** Build one rule. `source` is { title, url } (url may be null when only a title was recorded). */
export function rule(id, text, status, source, checked = CHECKED) {
  if (!STATUSES.includes(status)) throw new Error(`rule ${id}: unknown status ${status}`);
  return Object.freeze({ id, text, status, source: Object.freeze({ title: source.title, url: source.url ?? null }), checked });
}

/** Turn a list of rules into an object keyed by id (and refuse duplicates). */
export function ruleSet(list) {
  const out = {};
  for (const r of list) {
    if (out[r.id]) throw new Error(`duplicate rule id ${r.id}`);
    out[r.id] = r;
  }
  return Object.freeze(out);
}

// Sources used by more than one platform.
export const SOURCES = {
  googleRemoved: {
    title: 'Google Search Console Help: Block your website content from Google Search results',
    url: 'https://support.google.com/webmasters/answer/1663419',
  },
};

export const SHARED = ruleSet([
  rule(
    'shared.removed-pages',
    'For pages deleted from a site, Google says: "make sure that your web server returns either a 404 (Not Found) or 410 (Gone) HTTP status code." The planner suggests this for pages the new platform does not have (pagination, feeds, tag and date archives, attachment pages), rather than one redirect each.',
    'confirmed',
    SOURCES.googleRemoved,
  ),
  rule(
    'shared.folder-heuristic',
    'A folder shared by three or more URLs one level below it is read as a collection of items (blog posts, team members…); with fewer, its URLs are read as pages. That threshold is ours: check the reading in the tables, and pin URLs in a rules file where it\'s wrong.',
    'unconfirmed',
    { title: 'redirect-map-plan: how it reads folders', url: null },
  ),
]);
