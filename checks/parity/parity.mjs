#!/usr/bin/env node
// Compares the live site against a local static build directory.
// Usage: node checks/parity/parity.mjs <distDir> [options]   (see --help)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import {
  canonBlocks,
  checkHeadingAnchors,
  compareBlocks,
  extractHome,
  extractPost,
  feedEscapingProblems,
  parseFeed,
  parseSitemap,
  SITE_ORIGIN
} from './lib.mjs';

const EXTRA_PATHS = [
  '/',
  '/feed.xml',
  '/robots.txt',
  '/favicon.ico',
  '/headshot.png',
  '/supervirus/index.html'
];
const BYTE_COMPARED = [
  '/favicon.ico',
  '/headshot.png',
  '/supervirus/index.html'
];
// public/ files that the site generates at build time (covered by their own checks)
const GENERATED_PUBLIC = new Set(['feed.xml', 'sitemap.xml', 'robots.txt']);
// public/ files that configure the Cloudflare host rather than being served (checked by check:deployed)
const HOST_CONFIG_PUBLIC = new Set(['_redirects']);
// Dropped from the site on purpose: must not be compared and must not be in dist.
const DROPPED_DIRS = ['sylvershine'];
const REMOVED_ANALYTICS = [/GTM-MNR86CN/, /googletagmanager/i];
// Cloudflare Web Analytics replaced GTM; the build adds its beacon to every site page.
const WEB_ANALYTICS_BEACON =
  'src="https://static.cloudflareinsights.com/beacon.min.js"';
// Static pages copied from public/ that don't use the site layout.
const NON_LAYOUT_HTML_DIRS = ['supervirus'];
// Live renders dates in UTC; the new build renders them in the author's
// timezone (US Eastern) on purpose. Posts published in the US evening move back
// a day. Listed explicitly so any other date change still fails.
const INTENTIONAL_DATE_CHANGES = new Map([
  [
    'adapting-my-rust-terminal-ui-game-to-run-in-the-browser',
    { live: '2026 April 27', new: '2026 April 26' }
  ],
  [
    'a-small-app-i-made-to-track-weightlifting-goals',
    { live: '2023 June 26', new: '2023 June 25' }
  ]
]);
function datesMatch(slug, liveDate, newDate) {
  const change = INTENTIONAL_DATE_CHANGES.get(slug);
  if (change && liveDate === change.live) return newDate === change.new;
  return liveDate === newDate;
}

const HELP = `Usage: node checks/parity/parity.mjs <distDir> [options]

  --live <url>          Reference site (default ${SITE_ORIGIN})
  --live-dir <dir>      Use a snapshot dir (from snapshot-live.mjs) instead of the network.
                        Frozen reference: removes Discourse drift from the comparison.
  --public <dir>        Repo public/ dir; used only to ENUMERATE static files. Each is fetched
                        from live (or --live-dir) and must exist in dist byte-identical
                        (default: ./public relative to cwd if present)
  --allow-text-drift    Downgrade body/excerpt differences that are text-only (same tag
                        skeleton) from FAIL to WARN. Use when posts were edited on Discourse.
  --only <slug>         Only check this post (repeatable)
  -h, --help
Exit code: 1 if any FAIL, 2 on usage/infrastructure error, else 0.`;

// ------------------------------------------------------------------ args
const args = process.argv.slice(2);
const opt = {
  liveUrl: SITE_ORIGIN,
  liveDir: null,
  publicDir: null,
  allowTextDrift: false,
  only: [],
  dist: null
};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-h' || a === '--help') {
    console.log(HELP);
    process.exit(0);
  } else if (a === '--live') opt.liveUrl = args[++i].replace(/\/$/, '');
  else if (a === '--live-dir') opt.liveDir = path.resolve(args[++i]);
  else if (a === '--public') opt.publicDir = path.resolve(args[++i]);
  else if (a === '--allow-text-drift') opt.allowTextDrift = true;
  else if (a === '--only') opt.only.push(args[++i]);
  else if (a.startsWith('-')) {
    console.error(`Unknown option ${a}\n${HELP}`);
    process.exit(2);
  } else opt.dist = path.resolve(a);
}
if (!opt.dist || !existsSync(opt.dist) || !statSync(opt.dist).isDirectory()) {
  console.error(
    `dist directory missing or not a directory: ${opt.dist}\n${HELP}`
  );
  process.exit(2);
}
opt.publicDir ??= existsSync('public') ? path.resolve('public') : null;

