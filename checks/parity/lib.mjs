// Pure helpers for the live-vs-static parity check. No network or filesystem
// access here, so everything is unit-testable (see lib.test.mjs).
import * as cheerio from 'cheerio';

export const SITE_ORIGIN = 'https://samgqroberts.com';

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr'
]);
const BLOCK = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'body',
  'br',
  'caption',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul'
]);
const HEADING = /^h[1-6]$/;
// Only HTML whitespace. JS \s also matches U+00A0 (nbsp), which is content.
const HTML_WS = /[ \t\r\n\f]+/g;
const IGNORED_ATTR = /^(data-n-|data-astro-|data-reactroot)/;

// ---------------------------------------------------------------------------
// Heading slug oracle. DELIBERATELY an independent verbatim copy of
// getHeadingSlug in pages/posts/[slug].tsx, so the check does not trust the
// implementation under test. Input is the heading's textContent.
// ---------------------------------------------------------------------------
export function referenceHeadingSlug(text) {
  let slug = '';
  const lowerCase = text.toLowerCase();
  for (let i = 0; i < lowerCase.length; i++) {
    const char = lowerCase.charAt(i);
    if (char === ' ') slug += '-';
    if (char >= 'a' && char <= 'z') slug += char;
  }
  return slug;
}

// ---------------------------------------------------------------------------
// Canonical HTML
// ---------------------------------------------------------------------------
function escText(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(s) {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function canonAttrs(attribs, opts) {
  const out = [];
  for (const name of Object.keys(attribs).sort()) {
    if (IGNORED_ATTR.test(name)) continue;
    let value = attribs[name] ?? '';
    if (name === 'class') {
      let tokens = value.split(/[ \t\r\n\f]+/).filter(Boolean);
      if (opts.unwrapHljs) tokens = tokens.filter((t) => !/^hljs(-|$)/.test(t));
      tokens.sort();
      if (tokens.length === 0) continue;
      value = tokens.join(' ');
    }
    out.push(` ${name}="${escAttr(value)}"`);
  }
  return out.join('');
}

function isBlockNode(n) {
  return n && n.type === 'tag' && BLOCK.has(n.name);
}

function canonChildren(nodes, opts, inPre) {
  let out = '';
  nodes.forEach((node, i) => {
    out += canonNode(node, opts, inPre, nodes, i, false);
  });
  return out;
}

function canonNode(node, opts, inPre, siblings, index, topLevel) {
  if (node.type === 'text') {
    if (inPre) return opts.dropText ? '' : escText(node.data);
    if (/^[ \t\r\n\f]*$/.test(node.data)) {
      // whitespace-only text next to block elements / at the edges is layout noise
      const prev = siblings[index - 1];
      const next = siblings[index + 1];
      if (!prev || !next || isBlockNode(prev) || isBlockNode(next)) return '';
      return node.data.length ? ' ' : '';
    }
    if (opts.dropText) return '#';
    return escText(node.data.replace(HTML_WS, ' '));
  }
  if (node.type === 'cdata')
    return canonChildren(node.children || [], opts, inPre);
  if (node.type !== 'tag' && node.type !== 'script' && node.type !== 'style')
    return ''; // comments etc.
  const name = node.name;
  if (
    opts.unwrapHljs &&
    name === 'span' &&
    /^hljs-/.test((node.attribs.class || '').split(/\s+/)[0] || '')
  ) {
    return canonChildren(node.children, opts, inPre);
  }
  let attribs = node.attribs;
  let children = node.children;
  if (topLevel && opts.stripHeadingAnchors && HEADING.test(name)) {
    // build-time anchors (new) vs client-side anchors (absent from live HTML)
    attribs = { ...attribs };
    delete attribs.id;
    children = children.filter(
      (c) =>
        !(
          c.type === 'tag' &&
          c.name === 'a' &&
          /(^|\s)heading-anchor(\s|$)/.test(c.attribs.class || '')
        )
    );
  }
  const open = `<${name}${canonAttrs(attribs, opts)}>`;
  if (VOID.has(name)) return open;
  const inner = canonChildren(children, opts, inPre || name === 'pre');
  return `${open}${inner}</${name}>`;
}

/**
 * One canonical string per top-level child of `parent` (a domhandler node).
 * Block-per-line keeps diffs reviewable.
 */
export function canonBlocks(parent, opts = {}) {
  const nodes = parent.children || [];
  const blocks = [];
  nodes.forEach((node, i) => {
    const s = canonNode(node, opts, false, nodes, i, true).trim();
    if (s) blocks.push(s);
  });
  return blocks;
}

export function canonInline(nodes, opts = {}) {
  return canonChildren(nodes, opts, false).trim();
}

// ---------------------------------------------------------------------------
// Diffing
// ---------------------------------------------------------------------------
/** Line diff via LCS. Returns hunks of {removed: string[], added: string[]}. */
export function diffLines(a, b) {
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] =
        a[i] === b[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const hunks = [];
  let cur = null;
  const flush = () => {
    if (cur) hunks.push(cur);
    cur = null;
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      flush();
      i++;
      j++;
    } else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) {
      cur ??= { removed: [], added: [], aIndex: i, bIndex: j };
      cur.added.push(b[j++]);
    } else {
      cur ??= { removed: [], added: [], aIndex: i, bIndex: j };
      cur.removed.push(a[i++]);
    }
  }
  flush();
  return hunks;
}

