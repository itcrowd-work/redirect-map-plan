// plan.html: the plan in the same look as redirect-map-check's report (shared CSS and fonts).

import { BRAIN, baseCss } from 'redirect-map-check/report-style';
import { settingEffect } from './terminal.js';

const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const TYPE_LABEL = {
  home: 'Homepage',
  page: 'Page',
  post: 'Blog post',
  cms: 'Collection item',
  metaobject: 'Metaobject page',
  product: 'Product',
  category: 'Category',
  tag: 'Tag',
  author: 'Author',
  pagination: 'Pagination',
  feed: 'Feed',
  attachment: 'Attachment',
  'date-archive': 'Date archive',
  'blog-index': 'Blog index',
  archive: 'Listing',
  system: 'System page',
  unknown: 'Unknown',
  'old-redirect': 'Old redirect',
};

const OUTCOME = {
  keeps: ['Keeps its URL', 'is-ok'],
  setting: ['Keeps it with one setting', 'is-notice'],
  changes: ['Must change: redirect', 'is-warning'],
  drop: ['Not carried over: 404 or 410', 'is-muted'],
  decide: ['You decide', 'is-error'],
  skip: ['Skipped', 'is-muted'],
};

const EXTRA_CSS = `
.plan_table td, .plan_table th { vertical-align: top; }
.plan_table td.is-path { font-family: var(--font-mono); font-size: var(--text-size-tiny); overflow-wrap: anywhere; }
.plan_notes { margin-top: 0.25rem; color: var(--color-grey); font-size: var(--text-size-tiny); }
.plan_cmd { margin-top: 1rem; padding: 1rem 1.25rem; border: 1px solid var(--color-line); border-radius: var(--radius-large); background: var(--color-surface); font-family: var(--font-mono); font-size: var(--text-size-small); white-space: pre-wrap; overflow-wrap: anywhere; }
.plan_status { font-family: var(--font-mono); font-size: var(--text-size-tiny); letter-spacing: 0.06em; text-transform: uppercase; }
.plan_status.is-confirmed { color: var(--color-ink); }
.plan_status.is-observed { color: var(--color-grey); }
.plan_status.is-unconfirmed { color: var(--color-error); }
.plan_list { display: grid; gap: 0.75rem; margin-top: 1.25rem; padding: 0; list-style: none; }
.plan_list li { padding: 1rem 1.25rem; border: 1px solid var(--color-line); border-radius: var(--radius-large); background: var(--color-surface); }
`;