// ------------------------------------------------------------------ report
const results = []; // {scope, severity, message, detail[]}
const report = (scope, severity, message, detail = []) =>
  results.push({ scope, severity, message, detail });
const fail = (scope, m, d) => report(scope, 'FAIL', m, d);
const warn = (scope, m, d) => report(scope, 'WARN', m, d);
const info = (scope, m, d) => report(scope, 'INFO', m, d);
const driftSeverity = (cmp) =>
  cmp.textOnly && opt.allowTextDrift ? 'WARN' : 'FAIL';
let checksRun = 0;
const pass = () => {
  checksRun++;
};

// ------------------------------------------------------------------ sources
/** Map a URL pathname to candidate files a static host would serve. */
function candidateFiles(root, pathname) {
  let p;
  try {
    p = decodeURIComponent(pathname);
  } catch {
    return [];
  }
  if (p.includes('\0') || p.split('/').includes('..')) return [];
  const rel = p.replace(/^\/+/, '');
  let rels;
  if (rel === '' || rel.endsWith('/')) rels = [`${rel}index.html`];
  else if (
    /\.(html|xml|txt|ico|png|jpe?g|gif|svg|webp|js|mjs|css|json|wasm|map)$/i.test(
      rel
    )
  )
    rels = [rel];
  else rels = [`${rel}.html`, `${rel}/index.html`];
  return rels
    .map((r) => path.resolve(root, r))
    .filter((f) => f.startsWith(root + path.sep));
}

async function getLive(pathname) {
  if (opt.liveDir) {
    const file = candidateFiles(opt.liveDir, pathname).find(
      (f) => existsSync(f) && statSync(f).isFile()
    );
    return file
      ? { status: 200, body: readFileSync(file) }
      : { status: 404, body: Buffer.alloc(0) };
  }
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(opt.liveUrl + pathname, {
        signal: AbortSignal.timeout(30000)
      });
      return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  throw new Error(`fetching ${pathname}: ${lastErr}`);
}

function getNew(pathname) {
  const cands = candidateFiles(opt.dist, pathname);
  const found = cands.filter((f) => existsSync(f) && statSync(f).isFile());
  if (found.length === 0)
    return {
      file: null,
      tried: cands.map((c) => path.relative(opt.dist, c)),
      body: null
    };
  return {
    file: found[0],
    layouts: found.length,
    body: readFileSync(found[0])
  };
}

const sha = (buf) =>
  createHash('sha256').update(buf).digest('hex').slice(0, 16);
const slugOf = (urlOrPath) => {
  const p = urlOrPath.startsWith('http')
    ? new URL(urlOrPath).pathname
    : urlOrPath;
  const m = p.match(/^\/posts\/([^/#?]+)\/?$/);
  return m ? m[1] : null;
};
const normPath = (u) =>
  (u.startsWith('http') ? new URL(u).pathname : u).replace(/\/+$/, '') || '/';

async function mapPool(items, n, fn) {
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) await fn(items[next++]);
    })
  );
}

// ------------------------------------------------------------------ checks
function compareHeads(scope, live, nw) {
  for (const key of Object.keys(live.head)) {
    const a = JSON.stringify(live.head[key]);
    const b = JSON.stringify(nw.head[key]);
    if (a === b) pass();
    else fail(scope, `<head> ${key} differs`, [`live: ${a}`, `new:  ${b}`]);
  }
  if (JSON.stringify(live.nav) === JSON.stringify(nw.nav)) pass();
  else
    fail(scope, 'nav links differ', [
      `live: ${JSON.stringify(live.nav)}`,
      `new:  ${JSON.stringify(nw.nav)}`
    ]);
}

