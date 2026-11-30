# Changelog

## 0.2.1 (30 November 2026)

- Browser interface: an upload over the size limit now gets the "The upload is larger than … MB" message. Before, the server answered while the upload was still arriving, which reset the connection, and on macOS the browser could show a network error instead.
- The interface and the demo servers close every open connection when they stop.
- Tests: the upload-limit test could hang on macOS; the test helper now fails with a clear error instead of waiting forever, the suite has a 120-second per-test limit, and the teardown has a 15-second limit.
- Tests: two mock servers now clear their timers when a request is cancelled, so the suite no longer waits 30 seconds before exiting.
- The "Language prefixes found" note now appears: it was gated on a check that always failed for a bare path, so the note the README promises never showed.
- The default User-Agent and the package homepage now point to itcrowd.work's "For site owners" section instead of the GitHub README.
- README: documents the browser interface's ~48 MB per-file upload limit (the 64 MB cap is measured after encoding), that a chosen `--port` already in use is an error while only the default port falls back to a free one, and that a request without an `Origin` header is accepted though the token and a JSON body are still required.
- CI now runs on Windows (windows-latest, Node 22) alongside the Ubuntu matrix.

## 0.2.0 (28 November 2026)

- **Browser interface:** `npx redirect-map-plan ui` starts a local page (127.0.0.1 only) where you paste or drop the old URLs, pick the platforms (or let it suggest one, with the evidence), add the optional files, watch the plan being made, cancel it, work through every old URL by outcome, download the files and save them to a folder. Same protections as redirect-map-check's interface: a private token, host and origin checks, a strict content security policy, no local path the page names is ever read, a dropped sitemap index can only reach files dropped with it, and the temp folder never shows in what the page displays or hands over. Flags fill in the form; `--port` and `--no-open`.
- `buildPlan` takes `onPhase`, `onProgress`, `onPage`, `signal` and `confineTo`; `detectSource` takes `signal` and `confineTo`. `writePlan` takes `commandDir`.
- Needs redirect-map-check 0.2.1, which promises the `signal` and `confineTo` options this relies on.

## 0.1.0 (27 November 2026)

- First version. From Webflow, WordPress (with WooCommerce), Shopify, Wix or Other to Shopify, Webflow or custom code.
- Plan: keeps its URL / keeps it with one setting / must change / not carried over (404 or 410) / you decide, plus URLs the target platform can't take a redirect from. A settings sheet for the new platform.
- Files: the redirect file in the target's format (Shopify `Redirect from,Redirect to`, Webflow `source,target`, `old,new`), `redirect-map.csv` for redirect-map-check, `plan.html`, `plan.json`, and with `--titles` an `old-pages.json` redirect-map-check reads after launch.
- Old redirect exports are pointed straight at the final new addresses; loops are left out.
- Rules file: pin single URLs, rename prefixes.
- Every platform rule carries its status (confirmed, observed, unconfirmed), source and checked date, printed in the report.
- Without `--from`, the planner suggests a platform with its evidence and stops.
- Before release, from an independent QA review (27 Nov 2026):
  - Query-string URLs are never written as their bare path: blocked on Shopify (its help says they "might not work") and Webflow; "decide" on custom code unless pinned.
  - No chains and no dead rows: a row pointing at another row's source points at the final address; a row from an address a new page uses is blocked; duplicate sources keep the first row. Old redirects stop at pages that are still live, and the ignored ones are named.
  - Prefix renames follow through to Webflow Collections and custom paths; where the target sets the address (Shopify posts), the note says so.
  - Plain and numeric WordPress permalinks go to "decide" instead of an invented slug; so do paths with an encoded slash (%2F).
  - Shopify: blog categories go to `/blogs/{blog}/tagged/{category}`; old URLs Shopify still serves (collection-scoped products, policies, tag filters) get no row on Shopify → Shopify; rows from paths Shopify serves itself (`/search`, `/policies/…`) or that begin with a prefix its help lists (`/shop`, `/apps`, `/a/`, `/tools/`…) are blocked; trailing slashes are kept on rows.
  - Webflow: `/search`, `/401` and `/404` on a Webflow source are system pages; nested WordPress categories are flattened into one Collection; settings that would need a folder and a Collection at the same URL are flagged.
  - www and the bare domain count as one site; URLs on another host are flagged in "Check these".
  - A missing input file exits 2 with a plain message. `--titles` says how many titles it read and why it missed the rest.
  - Every confirmed rule now links to the platform's own page (a test enforces it); rules resting on third-party pages, community threads, real exports or our own tests are marked observed, and our own assumptions unconfirmed.
