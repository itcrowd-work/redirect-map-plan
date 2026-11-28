// The single page of the local interface. Server-rendered shell + one inline script
// (allowed by a per-request CSP nonce). No data from a plan is ever put into this HTML:
// results arrive as JSON and are added to the page with textContent.
//
// The look is redirect-map-check's (baseCss and BRAIN from redirect-map-check/report-style);
// UI_CSS repeats the checker interface's form styles, so the two tools' pages match.

import { readFileSync } from 'node:fs';
import { BRAIN, baseCss } from 'redirect-map-check/report-style';

let clientJs = null;
const client = () => (clientJs ??= readFileSync(new URL('./client.js', import.meta.url), 'utf8'));

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const UI_CSS = `
.ui_form { display: grid; gap: 1.75rem; }
.ui_step { display: grid; gap: 0.75rem; padding-top: 1.25rem; border-top: 1px solid var(--color-line); }
.ui_step:first-child { padding-top: 0; border-top: 0; }
.ui_step-head { display: flex; align-items: baseline; gap: 0.75rem; }
.ui_step-num { font-family: var(--font-mono); font-size: var(--text-size-tiny); color: var(--color-grey-dim); }
.ui_step-title { font-weight: 600; }
.ui_hint { font-size: var(--text-size-small); color: var(--color-grey); }
.ui_label { display: block; font-family: var(--font-mono); font-weight: 500; font-size: var(--text-size-tiny); letter-spacing: 0.08em; text-transform: uppercase; color: var(--color-grey); margin-bottom: 0.25rem; }
.ui_input, .ui_textarea, .ui_select { width: 100%; font: inherit; font-size: var(--text-size-regular); color: var(--color-ink); background: transparent; border: 0; border-bottom: 1px solid var(--color-line); border-radius: 0; padding: 0.5rem 0; }
.ui_textarea { min-height: 3.5rem; resize: vertical; font-family: var(--font-mono); font-size: var(--text-size-small); }
.ui_input:focus, .ui_textarea:focus, .ui_select:focus { outline: none; border-bottom-color: var(--color-ink); }
.ui_input::placeholder, .ui_textarea::placeholder { color: var(--color-grey-dim); }
.ui_drop { position: relative; display: flex; align-items: center; gap: 0.75rem; padding: 1rem 1.25rem; border: 1px dashed var(--color-line); border-radius: var(--radius-large); background: var(--color-surface); cursor: pointer; }
.ui_drop:hover, .ui_drop.is-over, .ui_drop:focus-within { border-color: var(--color-ink); }
.ui_drop input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.ui_drop-mark { font-family: var(--font-mono); font-weight: 500; color: var(--color-ink); }
.ui_drop-text { font-size: var(--text-size-small); color: var(--color-grey); overflow-wrap: anywhere; }
.ui_drop.has-file .ui_drop-text { color: var(--color-ink); }
.ui_check { display: flex; align-items: flex-start; gap: 0.625rem; font-size: var(--text-size-small); color: var(--color-grey); }
.ui_check input { margin-top: 0.3rem; accent-color: var(--color-ink); }
.ui_grid { display: grid; gap: 1rem 1.5rem; }
@media (min-width: 40rem) { .ui_grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.ui_advanced summary { cursor: pointer; font-family: var(--font-mono); font-size: var(--text-size-tiny); letter-spacing: 0.08em; text-transform: uppercase; color: var(--color-grey); list-style: none; }
.ui_advanced summary::-webkit-details-marker { display: none; }
.ui_advanced summary::before { content: "+ "; }
.ui_advanced[open] summary::before { content: "− "; }
.ui_advanced-body { display: grid; gap: 1rem; margin-top: 1rem; }
.button { display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; height: 3rem; padding: 0 1.25rem; border-radius: var(--radius-small); background: var(--color-ink); color: var(--color-paper); border: 1px solid var(--color-ink); font: inherit; font-weight: 500; font-size: var(--text-size-small); cursor: pointer; white-space: nowrap; }
.button:hover { opacity: 0.88; }
.button[disabled] { opacity: 0.5; cursor: not-allowed; }
.button.is-secondary { background: transparent; color: var(--color-ink); border-color: var(--color-line); }
.button.is-secondary:hover { border-color: var(--color-ink); opacity: 1; }
.button.is-small { height: 2.25rem; padding: 0 0.875rem; }
.button-group { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; }
.ui_error { color: var(--color-error); font-size: var(--text-size-small); }
.ui_card { border: 1px solid var(--color-line); border-radius: var(--radius-large); background: var(--color-surface); padding: 1.5rem; }
@media (min-width: 40rem) { .ui_card { padding: 1.75rem 2rem; } }
.ui_progress { height: 6px; border-radius: 3px; background: var(--color-paper-2); overflow: hidden; margin-top: 1rem; }
.ui_progress-bar { height: 100%; width: 0; background: var(--color-ink); transition: width 200ms ease; }
.ui_progress.is-indeterminate .ui_progress-bar { width: 30%; animation: rmp-slide 1.2s ease-in-out infinite; }
@keyframes rmp-slide { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
@media (prefers-reduced-motion: reduce) { .ui_progress.is-indeterminate .ui_progress-bar { animation: none; width: 100%; opacity: 0.3; } }
.ui_live { margin-top: 1.25rem; max-height: 18rem; overflow: auto; font-family: var(--font-mono); font-size: var(--text-size-tiny); }
.ui_live-row { display: grid; grid-template-columns: 4rem minmax(0, 1fr); gap: 0.75rem; padding: 0.3rem 0; border-bottom: 1px solid var(--color-line); }
.ui_live-row span:last-child { overflow-wrap: anywhere; color: var(--color-grey); }
.ui_toolbar { display: grid; gap: 1rem; margin-bottom: 1.5rem; }
@media (min-width: 64rem) { .ui_toolbar { grid-template-columns: minmax(0, 1fr) 16rem; align-items: end; } }
.ui_chips { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.ui_chip { font: inherit; font-family: var(--font-mono); font-size: var(--text-size-tiny); letter-spacing: 0.06em; text-transform: uppercase; padding: 0.45rem 0.75rem; border: 1px solid var(--color-line); border-radius: 999px; background: transparent; color: var(--color-grey); cursor: pointer; }
.ui_chip[aria-pressed="true"] { background: var(--color-ink); border-color: var(--color-ink); color: var(--color-paper); }
.ui_more { margin-top: 1rem; }
.ui_saved { font-size: var(--text-size-small); color: var(--color-grey); overflow-wrap: anywhere; }
.plan_list { display: grid; gap: 0.75rem; margin-top: 1.25rem; padding: 0; list-style: none; }
.plan_list li { padding: 1rem 1.25rem; border: 1px solid var(--color-line); border-radius: var(--radius-large); background: var(--color-surface); }
.plan_list b { font-weight: 600; }
.plan_notes { margin-top: 0.25rem; color: var(--color-grey); font-size: var(--text-size-tiny); }
.plan_table td.is-path { font-family: var(--font-mono); font-size: var(--text-size-tiny); overflow-wrap: anywhere; }
.plan_cmd { margin-top: 1rem; padding: 1rem 1.25rem; border: 1px solid var(--color-line); border-radius: var(--radius-large); background: var(--color-surface); font-family: var(--font-mono); font-size: var(--text-size-small); white-space: pre-wrap; overflow-wrap: anywhere; }
.plan_outcome { font-family: var(--font-mono); font-size: var(--text-size-tiny); letter-spacing: 0.04em; white-space: nowrap; }
.plan_outcome.is-decide, .plan_outcome.is-blocked { color: var(--color-error); }
.plan_outcome.is-changes, .plan_outcome.is-old-redirect { color: var(--color-ink); }
.plan_outcome.is-keeps, .plan_outcome.is-setting, .plan_outcome.is-drop, .plan_outcome.is-skip { color: var(--color-grey); }
.suggest_evidence { margin-top: 1rem; }
[hidden] { display: none !important; }
`;

