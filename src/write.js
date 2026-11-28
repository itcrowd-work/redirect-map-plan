// Write the plan's files: the redirect file in the target's format, redirect-map.csv for
// redirect-map-check, plan.html, plan.json and (with --titles) old-pages.json.

import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { toCsv } from 'redirect-map-check/csv';
import { renderHtml } from './report/html.js';

/**
 * Quote a command-line argument so the printed command can be pasted as is: plain paths stay
 * bare; paths with spaces (C:\Users\First Last\…) get double quotes, which bash, zsh, cmd and
 * PowerShell all read; anything with $, `, " or ! gets single quotes (POSIX shells).
 */
export const quoteArg = (value) => {
  const v = String(value);
  if (/^[\w@%+=:,./\\-]+$/.test(v)) return v;
  if (!/[$`"!]/.test(v)) return `"${v}"`;
  return `'${v.replace(/'/g, "'\\''")}'`;
};

/** The redirect-map-check command to run next, before launch. */
export function checkCommand(plan, outDir) {
  const sitemap = plan.inputs.sitemaps[0];
  const list = plan.inputs.urlLists[0];
  const input = sitemap ? `--sitemap ${quoteArg(sitemap)}` : list ? `--urls ${quoteArg(list)}` : '';
  return `npx redirect-map-check ${input} --map ${quoteArg(join(outDir, 'redirect-map.csv'))} --base https://staging.example.com`.replace(/ +/g, ' ');
}

// Files earlier runs may have left in the same folder.
const REDIRECT_FILES = ['shopify-redirects.csv', 'webflow-redirects.csv', 'redirects.csv'];
const exists = (path) => access(path).then(() => true, () => false);

export function redirectFileCsv(plan) {
  return toCsv([plan.redirectFile.header, ...plan.rows.map((r) => [r.from, r.to])]);
}

export function checkerMapCsv(plan) {
  return toCsv([['old', 'new'], ...plan.rows.map((r) => [r.oldUrl, r.to])]);
}

/**
 * Write the files to outDir. commandDir: the folder the printed redirect-map-check command names
 * for redirect-map.csv (default outDir; the browser interface passes '.' for files it hands over
 * as downloads, which land wherever the browser saves them).
 */
export async function writePlan(plan, outDir, { version = '', commandDir } = {}) {
  await mkdir(outDir, { recursive: true });
  const files = {
    redirects: join(outDir, plan.redirectFile.name),
    map: join(outDir, 'redirect-map.csv'),
    html: join(outDir, 'plan.html'),
    json: join(outDir, 'plan.json'),
  };
  const command = checkCommand(plan, commandDir ?? outDir);
  // A redirect file for another target, left by an earlier run, could be imported by mistake.
  for (const name of REDIRECT_FILES) if (name !== plan.redirectFile.name) await rm(join(outDir, name), { force: true });
  await writeFile(files.redirects, redirectFileCsv(plan));
  await writeFile(files.map, checkerMapCsv(plan));
  await writeFile(files.html, renderHtml(plan, { version, checkCommand: command }));
  const { rows, ...rest } = plan;
  await writeFile(files.json, JSON.stringify({ version, ...rest, rows: rows.map(({ item, ...r }) => r) }, null, 2));
  if (Object.keys(plan.pages).length) {
    files.pages = join(outDir, 'old-pages.json');
    await writeFile(files.pages, JSON.stringify({ version: 1, updatedAt: plan.summary.generatedAt, pages: plan.pages }, null, 2));
  } else if (await exists(join(outDir, 'old-pages.json'))) {
    // Kept (it may be the only copy of the old titles), but said so.
    files.stalePages = join(outDir, 'old-pages.json');
  }
  files.command = command;
  return files;
}