- The remaining Low findings of the full QA (27 Nov 2026):
  - A child sitemap that can't be read no longer suggests `--allow-partial-sitemaps` (a checker flag); the planner suggests `--sitemap` per child or `--urls`. Needs redirect-map-check 0.2.0's `partialHint`.
  - Numbers in flags are plain digits (`0x10`, `1e3` and ` 5 ` are refused); a one-value flag given twice is refused instead of silently keeping the last; `--blog-handle` needs `--to shopify` and `--posts-collection` needs `--to webflow`.
  - Shopify: rows from `/password` are blocked (shopify.dev: the store's password page is at `/password`), rule `shopify.password-page`. `/checkout` is unchanged: no Shopify source found.
  - An old redirect to a case variant of a listed URL (`/About` when `/about` is listed) is named in "Check these" instead of guessed.
  - CI actions are pinned to commit IDs (checkout v7.0.1, setup-node v7.1.0).
  - Test temp folders are removed when a test process is stopped, and folders left by a killed run are swept on the next run.
- After a live Webflow test of non-ASCII letters and spaces (27 Nov 2026):
  - Webflow old paths with letters outside ASCII or spaces are percent-encoded before escaping (`/café` → `/caf%%C3%%A9`, `/a b` → `/a%%20b`). Webflow refuses them on import as they are and matches the encoded form. Rule `webflow.encoded-characters`.
  - `webflow.import-replaces` adds what the test showed: the import replaced the earlier rows, and Webflow imported the valid rows and listed the others in an error file.
- After a second QA round (27 Nov 2026):
  - Webflow: old paths in the redirect file are escaped as Webflow's help asks (`%-`, `%?`, `%=`…), tested on a Webflow site on 27 Nov 2026 (hyphens and queries match exactly once escaped). Pinned query URLs get rows again; the hyphen warning is gone, since the hyphen problem came from unescaped paths. Old URLs with a trailing slash get one "Check these" line about Webflow's extra hop.
  - Numeric WordPress permalinks go to "decide" even when a sitemap file lists them.
  - Shopify: rule sources re-pointed to the pages that hold the quoted words (standard paths from shopify.dev's Hydrogen routing table; account paths from Liquid's `routes`); the reserved folders `/a/`, `/community/` and `/tools/` block only what's under them; account paths are blocked.
  - An old redirect to a page that can't take a row itself still follows the page to its new address; a pin to a page the plan drops is flagged; a prefix rename the target can't apply says so; site files (robots.txt, sitemaps, favicon) are skipped; encoded `?` and `#` go to "decide".
  - `--titles` tells robots.txt, the private-network guard and failed robots.txt fetches apart. A folder given as an input file exits 2.
- After a third QA round (27 Nov 2026):
  - `--old-redirects` from a Webflow export: escaped old paths (`/old%-page`, `/%?p%=1`) are read back as plain URLs, so they're never escaped twice and a live page's escaped form is recognised; pattern rows (`/blog/(.*)`) are named instead of being written as literal rows.
  - The Webflow trailing-slash line says the extra hop "may" happen: we saw where `/path/` ended, not how many hops it took.
  - ads.txt and llms.txt are skipped as site files.
- After the full pre-release QA (27 Nov 2026):
  - Requires Node.js 22 or newer (Node.js 20 reached end of life on 30 April 2026); CI tests Node 22, 24 and 26.
  - The public API is `buildPlan`, `writePlan` and `PLATFORMS`; a test keeps it in step with the README.
  - The homepage, `--help` and the User-Agent link to the README, which has a "For site owners" section (what the tool fetches, how to block it, who to contact).
  - Old redirects get the same guards as old URLs: encoded `/`, `?` or `#`, control characters and very long paths are left out with a note, never written as broken rows; exact repeats are one row; sources that differ only by a trailing slash give one row.
  - Rules-file pins must be a path from the root or an http(s) URL; bad ones are named with their file line and ignored; repeated pins are named; `from,to` and `source,target` headers are read as headers.
  - No colour when the output isn't a terminal or `NO_COLOR` is set; control characters in URLs are shown as `\uXXXX`.
  - WordPress sitemap file names are recognised in Windows paths.
  - plan.html lists every blocked row, old redirects included.
  - The printed redirect-map-check command quotes paths with spaces; a run removes redirect files left for another target in its folder (and says when an old-pages.json is from an earlier run).
  - Exit codes are documented; a file that isn't valid CSV exits 2. Detection uses `--timeout` and `--concurrency`. The README now says sitemaps you name are fetched directly; robots.txt applies to page fetches.
