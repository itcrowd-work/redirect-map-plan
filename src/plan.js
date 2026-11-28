// The planning engine: read the old URLs, classify them with the source platform's rules,
// place them with the target's rules, and work out the redirects, settings and warnings.

import { parseCsv } from 'redirect-map-check/csv';
import { Fetcher } from 'redirect-map-check/http';
import { decodeHtml, extractPageInfo } from 'redirect-map-check/content';
import { loadSitemapUrls, loadText, parseRedirectMap, parseUrlList } from 'redirect-map-check/inputs';
import { foldHost, isRootLike, pathKey, toUrl } from 'redirect-map-check/url';
import { PLATFORMS, findRule, pairProblem } from './platforms/index.js';

export const DEFAULTS = {
  concurrency: 4,
  delayMs: 250,
  timeoutMs: 15_000,
  retries: 1,
  respectRobots: true,
  allowPrivateNetwork: false,
  titles: false,
};

const BLOG_WORDS = new Set(['blog', 'blogs', 'news', 'post', 'posts', 'articles', 'article', 'journal', 'insights', 'stories', 'updates']);
const OUTCOMES = ['keeps', 'setting', 'changes', 'blocked', 'drop', 'decide', 'skip'];

const isHttp = (v) => /^https?:\/\//i.test(String(v));
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const MAX_PATH = 8192;
/** Why an old path can't go into a redirect file as it is, in plain words. */
export const UNSAFE_REASON = {
  encoded: 'an encoded slash, ? or # (%2F, %3F, %23); written into a redirect file it would read as a folder, a query or a fragment',
  control: 'a control character (a line break, NUL or escape code); it would break the redirect file',
  long: `more than ${MAX_PATH} characters`,
};
const SITE_FILES = /^\/(robots\.txt|ads\.txt|llms\.txt|favicon\.ico|[\w-]*sitemap[\w-]*\.xml(\.gz)?)$/i;

/** A file the user gave that can't be read as CSV is an input problem (exit 2), not a crash. */
function inputError(what, fn) {
  try {
    return fn();
  } catch (err) {
    if (err.code) throw err;
    const e = new Error(`${what}: ${err.message}`);
    e.code = 'EINPUT';
    throw e;
  }
}

/** The User-Agent default: names the tool and links to what it does and how to block it. */
export const TOOL_URL = 'https://github.com/itcrowd-work/redirect-map-plan#for-site-owners';
export const defaultUserAgent = (version) => `redirect-map-plan${version ? `/${version}` : ''} (+${TOOL_URL})`;

// The end of the error when a child sitemap can't be read: the planner has no
// --allow-partial-sitemaps, so it points at the flags it does have.
const PARTIAL_HINT = 'Re-run, or save the child sitemaps that load and pass each one with --sitemap, or plan from a URL list with --urls.';

/** Turn one old URL into the item the platforms work with. */
export function toItem(value, base, extra = {}) {
  const url = toUrl(value, base);
  if (!url || !/^https?:$/.test(url.protocol)) return null;
  url.hash = '';
  let decoded;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    decoded = url.pathname;
  }
  // Trailing slashes trimmed with a loop: a regex here is quadratic on long runs of slashes.
  let end = decoded.length;
  while (end > 1 && decoded[end - 1] === '/') end -= 1;
  const trailingSlash = end < decoded.length;
  const path = decoded.slice(0, end).replace(/^\/{2,}$/, '/') || '/';
  // Old paths that can't go into a redirect file as they are:
  // - %2F, %3F and %23 decode to a slash, ? or # the old site never had as folders, queries
  //   or fragments;
  // - control characters (newlines, NUL, ESC…) break CSV cells and terminals;
  // - very long paths (no real page has one).
  const unsafe = /%2f|%3f|%23/i.test(url.pathname)
    ? 'encoded'
    : CONTROL.test(decoded)
      ? 'control'
      : decoded.length > MAX_PATH
        ? 'long'
        : null;
  return {
    url: url.href,
    host: url.host.toLowerCase(),
    path,
    trailingSlash,
    unsafe,
    encodedSlash: Boolean(unsafe),
    query: url.search.replace(/^\?/, ''),
    segments: path.split('/').filter(Boolean),
    key: pathKey(url.href),
    ...extra,
  };
}