function checkPost(url, liveHtml, newHtml) {
  const slug = slugOf(url);
  const scope = `/posts/${slug}`;
  const L = extractPost(liveHtml);
  const N = extractPost(newHtml);
  L.problems.forEach((p) => warn(scope, `live page extraction: ${p}`));
  N.problems.forEach((p) => fail(scope, `new page extraction: ${p}`));
  if (!L.container || !N.container) return;

  compareHeads(scope, L, N);
  for (const [k, a, b, same] of [
    ['h1 title', L.h1, N.h1, L.h1 === N.h1],
    ['post date', L.date, N.date, datesMatch(slug, L.date, N.date)]
  ]) {
    if (same) pass();
    else
      fail(scope, `${k} differs`, [
        `live: ${JSON.stringify(a)}`,
        `new:  ${JSON.stringify(b)}`
      ]);
  }
  if (N.hasCommentsDiv) pass();
  else
    fail(
      scope,
      'missing <div id="discourse-comments"> (Discourse embed mount point)'
    );

  // Body: heading id/anchor stripped on both sides here; asserted separately below.
  const bodyOpts = { stripHeadingAnchors: true };
  const lb = canonBlocks(L.container, bodyOpts);
  const nb = canonBlocks(N.container, bodyOpts);
  const cmp = compareBlocks(
    lb,
    nb,
    canonBlocks(L.container, { ...bodyOpts, dropText: true }),
    canonBlocks(N.container, { ...bodyOpts, dropText: true })
  );
  if (cmp.equal) pass();
  else {
    const kind = cmp.textOnly
      ? 'TEXT-ONLY change (same tag structure): likely a Discourse edit between builds, verify on Discourse'
      : 'STRUCTURAL change: likely a migration bug (unless the post was restructured on Discourse)';
    report(
      scope,
      driftSeverity(cmp),
      `post body differs (${lb.length} live blocks vs ${nb.length} new) - ${kind}`,
      cmp.lines
    );
  }

  const anchors = checkHeadingAnchors(N.$, N.container, slug);
  if (anchors.problems.length === 0) pass();
  else fail(scope, 'heading anchors wrong in new build', anchors.problems);
  anchors.warnings.forEach((w) => warn(scope, w));
  const liveAnchored = L.$(L.container).find('a.heading-anchor').length;
  if (liveAnchored)
    info(
      scope,
      `live HTML already contains ${liveAnchored} heading anchors (expected 0)`
    );
}

function checkHome(liveHtml, newHtml) {
  const scope = '/';
  const L = extractHome(liveHtml);
  const N = extractHome(newHtml);
  L.problems.forEach((p) => warn(scope, `live page extraction: ${p}`));
  N.problems.forEach((p) => fail(scope, `new page extraction: ${p}`));
  compareHeads(scope, L, N);

  const liveByHref = new Map(L.items.map((i) => [i.href, i]));
  const newByHref = new Map(N.items.map((i) => [i.href, i]));
  for (const [h, it] of liveByHref)
    if (!newByHref.has(h))
      fail(
        scope,
        `post missing from new home page (or href form changed): ${h} ("${it.title}")`
      );
  for (const [h, it] of newByHref)
    if (!liveByHref.has(h))
      warn(
        scope,
        `post only on new home page (published since live build, or href form changed): ${h} ("${it.title}")`
      );
  const common = L.items
    .filter((i) => newByHref.has(i.href))
    .map((i) => i.href);
  const newOrder = N.items
    .filter((i) => liveByHref.has(i.href))
    .map((i) => i.href);
  if (common.join('\n') === newOrder.join('\n')) pass();
  else
    fail(scope, 'post order differs', [
      `live: ${common.join(', ')}`,
      `new:  ${newOrder.join(', ')}`
    ]);

  for (const [h, li] of liveByHref) {
    const ni = newByHref.get(h);
    if (!ni) continue;
    const s = `/ [${h}]`;
    if (li.title !== ni.title)
      fail(s, 'title differs', [`live: ${li.title}`, `new:  ${ni.title}`]);
    else pass();
    if (!datesMatch(slugOf(h), li.date, ni.date))
      fail(
        s,
        'date differs (new build formats dates in US Eastern; see INTENTIONAL_DATE_CHANGES)',
        [`live: ${li.date}`, `new:  ${ni.date}`]
      );
    else pass();
    const cmp = compareBlocks(
      li.excerptBlocks,
      ni.excerptBlocks,
      li.excerptSkeleton,
      ni.excerptSkeleton
    );
    if (cmp.equal) pass();
    else
      report(
        s,
        driftSeverity(cmp),
        `excerpt differs${cmp.textOnly ? ' (text-only: likely Discourse edit)' : ' (STRUCTURAL)'}`,
        cmp.lines
      );
  }
}

