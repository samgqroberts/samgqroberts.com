/**
 * SPEC (pending) for the build-time heading-anchor transform.
 *
 * Today pages/posts/[slug].tsx does this in a useEffect, client-side: for every
 * DIRECT child heading (h1-h6) of .discourse-embed-container it sets
 * id=<slug>, and appends <a class="heading-anchor" href="/posts/<topic>#<slug>">#</a>.
 * The Astro build must produce the same DOM at build time.
 *
 * Expected module (per the architect's plan):
 *   src/posts/headingAnchors.ts
 *     export function getHeadingSlug(text: string): string
 *         // input is the heading's textContent; algorithm identical to
 *         // getHeadingSlug in pages/posts/[slug].tsx
 *     export function addHeadingAnchors(cooked: string, topicSlug: string): string
 *         // pure string -> string, run on post.cooked after highlightCookedCode
 *
 * To activate: change both `describe.skip` to `describe` and rename this file to
 * src/posts/headingAnchors.test.ts (colocated with the implementation).
 *
 * Empty-slug headings (e.g. "2024") deliberately keep the legacy behaviour
 * (id="" and an href without "#"): parity with the live site was chosen over
 * HTML validity. Do not "fix" it without changing the spec on purpose.
 *
 * Comparison is attribute-order- and inter-block-whitespace-insensitive (see
 * normalize()), but exact on ids, hrefs, text and nesting.
 */
import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';

import { canonBlocks } from '../../checks/parity/lib.mjs';

const MODULE_PATH = './headingAnchors';

type Transform = {
  getHeadingSlug: (text: string) => string;
  addHeadingAnchors: (cooked: string, topicSlug: string) => string;
};
const load = async (): Promise<Transform> =>
  import(/* @vite-ignore */ MODULE_PATH);

function normalize(html: string): string {
  return canonBlocks(cheerio.load(html, null, false).root()[0]).join('\n');
}

/** Verbatim copy of the legacy implementation, minus the DOM type. Oracle for the equivalence test. */
function legacyGetHeadingSlug(textContent: string): string {
  let slug = '';
  const lowerCase = textContent.toLowerCase();
  for (let i = 0; i < lowerCase.length; i++) {
    const char = lowerCase.charAt(i);
    if (char === ' ') {
      slug += '-';
    }
    if (char >= 'a' && char <= 'z') {
      slug += char;
    }
  }
  return slug;
}

const anchor = (topic: string, slug: string) =>
  `<a class="heading-anchor" href="/posts/${topic}${slug ? '#' + slug : ''}">#</a>`;

describe('getHeadingSlug (pending: src/posts/headingAnchors.ts not implemented yet)', () => {
  const cases: Array<[string, string, string]> = [
    [
      'lowercases and joins words with hyphens',
      'Where We Started',
      'where-we-started'
    ],
    ['drops digits', 'Step 1 Set up', 'step--set-up'],
    [
      'drops punctuation without collapsing the resulting hyphens',
      'Step 1: Set up',
      'step--set-up'
    ],
    ['drops apostrophes and question marks', "What's new?", 'whats-new'],
    [
      'drops typographic apostrophes',
      'Fine, I’ll build my own crossterm',
      'fine-ill-build-my-own-crossterm'
    ],
    [
      'drops parentheses and bangs',
      '(Some) Rust can run in the browser!',
      'some-rust-can-run-in-the-browser'
    ],
    ['an ampersand leaves two hyphens', 'Time & Energy', 'time--energy'],
    ['existing hyphens are dropped, not preserved', 'well-known', 'wellknown'],
    ['non-ASCII letters are dropped', 'Café naïve', 'caf-nave'],
    [
      'only the ASCII space becomes a hyphen; newline/tab/nbsp are dropped',
      'a\nb\tc d',
      'abcd'
    ],
    [
      'leading/trailing spaces become leading/trailing hyphens (no trimming)',
      ' Hi ',
      '-hi-'
    ],
    ['all-digit heading yields the empty string', '2024', ''],
    ['empty string stays empty', '', '']
  ];
  it.each(cases)('%s', async (_n, input, expected) => {
    const { getHeadingSlug } = await load();
    expect(getHeadingSlug(input)).toBe(expected);
  });

  it('matches the legacy client-side implementation on every case above plus a mixed corpus', async () => {
    const { getHeadingSlug } = await load();
    const corpus = [
      ...cases.map(([, i]) => i),
      'İstanbul', // toLowerCase() yields i + combining dot; only the "i" survives
      'KKelvin', // Kelvin sign lowercases to ASCII k
      'C++ vs C#',
      'Über-cool 100% ready',
      'Tab\there'
    ];
    for (const text of corpus)
      expect(getHeadingSlug(text)).toBe(legacyGetHeadingSlug(text));
  });
});

