// Unit tests for the parity checker's own normalization/diff logic, so a bug in
// the checker cannot masquerade as "migration is identical".
import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';

import {
  canonBlocks,
  checkHeadingAnchors,
  compareBlocks,
  describeChange,
  diffLines,
  extractHome,
  extractPost,
  feedEscapingProblems,
  parseFeed,
  referenceHeadingSlug
} from './lib.mjs';

const root = (html) => cheerio.load(html, null, false).root()[0];
const blocks = (html, opts) => canonBlocks(root(html), opts);

describe('canonBlocks', () => {
  it('ignores attribute order and class token order', () => {
    expect(blocks('<a href="/x" class="b a">t</a>')).toEqual(
      blocks('<a class="a b" href="/x">t</a>')
    );
  });
  it('collapses whitespace in text and between blocks, but not inside <pre>', () => {
    expect(blocks('<p>a   b\n c</p>\n\n<p>d</p>')).toEqual(
      blocks('<p>a b c</p><p>d</p>')
    );
    expect(blocks('<pre>a  b</pre>')).not.toEqual(blocks('<pre>a b</pre>'));
  });
  it('keeps meaningful inline whitespace', () => {
    expect(blocks('<p><b>x</b> <i>y</i></p>')).not.toEqual(
      blocks('<p><b>x</b><i>y</i></p>')
    );
  });
  it('does not treat nbsp as ignorable whitespace', () => {
    expect(blocks('<p>a b</p>')).not.toEqual(blocks('<p>a b</p>'));
  });
  it('detects real text and structure changes', () => {
    expect(blocks('<p>a</p>')).not.toEqual(blocks('<p>b</p>'));
    expect(blocks('<h2>a</h2>')).not.toEqual(blocks('<h3>a</h3>'));
  });
  it('ignores framework-specific data attributes', () => {
    expect(blocks('<p data-n-g="" data-astro-cid-x="1">a</p>')).toEqual(
      blocks('<p>a</p>')
    );
  });
  it('strips build-time heading id + anchor from top-level headings only when asked', () => {
    const withAnchor =
      '<h2 id="a">A<a class="heading-anchor" href="/posts/p#a">#</a></h2>';
    expect(blocks(withAnchor, { stripHeadingAnchors: true })).toEqual(
      blocks('<h2>A</h2>')
    );
    expect(blocks(withAnchor)).not.toEqual(blocks('<h2>A</h2>'));
    const nested = '<blockquote><h2 id="a">A</h2></blockquote>';
    expect(blocks(nested, { stripHeadingAnchors: true })).not.toEqual(
      blocks('<blockquote><h2>A</h2></blockquote>')
    );
  });
  it('unwrapHljs makes highlighted and plain code equal', () => {
    const hl =
      '<pre><code class="lang-js hljs"><span class="hljs-keyword">let</span> a</code></pre>';
    expect(blocks(hl, { unwrapHljs: true })).toEqual(
      blocks('<pre><code class="lang-js">let a</code></pre>', {
        unwrapHljs: true
      })
    );
  });
});

describe('diff + classification', () => {
  it('diffLines reports inserted, removed and changed lines', () => {
    const h = diffLines(['a', 'b', 'c'], ['a', 'B', 'c', 'd']);
    expect(h).toHaveLength(2);
    expect(h[0]).toMatchObject({ removed: ['b'], added: ['B'] });
    expect(h[1]).toMatchObject({ removed: [], added: ['d'] });
  });
  it('describeChange pinpoints the changed span', () => {
    expect(describeChange('hello brave world', 'hello new world', 5)).toBe(
      '...ello [-brave-][+new+] worl...'
    );
  });
  it('text-only changes are classified as drift, structural ones are not', () => {
    const l = blocks('<p>one</p><p>two</p>');
    const textOnly = compareBlocks(
      l,
      blocks('<p>one</p><p>too</p>'),
      blocks('<p>one</p><p>two</p>', { dropText: true }),
      blocks('<p>one</p><p>too</p>', { dropText: true })
    );
    expect(textOnly).toMatchObject({ equal: false, textOnly: true });
    const structural = compareBlocks(
      l,
      blocks('<p>one</p><div>two</div>'),
      blocks('<p>one</p><p>two</p>', { dropText: true }),
      blocks('<p>one</p><div>two</div>', { dropText: true })
    );
    expect(structural).toMatchObject({ equal: false, textOnly: false });
  });
});

describe('referenceHeadingSlug', () => {
  it.each([
    ['Time & Energy', 'time--energy'],
    ['Step 1: Set up', 'step--set-up'],
    ['2024', '']
  ])('%s -> %s', (i, o) => expect(referenceHeadingSlug(i)).toBe(o));
});

