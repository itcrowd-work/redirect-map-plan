// Browser script for the local interface. Plain JavaScript, no libraries.
// Every piece of data from a plan is added with textContent; links are only made for
// http(s) URLs. Nothing here uses innerHTML.
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  // The token arrives once in the address; keep it for this tab and take it out of the
  // address bar (and this history entry), so it isn't left in history or shared by accident.
  let token = '';
  try {
    token = new URLSearchParams(location.search).get('t') || sessionStorage.getItem('rmp-token') || '';
    if (token) sessionStorage.setItem('rmp-token', token);
  } catch {
    token = new URLSearchParams(location.search).get('t') || '';
  }
  if (location.search) history.replaceState(null, '', location.pathname);
  if (!token) {
    $('no-token').hidden = false;
    $('form-section').hidden = true;
    return;
  }
  const PAGE = 200;

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };
  const isHttp = (value) => /^https?:\/\//i.test(String(value || ''));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  const get = async (path) => {
    const res = await fetch(path, { headers: { 'x-rmp-token': token } });
    if (res.status === 403) {
      $('no-token').hidden = false;
      $('form-section').hidden = true;
      try {
        sessionStorage.removeItem('rmp-token');
      } catch {
        /* nothing stored */
      }
    }
    return res;
  };

  const post = async (path, body) => {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-rmp-token': token },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { data, status: res.status });
    return data;
  };

  const readFile = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] || '' });
      reader.onerror = () => reject(reader.error || new Error(`Could not read ${file.name}`));
      reader.readAsDataURL(file);
    });

  // ---- Form: platforms, defaults from the command line, drop zones ----

  const option = (value, label) => {
    const o = el('option', '', label);
    o.value = value;
    return o;
  };
  const showTargetSetting = () => {
    $('w-blog').hidden = $('f-to').value !== 'shopify';
    $('w-collection').hidden = $('f-to').value !== 'webflow';
  };
  $('f-to').addEventListener('change', showTargetSetting);

  const showDefault = (key, text) => {
    $(`c-default-${key}`).hidden = false;
    $(`t-default-${key}`).textContent = text;
  };
  const applyDefaults = (d) => {
    for (const p of d.platforms.from) $('f-from').append(option(p.id, p.id === 'other' ? 'Other (URL patterns only)' : p.name));
    for (const p of d.platforms.to) $('f-to').append(option(p.id, p.name));
    if (d.from) $('f-from').value = d.from;
    if (d.to) $('f-to').value = d.to;
    showTargetSetting();
    if (d.sitemaps?.length) $('f-sitemaps').value = d.sitemaps.join('\n');
    if (d.oldBase) $('f-oldbase').value = d.oldBase;
    if (d.blogHandle) $('f-blog').value = d.blogHandle;
    if (d.postsCollection) $('f-collection').value = d.postsCollection;
    $('f-titles').checked = Boolean(d.titles);
    $('f-ignore-robots').checked = Boolean(d.ignoreRobots);
    $('f-private').checked = Boolean(d.allowPrivateNetwork);
    const fields = { delay: 'f-delay', concurrency: 'f-concurrency', timeout: 'f-timeout', limit: 'f-limit' };
    for (const [key, value] of Object.entries(d.numbers || {})) if (fields[key]) $(fields[key]).value = value;
    const files = (list) => (list.length === 1 ? list[0] : `${list.length} files: ${list.join(', ')}`);
    if (d.localOld?.length) showDefault('old', `Use ${files(d.localOld)} (from the command line)`);
    if (d.oldRedirects) showDefault('oldredirects', `Use ${d.oldRedirects} (from the command line)`);
    if (d.rulesFile) showDefault('rules', `Use ${d.rulesFile} (from the command line)`);
    if (d.ignoreRobots || d.allowPrivateNetwork || Object.keys(d.numbers || {}).length) $('advanced').open = true;
  };
  get('/api/defaults')
    .then((res) => (res.ok ? res.json() : null))
    .then((d) => d && applyDefaults(d))
    .catch(() => {});

  const dropZone = (zoneId, inputId) => {
    const zone = $(zoneId);
    const input = $(inputId);
    const text = zone.querySelector('.ui_drop-text');
    const empty = text.textContent;
    const update = () => {
      const names = [...input.files].map((f) => f.name);
      zone.classList.toggle('has-file', names.length > 0);
      text.textContent = names.length ? names.join(', ') : empty;
    };
    input.addEventListener('change', update);
    for (const ev of ['dragenter', 'dragover']) zone.addEventListener(ev, () => zone.classList.add('is-over'));
    for (const ev of ['dragleave', 'drop']) zone.addEventListener(ev, () => zone.classList.remove('is-over'));
  };
  dropZone('d-old', 'f-oldfiles');
  dropZone('d-oldredirects', 'f-oldredirects');
  dropZone('d-rules', 'f-rules');

  const formError = (message) => {
    $('form-error').hidden = !message;
    $('form-error').textContent = message || '';
  };
  for (const id of ['f-sitemaps', 'f-oldfiles', 'f-oldbase', 'f-from', 'f-to', 'f-blog', 'f-collection']) $(id).addEventListener('input', () => formError(''));

  const usingDefault = (key) => !$(`c-default-${key}`).hidden && $(`f-default-${key}`).checked;

  async function submit() {
    formError('');
    const sitemaps = $('f-sitemaps').value.split(/\s+/).filter(Boolean);
    const bad = sitemaps.find((s) => !isHttp(s));
    if (bad) return formError(`"${bad}" isn't a web address. Paste a sitemap URL, or drop a saved file instead.`);
    const oldFiles = [...$('f-oldfiles').files];
    if (!sitemaps.length && !oldFiles.length && !usingDefault('old')) return formError('Add the old sitemap URL, or drop a saved sitemap or a list of URLs.');
    const oldBase = $('f-oldbase').value.trim();
    if (oldBase && !isHttp(oldBase)) return formError(`"${oldBase}" isn't a web address (it should start with https://).`);
    $('run').disabled = true;
    $('run-hint').textContent = 'Starting…';
    try {
      const oldRedirects = $('f-oldredirects').files[0];
      const rules = $('f-rules').files[0];
      await post('/api/run', {
        sitemaps,
        useDefaultOld: usingDefault('old'),
        oldFiles: await Promise.all(oldFiles.map(readFile)),
        oldBase,
        from: $('f-from').value,
        to: $('f-to').value,
        blogHandle: $('w-blog').hidden ? '' : $('f-blog').value.trim(),
        postsCollection: $('w-collection').hidden ? '' : $('f-collection').value.trim(),
        oldRedirectsFile: oldRedirects ? await readFile(oldRedirects) : null,
        useDefaultOldRedirects: usingDefault('oldredirects'),
        rulesFile: rules ? await readFile(rules) : null,
        useDefaultRules: usingDefault('rules'),
        titles: $('f-titles').checked,
        delay: $('f-delay').value,
        concurrency: $('f-concurrency').value,
        timeout: $('f-timeout').value,
        limit: $('f-limit').value,
        ignoreRobots: $('f-ignore-robots').checked,
        allowPrivateNetwork: $('f-private').checked,
      });
      $('run-hint').textContent = '';
    } catch (err) {
      formError(err.message);
      $('run').disabled = false;
      $('run-hint').textContent = '';
    }
    return undefined;
  }
  $('rmp-form').addEventListener('submit', (event) => {
    event.preventDefault();
    submit();
  });

  // ---- Progress (server-sent events) ----

  const PHASES = {
    suggest: 'Reading the URLs to see which platform they come from',
    read: 'Reading the old URLs',
    place: 'Placing each URL with the new platform’s rules',
    'old-redirects': 'Reading the old redirects',
    titles: 'Reading the old pages’ titles',
  };

  const resetForRun = () => {
    $('progress').hidden = false;
    for (const id of ['suggestion', 'results', 'stats-section', 'settings-section', 'warnings-section', 'next-section', 'list-section']) $(id).hidden = true;
    $('phase').textContent = 'Starting…';
    $('progress-count').textContent = '';
    $('bar-wrap').classList.add('is-indeterminate');
    $('bar').style.width = '0';
    $('live').replaceChildren();
    $('cancel').hidden = false;
    $('cancel').disabled = false;
    $('run').disabled = true;
  };
  const finished = () => {
    $('cancel').hidden = true;
    $('run').disabled = false;
  };

  const handle = async (event) => {
    switch (event.type) {
      case 'start':
        resetForRun();
        $('progress').scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      case 'phase':
        $('phase').textContent = PHASES[event.name] || event.name;
        $('bar-wrap').classList.toggle('is-indeterminate', event.name !== 'titles');
        if (event.name === 'place' && event.urls) $('progress-count').textContent = plural(event.urls, 'old URL', 'old URLs');
        break;
      case 'progress': {
        const pct = event.total ? Math.round((event.done / event.total) * 100) : 0;
        $('bar').style.width = `${pct}%`;
        $('progress-count').textContent = `${event.done} of ${plural(event.total, 'page', 'pages')} · ${pct}%`;
        break;
      }
      case 'page': {
        const row = el('div', 'ui_live-row');
        row.append(el('span', '', event.status || '–'), el('span', '', event.title ? `${event.url} · ${event.title}` : event.url));
        $('live').prepend(row);
        if ($('live').childElementCount > 500) $('live').lastElementChild.remove();
        break;
      }
      case 'suggested':
        $('progress').hidden = true;
        finished();
        showSuggestion(event.suggestions || []);
        break;
      case 'done':
        $('phase').textContent = 'Done';
        $('bar-wrap').classList.remove('is-indeterminate');
        $('bar').style.width = '100%';
        finished();
        await loadResults();
        break;
      case 'cancelled':
        $('phase').textContent = 'Cancelled';
        finished();
        break;
      case 'error':
        $('phase').textContent = 'The plan stopped';
        $('progress-count').textContent = event.message || '';
        $('bar-wrap').classList.remove('is-indeterminate');
        finished();
        break;
      default:
    }
  };

  const events = new EventSource(`/api/events?t=${encodeURIComponent(token)}`);
  events.onmessage = (message) => {
    try {
      handle(JSON.parse(message.data));
    } catch {
      /* ignore a malformed event */
    }
  };

  $('cancel').addEventListener('click', async () => {
    $('cancel').disabled = true;
    try {
      await post('/api/cancel');
    } catch (err) {
      $('progress-count').textContent = err.message;
    }
  });

  // ---- Platform suggestion: show the evidence, let the person pick ----

  function showSuggestion(list) {
    $('suggestion').hidden = false;
    const buttons = $('suggest-buttons');
    buttons.replaceChildren();
    const pick = (id, label, primary) => {
      const b = el('button', primary ? 'button' : 'button is-secondary', label);
      b.type = 'button';
      b.addEventListener('click', () => {
        $('f-from').value = id;
        $('suggestion').hidden = true;
        if (!$('f-to').value) {
          $('form-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
          return formError('Pick where the site is going, then make the plan.');
        }
        return submit();
      });
      buttons.append(b);
    };
    if (!list.length) {
      $('suggest-title').textContent = 'We found no platform signals in the URLs.';
      $('suggest-evidence').replaceChildren();
      $('suggest-others').textContent = 'If the old site isn’t on Webflow, WordPress, Shopify or Wix, plan it as Other (URL patterns only).';
      pick('other', 'Plan it as Other', true);
    } else {
      const [top, ...rest] = list;
      $('suggest-title').textContent = `The URLs look most like ${top.name}.`;
      $('suggest-evidence').replaceChildren(...top.evidence.map((e) => el('li', '', e)));
      $('suggest-others').textContent = rest.length ? `Also possible: ${rest.map((r) => `${r.name} (${r.evidence.join('; ')})`).join(', ')}.` : '';
      pick(top.id, `Yes, plan it from ${top.name}`, true);
      for (const r of rest) pick(r.id, `Plan it from ${r.name}`, false);
    }
    const choose = el('button', 'button is-secondary', 'Choose in the form');
    choose.type = 'button';
    choose.addEventListener('click', () => {
      $('suggestion').hidden = true;
      $('form-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('f-from').focus();
    });
    buttons.append(choose);
    $('suggestion').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---- Results ----

  const OUTCOME = {
    changes: 'Must change',
    'old-redirect': 'Old redirect',
    blocked: 'Blocked',
    setting: 'One setting',
    keeps: 'Keeps its URL',
    drop: 'Not carried over',
    decide: 'You decide',
    skip: 'Skipped',
  };
  const state = { data: null, outcome: 'all', query: '', shown: PAGE };

  const headline = (d) => {
    const s = d.summary;
    return s.changes
      ? `${s.changes} of ${plural(s.urls, 'URL', 'URLs')} ${s.changes === 1 ? 'needs' : 'need'} a redirect moving from ${d.from.name} to ${d.to.name}.`
      : `All ${plural(s.urls, 'URL', 'URLs')} can keep their address moving from ${d.from.name} to ${d.to.name}.`;
  };

  const listItem = (strong, detail, examples) => {
    const li = el('li');
    li.append(el('b', '', strong));
    const parts = [detail, examples && examples.length ? `For example ${examples.join(', ')}.` : ''].filter(Boolean);
    if (parts.length) li.append(el('p', 'plan_notes', parts.join(' ')));
    return li;
  };

  async function loadResults() {
    const res = await get('/api/results');
    if (!res.ok) return;
    const data = await res.json();
    state.data = data;
    state.outcome = 'all';
    state.query = '';
    state.shown = PAGE;
    $('search').value = '';
    const s = data.summary;
    for (const id of ['results', 'stats-section', 'next-section', 'list-section']) $(id).hidden = false;
    $('headline').textContent = headline(data);
    $('results-meta').textContent = `${plural(s.urls, 'URL', 'URLs')} · ${plural(s.rows, 'redirect row', 'redirect rows')} · ${plural(s.requests, 'request', 'requests')} · ${(s.durationMs / 1000).toFixed(1)} s`;

    // Downloads: the full plan opens in a new tab; the rest are files.
    const downloads = $('downloads');
    downloads.replaceChildren();
    for (const name of data.files) {
      const b = el('button', name === 'plan.html' ? 'button' : 'button is-secondary', name === 'plan.html' ? 'Open the full plan' : name);
      b.type = 'button';
      b.addEventListener('click', () => download(name, b));
      downloads.append(b);
    }
    const save = el('button', 'button is-secondary', 'Save to folder');
    save.type = 'button';
    save.id = 'save';
    save.addEventListener('click', () => saveToFolder(save));
    downloads.append(save);
    saveOverwrite = false;
    $('saved').textContent = '';

    const stats = $('stats');
    stats.replaceChildren();
    for (const [n, label] of [
      [s.keeps, 'Keep their URL'],
      [s.setting, 'With one setting'],
      [s.changes, 'Must change'],
      [s.blocked + s.drop + s.decide, 'Blocked, not carried over or to decide'],
    ]) {
      const cell = el('div', 'stats_cell');
      cell.append(el('p', 'stats_number', n), el('p', 'text-style-mono text-color-grey', label));
      stats.append(cell);
    }

    $('settings-section').hidden = !data.settings.length;
    $('settings-title').textContent = `Settings to make on the new platform · ${data.settings.length}`;
    $('settings-lead').textContent = `Make these settings on ${data.to.name}. Some let old URLs keep their address with no redirect; others are needed for the new addresses in the plan.`;
    const sentence = (t) => `${t.charAt(0).toUpperCase()}${t.slice(1)}.`;
    $('settings').replaceChildren(...data.settings.map((x) => listItem(x.text, sentence(x.effect), x.examples)));

    $('warnings-section').hidden = !data.warnings.length;
    $('warnings-title').textContent = `Check these · ${data.warnings.length}`;
    $('warnings').replaceChildren(...data.warnings.map((w) => el('li', '', w.text)));

    $('next-lead').textContent = `Import ${data.redirectFile} on ${data.to.name} (${plural(s.rows, 'row', 'rows')}), then test the redirects with redirect-map-check. Before launch, against the staging site (change the staging address, and run it in the folder that holds redirect-map.csv):`;
    $('command').textContent = data.command;
    $('copied').textContent = '';

    const chips = $('chips');
    chips.replaceChildren();
    const counts = {};
    for (const p of data.items) counts[p.outcome] = (counts[p.outcome] || 0) + 1;
    for (const [key, label] of [['all', `All ${data.items.length}`], ...Object.keys(OUTCOME).filter((k) => counts[k]).map((k) => [k, `${OUTCOME[k]} ${counts[k]}`])]) {
      const chip = el('button', 'ui_chip', label);
      chip.type = 'button';
      chip.dataset.outcome = key;
      chip.setAttribute('aria-pressed', String(key === 'all'));
      chip.addEventListener('click', () => {
        state.outcome = key;
        state.shown = PAGE;
        for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.outcome === key));
        render();
      });
      chips.append(chip);
    }

    $('notes').replaceChildren(...data.notes.map((n) => el('li', '', n)));
    $('notes-wrap').hidden = data.notes.length === 0;
    render();
    $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function row(p) {
    const tr = el('tr');
    tr.append(el('td', 'is-path', `${p.path}${p.query ? `?${p.query}` : ''}`));
    const outcome = el('td');
    outcome.append(el('span', `plan_outcome is-${p.outcome}`, OUTCOME[p.outcome] || p.outcome));
    tr.append(outcome, el('td', 'is-path', p.newPath || '–'));
    const notes = el('td');
    if (p.notes.length) notes.append(el('p', 'plan_notes', p.notes.join(' ')));
    tr.append(notes);
    return tr;
  }

  function filtered() {
    const q = state.query.toLowerCase();
    return state.data.items.filter((p) => (state.outcome === 'all' || p.outcome === state.outcome) && (!q || `${p.path}?${p.query} ${p.newPath || ''} ${p.notes.join(' ')}`.toLowerCase().includes(q)));
  }

  function render() {
    if (!state.data) return;
    const items = filtered();
    $('list').replaceChildren(...items.slice(0, state.shown).map(row));
    $('more').hidden = items.length <= state.shown;
    $('shown').textContent = items.length ? `Showing ${Math.min(items.length, state.shown)} of ${plural(items.length, 'URL', 'URLs')}` : 'No URLs match these filters.';
  }

  $('search').addEventListener('input', () => {
    state.query = $('search').value;
    state.shown = PAGE;
    render();
  });
  $('more').addEventListener('click', () => {
    state.shown += PAGE;
    render();
  });

  $('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('command').textContent);
      $('copied').textContent = 'Copied.';
    } catch {
      $('copied').textContent = 'Select the command and copy it.';
    }
  });

  // Downloads go through fetch with the token header, so no address with the token ends up
  // in the browser's history or download list.
  async function download(name, button) {
    button.disabled = true;
    try {
      const res = await get(`/api/download/${encodeURIComponent(name)}`);
      if (!res.ok) throw new Error(`Could not get ${name} (HTTP ${res.status}).`);
      const blob = await res.blob();
      const href = URL.createObjectURL(name === 'plan.html' ? new Blob([blob], { type: 'text/html' }) : blob);
      const a = document.createElement('a');
      a.href = href;
      if (name === 'plan.html') {
        a.target = '_blank';
        a.rel = 'noopener';
      } else {
        a.download = name;
      }
      document.body.append(a);
      a.click();
      a.remove();
      // The plan tab may be reloaded, so its link lives as long as this page; downloads don't need it after a minute.
      if (name !== 'plan.html') setTimeout(() => URL.revokeObjectURL(href), 60_000);
    } catch (err) {
      $('saved').textContent = err.message;
    } finally {
      button.disabled = false;
    }
  }

  let saveOverwrite = false;
  async function saveToFolder(button) {
    $('saved').textContent = 'Saving…';
    try {
      const answer = await post('/api/save', { overwrite: saveOverwrite });
      if (answer.exists) {
        saveOverwrite = true;
        button.textContent = 'Replace the saved plan';
        $('saved').textContent = `${answer.path} already has a plan. Click again to replace it.`;
        return;
      }
      $('saved').textContent = `Saved to ${answer.path}.${answer.stalePages ? ' The old-pages.json already there is from an earlier run; we kept it.' : ''}`;
      if (answer.command) $('command').textContent = answer.command;
      saveOverwrite = false;
      button.textContent = 'Save to folder';
    } catch (err) {
      $('saved').textContent = err.message;
    }
  }
})();