const clip = (s, max) =>
  s.length > max ? `${s.slice(0, max)}...(+${s.length - max} chars)` : s;

/** Inline `...ctx[-live-][+new+]ctx...` rendering of the first differing region. */
export function describeChange(a, b, ctx = 50) {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (
    s < a.length - p &&
    s < b.length - p &&
    a[a.length - 1 - s] === b[b.length - 1 - s]
  )
    s++;
  const before = a.slice(Math.max(0, p - ctx), p);
  const after = a.slice(a.length - s, a.length - s + ctx);
  const aMid = a.slice(p, a.length - s);
  const bMid = b.slice(p, b.length - s);
  return `${p > ctx ? '...' : ''}${before}[-${clip(aMid, 200)}-][+${clip(bMid, 200)}+]${after}${s > ctx ? '...' : ''}`;
}

/**
 * Compare two block lists. Returns {equal, textOnly, lines[]}.
 * textOnly: the tag skeleton (text removed) is identical, so the difference is
 * only wording => most likely a Discourse edit between the two builds.
 */
export function compareBlocks(
  liveBlocks,
  newBlocks,
  skeletonLive,
  skeletonNew
) {
  const hunks = diffLines(liveBlocks, newBlocks);
  if (hunks.length === 0) return { equal: true, textOnly: false, lines: [] };
  const lines = [];
  for (const h of hunks) {
    const paired = Math.min(h.removed.length, h.added.length);
    for (let k = 0; k < paired; k++) {
      lines.push(
        `block ${h.aIndex + k + 1} (live) -> ${h.bIndex + k + 1} (new) changed:`
      );
      lines.push(`    ${describeChange(h.removed[k], h.added[k])}`);
    }
    for (let k = paired; k < h.removed.length; k++) {
      lines.push(
        `block ${h.aIndex + k + 1} only in LIVE: ${clip(h.removed[k], 240)}`
      );
    }
    for (let k = paired; k < h.added.length; k++) {
      lines.push(
        `block ${h.bIndex + k + 1} only in NEW: ${clip(h.added[k], 240)}`
      );
    }
  }
  const textOnly =
    skeletonLive.length === skeletonNew.length &&
    skeletonLive.every((x, i) => x === skeletonNew[i]);
  return { equal: false, textOnly, lines };
}

// ---------------------------------------------------------------------------
// Page extraction
// ---------------------------------------------------------------------------
const DATE_RE = /^\d{4} [A-Za-z]+ \d{1,2}$/;

export function resolveUrl(value, origin = SITE_ORIGIN) {
  if (value == null) return null;
  try {
    const u = new URL(value, origin);
    return u.href.replace(/\/$/, '');
  } catch {
    return value;
  }
}

const metaAll = ($, selector) =>
  $(selector)
    .map((_, el) => $(el).attr('content') ?? '')
    .get();

