#!/usr/bin/env node
// redirect-map-plan: plan a migration's redirect map before the move.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildPlan, defaultUserAgent, detectSource } from '../src/plan.js';
import { SOURCES, TARGETS, pairProblem } from '../src/platforms/index.js';
import { renderSummary } from '../src/report/terminal.js';
import { writePlan } from '../src/write.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const DOCS_URL = 'https://github.com/itcrowd-work/redirect-map-plan#readme';

const HELP = `redirect-map-plan v${pkg.version}
Plan a website migration's redirect map before the move: which old URLs keep their
address on the new platform, which keep it with one setting, and which must change.

Usage
  npx redirect-map-plan --sitemap <url|file> --from <platform> --to <platform> [options]
  npx redirect-map-plan ui [options]       Open the browser interface (local only)

Old URLs (at least one)
  --sitemap <url|file>     Old sitemap or sitemap index (repeatable; .xml or .xml.gz).
  --urls <url|file>        A list of old URLs, one per line (repeatable).
  --old-redirects <file>   The old platform's redirect export (Webflow "source,target",
                           Shopify "Redirect from,Redirect to", or any old,new CSV), so
                           older addresses point straight at the new ones.
  --old-base <url>         The old site's address, when the list holds paths only.

Platforms
  --from <platform>        ${SOURCES.join(', ')}. Leave it out to see a suggestion.
  --to <platform>          ${TARGETS.join(', ')}.

Plan settings
  --rules <file>           CSV: "old,new" rows pin single URLs; rows where both end in "/"
                           rename a prefix (e.g. /blog/,/journal/).
  --blog-handle <handle>   Shopify target: the blog handle (default news).
  --posts-collection <s>   Webflow target: the blog posts Collection slug (default blog).
  --titles                 Fetch each old page's title and H1 (polite, follows robots.txt)
                           and write old-pages.json for redirect-map-check --snapshot.

Fetching (sitemaps, --titles)
  --concurrency <n>        Requests at once (default 4, max 16).
  --delay <ms>             Pause between requests to one site (default 250).
  --timeout <ms>           Per request (default 15000).
  --user-agent <text>      Default: ${defaultUserAgent(pkg.version)}.
  --ignore-robots          Don't follow robots.txt (only for sites you own).
  --allow-private-network  Allow requests to private network addresses you didn't name.

Output
  --out <dir>              Folder for the files (default ./redirect-plan).
  --limit <n>              Plan only the first n URLs.
  --no-color               Plain terminal output.
  -q, --quiet              Print nothing except errors.
  -h, --help               This help.   -v, --version   The version.

Browser interface (redirect-map-plan ui)
  Starts a page on this computer (127.0.0.1 only) where you pick the files and the
  platforms, watch the plan being made and download it. Any flag above fills in the
  form (--sitemap, --urls, --old-redirects, --rules, --from, --to, …). Extra flags:
  --port <n>               Port to listen on (default 47471, or a free one if that's taken).
  --no-open                Don't open the browser; just print the address.
  --out <dir>              Where "Save to folder" writes (default ./redirect-plan).

Docs: ${DOCS_URL}`;

const fail = (message, code = 2) => {
  process.stderr.write(`redirect-map-plan: ${message}\n`);
  process.exit(code);
};