describe('addHeadingAnchors (pending: src/posts/headingAnchors.ts not implemented yet)', () => {
  const run = async (input: string, topic = 'my-post') => {
    const { addHeadingAnchors } = await load();
    return normalize(addHeadingAnchors(input, topic));
  };

  it('adds id and a trailing anchor to a top-level heading', async () => {
    expect(await run('<h2>Where we started</h2>')).toBe(
      normalize(
        `<h2 id="where-we-started">Where we started${anchor('my-post', 'where-we-started')}</h2>`
      )
    );
  });

  it('keeps the Discourse <a name class="anchor"> inside the heading and appends ours AFTER it; slug ignores it', async () => {
    const input =
      '<h2><a name="p-41-where-we-started-1" class="anchor" href="#p-41-where-we-started-1"></a>Where we started</h2>';
    expect(
      await run(
        input,
        'adapting-my-rust-terminal-ui-game-to-run-in-the-browser'
      )
    ).toBe(
      normalize(
        `<h2 id="where-we-started"><a name="p-41-where-we-started-1" class="anchor" href="#p-41-where-we-started-1"></a>Where we started${anchor(
          'adapting-my-rust-terminal-ui-game-to-run-in-the-browser',
          'where-we-started'
        )}</h2>`
      )
    );
  });

  it('handles every heading level h1-h6', async () => {
    const input = [1, 2, 3, 4, 5, 6]
      .map((n) => `<h${n}>Level</h${n}>`)
      .join('\n');
    const expected = [1, 2, 3, 4, 5, 6]
      .map(
        (n) => `<h${n} id="level">Level${anchor('my-post', 'level')}</h${n}>`
      )
      .join('\n');
    expect(await run(input)).toBe(normalize(expected));
  });

  it('uses the topic slug in the anchor href', async () => {
    const out = await run('<h3>Hello</h3>', 'some-other-topic');
    expect(out).toContain('href="/posts/some-other-topic#hello"');
  });

  it('computes the slug from the full textContent, including inline markup and decoded entities', async () => {
    expect(await run('<h2>Tom &amp; <code>Jerry</code> 2</h2>')).toBe(
      normalize(
        `<h2 id="tom--jerry-">Tom &amp; <code>Jerry</code> 2${anchor('my-post', 'tom--jerry-')}</h2>`
      )
    );
  });

  it('leaves headings that are NOT direct children of the content untouched (blockquote, list item, div)', async () => {
    const input =
      '<blockquote><h2>Quoted</h2></blockquote><ul><li><h3>In list</h3></li></ul><div><h2>Wrapped</h2></div>';
    expect(await run(input)).toBe(normalize(input));
  });

  it('only decorates top-level headings when nested ones are mixed in', async () => {
    const input = '<h2>Top</h2><blockquote><h2>Top</h2></blockquote>';
    expect(await run(input)).toBe(
      normalize(
        `<h2 id="top">Top${anchor('my-post', 'top')}</h2><blockquote><h2>Top</h2></blockquote>`
      )
    );
  });

  it('does not touch heading-looking text inside code blocks', async () => {
    const input =
      '<pre><code class="lang-html">&lt;h2&gt;not a heading&lt;/h2&gt;</code></pre>';
    expect(await run(input)).toBe(normalize(input));
  });

  it('does not touch highlighted code blocks or other content between headings', async () => {
    const code =
      '<pre><code class="lang-rust hljs"><span class="hljs-keyword">fn</span> main() {}</code></pre>';
    const input = `<p>intro <b>bold</b></p>\n<h2>Code</h2>\n${code}\n<p>outro</p>`;
    expect(await run(input)).toBe(
      normalize(
        `<p>intro <b>bold</b></p>\n<h2 id="code">Code${anchor('my-post', 'code')}</h2>\n${code}\n<p>outro</p>`
      )
    );
  });

  it('returns content without headings unchanged', async () => {
    const input = '<p>Just a paragraph.</p>\n<ul><li>item</li></ul>';
    expect(await run(input)).toBe(normalize(input));
  });

  it('returns the empty string for empty input', async () => {
    const { addHeadingAnchors } = await load();
    expect(addHeadingAnchors('', 'my-post')).toBe('');
  });

  it('keeps duplicate slugs duplicate (legacy behaviour: no de-duplication suffix)', async () => {
    const out = await run('<h2>Notes</h2><h2>Notes</h2>');
    expect(out.match(/id="notes"/g)).toHaveLength(2);
  });

  describe('edge: headings whose slug is empty (legacy behaviour, flag to architect)', () => {
    // Decision (human): keep legacy behaviour for parity. Runtime set id="" and
    // the href has no "#". id="" is invalid HTML5 but matches the live site.
    it('digits-only heading gets an empty id and an href without a fragment', async () => {
      expect(await run('<h2>2024</h2>')).toBe(
        normalize(`<h2 id="">2024${anchor('my-post', '')}</h2>`)
      );
    });
  });

  it('does not alter existing attributes on the heading', async () => {
    const out = await run('<h2 class="x" data-foo="1">Hi</h2>');
    expect(out).toContain('class="x"');
    expect(out).toContain('data-foo="1"');
    expect(out).toContain('id="hi"');
  });

  it('is applied after highlighting without changing the highlighted markup (composition)', async () => {
    const { highlightCookedCode } = await import('./highlightCode');
    const { addHeadingAnchors } = await load();
    const cooked =
      '<h2>T</h2><pre><code class="lang-javascript">let a</code></pre>';
    const highlighted = highlightCookedCode(cooked);
    const out = addHeadingAnchors(highlighted, 'my-post');
    expect(out).toContain('<span class="hljs-keyword">let</span>');
  });
});
