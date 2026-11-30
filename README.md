# redirect-map-plan

Plan a website migration's redirect map **before** the move. Give it the old site's sitemap and say where the site is going: it works out, with the new platform's own URL rules, which old URLs keep their address, which keep it with one setting, and which must change. Then it writes the redirect file in the new platform's import format, and a map you can test with [redirect-map-check](https://github.com/itcrowd-work/redirect-map-check).

```bash
npx redirect-map-plan --sitemap https://www.example.com/sitemap.xml --from webflow --to shopify
```

Or in your browser:

```bash
npx redirect-map-plan ui
```

Free and open source (MIT), from [ITCrowd](https://itcrowd.work). It runs on your computer: nothing is uploaded anywhere. Node.js 22 or newer; no third-party dependencies (it uses redirect-map-check, our own package, to read sitemaps and fetch pages).

## Why we built it

Every platform has its own URL rules. Shopify puts pages under `/pages/` and blog posts under `/blogs/{blog}/`; Webflow gives a CMS item one slug under its Collection; WordPress puts dates or categories in post URLs. Moving between them, most old URLs can't stay where they are, and working out each new address by hand is where redirects go wrong. This tool writes those rules down, with a source for each, and applies them to every URL.

## What you get

| File | What it's for |
|---|---|
| `plan.html` | The plan: what keeps its URL, what keeps it with one setting, what must change, what isn't carried over and what you need to decide. A **settings sheet** for the new platform. Every platform rule the plan used, with its source, its status and when we checked it. |
| `shopify-redirects.csv` / `webflow-redirects.csv` / `redirects.csv` | The redirect file in the new platform's format: `Redirect from,Redirect to` for Shopify, `source,target` for Webflow, `old,new` for custom code. One row per URL. |
| `redirect-map.csv` | The same redirects with the old URLs in full, for `redirect-map-check --map`. |
| `plan.json` | Everything above, for your own scripts. |
| `old-pages.json` | With `--titles`: each old page's title and H1, in the format `redirect-map-check --snapshot` reads after launch, when the old pages are gone. |

## Platforms

| From | To |
|---|---|
| Webflow, WordPress (with or without WooCommerce), Shopify, Wix, Other (URL patterns only) | Shopify, Webflow, custom code (Next.js, Astro, any host) |

Any source works with any target. WordPress and Wix as targets and multilingual sites (Webflow Localization, Shopify Markets, WPML) come later. With language prefixes in the URLs (`/fr/…`), the plan says so and treats them as ordinary paths.

If you leave out `--from`, the planner reads the URLs, tells you which platform they look like and why (for example "12 URLs under /products/"), and stops. A wrong source platform makes a wrong plan, so it waits for you to say.

### How sure each rule is

Platforms change their URL rules without notice, so every rule the planner applies carries three things, and the report prints them:

- **Status.** *Confirmed*: the platform's own documentation says it. *Observed*: we saw it in a real export, a real test or a dated third-party source, not in the platform's docs. *Unconfirmed*: our assumption, labelled wherever it's used.
- **Source**: the page or test it comes from.
- **Checked**: the date we last checked it.

A few rules worth knowing before you plan:

- **Shopify**: pages are one level deep, `/pages/{handle}` (observed; community answers, not Shopify's docs). A folder like `/team/{name}` becomes `/pages/team-{name}`. Shopify's metaobject web pages do give nested URLs, `/pages/{url handle}/{entry}` (confirmed), but they take a definition, entries and a theme template, so the plan mentions them as an option rather than writing them. Shopify's help lists paths it can't redirect: its fixed paths (`/products`, `/collections`, `/collections/all`), anything that begins with `/apps`, `/application`, `/cart`, `/carts`, `/orders`, `/services` or `/shop`, and its reserved `/a/`, `/community/` and `/tools/` folders. The plan blocks those rows and says so; that's what the help page says, and we haven't tried it on a store, so test one if it matters (`/services/{page}` is a common shape it covers). It also blocks rows from paths Shopify answers itself (`/search`, `/cart`, `/policies/…`, `/account/…`, and `/password`, where shopify.dev says the store's password page lives). `/checkout` isn't blocked: we found no Shopify page saying Shopify serves it, so it's planned like any page. That includes a WooCommerce shop base (`/shop/{product}`): those old URLs need handling before Shopify, at your DNS or a proxy. Shopify also says redirects from URLs with a query string "might not work as expected", so `/?p=123` gets no row. Posts go to the default blog, `/blogs/news/` (the blog is confirmed, its handle `news` observed); use `--blog-handle` if yours differs. Shopify blogs have no categories, so old blog categories go to the blog's tag filter, `/blogs/news/tagged/{category}`: tag the posts to match.
- **Webflow**: a CMS item has one slug under its Collection, so old URLs at `/{folder}/{slug}` keep their address once the Collection URL matches the folder, and that's a line on the settings sheet. A Collection template page can also sit in a folder. Dates or categories in old post URLs can't be kept. Webflow's help says an old path must escape `%`, `-`, `&`, `*`, `(`, `)`, `=`, `_`, `+` and `?` with a `%` (its query example is `%?category%=food`), so the Webflow file writes `/old-page` as `/old%-page` and `/?p=123` as `/%?p%=123`; `redirect-map.csv` keeps the plain URLs. We tested it on a Webflow site on 27 Nov 2026: the row `/rmp%-esc` redirected `/rmp-esc` and not `/rmpesc`, and the row `/%?rmpq%=1` redirected `/?rmpq=1` but not `/?rmpq=2` or `/?rmpq=1&x=2`. The day before, with the paths **not** escaped, Webflow had matched with the hyphens removed and ignored the query string, so the escaping isn't optional. Letters outside ASCII and spaces are written percent-encoded, then escaped: `/café` becomes `/caf%%C3%%A9` and `/a b` becomes `/a%%20b`. In a second test that evening, Webflow refused `/rmp%-café1`, `/rmp%-a b` and `/rmp%-șantier` on import ("Invalid redirect source"), while the encoded rows redirected `/rmp-caf%C3%A92` (with upper- or lowercase hex, and with a trailing slash) and `/rmp-a%20c`. They didn't match é typed as e plus a combining accent, capital É, or plain e. In a query, the encoded form matched only uppercase hex, the form browsers send; the planner keeps a query exactly as the old site listed it. The planner writes one row per URL, never pattern rows. A query URL only gets a row when you pin it, since its address alone doesn't say where it should go. Webflow answers `/path/` with a redirect to `/path` (observed), so an old URL with a trailing slash that moves may take two hops (we saw where it ended, not how many hops it took); the plan says so in "Check these", and redirect-map-check on staging shows each hop. Importing a redirects CSV replaces all existing redirects (Webflow's help says so, and our test site lost its earlier test rows), so add any redirects you want to keep to the file first; Webflow recommends 1,000 redirects at most.
- **WordPress**: post or page? With "Post name" permalinks both sit at `/{slug}/`, so the planner uses the sitemap file a URL came from (`wp-sitemap-posts-post-1.xml`, Yoast's `post-sitemap.xml`…). Give it the sitemap index, not just a URL list, and it can tell them apart. WooCommerce's default bases (`/product/`, `/product-category/`, `/product-tag/`, a shop base) are read too. Plain and numeric permalinks (`/?p=123`, `/archives/123`) carry the post's ID, not its slug, so they go to "You decide": pin them in a rules file.
- **Custom code**: every path can keep its address (an assumption about your build, labelled as one). A URL with a query string goes to "You decide": a site that routes by path would answer it with the page at its path, often the homepage.
- **Pages Shopify and Webflow don't have**: pagination, feeds, tag, author and date archives, attachment pages. For those targets the plan doesn't write one redirect each (custom code can keep them); for deleted pages Google says to "make sure that your web server returns either a 404 (Not Found) or 410 (Gone) HTTP status code".

## Worked example

`npm run demo` plans two made-up migrations for Harbor & Pine, a small furniture shop, and tests each plan with redirect-map-check against a stand-in new site that serves exactly what the plan says.

```
redirect-map-plan  WordPress → Webflow, 7 old URLs

  ✔ 2 keep their URL   ◆ 2 with one setting   ▲ 3 must change

  Settings to make:
    • Set the Collection URL of the Blog Posts Collection to "blog" (needed for 3 new addresses)
    • Set the Collection URL of the Categories Collection to "category" (2 URLs keep their address)

  Check these:
    ! 3 redirect rows come from old URLs that end in a slash. Webflow redirects /path/ to /path, so these may take two hops (/path/ → /path → new address), which redirect-map-check would report as a chain. Run it against staging to see.
    ! "New imports overwrite all existing redirects" (in our 27 Nov 2026 test the earlier rows stopped working after the import), and the help says a file with an invalid redirect will fail. In that test Webflow imported the valid rows and returned a file listing the others ("Invalid redirect source"). The file can be up to 16 MB.

  Redirects: demo-output/journal/webflow-redirects.csv (3 rows)
  Plan:      demo-output/journal/plan.html
  For redirect-map-check: demo-output/journal/redirect-map.csv
  Old pages: demo-output/journal/old-pages.json (keep it: pass it to redirect-map-check --snapshot after launch)

  Next, test the redirects on staging:
    npx redirect-map-check --sitemap http://127.0.0.1:…/wp-sitemap.xml --map demo-output/journal/redirect-map.csv --base https://staging.example.com
```

The dated posts (`/2024/05/oiling-a-pine-table/`) move to `/blog/oiling-a-pine-table`; the categories keep `/category/{slug}` with one Collection setting. The shop's Webflow → Shopify plan sends `/team/marta-oak` to `/pages/team-marta-oak`, `/journal/{post}` to `/blogs/news/{post}`, `/product/{slug}` to `/products/{slug}`, and points two older Webflow redirects straight at their final addresses. redirect-map-check then finds no errors and no warnings on either stand-in site. The stand-ins only prove the two tools fit together: they aren't Shopify or Webflow. In particular they match redirects by the plain old path and in one hop, so they don't model Webflow's `%` escapes or its `/path/` → `/path` redirect; on a real Webflow staging site, check the slashed WordPress posts in this example for an extra hop.

## Options

```
Old URLs (at least one)
  --sitemap <url|file>     Old sitemap or sitemap index (repeatable; .xml or .xml.gz).
  --urls <url|file>        A list of old URLs, one per line (repeatable).
  --old-redirects <file>   The old platform's redirect export (Webflow "source,target",
                           Shopify "Redirect from,Redirect to", or any old,new CSV).
  --old-base <url>         The old site's address, when the list holds paths only.

Platforms
  --from <platform>        webflow, wordpress, shopify, wix, other
  --to <platform>          shopify, webflow, custom

Plan settings
  --rules <file>           CSV: "old,new" rows pin single URLs; rows where both end in "/"
                           rename a prefix (e.g. /blog/,/journal/).
  --blog-handle <handle>   Shopify target: the blog handle (default news).
  --posts-collection <s>   Webflow target: the blog posts Collection URL (default blog).
  --titles                 Fetch each old page's title and H1 and write old-pages.json.

Fetching (sitemaps, --titles)
  --concurrency <n>  --delay <ms>  --timeout <ms>  --user-agent <text>
  --ignore-robots          Don't follow robots.txt (only for sites you own).
  --allow-private-network  Allow requests to private network addresses you didn't name.

Output
  --out <dir>  --limit <n>  --no-color  -q  -h  -v

Browser interface (redirect-map-plan ui)
  --port <n>   --no-open   (any flag above fills in the form)
```

**Old redirects.** Your old platform probably has redirects already (from earlier renames). Pass its export with `--old-redirects`: each old source gets a row pointing straight at the final new address. An old redirect from a page that's still live is ignored and named (it never fired: the page wins), and so are redirects that loop. An old redirect whose target matches a listed old URL only when upper and lower case are ignored (`/case → /About`, with `/about` in your list) is planned for the address as written and named in "Check these": whether the old site served one page at both, we can't tell. A Webflow export holds its old paths escaped (`/old%-page`), so with `--from webflow` they're read back as plain URLs; its pattern rows (`/blog/(.*)`) can't be carried over one URL at a time, so they're named instead: add the URLs they caught to `--urls` to plan them.

**No chains, no dead rows.** After placing everything, the plan checks the redirect file as a whole: a row whose target is another row's source points straight at the final address instead; a row whose source is the address of a page on the new site is blocked, because the page wins there (both Shopify and Webflow say so); and two old URLs that would give the same source keep only the first row. Each case is named in the plan, and so is a pin whose target is a page the plan doesn't carry over. A test checks that no row in a generated file points at another row's source. That's the file: on Webflow, an old URL with a trailing slash may still take an extra hop of Webflow's own before the row applies (see Platforms).

**Rules file.** Where the plan can't know what you want (a page you're renaming, a numeric permalink), pin it:

```csv
old,new
/about-us,/pages/our-story
/archives/77,/blogs/news/oiling-a-pine-table
/blog/,/journal/
```

A row where both values end in `/` renames a prefix. Where the target sets that part of the address itself (Shopify posts always go under `/blogs/{blog handle}/`), the plan says the rename can't apply and points to the option that can. Pinned rows still go through the target's checks, so a pin from a query-string URL such as `/?p=123` only gives a row on custom code: Shopify and Webflow can't take one.

## In your browser

```bash
npx redirect-map-plan ui
```

This starts a page on your computer (only on `127.0.0.1`) and opens it. In the page you:

- paste the old sitemap's address, or drop a saved sitemap or a list of URLs;
- pick From and To. Not sure where the old site runs? Choose "Not sure, suggest one": the page shows which platform the URLs look like, and why, and waits for you to pick, as the command line does;
- optionally drop the old platform's redirect export and a rules file, and tick "Read each old page's title" for `old-pages.json`.

While it runs you see each step, and with titles each page as it's read; Cancel stops it. Then you get the counts, the settings to make on the new platform, "Check these", every old URL with a filter by outcome, the files to download (`plan.html` opens in a new tab), "Save to folder" (`./redirect-plan`, or `--out`), and the redirect-map-check command to run next.

Flags fill in the form: `npx redirect-map-plan ui --sitemap old-sitemap.xml --from webflow --to shopify`. A local file named on the command line stays on your side; the page only learns its name. `--port` picks the port (default 47471; redirect-map-check's interface uses 47470, so both can run at once) and `--no-open` just prints the address. A `--port` you set that is already taken exits with an error; only the default port falls back to a free one.

The page is as careful as redirect-map-check's: it only answers on `127.0.0.1` with the private token from the address printed in the terminal, refuses requests from other sites, never reads a file on your computer that the page names (only files you drop, or name on the command line, and a dropped sitemap index can only reach files dropped with it), and keeps its temp folder out of everything it shows or hands over. Files you drop go to a temp folder that's removed after the plan. Each dropped file can be up to about 48 MB: the 64 MB limit is measured after the file is encoded for upload, which adds roughly a third. A request without an `Origin` header is accepted, but the private token and a JSON body are still required.

## Then check it

The plan is half the job. Import the redirect file on the new platform's staging site, then:

```bash
npx redirect-map-check --sitemap https://www.example.com/sitemap.xml --map redirect-plan/redirect-map.csv --base https://staging.example.com
```

redirect-map-check follows every old URL through the staging site and reports 404s, chains, loops, temporary redirects and redirects that land on an unrelated page. After launch, run it again without `--base`, with `--snapshot redirect-plan/old-pages.json` if you used `--titles`.

## Polite by default

Reading sitemaps and, with `--titles`, old pages: a few requests at a time, a pause between requests to each site, and a User-Agent that names the tool and links to [For site owners](#for-site-owners). With `--titles`, robots.txt is followed for every page (including Crawl-delay); the sitemaps you name are fetched directly, since you asked for them. It refuses to follow redirects into private network addresses you didn't name. All of this is redirect-map-check's fetcher, shared between the two tools.

## For site owners

If you found `redirect-map-plan` in your server logs: someone ran this tool to plan a website migration, usually their own site's move to a new platform.

- **What it fetches:** the sitemap files it was given, and with `--titles`, each page listed in them once, to read its title and main heading. Nothing else, no forms, no logins.
- **How fast:** a few requests at a time, with a pause between requests to the same site.
- **robots.txt:** followed for page fetches, including `Crawl-delay`. To block page fetches:

  ```
  User-agent: redirect-map-plan
  Disallow: /
  ```

  The sitemap files the person named are still fetched once, because they asked for those files directly.
- **Where it runs:** on the computer of the person who ran it. We (ITCrowd) don't run it against your site and don't receive what it reads.
- **Contact:** hello@itcrowd.work.

## What it doesn't do

- It doesn't log in to Shopify or Webflow or import anything: you import the file.
- It plans one language. Multilingual sites come later.
- It can't know your intent: it places URLs by their shape and the platform's rules. Read the "You decide" list, and the collisions in "Check these".
- How Webflow turns non-Latin letters into URL characters isn't documented; ours is an approximation. That Shopify's import accepts exactly the export's two columns is still unconfirmed until you import it (Shopify suggests its own sample file as a template).

## Exit codes

- `0`: the plan was written (whatever it found).
- `1`: something failed while running: a sitemap or file couldn't be fetched or read, or the plan couldn't be written.
- `2`: a usage or input problem: an unknown or missing option, a one-value option given twice, a number that isn't plain digits, a setting for another target (`--blog-handle` without `--to shopify`, `--posts-collection` without `--to webflow`), a missing file, no URLs, a file that isn't valid CSV, or no `--from`.

## As a library

The package exports three things: `buildPlan`, `writePlan` and `PLATFORMS`. Anything else is internal and may change.

```js
import { buildPlan, writePlan, PLATFORMS } from 'redirect-map-plan';

const plan = await buildPlan({
  sitemaps: ['https://www.example.com/sitemap.xml'],
  from: 'wordpress',
  to: 'webflow',
});
console.log(plan.summary, plan.settings);
await writePlan(plan, 'redirect-plan');

// Every platform with its rules (status, source and checked date):
for (const r of Object.values(PLATFORMS.webflow.rules)) console.log(r.id, r.status, r.source.url);
```

`buildPlan` takes the same options as the command line, in camelCase (`sitemaps`, `urlLists`, `oldRedirects`, `rulesFile`, `from`, `to`, `blogHandle`, `postsCollection`, `titles`, `limit`, …) and returns the plan that `plan.json` holds. For an interface it also takes:

- `onPhase(name, detail)`: called at each step: `read`, `place` (`detail.urls`), `old-redirects`, `titles` (`detail.pages`);
- `onProgress(done, total)` and `onPage({ url, title, status })` while titles are read;
- `signal`, an AbortSignal: once it fires, the plan stops with an error whose `code` is `ECANCELLED`;
- `confineTo`, a folder: a local sitemap index inside it may only point at local files inside it (for files someone dropped into a folder of yours).

`writePlan(plan, folder, { commandDir })` writes the files and returns their paths. `commandDir` is the folder the printed redirect-map-check command names for `redirect-map.csv` (default: the folder written to).

## Development

```bash
npm install
npm test        # node --test
npm run demo    # the worked example above
```

Platform rules live in `src/platforms/<platform>.js`, each with its status, source and checked date; a test fails if a rule is missing any of them.

## Licence

MIT, © 2026 ITCrowd. Fonts in the report (from redirect-map-check): Geist and IBM Plex Mono, SIL Open Font License 1.1.