describe('checkHeadingAnchors', () => {
  const check = (html) => {
    const $ = cheerio.load(`<div id="c">${html}</div>`);
    return checkHeadingAnchors($, $('#c')[0], 'p');
  };
  it('accepts correct anchors', () => {
    expect(
      check(
        '<h2 id="a-b">A B<a class="heading-anchor" href="/posts/p#a-b">#</a></h2>'
      ).problems
    ).toEqual([]);
  });
  it('rejects missing id, wrong href and missing anchor', () => {
    expect(check('<h2>A</h2>').problems.length).toBeGreaterThan(0);
    expect(
      check(
        '<h2 id="a">A<a class="heading-anchor" href="/posts/p#wrong">#</a></h2>'
      ).problems.join()
    ).toMatch(/href/);
  });
  it('warns about nested headings that were decorated', () => {
    expect(
      check('<blockquote><h2 id="x">X</h2></blockquote>').warnings
    ).toHaveLength(1);
  });
});

describe('page extraction', () => {
  const post =
    '<html><body><nav><a href="/">Home</a></nav><h1>T</h1><div class="d_x">2026 April 27</div><div class="discourse-embed-container"><p>b</p></div><div id="discourse-comments"></div></body></html>';
  it('extracts title/date/container independent of hashed CSS-module class names', () => {
    const p = extractPost(post);
    expect(p).toMatchObject({
      h1: 'T',
      date: '2026 April 27',
      hasCommentsDiv: true,
      problems: []
    });
  });
  it('finds the date even when it is wrapped one level up', () => {
    const p = extractPost(
      '<header><h1>T</h1></header><p class="x">2026 April 27</p><div class="discourse-embed-container"></div>'
    );
    expect(p.date).toBe('2026 April 27');
  });
  it("home extraction pairs each h2 with its own date and link, never the next post's", () => {
    const home =
      '<h2>A</h2><div>2026 May 1</div><div><p>ea</p></div><a href="/posts/a">Continue reading</a><h2>B</h2><div>2025 May 1</div><div><p>eb</p></div>';
    const h = extractHome(home);
    expect(h.items.map((i) => i.href)).toEqual(['/posts/a']);
    expect(h.problems.join()).toMatch(/"B"/);
  });
  it('reads the fonts URL from a <link> (Astro) or an inlined <style data-href> (Next)', () => {
    const url = 'https://fonts.googleapis.com/css2?family=Work+Sans';
    const body = '<h1>T</h1><div class="discourse-embed-container"></div>';
    const withLink = extractPost(
      `<link rel="stylesheet" href="${url}">${body}`
    );
    const withStyle = extractPost(`<style data-href="${url}"></style>${body}`);
    expect(withLink.head.fonts).toEqual([url]);
    expect(withStyle.head.fonts).toEqual([url]);
  });
  it('home extraction handles posts wrapped in <article>', () => {
    const home =
      '<article><h2>A</h2><div>2026 May 1</div><div><p>ea</p></div><a href="/posts/a">Continue reading</a></article>';
    expect(extractHome(home).items).toMatchObject([
      { title: 'A', date: '2026 May 1', href: '/posts/a' }
    ]);
  });
});

describe('feed parsing', () => {
  const feed = `<rss xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="x"><channel><title>S</title><atom:link href="https://samgqroberts.com/feed.xml" rel="self" type="application/rss+xml"/>
    <item><guid isPermaLink="true">https://samgqroberts.com/posts/a</guid><title>A &amp; B</title><link>https://samgqroberts.com/posts/a</link><pubDate>Mon, 27 Apr 2026 00:10:06 GMT</pubDate><description>d</description><content:encoded><![CDATA[<p>x</p>]]></content:encoded></item></channel></rss>`;
  it('parses items, decodes XML entities in titles, and reads CDATA content', () => {
    const f = parseFeed(feed);
    expect(f.channel.atomHref).toBe('https://samgqroberts.com/feed.xml');
    expect(f.items[0]).toMatchObject({
      guid: 'https://samgqroberts.com/posts/a',
      title: 'A & B',
      guidIsPermaLink: 'true'
    });
    expect(canonBlocks(f.items[0].encodedNodes)).toEqual(['<p>x</p>']);
  });
  it('content:encoded compares equal whether CDATA-wrapped or entity-escaped', () => {
    const escaped = feed.replace(
      '<![CDATA[<p>x</p>]]>',
      '&lt;p&gt;x&lt;/p&gt;'
    );
    expect(canonBlocks(parseFeed(escaped).items[0].encodedNodes)).toEqual(
      canonBlocks(parseFeed(feed).items[0].encodedNodes)
    );
  });
  it('flags unescaped & and < in titles but ignores CDATA', () => {
    expect(feedEscapingProblems('<title>A & B</title>')).toHaveLength(1);
    expect(feedEscapingProblems('<title>A &amp; B</title>')).toEqual([]);
    expect(feedEscapingProblems('<title>A <b></title>')).toHaveLength(1);
    expect(
      feedEscapingProblems('<x><![CDATA[<title>A & B</title>]]></x>')
    ).toEqual([]);
  });
});