function checkFeed(liveXml, newXml) {
  const scope = '/feed.xml';
  const L = parseFeed(liveXml);
  const N = parseFeed(newXml);
  feedEscapingProblems(newXml).forEach((p) =>
    fail(scope, `new feed is not well-formed XML text: ${p}`)
  );
  feedEscapingProblems(liveXml).forEach((p) =>
    info(scope, `(live feed already has this defect; new must fix) ${p}`)
  );
  try {
    execFileSync('xmllint', ['--noout', '-'], {
      input: newXml,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    pass();
  } catch (e) {
    if (e.code === 'ENOENT')
      info(
        scope,
        'xmllint not installed; skipped strict XML validation of new feed'
      );
    else
      fail(
        scope,
        'xmllint rejects new feed',
        String(e.stderr || e.message)
          .split('\n')
          .slice(0, 5)
      );
  }

  for (const k of ['title', 'description', 'link', 'language']) {
    if (L.channel[k] === N.channel[k]) pass();
    else
      fail(scope, `channel ${k} differs`, [
        `live: ${L.channel[k]}`,
        `new:  ${N.channel[k]}`
      ]);
  }
  // Intentional change: atom:link self href now points at the feed itself.
  const wantAtom = `${SITE_ORIGIN}/feed.xml`;
  if (N.channel.atomHref === wantAtom) pass();
  else
    fail(scope, `atom:link href should be ${wantAtom}`, [
      `new: ${N.channel.atomHref}`
    ]);
  if (L.channel.atomHref !== SITE_ORIGIN)
    info(
      scope,
      `live atom:link href was ${L.channel.atomHref} (expected ${SITE_ORIGIN})`
    );
  if (
    N.channel.atomRel === L.channel.atomRel &&
    N.channel.atomType === L.channel.atomType
  )
    pass();
  else
    fail(scope, 'atom:link rel/type differ', [
      `live: ${L.channel.atomRel} ${L.channel.atomType}`,
      `new: ${N.channel.atomRel} ${N.channel.atomType}`
    ]);
  if (L.channel.lastBuildDate !== N.channel.lastBuildDate) {
    info(scope, 'lastBuildDate differs (expected if any post was edited)', [
      `live: ${L.channel.lastBuildDate}`,
      `new:  ${N.channel.lastBuildDate}`
    ]);
  }

  const liveBy = new Map(L.items.map((i) => [i.guid, i]));
  const newBy = new Map(N.items.map((i) => [i.guid, i]));
  if (newBy.size !== N.items.length) fail(scope, 'duplicate guids in new feed');
  for (const [g, it] of liveBy)
    if (!newBy.has(g))
      fail(scope, `item missing from new feed (guid must be identical): ${g}`, [
        `title: ${it.title}`
      ]);
  for (const [g, it] of newBy)
    if (!liveBy.has(g))
      warn(scope, `item only in new feed (published since live build?): ${g}`, [
        `title: ${it.title}`
      ]);
  const lo = L.items.map((i) => i.guid).filter((g) => newBy.has(g));
  const no = N.items.map((i) => i.guid).filter((g) => liveBy.has(g));
  if (lo.join('\n') === no.join('\n')) pass();
  else
    fail(scope, 'item order differs', [
      `live: ${lo.join(', ')}`,
      `new:  ${no.join(', ')}`
    ]);

  // content:encoded: ignore hljs markup so a highlighter change cannot masquerade
  // as a feed regression (Next's feed carries unhighlighted cooked HTML).
  const encOpts = { unwrapHljs: true };
  for (const [g, li] of liveBy) {
    const ni = newBy.get(g);
    if (!ni) continue;
    const s = `/feed.xml [${slugOf(g) ?? g}]`;
    if (li.guidIsPermaLink !== ni.guidIsPermaLink)
      fail(s, 'guid isPermaLink attr differs', [
        `live: ${li.guidIsPermaLink}`,
        `new: ${ni.guidIsPermaLink}`
      ]);
    else pass();
    // Titles are compared after XML-unescaping, so the intended escaping fix is not a diff.
    for (const k of ['link', 'title', 'pubDate', 'description']) {
      if (li[k] === ni[k]) pass();
      else fail(s, `${k} differs`, [`live: ${li[k]}`, `new:  ${ni[k]}`]);
    }
    if (li.encodedNodes && ni.encodedNodes) {
      const cmp = compareBlocks(
        canonBlocks(li.encodedNodes, encOpts),
        canonBlocks(ni.encodedNodes, encOpts),
        canonBlocks(li.encodedNodes, { ...encOpts, dropText: true }),
        canonBlocks(ni.encodedNodes, { ...encOpts, dropText: true })
      );
      if (cmp.equal) pass();
      else
        report(
          s,
          driftSeverity(cmp),
          `content:encoded differs${cmp.textOnly ? ' (text-only: likely Discourse edit)' : ' (STRUCTURAL)'}`,
          cmp.lines
        );
    } else fail(s, 'content:encoded missing on one side');
  }
}

function checkSitemap(liveXml) {
  const scope = '/sitemap.xml';
  const file = path.join(opt.dist, 'sitemap.xml');
  if (!existsSync(file)) {
    fail(
      scope,
      'dist/sitemap.xml missing (live serves /sitemap.xml; an Astro sitemap-index.xml alone is not equivalent unless /sitemap.xml redirects to it)'
    );
    return;
  }
  const norm = (xml) => new Set(parseSitemap(xml).map(normPath));
  const a = norm(liveXml);
  const b = norm(readFileSync(file, 'utf8'));
  for (const u of a)
    if (!b.has(u)) fail(scope, `URL in live sitemap but not new: ${u}`);
  for (const u of b)
    if (!a.has(u)) warn(scope, `URL in new sitemap but not live: ${u}`);
  if ([...a].every((u) => b.has(u))) pass();
}

function checkBuildShape() {
  const scope = 'build-shape';
  // Dropped features must not ship.
  for (const d of DROPPED_DIRS) {
    if (existsSync(path.join(opt.dist, d)))
      fail(scope, `dist/${d} must NOT exist (feature was removed on purpose)`);
    else pass();
  }
  // Workers' not_found_handling: 404-page needs a top-level 404.html to return real 404s.
  if (existsSync(path.join(opt.dist, '404.html'))) pass();
  else
    fail(
      scope,
      'dist/404.html missing: unknown paths would not get a real 404 page'
    );
  // GTM was replaced by Cloudflare Web Analytics: no GTM anywhere, and the beacon on every site page.
  const stack = [opt.dist];
  while (stack.length) {
    const dir = stack.pop();
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) stack.push(f);
      else if (
        /\.(html|js|mjs|css|xml|json)$/.test(e.name) &&
        statSync(f).size < 5e6
      ) {
        const text = readFileSync(f, 'utf8');
        const rel = path.relative(opt.dist, f);
        const hit = REMOVED_ANALYTICS.find((re) => re.test(text));
        if (hit)
          fail(
            'analytics',
            `Google Tag Manager reference (${hit}) found in dist/${rel}; GTM was replaced by Cloudflare Web Analytics`
          );
        else pass();
        const isLayoutPage =
          e.name.endsWith('.html') &&
          !NON_LAYOUT_HTML_DIRS.includes(rel.split(path.sep)[0]);
        if (isLayoutPage) {
          if (text.includes(WEB_ANALYTICS_BEACON)) pass();
          else
            fail(
              'analytics',
              `Cloudflare Web Analytics beacon missing from dist/${rel}`
            );
        }
      }
    }
  }
}