/** What the platforms need to know about the whole URL list. */
export function buildContext(items, { from, sitemapFiles = [] } = {}) {
  const groupCount = new Map();
  for (const item of items) {
    for (let n = 1; n <= 2 && n < item.segments.length; n += 1) {
      if (item.segments.length !== n + 1) continue;
      const key = item.segments.slice(0, n).join('/');
      groupCount.set(key, (groupCount.get(key) ?? 0) + 1);
    }
  }
  const woo = items.some((i) => /^\/(product|product-category|product-tag)\//.test(i.path) || /product(_cat)?-sitemap|posts-product-/.test(i.sitemapFile ?? ''));
  return {
    from,
    groupCount,
    sitemapFiles: new Set(sitemapFiles),
    woo,
    hasProducts: items.some((i) => /^\/(product|products|product-page)\//.test(i.path)),
    isBlogGroup: (group) => BLOG_WORDS.has(String(group[group.length - 1] ?? '').toLowerCase()),
  };
}

/** Rank the source platforms by the evidence in the URLs. */
export function suggestPlatform(items, ctx) {
  return Object.values(PLATFORMS)
    .filter((p) => p.from && p.id !== 'other')
    .map((p) => ({ id: p.id, name: p.name, ...p.from.evidence(items, ctx) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
}

const RULE_OLD = new Set(['old', 'source', 'from', 'redirect from']);
const RULE_NEW = new Set(['new', 'target', 'to', 'redirect to', 'destination']);
const headerName = (cell) => String(cell).toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(url|path)\b/g, '').trim().replace(/\s+/g, ' ');
/** A pin's new address must be a path from the root or an http(s) URL. */
const validTarget = (value) => (/^\/(?!\/)/.test(value) || /^https?:\/\/[^/\s]/i.test(value)) && !/\s/.test(value) && !CONTROL.test(value);

/** Parse a rules file: "old,new" pins, and prefix renames where both values end in "/". */
export function parseRulesFile(text) {
  const rows = parseCsv(text).filter((r) => r.some((c) => String(c).trim()));
  const pins = new Map();
  const prefixes = [];
  const problems = [];
  rows.forEach((row, i) => {
    const line = row.line ?? i + 1;
    const [oldValue = '', newValue = ''] = row.map((c) => String(c).trim());
    if (i === 0 && RULE_OLD.has(headerName(oldValue)) && RULE_NEW.has(headerName(newValue))) return;
    if (!oldValue || !newValue) {
      problems.push(`Rules file line ${line}: needs an old and a new value.`);
      return;
    }
    if (oldValue.endsWith('/') && newValue.endsWith('/') && oldValue !== '/') {
      if (!/^\/?[^\s]*$/.test(newValue) || /^\/\//.test(newValue) || /^[a-z]+:/i.test(newValue)) {
        problems.push(`Rules file line ${line}: "${newValue}" isn't a path prefix; ignored.`);
        return;
      }
      prefixes.push({ old: `/${oldValue.replace(/^\/+|\/+$/g, '')}/`, new: `/${newValue.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/') });
      return;
    }
    const item = toItem(oldValue, 'http://placeholder.invalid');
    if (!item) {
      problems.push(`Rules file line ${line}: "${oldValue}" isn't a URL or a path; ignored.`);
      return;
    }
    if (!validTarget(newValue)) {
      problems.push(`Rules file line ${line}: "${newValue}" isn't a path starting with / or an http(s) URL; ignored.`);
      return;
    }
    if (pins.has(item.key)) problems.push(`Rules file line ${line}: ${oldValue} is pinned twice; the later pin (${newValue}) wins.`);
    pins.set(item.key, newValue);
  });
  // Longest prefix first, so /blog/news/ wins over /blog/.
  prefixes.sort((a, b) => b.old.length - a.old.length);
  return { pins, prefixes, problems };
}

function renamePrefix(item, prefixes) {
  for (const p of prefixes) {
    const withSlash = `${item.path}/`;
    if (withSlash.startsWith(p.old)) {
      const path = (p.new + withSlash.slice(p.old.length)).replace(/\/+$/, '') || '/';
      return { ...item, path, segments: path.split('/').filter(Boolean), renamedFrom: p };
    }
  }
  return item;
}

/**
 * Build the plan. Options: { sitemaps, urlLists, oldRedirects, rulesFile, from, to,
 * oldBase, blogHandle, postsCollection, titles, userAgent, ...fetcher options, fetcher }.
 */
export async function buildPlan(input) {
  const options = { ...DEFAULTS, ...input };
  const problem = pairProblem(options.from, options.to);
  if (problem) throw Object.assign(new Error(problem), { code: 'EUSAGE' });
  const source = PLATFORMS[options.from];
  const target = PLATFORMS[options.to];
  const label = target.id === 'custom' ? 'custom code' : target.name;
  const notes = [];
  const started = Date.now();

  const ownFetcher = !options.fetcher;
  const fetcher =
    options.fetcher ??
    new Fetcher({
      userAgent: options.userAgent ?? defaultUserAgent(),
      productToken: 'redirect-map-plan',
      concurrency: options.concurrency,
      delayMs: options.delayMs,
      timeoutMs: options.timeoutMs,
      retries: options.retries,
      respectRobots: options.respectRobots,
      allowPrivateNetwork: options.allowPrivateNetwork,
      notes,
      signal: options.signal,
    });
  // Progress for an interface: onPhase(name, detail) at each step, onProgress(done, total) while
  // titles are read. A fired options.signal stops the run with code ECANCELLED.
  const phase = (name, detail = {}) => options.onPhase?.(name, detail);
  const stopIfCancelled = () => {
    if (options.signal?.aborted) throw Object.assign(new Error('The plan was cancelled.'), { code: 'ECANCELLED' });
  };
  // confineTo: a folder of dropped files; a local sitemap index there may only point inside it.
  const readOpts = { signal: options.signal, ...(options.confineTo ? { confineTo: options.confineTo } : {}) };

  try {
    stopIfCancelled();
    // Hosts the user named are trusted (the checker's private-network guard allows them).
    for (const value of [...(options.sitemaps ?? []), ...(options.urlLists ?? []), options.oldRedirects, options.oldBase]) {
      if (value && isHttp(value)) await fetcher.trustHost(value);
    }

    // 1. Read the old URLs, remembering which sitemap file each came from.
    const raw = [];
    const sitemapFiles = [];
    phase('read');
    for (const src of options.sitemaps ?? []) {
      const entrySources = [];
      await loadSitemapUrls(src, fetcher, { notes, entrySources, partialHint: PARTIAL_HINT, ...readOpts });
      stopIfCancelled();
      for (const { from, locs } of entrySources) {
        sitemapFiles.push(String(from));
        for (const loc of locs) raw.push({ value: loc, source: 'sitemap', sitemapFile: String(from) });
      }
    }
    for (const src of options.urlLists ?? []) {
      for (const value of parseUrlList(await loadText(src, fetcher, { notes, signal: options.signal }))) raw.push({ value, source: 'list' });
      stopIfCancelled();
    }
    const base = options.oldBase ?? raw.map((r) => toUrl(r.value)).find(Boolean)?.origin ?? 'http://old-site.invalid';
    if (!options.oldBase && raw.some((r) => !isHttp(r.value))) {
      if (!raw.some((r) => isHttp(r.value))) notes.push('The URL list has paths only; we read them as paths on the old site (pass --old-base to name it).');
    }
    const byKey = new Map();
    for (const r of raw) {
      const item = toItem(r.value, base, { source: r.source, sitemapFile: r.sitemapFile ?? null });
      if (!item) continue;
      const id = `${item.key}`;
      if (!byKey.has(id)) byKey.set(id, item);
      else if (!byKey.get(id).sitemapFile && item.sitemapFile) byKey.get(id).sitemapFile = item.sitemapFile;
    }
    let items = [...byKey.values()];
    if (!items.length) throw Object.assign(new Error('No old URLs found. Check the sitemap or the URL list.'), { code: 'EINPUT' });
    if (options.limit) items = items.slice(0, options.limit);
    phase('place', { urls: items.length });
    // www and the bare domain count as one site.
    const hosts = [...new Set(items.map((i) => foldHost(i.host)))];
    const onSite = (host) => hosts.includes(foldHost(host));
    const hostWarning = hosts.length > 1
      ? { kind: 'hosts', text: `The old URLs are on ${hosts.length} sites (${hosts.slice(0, 3).join(', ')}${hosts.length > 3 ? '…' : ''}); the plan treats their paths as one site, so the same path on two of them gets one row. Check that this is what you want.`, rule: null, examples: hosts }
      : null;

    // 2. Rules file.
    let rulesFile = { pins: new Map(), prefixes: [], problems: [] };
    if (options.rulesFile) {
      const rulesText = await loadText(options.rulesFile, fetcher, { notes, signal: options.signal });
      rulesFile = inputError('the rules file', () => parseRulesFile(rulesText));
      notes.push(...rulesFile.problems);
    }

    const ctx = buildContext(items, { from: source.id, sitemapFiles });
    const suggestions = suggestPlatform(items, ctx);

    // Language prefixes: version 1 plans one language.
    const languages = new Map();
    for (const item of items) {
      const first = item.segments[0];
      if (first && item.segments.length >= 1 && /^[a-z]{2}(-[a-z]{2})?$/i.test(first) && isRootLike(`/${first}/`)) languages.set(first.toLowerCase(), (languages.get(first.toLowerCase()) ?? 0) + 1);
    }
    const langList = [...languages.entries()].filter(([, c]) => c >= 2);
    if (langList.length) {
      notes.push(`Language prefixes found (${langList.map(([l, c]) => `/${l}/ ×${c}`).join(', ')}). This version plans one language: URLs under a language prefix are planned like any other path. Check them by hand, or plan each language separately.`);
    }

    // 3. Classify and place every URL.
    const opts = { ...target.to.defaults, blogHandle: options.blogHandle, postsCollection: options.postsCollection };
    for (const k of Object.keys(opts)) if (opts[k] === undefined) delete opts[k];
    const placeOne = (item) => {
      let cls = source.from.classify(item, ctx);
      const placedItem = renamePrefix(item, rulesFile.prefixes);
      // A renamed prefix renames the folder the platforms read as a collection too.
      if (placedItem.renamedFrom && cls.group?.length) {
        const g = renamePrefix({ path: `/${cls.group.join('/')}`, segments: cls.group }, rulesFile.prefixes);
        if (g.renamedFrom) cls = { ...cls, group: g.segments };
      }
      let placed = target.to.place(placedItem, cls, opts, ctx);
      const pin = rulesFile.pins.get(item.key);
      const extraRules = [];
      if (!pin && item.encodedSlash) {
        placed = { outcome: 'decide', path: null, rules: [], notes: [`The address has ${UNSAFE_REASON[item.unsafe]}. Decide where it should go (pin it in a rules file).`], setting: null };
      } else if (!pin && SITE_FILES.test(item.path)) {
        placed = { outcome: 'skip', path: null, rules: [], notes: ['A site file (robots.txt, a sitemap, the favicon): the new platform has its own.'], setting: null };
      } else if (!pin && cls.slugUnknown) {
        placed = { outcome: 'decide', path: null, rules: [], notes: [cls.note ?? 'The URL doesn\'t carry a slug to build the new address from. Pin it in a rules file.'], setting: null };
      }
      // A pin replaces the placement, and the "decide" advice with it.
      if (pin) placed = { ...placed, outcome: undefined, path: pin, rules: placed.outcome === 'decide' ? [] : placed.rules, notes: [...(placed.outcome === 'decide' ? [] : (placed.notes ?? [])), 'Pinned in the rules file.'], setting: null, pinned: true };
      if (placedItem.renamedFrom && !pin && placed.path) {
        const r = placedItem.renamedFrom;
        const p = `${placed.path}/`;
        if (p.startsWith(r.new) && !p.startsWith(r.old)) placed.notes = [...(placed.notes ?? []), `Prefix ${r.old} renamed to ${r.new} (rules file).`];
        else {
          const hint = target.id === 'shopify' && cls.type === 'post' ? ' Shopify posts go under /blogs/{blog handle}/: use --blog-handle to choose it.' : '';
          placed.notes = [...(placed.notes ?? []), `The rules file renames ${r.old} to ${r.new}, but ${target.name} decides this part of the address (${placed.path}).${hint}`];
        }
      }
      let outcome = placed.outcome;
      if (!outcome) {
        const same = placed.path === item.path && (!item.query || target.to.keepsQuery);
        outcome = same ? (placed.setting ? 'setting' : 'keeps') : 'changes';
      }
      const notesHere = [...(placed.notes ?? [])];
      const ts = target.to.trailingSlash;
      if (item.trailingSlash && ts && ['changes', 'keeps', 'setting'].includes(outcome)) {
        const text = outcome === 'changes' ? ts.row : ts.keeps;
        if (text) notesHere.push(text);
        extraRules.push(ts.rule);
      }
      return {
        url: item.url,
        path: item.path,
        query: item.query,
        trailingSlash: item.trailingSlash,
        source: item.source,
        sitemapFile: item.sitemapFile,
        type: cls.type,
        typeRule: cls.rule,
        typeNote: cls.note ?? null,
        outcome,
        newPath: placed.path ?? null,
        setting: placed.setting ?? null,
        rules: [...new Set([cls.rule, ...(cls.extraRules ?? []), ...(placed.rules ?? []), ...extraRules].filter(Boolean))],
        notes: notesHere,
        pinned: Boolean(placed.pinned),
        problem: null,
        key: item.key,
      };
    };
    const planned = items.map(placeOne);
    const byPath = new Map(planned.map((p) => [p.key, p]));

    // 4. Redirect rows for URLs that change.
    // Addresses the new site will serve: a redirect from one of them never fires.
    // A pin that points at an old URL which is itself moving is a chain (collapsed in 5b),
    // not a page of the new site.
    const moving = new Set(planned.filter((p) => p.outcome === 'changes' && !p.pinned).map((p) => p.key));
    const liveNew = new Map();
    for (const p of planned) {
      if (['keeps', 'setting', 'changes'].includes(p.outcome) && p.newPath?.startsWith('/')) {
        if (p.pinned && moving.has(toItem(p.newPath, base)?.key)) continue;
        const k = toItem(p.newPath, base)?.key;
        if (k && !liveNew.has(k)) liveNew.set(k, p);
      }
    }
    const rows = [];
    const blocked = [];
    const rowsByFrom = new Map();
    const rowsByKey = new Map();
    const block = (p, problemHere) => {
      p.problem = problemHere;
      p.outcome = problemHere.outcome ?? 'blocked';
      if (problemHere.rule && !p.rules.includes(problemHere.rule)) p.rules.push(problemHere.rule);
      if (p.outcome === 'blocked') blocked.push(p);
      else p.notes = [...(p.notes ?? []), problemHere.text];
    };
    const addRow = (p, origin) => {
      const problemHere = target.to.sourceProblem(p.path, { query: p.query, trailingSlash: p.trailingSlash });
      if (problemHere) return block(p, problemHere);
      const shadow = liveNew.get(p.key);
      if (shadow && shadow !== p) {
        return block(p, { rule: target.to.rowsRule, text: `On ${label}, ${p.path} is the new address of ${shadow.path}, so a redirect from it won't fire. Give one of them another address (pin it in a rules file).` });
      }
      const from = target.to.formatSource(p.path, { query: p.query, trailingSlash: p.trailingSlash });
      const sameKey = rowsByKey.get(p.key);
      if (sameKey && !rowsByFrom.has(from)) {
        return block(p, { rule: null, text: `${p.path}${p.trailingSlash ? '/' : ''} and ${sameKey.item.path}${sameKey.item.trailingSlash ? '/' : ''} differ only by a trailing slash; only the first row (to ${sameKey.to}) is in the file, so they don't send visitors to two places.` });
      }
      if (rowsByFrom.has(from)) {
        return block(p, { rule: null, text: `The ${label} file would get two rows from ${from} (this URL and ${rowsByFrom.get(from).oldUrl}); only the first is in the file. Pin this one in a rules file if it needs its own address.` });
      }
      const row = { from, to: target.to.formatTarget(p.newPath), oldUrl: p.url, origin, item: p };
      rowsByFrom.set(from, row);
      rowsByKey.set(p.key, row);
      rows.push(row);
    };
    for (const p of planned) if (p.outcome === 'changes') addRow(p, 'plan');

    // 5. Old redirects: point each one straight at the final new address (no chains).
    const oldRedirectNotes = [];
    const caseNear = [];
    const byLowerPath = new Map();
    for (const x of planned) if (!byLowerPath.has(x.path.toLowerCase())) byLowerPath.set(x.path.toLowerCase(), x.path);
    const readRules = new Set();
    if (options.oldRedirects) {
      phase('old-redirects');
      const oldText = await loadText(options.oldRedirects, fetcher, { notes, signal: options.signal });
      const map = inputError('the old redirects', () => parseRedirectMap(oldText));
      for (const pr of map.problems ?? []) oldRedirectNotes.push(`Old redirects, line ${pr.line ?? '?'}: ${pr.message ?? pr}`);
      // The old platform's own syntax: Webflow exports hold escaped paths and pattern rows.
      if (source.from.readOldRedirect) {
        const kept = [];
        for (const e of map.entries) {
          const r = source.from.readOldRedirect(e.old);
          if (r.pattern) {
            oldRedirectNotes.push(`Old pattern redirect ${e.old} → ${e.new} (line ${e.line}) can't be carried over one URL at a time: we don't know which old URLs it caught. Add those URLs to --urls (from Search Console or your analytics) to plan them, or recreate the pattern on the new platform if it has one.`);
            readRules.add('webflow.export-escaped');
            continue;
          }
          if (r.path !== e.old) readRules.add('webflow.export-escaped');
          kept.push({ ...e, old: r.path });
        }
        map.entries = kept;
      }
      const next = new Map();
      for (const e of map.entries) {
        const s = toItem(e.old, base);
        if (s) next.set(s.key, e.new);
      }
      const seenPairs = new Map();
      for (const e of map.entries) {
        const src = toItem(e.old, base, { source: 'old-redirect' });
        if (!src) continue;
        // The same guards as old URLs: nothing that would break the redirect file.
        if (src.unsafe) {
          oldRedirectNotes.push(`Old redirect on line ${e.line} is left out: its old path has ${UNSAFE_REASON[src.unsafe]}.`);
          continue;
        }
        const pair = `${src.key}\t${e.new}`;
        if (seenPairs.has(pair)) {
          oldRedirectNotes.push(`Old redirect on line ${e.line} repeats line ${seenPairs.get(pair)}; one row is enough.`);
          continue;
        }
        seenPairs.set(pair, e.line);
        if (byPath.has(src.key)) {
          // A live page wins over a redirect, so this one never fired on the old site.
          oldRedirectNotes.push(`Old redirect ${src.path} → ${e.new} is ignored: ${src.path} is still a live page in the sitemap, so the redirect never fired.`);
          continue;
        }
        let dest = e.new;
        const seen = new Set([src.key]);
        let loop = false;
        for (let hop = 0; hop < 20; hop += 1) {
          const d = toItem(dest, base);
          if (!d || !onSite(d.host)) break;
          if (byPath.has(d.key)) break; // a live page: its own redirect never fired
          if (seen.has(d.key)) {
            loop = true;
            break;
          }
          seen.add(d.key);
          if (!next.has(d.key)) break;
          dest = next.get(d.key);
        }
        if (loop) {
          oldRedirectNotes.push(`Old redirect ${src.path} is part of a loop in the old redirects; left out.`);
          continue;
        }
        const d = toItem(dest, base, { source: 'old-redirect-target' });
        if (!d) continue;
        let finalPath;
        let p;
        if (!onSite(d.host)) {
          finalPath = d.url; // another site: keep the full URL
        } else {
          p = byPath.get(d.key) ?? placeOne(d);
          // A target that is a listed old URL only when case is ignored (/About vs /about):
          // whether the old site served one page at both we can't tell, so it goes in Check these.
          if (!byPath.has(d.key)) {
            const near = byLowerPath.get(d.path.toLowerCase());
            if (near && near !== d.path) caseNear.push({ from: src.path, to: d.path, listed: near });
          }
          // "blocked" means no row can start there, not that the page has no new home.
          if (!['keeps', 'setting', 'changes'].includes(p.outcome) && !(p.outcome === 'blocked' && p.newPath)) {
            oldRedirectNotes.push(`Old redirect ${src.path} pointed at ${d.path}, which has no new address (${p.outcome}); left out.`);
            continue;
          }
          finalPath = p.newPath;
        }
        const row = {
          url: src.url,
          path: src.path,
          query: src.query,
          trailingSlash: src.trailingSlash,
          source: 'old-redirect',
          type: 'old-redirect',
          typeRule: null,
          outcome: 'changes',
          newPath: finalPath,
          rules: p ? [...p.rules] : [],
          notes: [`From the old redirects, via ${d.path}.`],
          key: src.key,
        };
        addRow(row, 'old-redirect');
      }
    }

    // 5b. No chains: a row whose target is another row's source points at that row's target.
    const fromKeys = new Map(rows.map((r) => [r.item.key, r]));
    for (const r of [...rows]) {
      const seenHere = new Set([r.item.key]);
      let next = r.to.startsWith('/') ? toItem(r.to, base) : null;
      let collapsed = false;
      while (next && fromKeys.has(next.key) && !seenHere.has(next.key)) {
        seenHere.add(next.key);
        r.to = fromKeys.get(next.key).to;
        collapsed = true;
        next = r.to.startsWith('/') ? toItem(r.to, base) : null;
      }
      if (next && seenHere.has(next.key) && next.key === r.item.key) {
        rows.splice(rows.indexOf(r), 1);
        fromKeys.delete(r.item.key);
        oldRedirectNotes.push(`${r.item.path} would redirect to itself through other rows; left out.`);
        continue;
      }
      if (collapsed) {
        r.item.notes = [...(r.item.notes ?? []), `Points straight at ${r.to}: its first target (${r.item.newPath}) is redirected too, and chains lose time and link value.`];
        r.item.newPath = r.to;
      }
    }

    // 6. Warnings: collisions, limits, trailing slashes, pins.
    const warnings = [];
    if (hostWarning) warnings.push(hostWarning);
    const occupied = new Map();
    for (const p of planned) {
      if (!['keeps', 'setting', 'changes', 'blocked'].includes(p.outcome) || !p.newPath) continue;
      const k = p.newPath.toLowerCase();
      if (!occupied.has(k)) occupied.set(k, []);
      occupied.get(k).push(p);
    }
    for (const [k, list] of occupied) {
      const distinct = [...new Set(list.map((p) => p.path))];
      if (distinct.length > 1) {
        warnings.push({ kind: 'collision', text: `${distinct.length} old URLs would land on the same new address ${k}: ${distinct.slice(0, 4).join(', ')}${distinct.length > 4 ? '…' : ''}. Give one of them another address (pin it in a rules file).`, rule: null, examples: distinct });
      }
    }
    const slashed = rows.filter((r) => r.item.trailingSlash).length;
    if (caseNear.length) {
      const [first] = caseNear;
      warnings.push({ kind: 'old-redirect-case', text: `${caseNear.length} old redirect${caseNear.length === 1 ? ' points' : 's point'} at an address that matches a listed old URL only if upper and lower case are ignored (${first.from} → ${first.to}; listed: ${first.listed}). We planned ${caseNear.length === 1 ? 'it' : 'them'} for the address as written. If the old site served the same page at both, change the target in the export to the listed URL and run again.`, rule: null, examples: caseNear.slice(0, 4).map((c) => c.from) });
    }
    if (slashed && target.to.trailingSlash?.warning) warnings.push({ kind: 'trailing-slash', text: target.to.trailingSlash.warning(slashed), rule: target.to.trailingSlash.rule, examples: rows.filter((r) => r.item.trailingSlash).slice(0, 4).map((r) => r.item.path) });
    for (const p of planned.filter((x) => x.pinned && x.newPath?.startsWith('/'))) {
      const t = byPath.get(toItem(p.newPath, base)?.key);
      if (t && ['drop', 'skip', 'decide'].includes(t.outcome)) {
        warnings.push({ kind: 'pin', text: `${p.path} is pinned to ${p.newPath}, an old URL the plan doesn't carry over (${t.outcome}). The redirect would end on a missing page: pin it somewhere that will exist.`, rule: null, examples: [p.path] });
      }
    }
    if (target.id === 'webflow' && ctx.hasProducts && ['product', 'category'].includes(opts.postsCollection)) {
      warnings.push({ kind: 'settings', text: `--posts-collection ${opts.postsCollection} is reserved for Ecommerce on a site that sells products. Choose another Collection URL.`, rule: 'webflow.ecommerce-reserved', examples: [] });
    }
    if (target.to.limit && rows.length > target.to.limit.rows) {
      warnings.push({ kind: 'limit', text: `${rows.length.toLocaleString('en-GB')} redirect rows: ${target.to.limit.text}`, rule: target.to.limit.rule, examples: [] });
    }
    for (const id of target.to.warnings ?? []) {
      if (rows.length) warnings.push({ kind: 'platform', text: findRule(id).text, rule: id, examples: [] });
    }

    // 7. Settings sheet.
    const settings = new Map();
    for (const p of planned) {
      if (!p.setting || p.outcome === 'blocked') continue;
      if (!settings.has(p.setting.key)) settings.set(p.setting.key, { text: p.setting.text, count: 0, keeps: 0, examples: [] });
      const s = settings.get(p.setting.key);
      s.count += 1;
      if (p.outcome === 'setting') s.keeps += 1;
      if (s.examples.length < 3) s.examples.push(p.path);
      s.collection = p.setting.collection ?? null;
      s.folder = p.setting.folder ?? null;
    }
    const byCollection = new Map([...settings.values()].filter((x) => x.collection).map((x) => [x.collection, x]));
    for (const st of settings.values()) {
      const other = st.folder && byCollection.get(st.folder);
      if (other) {
        warnings.push({ kind: 'settings', text: `Two settings clash: "${st.text}" needs a folder ${st.folder}, and "${other.text}" needs a Collection at the same URL. Webflow doesn't allow both; move one of them (a rules file can rename the prefix).`, rule: 'webflow.folder-vs-collection', examples: [...st.examples, ...other.examples] });
      }
    }

    stopIfCancelled();
    // 8. Optional: old page titles, for later checks (old-pages.json, the checker's format).
    const pages = {};
    if (options.titles) {
      const queue = planned.filter((p) => ['keeps', 'setting', 'changes', 'decide'].includes(p.outcome));
      const tally = { read: 0, robots: 0, robotsError: 0, offsite: 0, status: 0, notHtml: 0, failed: 0 };
      let i = 0;
      let done = 0;
      phase('titles', { pages: queue.length });
      options.onProgress?.(0, queue.length);
      const worker = async () => {
        while (i < queue.length && !options.signal?.aborted) {
          const p = queue[i++];
          const res = await fetcher.follow(p.url, { wantBody: true, checkRobots: true });
          if (res?.errorCode === 'ECANCELLED') break;
          // With checkRobots, the private-network guard and an unreachable robots.txt also
          // come back as EROBOTS: blocked.kind says which.
          const kind = res?.blocked?.kind;
          if (res?.errorCode === 'EPRIVATE' || kind === 'private') tally.offsite += 1;
          else if (kind === 'unreachable') tally.failed += 1;
          else if (kind === 'robots-error') tally.robotsError += 1;
          else if (res?.errorCode === 'EROBOTS') tally.robots += 1;
          else if (!res || res.status === 0) tally.failed += 1;
          else if (res.status < 200 || res.status >= 300) tally.status += 1;
          else if (!res.body || !/html/i.test(res.contentType ?? '')) tally.notHtml += 1;
          else {
            const info = extractPageInfo(decodeHtml(res.body, res.contentType ?? ''));
            p.title = info.title ?? '';
            p.h1 = info.h1 ?? '';
            pages[p.key] = { url: p.url, title: p.title, h1: p.h1 };
            tally.read += 1;
          }
          done += 1;
          options.onProgress?.(done, queue.length);
          options.onPage?.({ url: p.url, title: p.title ?? '', status: res?.status ?? 0 });
        }
      };
      await Promise.all(Array.from({ length: Math.max(1, options.concurrency) }, worker));
      stopIfCancelled();
      const missed = [
        [tally.robots, 'blocked by robots.txt'],
        [tally.robotsError, 'skipped because robots.txt answered with an error'],
        [tally.offsite, 'redirected to a host you didn\'t name'],
        [tally.status, 'answered with an error status'],
        [tally.notHtml, 'not HTML'],
        [tally.failed, 'didn\'t answer'],
      ].filter(([n]) => n).map(([n, why]) => `${n} ${why}`);
      notes.push(`Titles: ${tally.read} of ${queue.length} page${queue.length === 1 ? '' : 's'} read${missed.length ? `; ${missed.join(', ')}` : ''}.`);
    }

    const counts = Object.fromEntries(OUTCOMES.map((o) => [o, planned.filter((p) => p.outcome === o).length]));
    const ruleIds = new Set(readRules);
    for (const p of [...planned, ...rows.map((r) => r.item)]) for (const id of p.rules ?? []) ruleIds.add(id);
    for (const w of warnings) if (w.rule) ruleIds.add(w.rule);
    ruleIds.add(target.to.redirectFile.rule);
    if (rows.length) for (const id of target.to.formatRules ?? []) ruleIds.add(id);
    if (target.to.rowsRule) ruleIds.add(target.to.rowsRule);

    return {
      from: { id: source.id, name: source.name },
      to: { id: target.id, name: target.name },
      inputs: { sitemaps: options.sitemaps ?? [], urlLists: options.urlLists ?? [], oldRedirects: options.oldRedirects ?? null, rulesFile: options.rulesFile ?? null },
      suggestions,
      items: planned,
      rows,
      blocked,
      settings: [...settings.values()],
      warnings,
      notes: [...notes, ...oldRedirectNotes],
      rules: [...ruleIds].map(findRule).filter(Boolean),
      pages,
      redirectFile: target.to.redirectFile,
      summary: {
        urls: planned.length,
        ...counts,
        rows: rows.length,
        oldRedirectRows: rows.filter((r) => r.origin === 'old-redirect').length,
        blocked: blocked.length,
        warnings: warnings.length,
        generatedAt: new Date().toISOString(),
        durationMs: Date.now() - started,
        requests: fetcher.requestCount ?? 0,
      },
    };
  } catch (err) {
    // Whatever was in flight when the signal fired (a sitemap read, a request) is a cancel.
    if (options.signal?.aborted && err?.code !== 'ECANCELLED') throw Object.assign(new Error('The plan was cancelled.'), { code: 'ECANCELLED' });
    throw err;
  } finally {
    if (ownFetcher) fetcher.close();
  }
}

/** Read only the URLs and say which source platform they look like (for when --from is missing). */
export async function detectSource(input) {
  const fetcher = new Fetcher({ userAgent: input.userAgent ?? defaultUserAgent(), productToken: 'redirect-map-plan', concurrency: input.concurrency ?? DEFAULTS.concurrency, timeoutMs: input.timeoutMs ?? DEFAULTS.timeoutMs, delayMs: input.delayMs ?? DEFAULTS.delayMs, allowPrivateNetwork: input.allowPrivateNetwork, respectRobots: input.respectRobots ?? true, notes: [], signal: input.signal });
  const readOpts = { signal: input.signal, ...(input.confineTo ? { confineTo: input.confineTo } : {}) };
  try {
    for (const value of [...(input.sitemaps ?? []), ...(input.urlLists ?? [])]) if (isHttp(value)) await fetcher.trustHost(value);
    const items = [];
    const files = [];
    for (const src of input.sitemaps ?? []) {
      const entrySources = [];
      await loadSitemapUrls(src, fetcher, { entrySources, partialHint: PARTIAL_HINT, ...readOpts });
      for (const { from, locs } of entrySources) {
        files.push(String(from));
        for (const loc of locs) {
          const it = toItem(loc, 'http://old-site.invalid', { sitemapFile: String(from) });
          if (it) items.push(it);
        }
      }
    }
    for (const src of input.urlLists ?? []) {
      for (const v of parseUrlList(await loadText(src, fetcher, { signal: input.signal }))) {
        const it = toItem(v, input.oldBase ?? 'http://old-site.invalid');
        if (it) items.push(it);
      }
    }
    // Sitemap file names count too (the index itself, e.g. wp-sitemap.xml).
    for (const s of input.sitemaps ?? []) files.push(String(s));
    return suggestPlatform(items, buildContext(items, { sitemapFiles: files }));
  } catch (err) {
    if (input.signal?.aborted) throw Object.assign(new Error('The suggestion was cancelled.'), { code: 'ECANCELLED' });
    throw err;
  } finally {
    fetcher.close();
  }
}