/** Climbs up to 2 levels looking for following sibling matching `pred`. */
function scanFollowing($, start, pred) {
  let el = start;
  for (let level = 0; level < 3 && el && el.length; level++) {
    const sibs = el.nextAll().toArray();
    for (let i = 0; i < sibs.length; i++) {
      // never run past the next post's heading into its date/link
      if (/^h[1-6]$/.test(sibs[i].name || '')) break;
      if (pred($(sibs[i]))) return { el: $(sibs[i]), sibs: sibs.slice(0, i) };
    }
    el = el.parent();
  }
  return null;
}
const isDateEl = (e) =>
  DATE_RE.test(e.text().trim()) && e.children().length <= 1;
const isContinueLink = (e) => {
  const a = e.is('a') ? e : e.find('a').first();
  return a.length > 0 && a.text().trim() === 'Continue reading';
};

export function extractHead(html) {
  const $ = cheerio.load(html);
  return {
    $,
    head: {
      lang: $('html').attr('lang') ?? null,
      title: $('title')
        .map((_, e) => $(e).text())
        .get(),
      description: metaAll($, 'meta[name="description"]'),
      'og:title': metaAll($, 'meta[property="og:title"]'),
      'og:description': metaAll($, 'meta[property="og:description"]'),
      'og:url': metaAll($, 'meta[property="og:url"]').map((v) => resolveUrl(v)),
      'og:image': metaAll($, 'meta[property="og:image"]').map((v) =>
        resolveUrl(v)
      ),
      icon: $('link[rel="icon"]')
        .map((_, e) => $(e).attr('href'))
        .get(),
      // Next inlined the Google Fonts CSS at build time as <style data-href=URL>;
      // Astro links it. Both load the same stylesheet URL.
      fonts: $(
        'link[rel="stylesheet"][href*="fonts.googleapis.com"], style[data-href*="fonts.googleapis.com"]'
      )
        .map((_, e) => $(e).attr('href') ?? $(e).attr('data-href'))
        .get()
    },
    nav: $('nav a')
      .map(
        (_, e) => `${$(e).text().replace(/\s+/g, '')} -> ${$(e).attr('href')}`
      )
      .get()
  };
}

export function extractPost(html) {
  const { $, head, nav } = extractHead(html);
  const problems = [];
  const h1s = $('h1');
  if (h1s.length !== 1)
    problems.push(`expected exactly one <h1>, found ${h1s.length}`);
  const h1 = h1s.first();
  const dateHit = h1.length ? scanFollowing($, h1, isDateEl) : null;
  if (!dateHit)
    problems.push(
      'could not find a "YYYY Month D" date element after the <h1>'
    );
  const containers = $('.discourse-embed-container');
  if (containers.length !== 1)
    problems.push(
      `expected exactly one .discourse-embed-container, found ${containers.length}`
    );
  return {
    $,
    head,
    nav,
    problems,
    h1: h1.text().trim(),
    date: dateHit ? dateHit.el.text().trim() : null,
    container: containers.first().length ? containers.first()[0] : null,
    hasCommentsDiv: $('#discourse-comments').length === 1
  };
}

export function extractHome(html) {
  const { $, head, nav } = extractHead(html);
  const problems = [];
  const items = [];
  $('h2').each((_, h2el) => {
    const h2 = $(h2el);
    if (
      h2.closest('nav').length ||
      h2.closest('.discourse-embed-container').length
    )
      return;
    const dateHit = scanFollowing($, h2, isDateEl);
    const linkHit = dateHit
      ? scanFollowing($, dateHit.el, isContinueLink)
      : null;
    if (!dateHit || !linkHit) {
      problems.push(
        `could not extract date/"Continue reading" for <h2> "${h2.text().trim()}"`
      );
      return;
    }
    const a = linkHit.el.is('a') ? linkHit.el : linkHit.el.find('a').first();
    const excerptNodes = linkHit.sibs;
    items.push({
      title: h2.text().trim(),
      href: a.attr('href') ?? '',
      date: dateHit.el.text().trim(),
      excerptBlocks: excerptNodes
        .map((n) => canonBlocks({ children: [n] })[0] ?? '')
        .filter(Boolean),
      excerptSkeleton: excerptNodes
        .map((n) => canonBlocks({ children: [n] }, { dropText: true })[0] ?? '')
        .filter(Boolean)
    });
  });
  if (items.length === 0) problems.push('no post summaries found on home page');
  return { head, nav, items, problems };
}