async function checkPublicFiles() {
  if (!opt.publicDir) {
    info(
      'public/',
      'no public dir given/found; skipped static asset byte-comparison'
    );
    return;
  }
  const walk = (dir, rel = '') =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(path.join(dir, e.name), path.join(rel, e.name))
        : [path.join(rel, e.name)]
    );
  let n = 0;
  const files = walk(opt.publicDir).filter(
    (rel) =>
      !GENERATED_PUBLIC.has(rel) &&
      !HOST_CONFIG_PUBLIC.has(rel) &&
      !DROPPED_DIRS.includes(rel.split(path.sep)[0])
  );
  for (const rel of files) {
    const urlPath = '/' + rel.split(path.sep).join('/');
    const live = await getLive(urlPath);
    if (live.status !== 200) {
      warn(
        'public/',
        `${rel}: not available from the reference (HTTP ${live.status}); cannot compare`
      );
      continue;
    }
    n++;
    const dest = path.join(opt.dist, rel);
    if (!existsSync(dest)) {
      fail('public/', `missing from dist: ${rel}`);
      continue;
    }
    if (sha(live.body) === sha(readFileSync(dest))) pass();
    else fail('public/', `content differs from live: ${rel}`);
  }
  info('public/', `${n} static files compared byte-for-byte against live`);
}