export function renderPage({ nonce, version = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>redirect-map-plan</title>
<style>
${baseCss()}
${UI_CSS}
</style>
</head>
<body>
<header class="nav_component">
  <div class="padding-global"><div class="container-large is-framed"><div class="nav_inner">
    <a class="nav_logo" href="https://itcrowd.work" target="_blank" rel="noopener noreferrer" aria-label="ITCrowd">${BRAIN}<span>IT_Crowd<span class="logo_caret" aria-hidden="true"></span></span></a>
    <p class="nav_meta text-style-mono"><span>redirect-map-plan</span>${version ? `<span>v${esc(version)}</span>` : ''}<span>Local</span></p>
  </div></div></div>
</header>
<main>
  <noscript><p class="padding-global">This page needs JavaScript. The command line works without it: run redirect-map-plan --help.</p></noscript>
  <section id="no-token" hidden>
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow">Access</p>
      <h1 class="heading-style-h2 split_title">Open the address from the terminal</h1>
      <p class="split_lead">This page only works with the private address that <code>redirect-map-plan ui</code> printed when it started (it ends in <code>?t=</code> and a long code). Copy it from the terminal into this tab.</p>
    </div></div></div>
  </section>

  <section id="form-section">
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner split_layout">
      <div class="split_text">
        <p class="text-style-eyebrow">Redirect plan</p>
        <h1 class="heading-style-h2 split_title">Plan a migration's redirects before the move</h1>
        <p class="split_lead">Give us the old site's URLs and say where the site is going. With the new platform's own URL rules, we work out which old URLs keep their address, which keep it with one setting, and which must change, then write the redirect file in the platform's import format.</p>
        <p class="split_lead">Everything runs on this computer. Nothing is uploaded anywhere: the files you pick only travel from this page to the tool running in your terminal.</p>
      </div>
      <form id="rmp-form" class="ui_card ui_form" novalidate>
        <div class="ui_step">
          <div class="ui_step-head"><span class="ui_step-num">01</span><span class="ui_step-title">Old URLs</span></div>
          <label class="ui_label" for="f-sitemaps">Old sitemap URL (one per line)</label>
          <textarea id="f-sitemaps" class="ui_textarea" placeholder="https://www.example.com/sitemap.xml" spellcheck="false"></textarea>
          <label class="ui_drop" id="d-old"><span class="ui_drop-mark">[+]</span><span class="ui_drop-text">Or drop a saved sitemap (.xml, .gz) or a list of URLs (.txt)</span><input id="f-oldfiles" type="file" multiple accept=".xml,.gz,.txt,.csv,text/plain,text/xml,application/xml,application/gzip"></label>
          <label class="ui_check" id="c-default-old" hidden><input type="checkbox" id="f-default-old" checked><span id="t-default-old"></span></label>
          <label class="ui_label" for="f-oldbase">Old site's address, if the list holds only paths like /about</label>
          <input id="f-oldbase" class="ui_input" type="url" placeholder="https://www.example.com" spellcheck="false">
        </div>

        <div class="ui_step">
          <div class="ui_step-head"><span class="ui_step-num">02</span><span class="ui_step-title">Platforms</span></div>
          <div class="ui_grid">
            <div><label class="ui_label" for="f-from">From</label><select id="f-from" class="ui_select"><option value="suggest">Not sure, suggest one</option></select></div>
            <div><label class="ui_label" for="f-to">To</label><select id="f-to" class="ui_select"><option value="">Choose the new platform</option></select></div>
          </div>
          <p class="ui_hint" id="from-hint">Not sure? We read the URLs, show which platform they look like and why, and wait for you to pick: a wrong source platform makes a wrong plan.</p>
          <div id="w-blog" hidden><label class="ui_label" for="f-blog">Shopify blog handle</label><input id="f-blog" class="ui_input" type="text" placeholder="news" spellcheck="false"></div>
          <div id="w-collection" hidden><label class="ui_label" for="f-collection">Webflow blog posts Collection slug</label><input id="f-collection" class="ui_input" type="text" placeholder="blog" spellcheck="false"></div>
        </div>

        <div class="ui_step">
          <div class="ui_step-head"><span class="ui_step-num">03</span><span class="ui_step-title">Optional</span></div>
          <label class="ui_drop" id="d-oldredirects"><span class="ui_drop-mark">[+]</span><span class="ui_drop-text">The old platform's redirect export (CSV), so older addresses point straight at the new ones</span><input id="f-oldredirects" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain"></label>
          <label class="ui_check" id="c-default-oldredirects" hidden><input type="checkbox" id="f-default-oldredirects" checked><span id="t-default-oldredirects"></span></label>
          <label class="ui_drop" id="d-rules"><span class="ui_drop-mark">[+]</span><span class="ui_drop-text">A rules file (CSV): old,new rows pin single URLs; rows where both end in / rename a prefix</span><input id="f-rules" type="file" accept=".csv,.txt,text/csv,text/plain"></label>
          <label class="ui_check" id="c-default-rules" hidden><input type="checkbox" id="f-default-rules" checked><span id="t-default-rules"></span></label>
          <label class="ui_check"><input type="checkbox" id="f-titles"><span>Read each old page's title and main heading (one polite request per page, follows robots.txt) and save them as old-pages.json for redirect-map-check.</span></label>
        </div>

        <details class="ui_advanced" id="advanced">
          <summary>More options</summary>
          <div class="ui_advanced-body">
            <div class="ui_grid">
              <div><label class="ui_label" for="f-delay">Delay between requests (ms)</label><input id="f-delay" class="ui_input" type="number" min="0" max="60000" placeholder="250"></div>
              <div><label class="ui_label" for="f-concurrency">Requests at once</label><input id="f-concurrency" class="ui_input" type="number" min="1" max="16" placeholder="4"></div>
              <div><label class="ui_label" for="f-timeout">Timeout (ms)</label><input id="f-timeout" class="ui_input" type="number" min="1000" max="120000" placeholder="15000"></div>
              <div><label class="ui_label" for="f-limit">Plan only the first N URLs</label><input id="f-limit" class="ui_input" type="number" min="1" placeholder="All"></div>
            </div>
            <label class="ui_check"><input type="checkbox" id="f-ignore-robots"><span>Ignore robots.txt. Only for sites you own.</span></label>
            <label class="ui_check"><input type="checkbox" id="f-private"><span>Allow requests to private network addresses you didn't name</span></label>
          </div>
        </details>

        <p class="ui_error" id="form-error" role="alert" hidden></p>
        <div class="button-group"><button class="button" id="run" type="submit">Make the plan</button><span class="ui_hint" id="run-hint"></span></div>
      </form>
    </div></div></div>
  </section>

  <section class="rule-top" id="progress" hidden>
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow">Progress</p>
      <div class="item_head">
        <h2 class="heading-style-h2 split_title" id="phase" aria-live="polite">Starting…</h2>
        <button class="button is-secondary is-small" id="cancel" type="button">Cancel</button>
      </div>
      <p class="hero_meta text-style-mono" id="progress-count"></p>
      <div class="ui_progress is-indeterminate" id="bar-wrap"><div class="ui_progress-bar" id="bar"></div></div>
      <div class="ui_live" id="live" aria-label="Pages as their titles are read"></div>
    </div></div></div>
  </section>

  <section class="rule-top" id="suggestion" hidden>
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow">Old platform</p>
      <h2 class="heading-style-h2 split_title" id="suggest-title"></h2>
      <ul class="note_list suggest_evidence" id="suggest-evidence"></ul>
      <p class="split_lead" id="suggest-others"></p>
      <div class="button-group" style="margin-top:1.5rem" id="suggest-buttons"></div>
    </div></div></div>
  </section>

  <section class="rule-top" id="results" hidden>
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow">The plan</p>
      <h2 class="heading-style-h1 hero_title" id="headline"></h2>
      <p class="hero_meta text-style-mono" id="results-meta"></p>
      <div class="button-group" style="margin-top:1.5rem" id="downloads"></div>
      <p class="ui_saved" id="saved" aria-live="polite" style="margin-top:0.75rem"></p>
    </div></div></div>
  </section>

  <section class="rule-top" id="stats-section" hidden>
    <div class="padding-global"><div class="container-large is-framed"><div class="stats_grid" id="stats"></div></div></div>
  </section>

  <section class="rule-top" id="settings-section" hidden>
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow" id="settings-title"></p>
      <p class="hero_lead" id="settings-lead"></p>
      <ul class="plan_list" id="settings"></ul>
    </div></div></div>
  </section>

  <section class="rule-top" id="warnings-section" hidden>
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow" id="warnings-title"></p>
      <ul class="plan_list" id="warnings"></ul>
    </div></div></div>
  </section>

  <section class="rule-top" id="next-section" hidden>
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow">Next step</p>
      <p class="hero_lead" id="next-lead"></p>
      <div class="plan_cmd" id="command"></div>
      <div class="button-group" style="margin-top:1rem"><button class="button is-secondary is-small" id="copy" type="button">Copy the command</button><span class="ui_saved" id="copied" aria-live="polite"></span></div>
    </div></div></div>
  </section>

  <section class="rule-top" id="list-section" hidden>
    <div class="padding-global"><div class="container-large is-framed"><div class="section_inner">
      <p class="text-style-eyebrow">Every old URL</p>
      <div class="ui_toolbar" style="margin-top:1.25rem">
        <div class="ui_chips" id="chips" role="group" aria-label="Filter by outcome"></div>
        <div><label class="ui_label" for="search">Search old and new URLs</label><input id="search" class="ui_input" type="search" placeholder="/blog/" spellcheck="false"></div>
      </div>
      <p class="ui_hint" id="shown"></p>
      <div class="all_scroll"><table class="all_table plan_table"><thead><tr><th>Old URL</th><th>Outcome</th><th>New URL</th><th>Notes</th></tr></thead><tbody id="list"></tbody></table></div>
      <div class="ui_more"><button class="button is-secondary" id="more" type="button" hidden>Show more</button></div>
      <div id="notes-wrap" hidden><p class="text-style-eyebrow" style="margin-top:3rem">Notes</p><ul class="note_list" id="notes" style="margin-top:1rem"></ul></div>
    </div></div></div>
  </section>
</main>
<footer class="rule-top">
  <div class="padding-global"><div class="container-large is-framed"><div>
    <div class="footer_bottom"><span>redirect-map-plan${version ? ` v${esc(version)}` : ''}, a free tool by ITCrowd. Running locally; close it with Ctrl+C in the terminal.</span><span>itcrowd.work</span></div>
  </div></div></div>
</footer>
<script nonce="${esc(nonce)}">
${client()}
</script>
</body>
</html>
`;
}
