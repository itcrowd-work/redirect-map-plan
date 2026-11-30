// The local browser interface: `redirect-map-plan ui`.
//
// A small server on 127.0.0.1 that serves one page and a JSON/SSE API around buildPlan. It
// follows redirect-map-check's interface, with the same protections, because any website you
// visit could try to talk to it:
// - it listens on loopback only;
// - the API needs the session token printed in the terminal. The page reads it from its
//   address once, keeps it in sessionStorage and removes it from the address bar; API calls
//   send it in a header (only the event stream, which can't set headers, uses the query);
// - the Host header must be our own address (stops DNS-rebinding attacks);
// - writes need our exact Origin, a JSON body and the token header (stops cross-site requests);
// - the browser can never make it read a local path: local files come only from uploads or
//   from the command line, sitemap URLs typed in the page must be http(s), and a dropped
//   sitemap index may only point at other files dropped with it (confineTo);
// - uploads are size-capped, one plan runs at a time, temp files are removed afterwards, and
//   the temp folder's path never reaches the page or the files it hands over.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildPlan, detectSource } from '../plan.js';
import { PLATFORMS, SOURCES, TARGETS, pairProblem } from '../platforms/index.js';
import { settingEffect } from '../report/terminal.js';
import { writePlan } from '../write.js';
import { renderPage } from './page.js';

export const DEFAULT_PORT = 47471; // redirect-map-check uses 47470, so both can run at once
const MAX_BODY = 64 * 1024 * 1024; // uploads arrive base64-encoded in JSON
const MAX_CLIENTS = 8; // event streams; the oldest is closed beyond this
const REPLAY_PAGES = 200; // page events replayed to a page that connects mid-run
const SLOW_CLIENT_BYTES = 1024 * 1024; // above this backlog a stream only gets the important events
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cache-control': 'no-store',
  'cross-origin-resource-policy': 'same-origin',
  'cross-origin-opener-policy': 'same-origin',
};
const CSV = 'text/csv; charset=utf-8';
const JSON_TYPE = 'application/json; charset=utf-8';
const downloadType = (name) => (name.endsWith('.csv') ? CSV : name.endsWith('.json') ? JSON_TYPE : 'text/html; charset=utf-8');

// Command-line flags as the page labels them, for messages shown in the page.
const FLAG_LABELS = {
  sitemap: 'Old sitemap',
  urls: 'Old URLs file',
  'old-base': "Old site's address",
  'old-redirects': 'Old redirects export',
  rules: 'Rules file',
  from: 'From',
  to: 'To',
  'blog-handle': 'Blog handle',
  'posts-collection': 'Posts Collection',
  titles: 'Read the old pages’ titles',
  limit: 'Plan only the first N URLs',
  'ignore-robots': 'Ignore robots.txt',
  'allow-private-network': 'Allow private network addresses',
};
// Only a flag that starts the text or follows a space or "(" is a flag; "/summer-sale--limit" is a URL.
export const forPage = (text) =>
  String(text ?? '')
    .replace(/(^|[\s(])--([a-z][a-z-]*)(?![\w-])/g, (m, pre, name) => (FLAG_LABELS[name] ? `${pre}“${FLAG_LABELS[name]}”` : m))
    // The planner's own advice for an unreadable child sitemap names its flags; say it the page's way.
    .replace(/Re-run, or save the child sitemaps that load and pass each one with “Old sitemap”, or plan from a URL list with “Old URLs file”\./, 'Run it again, or drop the child sitemaps that load as files, or drop a list of URLs instead.');

const isHttpUrl = (v) => {
  try {
    const u = new URL(String(v));
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};

function sameToken(given, token) {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(res, status, body, headers = {}) {
  const isText = typeof body === 'string' || Buffer.isBuffer(body);
  const payload = isText ? body : JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': isText ? 'text/plain; charset=utf-8' : JSON_TYPE,
    ...headers,
  });
  res.end(payload);
}

const httpError = (status, message) => Object.assign(new Error(message), { status });

const DRAIN_LIMIT = 256 * 1024 * 1024; // past this, stop reading an oversized upload and drop the connection

async function readJson(req, limit = MAX_BODY) {
  const tooBig = () => httpError(413, `The upload is larger than ${Math.round(limit / 1024 / 1024)} MB.`);
  // Too big: keep reading and dropping the rest, then answer. Answering mid-upload resets the
  // connection, and the browser (on macOS especially) then loses the 413 and shows a network error.
  let over = Number(req.headers['content-length']) > limit;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) over = true;
    if (!over) chunks.push(chunk);
    else if (size > limit + DRAIN_LIMIT) {
      req.destroy();
      break;
    }
  }
  if (over) throw tooBig();
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw httpError(400, 'The request body is not valid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw httpError(400, 'Expected a JSON object.');
  return value;
}