// ------------------------------------------------------------------ main
async function main() {
  console.log(
    `Parity: live=${opt.liveDir ?? opt.liveUrl}  new=${opt.dist}${opt.allowTextDrift ? '  (text drift tolerated)' : ''}`
  );
  const sitemapRes = await getLive('/sitemap.xml');
  if (sitemapRes.status !== 200) {
    console.error(`cannot fetch live sitemap: HTTP ${sitemapRes.status}`);
    process.exit(2);
  }
  const sitemapXml = sitemapRes.body.toString('utf8');
  const livePaths = parseSitemap(sitemapXml).map((u) => {
    const x = new URL(u);
    if (x.origin !== SITE_ORIGIN)
      warn('sitemap', `sitemap URL has unexpected origin: ${u}`);
    return x.pathname.replace(/\/+$/, '') || '/';
  });
  const urls = [...new Set([...livePaths, ...EXTRA_PATHS])].filter(
    (p) => !opt.only.length || !slugOf(p) || opt.only.includes(slugOf(p))
  );
  console.log(
    `${urls.length} URLs (${urls.filter(slugOf).length} posts) from live sitemap + fixed list`
  );

  const postsDir = path.join(opt.dist, 'posts');
  if (existsSync(postsDir)) {
    const inDist = new Set(
      readdirSync(postsDir, { withFileTypes: true }).map((e) =>
        e.isDirectory() ? e.name : e.name.replace(/\.html$/, '')
      )
    );
    for (const s of inDist)
      if (!livePaths.includes(`/posts/${s}`))
        warn(
          'posts',
          `post in dist but not in live sitemap (new since live build?): ${s}`
        );
  }

  await mapPool(urls, 4, async (p) => {
    const live = await getLive(p);
    const nw = getNew(p);
    if (live.status !== 200)
      return fail(p, `live returned HTTP ${live.status}; cannot compare`);
    if (!nw.file)
      return fail(p, `not found in dist (tried: ${nw.tried.join(' | ')})`);
    if (nw.layouts > 1)
      info(p, 'both <slug>.html and <slug>/index.html exist in dist');
    else pass();
    try {
      if (p === '/')
        checkHome(live.body.toString('utf8'), nw.body.toString('utf8'));
      else if (slugOf(p))
        checkPost(p, live.body.toString('utf8'), nw.body.toString('utf8'));
      else if (p === '/feed.xml')
        checkFeed(live.body.toString('utf8'), nw.body.toString('utf8'));
      else if (p === '/robots.txt') {
        const t = (b) => b.toString('utf8').replace(/\r\n/g, '\n').trim();
        if (t(live.body) === t(nw.body)) pass();
        else
          fail(p, 'robots.txt differs', [
            `live:\n${t(live.body)}`,
            `new:\n${t(nw.body)}`
          ]);
      } else if (BYTE_COMPARED.includes(p)) {
        if (sha(live.body) === sha(nw.body)) pass();
        else
          fail(
            p,
            `bytes differ (live sha ${sha(live.body)}, new sha ${sha(nw.body)})`
          );
      }
    } catch (e) {
      fail(p, `checker crashed on this URL (treat as a failure): ${e.stack}`);
    }
  });

  checkSitemap(sitemapXml);
  checkBuildShape();
  await checkPublicFiles();
  summarize();
}

function summarize() {
  const order = { FAIL: 0, WARN: 1, INFO: 2 };
  const sorted = [...results].sort(
    (a, b) =>
      a.scope.localeCompare(b.scope) || order[a.severity] - order[b.severity]
  );
  let last = '';
  for (const r of sorted) {
    if (r.scope !== last) {
      console.log(`\n== ${r.scope}`);
      last = r.scope;
    }
    console.log(`  [${r.severity}] ${r.message}`);
    for (const d of r.detail)
      for (const line of String(d).split('\n')) console.log(`      ${line}`);
  }
  const count = (s) => results.filter((r) => r.severity === s).length;
  console.log(
    `\n${checksRun} checks passed, ${count('FAIL')} FAIL, ${count('WARN')} WARN, ${count('INFO')} INFO`
  );
  console.log(count('FAIL') ? 'RESULT: FAIL' : 'RESULT: OK');
  process.exit(count('FAIL') ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
