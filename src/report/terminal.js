// The short summary printed at the end of a run.

export const settingEffect = (x) =>
  x.keeps
    ? `${x.keeps === 1 ? '1 URL keeps its address' : `${x.keeps} URLs keep their address`}${x.count > x.keeps ? `, ${x.count - x.keeps} more get a new one there` : ''}`
    : `needed for ${x.count} new address${x.count === 1 ? '' : 'es'}`;

/**
 * Text from old URLs, titles and rules can hold control characters (an escape code in a
 * sitemap URL can retitle the terminal or erase lines). Show them as \uXXXX instead.
 */
export const printable = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);

export function renderSummary(plan, files, { color = false } = {}) {
  const c = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  const s = plan.summary;
  const lines = [];
  lines.push(`${c('1', 'redirect-map-plan')}  ${plan.from.name} → ${plan.to.name}, ${s.urls} old URL${s.urls === 1 ? '' : 's'}`);
  lines.push('');
  lines.push(`  ${c('32', '✔')} ${s.keeps} keep their URL   ${c('36', '◆')} ${s.setting} with one setting   ${c('33', '▲')} ${s.changes} must change`);
  if (s.blocked) lines.push(`  ${c('31', '✖')} ${s.blocked} can't get a redirect on ${plan.to.name} (see below)`);
  if (s.drop || s.decide) lines.push(`  ${c('90', '–')} ${s.drop} not carried over (404/410)   ${c('31', '?')} ${s.decide} for you to decide`);
  if (s.oldRedirectRows) lines.push(`  + ${s.oldRedirectRows} older redirect${s.oldRedirectRows === 1 ? '' : 's'} pointed straight at the new addresses`);
  if (plan.settings.length) {
    lines.push('');
    lines.push('  Settings to make:');
    for (const x of plan.settings) lines.push(`    • ${printable(x.text)} (${settingEffect(x)})`);
  }
  const check = [...plan.warnings.map((w) => w.text), ...plan.blocked.map((p) => p.problem.text)];
  if (check.length) {
    lines.push('');
    lines.push('  Check these:');
    for (const t of check.slice(0, 8)) lines.push(`    ! ${printable(t)}`);
    if (check.length > 8) lines.push(`    … and ${check.length - 8} more in plan.html`);
  }
  lines.push('');
  lines.push(`  Redirects: ${files.redirects} (${s.rows} row${s.rows === 1 ? '' : 's'})`);
  lines.push(`  Plan:      ${files.html}`);
  lines.push(`  For redirect-map-check: ${files.map}`);
  if (files.stalePages) lines.push(`  Note: ${printable(files.stalePages)} is from an earlier run (this one read no titles); it was left as it was.`);
  if (files.pages) lines.push(`  Old pages: ${files.pages} (keep it: pass it to redirect-map-check --snapshot after launch)`);
  lines.push('');
  lines.push('  Next, test the redirects on staging:');
  lines.push(`    ${printable(files.command)}`);
  return `${lines.join('\n')}\n`;
}