let parsed;
const subcommand = process.argv[2] === 'ui' ? 'ui' : null;
try {
  parsed = parseArgs({
    args: process.argv.slice(subcommand ? 3 : 2),
    allowPositionals: false,
    tokens: true,
    options: {
      port: { type: 'string' },
      'no-open': { type: 'boolean' },
      sitemap: { type: 'string', multiple: true },
      urls: { type: 'string', multiple: true },
      'old-redirects': { type: 'string' },
      'old-base': { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      rules: { type: 'string' },
      'blog-handle': { type: 'string' },
      'posts-collection': { type: 'string' },
      titles: { type: 'boolean' },
      concurrency: { type: 'string' },
      delay: { type: 'string' },
      timeout: { type: 'string' },
      'user-agent': { type: 'string' },
      'ignore-robots': { type: 'boolean' },
      'allow-private-network': { type: 'boolean' },
      out: { type: 'string' },
      limit: { type: 'string' },
      'no-color': { type: 'boolean' },
      quiet: { type: 'boolean', short: 'q' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
} catch (err) {
  fail(`${err.message}\nRun redirect-map-plan --help for the options.`);
}
const a = parsed.values;
// A flag that takes one value, given twice: parseArgs keeps the last one without a word.
const OPTIONS = parsed.tokens.filter((t) => t.kind === 'option');
for (const name of new Set(OPTIONS.map((t) => t.name))) {
  const uses = OPTIONS.filter((t) => t.name === name);
  if (uses.length > 1 && typeof a[name] === 'string') fail(`--${name} was given ${uses.length} times; give it once`);
}
if (a.help) {
  process.stdout.write(`${HELP}\n`);
  process.exit(0);
}
if (a.version) {
  process.stdout.write(`${pkg.version}\n`);
  process.exit(0);
}

const integer = (value, name, { min, max }) => {
  if (value === undefined) return undefined;
  // Digits only: Number() would also take 0x10, 1e3 and " 5 ".
  const n = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) fail(`--${name} must be a whole number from ${min} to ${max}`);
  return n;
};
const handle = (value, name, example) => {
  if (value === undefined) return undefined;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) fail(`--${name} must be lowercase letters, numbers and hyphens (e.g. ${example})`);
  return value;
};
// Local input files must exist before we start (a URL is checked when it's read).
for (const [flag, values] of [['sitemap', a.sitemap], ['urls', a.urls], ['old-redirects', a['old-redirects']], ['rules', a.rules]]) {
  for (const value of [values ?? []].flat()) {
    if (/^https?:\/\//i.test(value)) continue;
    if (!existsSync(value)) fail(`--${flag}: there's no file at ${value}`);
    if (!statSync(value).isFile()) fail(`--${flag}: ${value} is a folder, not a file`);
  }
}

if (a['old-base'] !== undefined && !/^https?:\/\/[^/]/i.test(a['old-base'])) fail('--old-base must be an http(s) URL');
const userAgent = a['user-agent'] ?? defaultUserAgent(pkg.version);
if (!subcommand && (a.port !== undefined || a['no-open'])) fail('--port and --no-open only apply to redirect-map-plan ui');

if (subcommand === 'ui') {
  // The flags fill in the form; nothing runs until the page asks.
  if (a.from !== undefined && !SOURCES.includes(a.from)) fail(`--from must be one of ${SOURCES.join(', ')}`);
  if (a.to !== undefined && !TARGETS.includes(a.to)) fail(`--to must be one of ${TARGETS.join(', ')}`);
  if (a.from && a.to) {
    const problem = pairProblem(a.from, a.to);
    if (problem) fail(problem);
  }
  const { startUi, DEFAULT_PORT } = await import('../src/ui/server.js');
  const chosen = integer(a.port, 'port', { min: 0, max: 65535 });
  const local = (v) => (/^https?:\/\//i.test(v) ? v : resolve(v));
  const settings = {
    port: chosen ?? DEFAULT_PORT,
    open: !a['no-open'],
    version: pkg.version,
    userAgent,
    outDir: a.out ?? 'redirect-plan',
    // Local paths stay on this side: the page only learns file names.
    defaults: {
      sitemaps: (a.sitemap ?? []).map(local),
      urlLists: (a.urls ?? []).map(local),
      oldRedirects: a['old-redirects'] ? resolve(a['old-redirects']) : undefined,
      rulesFile: a.rules ? resolve(a.rules) : undefined,
      oldBase: a['old-base'],
      from: a.from,
      to: a.to,
      blogHandle: handle(a['blog-handle'], 'blog-handle', 'news'),
      postsCollection: handle(a['posts-collection'], 'posts-collection', 'blog'),
      titles: Boolean(a.titles),
      ignoreRobots: Boolean(a['ignore-robots']),
      allowPrivateNetwork: Boolean(a['allow-private-network']),
      delay: a.delay === undefined ? undefined : integer(a.delay, 'delay', { min: 0, max: 60_000 }),
      concurrency: a.concurrency === undefined ? undefined : integer(a.concurrency, 'concurrency', { min: 1, max: 16 }),
      timeout: a.timeout === undefined ? undefined : integer(a.timeout, 'timeout', { min: 1000, max: 120_000 }),
      limit: a.limit === undefined ? undefined : integer(a.limit, 'limit', { min: 1, max: 10_000_000 }),
    },
  };
  let ui;
  try {
    ui = await startUi(settings);
  } catch (err) {
    if (err.code !== 'EADDRINUSE') fail(err.message, 1);
    if (chosen !== undefined) fail(`port ${chosen} is in use; pick another with --port`);
    // Our usual port is taken (another copy running?): use any free one.
    ui = await startUi({ ...settings, port: 0 }).catch((e) => fail(e.message, 1));
  }
  process.stdout.write(`\nredirect-map-plan is running at\n\n  ${ui.url}\n\n${a['no-open'] ? 'Open that address in your browser.' : 'It should open in your browser; if not, open that address.'} The address includes a private access token: don't share it.\nPress Ctrl+C to stop.\n`);
  const stop = async () => {
    await ui.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  await new Promise(() => {}); // the server keeps running until Ctrl+C
}

if (!a.sitemap && !a.urls) fail('give the old URLs with --sitemap or --urls');
const fetchOptions = {
  concurrency: integer(a.concurrency, 'concurrency', { min: 1, max: 16 }) ?? 4,
  delayMs: integer(a.delay, 'delay', { min: 0, max: 60_000 }) ?? 250,
  timeoutMs: integer(a.timeout, 'timeout', { min: 1000, max: 120_000 }) ?? 15_000,
  respectRobots: !a['ignore-robots'],
  allowPrivateNetwork: Boolean(a['allow-private-network']),
  userAgent,
};
const inputs = { sitemaps: a.sitemap ?? [], urlLists: a.urls ?? [], oldBase: a['old-base'] };

// Without --from we only suggest: a wrong source platform makes a wrong plan.
if (!a.from) {
  let suggestions = [];
  try {
    suggestions = await detectSource({ ...inputs, ...fetchOptions });
  } catch (err) {
    fail(err.message);
  }
  const lines = ['Which platform is the old site on? Pass --from to say.', ''];
  if (suggestions.length) {
    const [top] = suggestions;
    lines.push(`The URLs look most like ${top.name}:`);
    for (const e of top.evidence) lines.push(`  • ${e}`);
    for (const other of suggestions.slice(1, 3)) lines.push(`Also possible: ${other.name} (${other.evidence.join('; ')})`);
    lines.push('', `If that's right, run the same command with --from ${top.id}.`);
  } else {
    lines.push(`We found no platform signals in the URLs. If the old site isn't on ${SOURCES.filter((s) => s !== 'other').join(', ')}, use --from other.`);
  }
  lines.push(`Sources: ${SOURCES.join(', ')}.`);
  process.stderr.write(`${lines.join('\n')}\n`);
  process.exit(2);
}
if (!a.to) fail(`say where the site is going with --to (${TARGETS.join(', ')})`);
const pairError = pairProblem(a.from, a.to);
if (pairError) fail(pairError);
// Settings for one target only: say so rather than ignore them.
if (a['blog-handle'] !== undefined && a.to !== 'shopify') fail('--blog-handle only applies with --to shopify');
if (a['posts-collection'] !== undefined && a.to !== 'webflow') fail('--posts-collection only applies with --to webflow');

const outDir = resolve(a.out ?? 'redirect-plan');
let plan;
try {
  plan = await buildPlan({
    ...inputs,
    ...fetchOptions,
    from: a.from,
    to: a.to,
    oldRedirects: a['old-redirects'],
    rulesFile: a.rules,
    blogHandle: handle(a['blog-handle'], 'blog-handle', 'news'),
    postsCollection: handle(a['posts-collection'], 'posts-collection', 'blog'),
    titles: Boolean(a.titles),
    limit: integer(a.limit, 'limit', { min: 1, max: 10_000_000 }),
  });
} catch (err) {
  if (err.code === 'ENOENT' || err.code === 'EISDIR') fail(`can't read ${err.path ?? 'an input file'}: ${err.code === 'EISDIR' ? 'it is a folder' : 'no such file'}`, 2);
  fail(err.message, err.code === 'EUSAGE' || err.code === 'EINPUT' ? 2 : 1);
}
const files = await writePlan(plan, outDir, { version: pkg.version }).catch((err) => fail(`could not write the plan to ${outDir}: ${err.message}`, 1));
// Colour only on a real terminal, and never with --no-color or NO_COLOR (no-color.org).
const useColor = !a['no-color'] && !process.env.NO_COLOR && process.stdout.isTTY === true;
if (!a.quiet) process.stdout.write(renderSummary(plan, files, { color: useColor }));