// ---------------------------------------------------------------------------
// Sitemap / feed
// ---------------------------------------------------------------------------
export function parseSitemap(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  return $('url > loc')
    .map((_, e) => $(e).text().trim())
    .get();
}

export function parseFeed(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  const text = (scope, sel) => scope.children(sel).first().text();
  const channel = $('channel').first();
  const atom = channel.children('atom\\:link').first();
  const items = $('item')
    .map((_, el) => {
      const it = $(el);
      const guid = it.children('guid').first();
      const encoded = it.children('content\\:encoded').first();
      return {
        guid: guid.text(),
        guidIsPermaLink: guid.attr('isPermaLink') ?? null,
        link: text(it, 'link'),
        title: text(it, 'title'),
        description: text(it, 'description'),
        pubDate: text(it, 'pubDate'),
        encodedNodes: encoded.length
          ? cheerio.load(encoded.text(), null, false).root()[0]
          : null
      };
    })
    .get();
  return {
    channel: {
      title: text(channel, 'title'),
      description: text(channel, 'description'),
      link: text(channel, 'link'),
      language: text(channel, 'language'),
      lastBuildDate: text(channel, 'lastBuildDate'),
      atomHref: atom.attr('href') ?? null,
      atomRel: atom.attr('rel') ?? null,
      atomType: atom.attr('type') ?? null
    },
    items
  };
}

/** Raw-text well-formedness smells in the new feed (cheerio is lenient). */
export function feedEscapingProblems(xml) {
  const problems = [];
  const badAmp = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
  // Strip CDATA sections first; only look at the markup outside them.
  const outside = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  for (const tag of ['title', 'description']) {
    const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
    let m;
    while ((m = re.exec(outside))) {
      if (badAmp.test(m[1]))
        problems.push(
          `<${tag}> has an unescaped "&" or unknown entity: ${clip(m[1], 100)}`
        );
      if (m[1].includes('<'))
        problems.push(`<${tag}> contains a raw "<": ${clip(m[1], 100)}`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Heading anchors on the NEW build
// ---------------------------------------------------------------------------
/**
 * Asserts the build-time anchors exist and match the legacy runtime behaviour:
 * every top-level (direct child) heading has id=<slug> and a trailing
 * <a class="heading-anchor" href="/posts/<topic>#<slug>">#</a>.
 * Nested headings must stay untouched. Returns {problems[], warnings[], count}.
 */
export function checkHeadingAnchors($, container, topicSlug) {
  const problems = [];
  const warnings = [];
  const root = $(container);
  const direct = root
    .children()
    .toArray()
    .filter((n) => HEADING.test(n.name));
  for (const el of direct) {
    const h = $(el);
    const clone = h.clone();
    clone.find('a.heading-anchor').remove();
    const label = `<${el.name}> "${clone.text().trim().slice(0, 40)}"`;
    const slug = referenceHeadingSlug(clone.text());
    const id = h.attr('id');
    if (id !== slug)
      problems.push(
        `${label}: id is ${JSON.stringify(id)}, expected ${JSON.stringify(slug)}`
      );
    const anchors = h.children('a.heading-anchor');
    if (anchors.length !== 1) {
      problems.push(
        `${label}: expected exactly one a.heading-anchor, found ${anchors.length}`
      );
      continue;
    }
    const a = anchors.first();
    if (a.text() !== '#')
      problems.push(
        `${label}: anchor text is ${JSON.stringify(a.text())}, expected "#"`
      );
    const expectedHref = `/posts/${topicSlug}${slug ? '#' + slug : ''}`;
    if (a.attr('href') !== expectedHref) {
      problems.push(
        `${label}: anchor href is ${JSON.stringify(a.attr('href'))}, expected ${JSON.stringify(expectedHref)}`
      );
    }
    const last = h.contents().last()[0];
    if (last !== a[0])
      problems.push(`${label}: anchor is not the last child of the heading`);
  }
  root.find(':is(h1,h2,h3,h4,h5,h6)').each((_, el) => {
    if (el.parent === root[0]) return;
    const h = $(el);
    if (h.attr('id') || h.find('a.heading-anchor').length) {
      warnings.push(
        `nested <${el.name}> "${h.text().trim().slice(0, 40)}" got an id/anchor; legacy behaviour only handles direct children`
      );
    }
  });
  return { problems, warnings, count: direct.length };
}