/** Digits only, like the command line: "0x10", "1e3" and " 5 " are refused. */
function numberIn(value, name, min, max) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = /^\d+$/.test(String(value)) ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) throw httpError(400, `${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

/** URLs: one per line or space. Commas are allowed inside URLs, so they don't separate. */
function urlList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  return String(value ?? '').split(/\s+/).filter(Boolean);
}

/** A file name that is safe inside our folder: no path, no control characters, unique. */
function safeName(raw, taken, fallback) {
  let name = basename(String(raw ?? '')).replace(/[^\w.\-() ]+/g, '_').replace(/^\.+/, '').slice(0, 120) || fallback;
  if (taken.has(name.toLowerCase())) {
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let i = 2;
    while (taken.has(`${stem}-${i}${ext}`.toLowerCase())) i += 1;
    name = `${stem}-${i}${ext}`;
  }
  taken.add(name.toLowerCase());
  return name;
}

function upload(value, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value) || typeof value.data !== 'string') throw httpError(400, `${label}: expected a file.`);
  return { name: value.name, bytes: Buffer.from(value.data, 'base64') };
}

const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Turn the page's form into buildPlan options. Uploaded files are written to a private temp
 * folder under their own names (so an index and its children dropped together still find each
 * other); command-line defaults (paths) are used only when the page asks for them.
 */
async function buildOptions(form, defaults, dir) {
  const options = { confineTo: dir };
  const taken = new Set();
  const save = async (file, fallback) => {
    const path = join(dir, safeName(file.name, taken, fallback));
    await writeFile(path, file.bytes);
    return path;
  };

  const sitemaps = urlList(form.sitemaps);
  for (const s of sitemaps) if (!isHttpUrl(s)) throw httpError(400, `Sitemap "${s.slice(0, 80)}" must be an http(s) URL. Drop a saved file instead.`);
  options.sitemaps = [...sitemaps];
  options.urlLists = [];
  if (form.useDefaultOld) {
    // Local files given on the command line (URLs from there are prefilled in the page instead).
    options.sitemaps.push(...(defaults.sitemaps ?? []).filter((s) => !isHttpUrl(s)));
    options.urlLists.push(...(defaults.urlLists ?? []));
  }
  if (form.oldFiles !== undefined && form.oldFiles !== null && !Array.isArray(form.oldFiles)) throw httpError(400, 'oldFiles: expected a list of files.');
  for (const file of form.oldFiles ?? []) {
    const f = upload(file, 'old URLs file');
    const head = f.bytes.subarray(0, 512);
    const isSitemap = (head[0] === 0x1f && head[1] === 0x8b) || /^\s*(﻿)?</.test(head.toString('utf8'));
    (isSitemap ? options.sitemaps : options.urlLists).push(await save(f, isSitemap ? 'sitemap.xml' : 'urls.txt'));
  }
  if (!options.sitemaps.length && !options.urlLists.length) throw httpError(400, 'Add the old sitemap URL, or drop a saved sitemap or a list of URLs.');

  const oldBase = String(form.oldBase ?? '').trim();
  if (oldBase) {
    if (!isHttpUrl(oldBase)) throw httpError(400, "The old site's address must be an http(s) URL.");
    options.oldBase = oldBase;
  }

  const oldRedirects = upload(form.oldRedirectsFile, 'old redirects export');
  if (oldRedirects) options.oldRedirects = await save(oldRedirects, 'old-redirects.csv');
  else if (form.useDefaultOldRedirects && defaults.oldRedirects) options.oldRedirects = defaults.oldRedirects;
  const rules = upload(form.rulesFile, 'rules file');
  if (rules) options.rulesFile = await save(rules, 'rules.csv');
  else if (form.useDefaultRules && defaults.rulesFile) options.rulesFile = defaults.rulesFile;

  const from = String(form.from ?? '');
  options.suggest = from === 'suggest';
  if (!options.suggest) {
    if (!SOURCES.includes(from)) throw httpError(400, 'Pick the platform the old site is on, or “Not sure, suggest one”.');
    const to = String(form.to ?? '');
    if (!TARGETS.includes(to)) throw httpError(400, 'Pick where the site is going.');
    const problem = pairProblem(from, to);
    if (problem) throw httpError(400, problem);
    options.from = from;
    options.to = to;
    const handle = String(form.blogHandle ?? '').trim();
    if (handle && to === 'shopify') {
      if (!HANDLE.test(handle)) throw httpError(400, 'The blog handle must be lowercase letters, numbers and hyphens (e.g. news).');
      options.blogHandle = handle;
    }
    const collection = String(form.postsCollection ?? '').trim();
    if (collection && to === 'webflow') {
      if (!HANDLE.test(collection)) throw httpError(400, 'The posts Collection slug must be lowercase letters, numbers and hyphens (e.g. blog).');
      options.postsCollection = collection;
    }
  }

  options.titles = Boolean(form.titles);
  options.concurrency = numberIn(form.concurrency, 'Requests at once', 1, 16);
  options.delayMs = numberIn(form.delay, 'Delay between requests', 0, 60_000);
  options.timeoutMs = numberIn(form.timeout, 'Timeout', 1000, 120_000);
  options.limit = numberIn(form.limit, 'Plan only the first N URLs', 1, 10_000_000);
  options.respectRobots = !form.ignoreRobots;
  options.allowPrivateNetwork = Boolean(form.allowPrivateNetwork);
  for (const k of Object.keys(options)) if (options[k] === undefined) delete options[k];
  return options;
}

/** What the page may know about command-line defaults: values and file names, never paths. */
function publicDefaults(defaults) {
  const localNames = (list) => (list ?? []).filter((s) => !isHttpUrl(s)).map((s) => basename(s));
  return {
    sitemaps: (defaults.sitemaps ?? []).filter(isHttpUrl),
    localOld: [...localNames(defaults.sitemaps), ...localNames(defaults.urlLists)],
    oldRedirects: defaults.oldRedirects ? basename(defaults.oldRedirects) : null,
    rulesFile: defaults.rulesFile ? basename(defaults.rulesFile) : null,
    oldBase: defaults.oldBase ?? '',
    from: SOURCES.includes(defaults.from) ? defaults.from : '',
    to: TARGETS.includes(defaults.to) ? defaults.to : '',
    blogHandle: defaults.blogHandle ?? '',
    postsCollection: defaults.postsCollection ?? '',
    titles: Boolean(defaults.titles),
    ignoreRobots: Boolean(defaults.ignoreRobots),
    allowPrivateNetwork: Boolean(defaults.allowPrivateNetwork),
    numbers: Object.fromEntries(
      ['delay', 'concurrency', 'timeout', 'limit'].filter((k) => defaults[k] !== undefined && defaults[k] !== null && defaults[k] !== '').map((k) => [k, String(defaults[k])]),
    ),
    platforms: {
      from: SOURCES.map((id) => ({ id, name: PLATFORMS[id].name })),
      to: TARGETS.map((id) => ({ id, name: id === 'custom' ? 'Custom code' : PLATFORMS[id].name })),
    },
  };
}

/** Replace our temp folder in any string inside a value (notes, inputs, sitemap file names). */
function scrubDeep(value, prefixes, depth = 0) {
  if (typeof value === 'string') return prefixes.reduce((s, p) => s.split(p).join(''), value);
  if (depth > 6 || !value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) value[i] = scrubDeep(value[i], prefixes, depth + 1);
    return value;
  }
  for (const key of Object.keys(value)) value[key] = scrubDeep(value[key], prefixes, depth + 1);
  return value;
}

const itemRow = (p) => ({
  path: p.path,
  query: p.query || '',
  type: p.type,
  outcome: p.outcome,
  newPath: p.newPath ?? null,
  notes: [p.problem?.text, p.typeNote, ...(p.notes ?? [])].filter(Boolean).map(forPage),
});

/** Start the interface. Returns { url, port, token, close() }. */
export async function startUi({ port = 0, open = true, defaults = {}, version = '', userAgent, outDir = 'redirect-plan', openBrowser, maxBody = MAX_BODY, log = () => {} } = {}) {
  const token = randomBytes(24).toString('hex');
  let current = { events: [], recentPages: [], status: 'idle' }; // the last (or running) plan
  const clients = new Set();
  let busy = false; // reserved synchronously, so two requests can't both start a plan
  let stopping = false; // a cancel was asked for and the plan is still winding down
  let actualPort = port;
  let launcherDir = null;

  const allowedHosts = () => new Set([`127.0.0.1:${actualPort}`, `localhost:${actualPort}`, `[::1]:${actualPort}`]);
  const allowedOrigins = () => new Set([...allowedHosts()].map((h) => `http://${h}`));
  const origin = () => `http://127.0.0.1:${actualPort}`;

  const write = (client, event) => {
    // A stream that isn't keeping up gets only the events that matter (no per-page noise).
    if ((event.type === 'page' || event.type === 'progress') && client.writableLength > SLOW_CLIENT_BYTES) return;
    client.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  const emit = (state, event) => {
    if (state !== current) return; // a cancelled plan that is still winding down
    if (event.type === 'page') {
      state.recentPages.push(event);
      if (state.recentPages.length > REPLAY_PAGES) state.recentPages.shift();
    } else if (event.type === 'progress') {
      state.progress = event;
    } else {
      state.events.push(event);
    }
    for (const client of clients) write(client, event);
  };
  const TERMINAL = ['done', 'suggested', 'cancelled', 'error'];
  const replay = (client) => {
    const terminal = current.events.filter((e) => TERMINAL.includes(e.type));
    for (const e of current.events) if (!terminal.includes(e)) write(client, e);
    if (current.progress) write(client, current.progress);
    for (const e of current.recentPages) write(client, e);
    for (const e of terminal) write(client, e);
  };

  async function startRun(form) {
    // A plan that was just cancelled may take a moment to stop; wait for it rather than refuse.
    for (let i = 0; i < 100 && busy && stopping; i += 1) await new Promise((r) => setTimeout(r, 20));
    if (busy) throw httpError(409, 'A plan is already running. Cancel it first.');
    busy = true;
    let dir;
    let inputs;
    let options;
    try {
      dir = await mkdtemp(join(tmpdir(), 'rmp-ui-'));
      inputs = join(dir, 'in');
      await mkdir(inputs);
      options = await buildOptions(form, defaults, inputs);
    } catch (err) {
      busy = false;
      if (dir) await rm(dir, { recursive: true, force: true });
      throw err;
    }
    if (current.dir) await rm(current.dir, { recursive: true, force: true });
    const controller = new AbortController();
    const state = { controller, events: [], recentPages: [], progress: null, status: 'running', dir, filesDir: join(dir, 'plan'), plan: null, files: null };
    current = state;
    const prefixes = [inputs + sep, dir + sep, inputs, dir];
    const clean = (text) => forPage(scrubDeep(String(text ?? ''), prefixes));
    const { suggest, ...planOptions } = options;
    emit(state, { type: 'start', suggest, at: Date.now() });

    const common = { userAgent, signal: controller.signal };
    const work = suggest
      ? (emit(state, { type: 'phase', name: 'suggest' }),
        detectSource({ ...planOptions, ...common }).then((suggestions) => {
          if (controller.signal.aborted) throw Object.assign(new Error('Cancelled.'), { code: 'ECANCELLED' });
          state.status = 'suggested';
          busy = false;
          stopping = false;
          emit(state, { type: 'suggested', suggestions: suggestions.slice(0, 3).map((s) => ({ id: s.id, name: s.name, evidence: (s.evidence ?? []).map(clean) })) });
        }))
      : buildPlan({
          ...planOptions,
          ...common,
          onPhase: (name, detail) => emit(state, { type: 'phase', name, ...detail }),
          onProgress: (done, total) => emit(state, { type: 'progress', done, total }),
          onPage: (p) => emit(state, { type: 'page', url: p.url, title: p.title, status: p.status }),
        }).then(async (plan) => {
          if (controller.signal.aborted) throw Object.assign(new Error('Cancelled.'), { code: 'ECANCELLED' });
          scrubDeep(plan.inputs, prefixes);
          scrubDeep(plan.notes, prefixes);
          scrubDeep(plan.warnings, prefixes);
          for (const p of plan.items) p.sitemapFile &&= scrubDeep(p.sitemapFile, prefixes);
          state.plan = plan;
          state.files = await writePlan(plan, state.filesDir, { version, commandDir: '.' });
          state.status = 'done';
          busy = false; // before the event, so the page can start the next plan straight away
          stopping = false;
          emit(state, { type: 'done', summary: plan.summary });
        });

    work
      .catch((err) => {
        state.status = err?.code === 'ECANCELLED' || controller.signal.aborted ? 'cancelled' : 'failed';
        busy = false;
        stopping = false;
        emit(state, state.status === 'cancelled' ? { type: 'cancelled', message: 'The plan was cancelled.' } : { type: 'error', message: clean(err?.message ?? err) });
      })
      .finally(async () => {
        // Uploaded inputs are no longer needed; the plan's files stay until the next run or exit.
        busy = false;
        stopping = false;
        await rm(inputs, { recursive: true, force: true });
      });
  }

  function downloads() {
    const f = current.files;
    if (!f) return [];
    return [f.html, f.redirects, f.map, f.json, f.pages].filter(Boolean).map((p) => basename(p));
  }

  function results() {
    const plan = current.plan;
    if (!plan) return null;
    return {
      from: plan.from,
      to: { ...plan.to, name: plan.to.id === 'custom' ? 'custom code' : plan.to.name },
      summary: plan.summary,
      redirectFile: plan.redirectFile.name,
      files: downloads(),
      command: current.files.command,
      settings: plan.settings.map((x) => ({ text: x.text, effect: settingEffect(x), examples: x.examples })),
      warnings: plan.warnings.map((w) => ({ text: forPage(w.text), examples: w.examples ?? [] })),
      notes: plan.notes.map(forPage),
      items: [...plan.items.map(itemRow), ...plan.rows.filter((r) => r.origin === 'old-redirect').map((r) => ({ ...itemRow(r.item), outcome: 'old-redirect', newPath: r.to }))],
      rules: plan.rules.length,
    };
  }

  const server = createServer(async (req, res) => {
    try {
      // 1. Only our own address (DNS rebinding sends a foreign Host header).
      if (!allowedHosts().has(String(req.headers.host ?? '').toLowerCase())) return send(res, 403, 'Host not allowed.');
      const url = new URL(req.url, origin());
      const path = url.pathname;
      const headerToken = req.headers['x-rmp-token'];

      if (req.method === 'GET' && path === '/') {
        // The page itself holds no data, so it needs no token: it reads the token from its
        // address (then removes it) or from sessionStorage, and sends it with every API call.
        const nonce = randomBytes(16).toString('base64');
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        });
        return res.end(renderPage({ nonce, version }));
      }

      // 2. Everything else needs the token: in a header, or in the query for the event stream.
      if (req.method === 'GET') {
        const given = path === '/api/events' ? url.searchParams.get('t') : headerToken;
        if (!sameToken(given, token)) return send(res, 403, 'Missing or wrong access token. Open the address printed in the terminal.');
      } else if (req.method === 'POST') {
        const reqOrigin = req.headers.origin;
        if (reqOrigin !== undefined && !allowedOrigins().has(String(reqOrigin).toLowerCase())) return send(res, 403, 'Cross-site request refused.');
        if (!sameToken(headerToken, token)) return send(res, 403, 'Missing or wrong access token.');
        if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return send(res, 415, 'Expected JSON.');
      } else {
        return send(res, 405, 'Method not allowed.');
      }

      if (req.method === 'GET' && path === '/api/defaults') return send(res, 200, publicDefaults(defaults));
      if (req.method === 'GET' && path === '/api/status') return send(res, 200, { busy, status: current.status });

      if (req.method === 'GET' && path === '/api/events') {
        res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': 'text/event-stream; charset=utf-8', connection: 'keep-alive' });
        res.write(': connected\n\n');
        if (clients.size >= MAX_CLIENTS) [...clients][0].end();
        clients.add(res);
        replay(res);
        const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
        const drop = () => {
          clearInterval(keepAlive);
          clients.delete(res);
        };
        req.on('close', drop);
        res.on('close', drop);
        return undefined;
      }

      if (req.method === 'GET' && path === '/api/results') {
        const data = results();
        return data ? send(res, 200, data) : send(res, 404, 'No finished plan yet.');
      }

      if (req.method === 'GET' && path.startsWith('/api/download/')) {
        const name = path.slice('/api/download/'.length);
        // Only the names this plan wrote: nothing else in the folder, no paths.
        if (!downloads().includes(name)) return send(res, 404, 'Not found.');
        let body;
        try {
          body = await readFile(join(current.filesDir, name));
        } catch {
          return send(res, 404, 'Not found.');
        }
        return send(res, 200, body, {
          'content-type': downloadType(name),
          'content-disposition': `attachment; filename="${name}"`,
          ...(name === 'plan.html' ? { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox" } : {}),
        });
      }

      if (req.method === 'POST' && path === '/api/run') {
        const form = await readJson(req, maxBody);
        await startRun(form);
        return send(res, 202, { ok: true });
      }

      if (req.method === 'POST' && path === '/api/cancel') {
        await readJson(req, 64 * 1024);
        if (current.status === 'running') {
          stopping = true;
          current.controller.abort();
        }
        return send(res, 200, { ok: true });
      }

      if (req.method === 'POST' && path === '/api/save') {
        const body = await readJson(req, 64 * 1024);
        if (!current.plan) return send(res, 409, { error: 'There is no finished plan to save yet.' });
        const target = resolve(outDir);
        const exists = await access(join(target, 'plan.html')).then(() => true, () => false);
        // Not an error: the page asks the user and sends overwrite: true if they agree.
        if (exists && !body.overwrite) return send(res, 200, { ok: false, exists: true, path: target });
        const files = await writePlan(current.plan, target, { version });
        return send(res, 200, { ok: true, path: target, command: files.command, stalePages: Boolean(files.stalePages) });
      }

      return send(res, 404, 'Not found.');
    } catch (err) {
      // After refusing an oversized upload, close the connection: the rest of the body is still
      // in flight, and a kept-alive socket would make the browser's next request wait behind it.
      const closing = err?.status === 413 ? { connection: 'close' } : {};
      return send(res, err?.status ?? 500, { error: err?.message ?? 'Something went wrong.' }, closing);
    }
  });

  await new Promise((r, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', r);
  });
  actualPort = server.address().port;
  const address = `${origin()}/?t=${token}`;
  log(address);
  if (open) {
    // Open a small private file that forwards to the address, so the token isn't in the
    // browser launcher's command line (visible to other users in `ps`).
    launcherDir = await mkdtemp(join(tmpdir(), 'rmp-open-'));
    const launcher = join(launcherDir, 'open.html');
    await writeFile(launcher, `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=${address}"><title>redirect-map-plan</title><p>Opening redirect-map-plan…</p>`, { mode: 0o600 });
    (openBrowser ?? (await import('../open.js')).openInBrowser)(pathToFileURL(launcher).href);
    setTimeout(() => rm(launcherDir, { recursive: true, force: true }).catch(() => {}), 60_000).unref();
  }

  return {
    url: address,
    port: actualPort,
    token,
    async close() {
      if (current.status === 'running') current.controller.abort();
      for (const client of clients) client.end();
      const closed = new Promise((r) => server.close(r));
      server.closeAllConnections();
      await closed;
      if (current.dir) await rm(current.dir, { recursive: true, force: true });
      if (launcherDir) await rm(launcherDir, { recursive: true, force: true });
    },
  };
}