function table(rows, { withNew = true } = {}) {
  if (!rows.length) return '';
  const body = rows
    .map((p) => {
      const notes = [p.problem?.text, p.typeNote, ...(p.notes ?? [])].filter(Boolean);
      return `<tr><td class="is-path">${esc(p.path)}${p.query ? `?${esc(p.query)}` : ''}</td><td>${esc(TYPE_LABEL[p.type] ?? p.type)}</td>${withNew ? `<td class="is-path">${esc(p.newPath ?? '–')}</td>` : ''}<td>${notes.length ? `<p class="plan_notes">${notes.map(esc).join('<br>')}</p>` : ''}</td></tr>`;
    })
    .join('');
  return `<div class="all_scroll"><table class="all_table plan_table"><thead><tr><th>Old URL</th><th>Type</th>${withNew ? '<th>New URL</th>' : ''}<th>Notes</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

function section(title, lead, inner, { open = false, count } = {}) {
  return `<section class="rule-top">
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow">${esc(title)}${count !== undefined ? ` · ${count}` : ''}</p>
      ${lead ? `<p class="hero_lead">${lead}</p>` : ''}
      ${open ? inner : `<details><summary class="all_toggle"><span class="all_toggle-show">Show all${count !== undefined ? ` ${count}` : ''}</span><span class="all_toggle-hide">Hide the list</span></summary>${inner}</details>`}
    </div></div></div>
  </section>`;
}

export function renderHtml(plan, { version = '', toolUrl = 'https://github.com/itcrowd-work/redirect-map-plan#readme', checkCommand = '' } = {}) {
  const s = plan.summary;
  const by = (o) => plan.items.filter((p) => p.outcome === o);
  const needRedirect = s.changes;
  const headline = needRedirect
    ? `${needRedirect} of ${s.urls} URL${s.urls === 1 ? '' : 's'} need${needRedirect === 1 ? 's' : ''} a redirect moving from ${plan.from.name} to ${plan.to.name}.`
    : `All ${s.urls} URL${s.urls === 1 ? '' : 's'} can keep their address moving from ${plan.from.name} to ${plan.to.name}.`;
  const stats = [
    [s.keeps, 'Keep their URL'],
    [s.setting, 'With one setting'],
    [s.changes, 'Must change'],
    [s.blocked + s.drop + s.decide, 'Blocked, not carried over or to decide'],
  ]
    .map(([n, label]) => `<div class="stats_cell"><p class="stats_number">${n}</p><p class="text-style-mono text-color-grey">${esc(label)}</p></div>`)
    .join('');

  const settings = plan.settings.length
    ? section(
        'Settings to make on the new platform',
        `Make these settings on ${esc(plan.to.name)}. Some let old URLs keep their address with no redirect; others are needed for the new addresses in the plan.`,
        `<ul class="plan_list">${plan.settings.map((x) => `<li><b>${esc(x.text)}</b><p class="plan_notes">${esc(settingEffect(x))}. For example ${x.examples.map((e) => `<code>${esc(e)}</code>`).join(', ')}.</p></li>`).join('')}</ul>`,
        { open: true, count: plan.settings.length },
      )
    : '';

  const warningItems = [
    ...plan.warnings.map((w) => w.text),
  ];
  const warnings = warningItems.length
    ? section('Check these', '', `<ul class="plan_list">${warningItems.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`, { open: true, count: warningItems.length })
    : '';

  const next = `<section class="rule-top">
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow">Next step</p>
      <p class="hero_lead">Import <b>${esc(plan.redirectFile.name)}</b> on ${esc(plan.to.name)} (${s.rows} row${s.rows === 1 ? '' : 's'}), then test the redirects with redirect-map-check. Before launch, against the staging site:</p>
      <div class="plan_cmd">${esc(checkCommand)}</div>
    </div></div></div>
  </section>`;

  const lists = [
    section(OUTCOME.changes[0], `These old URLs get a new address and a redirect row in ${esc(plan.redirectFile.name)}.`, table([...by('changes'), ...plan.rows.filter((r) => r.origin === 'old-redirect').map((r) => r.item)]), { count: s.changes + s.oldRedirectRows }),
    section(`Can't get a redirect on ${plan.to.name}`, 'The platform can\'t take a redirect from these old URLs. Each one says why and what you can do.', table(plan.blocked), { open: true, count: s.blocked }),
    section(OUTCOME.setting[0], 'Keep their address once the settings above are made.', table(by('setting')), { count: s.setting }),
    section(OUTCOME.keeps[0], 'Same address on the new platform: no redirect needed.', table(by('keeps')), { count: s.keeps }),
    section(OUTCOME.drop[0], `Pages the new platform doesn't have (pagination, feeds, tag and date archives). ${esc(plan.rules.find((r) => r.id === 'shared.removed-pages')?.text ?? '')}`, table(by('drop'), { withNew: false }), { count: s.drop }),
    section(OUTCOME.decide[0], 'We couldn\'t place these from the address alone. Pin each one in a rules file (old,new) and run the plan again.', table(by('decide'), { withNew: false }), { open: s.decide > 0 && s.decide <= 20, count: s.decide }),
  ]
    .filter((_, i) => [s.changes + s.oldRedirectRows, s.blocked, s.setting, s.keeps, s.drop, s.decide][i] > 0)
    .join('');

  const rulesTable = `<div class="all_scroll"><table class="all_table plan_table"><thead><tr><th>Rule</th><th>Status</th><th>Source</th><th>Checked</th></tr></thead><tbody>${plan.rules
    .map((r) => `<tr><td>${esc(r.text)}</td><td><span class="plan_status is-${esc(r.status)}">${esc(r.status)}</span></td><td>${r.source.url ? `<a class="text-style-link" href="${esc(r.source.url)}" rel="noopener noreferrer">${esc(r.source.title)}</a>` : esc(r.source.title)}</td><td class="is-path">${esc(r.checked)}</td></tr>`)
    .join('')}</tbody></table></div>`;
  const rules = section('Rules this plan used', 'Confirmed: the platform\'s own documentation says it. Observed: seen in a real export, a real test or a dated third-party source. Unconfirmed: our assumption. Platforms change their rules; each rule shows when we last checked it.', rulesTable, { count: plan.rules.length });

  const notes = plan.notes.length
    ? `<section class="rule-top"><div class="padding-global"><div class="container-large is-framed"><div class="section_inner"><p class="text-style-eyebrow">Notes</p><ul class="note_list">${plan.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div></div></div></section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<title>Redirect plan: ${esc(plan.from.name)} to ${esc(plan.to.name)}</title>
<style>
${baseCss()}
${EXTRA_CSS}
</style>
</head>
<body>
<header class="nav_component">
  <div class="padding-global"><div class="container-large is-framed"><div class="nav_inner">
    <a class="nav_logo" href="https://itcrowd.work" aria-label="ITCrowd">${BRAIN}<span>IT_Crowd<span class="logo_caret" aria-hidden="true"></span></span></a>
    <p class="nav_meta text-style-mono"><span>redirect-map-plan</span>${version ? `<span>v${esc(version)}</span>` : ''}<span><a href="${esc(toolUrl)}">Docs</a></span></p>
  </div></div></div>
</header>
<main>
  <section>
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow">Redirect plan · ${esc(plan.from.name)} → ${esc(plan.to.name)}</p>
      <h1 class="heading-style-h1 hero_title">${esc(headline)}</h1>
      <p class="hero_lead">We read every old URL and placed it with ${esc(plan.to.name)}'s URL rules. Each rule below shows where it comes from and whether it's confirmed, observed or our assumption. The plan doesn't promise anything about search rankings; test the redirects before and after launch.</p>
      <p class="hero_meta text-style-mono"><span>${esc(new Date(s.generatedAt).toUTCString())}</span><span>${s.urls} old URLs</span><span>${s.rows} redirect rows</span></p>
    </div></div></div>
  </section>
  <section class="rule-top">
    <div class="padding-global"><div class="container-large is-framed"><div class="stats_grid">${stats}</div></div></div>
  </section>
  ${settings}
  ${warnings}
  ${next}
  ${lists}
  ${rules}
  ${notes}
</main>
<footer class="rule-top">
  <div class="padding-global"><div class="container-large is-framed">
    <div class="footer_grid">
      <div class="footer_brand">${BRAIN}<p class="footer_wordmark">IT_Crowd</p><p class="footer_tagline">Web development agency. We plan and run website migrations.</p></div>
      <div><p class="footer_heading">This plan</p><p class="footer_text">Generated by <a class="text-style-link" href="${esc(toolUrl)}">redirect-map-plan</a>${version ? ` v${esc(version)}` : ''}, our free, MIT-licensed redirect planner. Test it with <a class="text-style-link" href="https://itcrowd.work/tools/redirect-map-check/">redirect-map-check</a>.</p></div>
      <div><p class="footer_heading">Planning a migration?</p><p class="footer_text"><a class="text-style-link" href="https://itcrowd.work/services/migrations/">See how we run them</a> or <a class="text-style-link" href="https://itcrowd.work/contact/">get in touch</a>.</p></div>
    </div>
    <div class="footer_bottom"><span>Fonts: Geist and IBM Plex Mono, SIL Open Font License 1.1.</span><span>itcrowd.work</span></div>
  </div></div>
</footer>
</body>
</html>
`;
}
