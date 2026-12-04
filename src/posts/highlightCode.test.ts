// Characterization tests for src/posts/highlightCode.ts, run against the real
// highlight.js (no mocks). These pin the current build-time behaviour so the
// Astro migration (which must reuse or port this transform) cannot drift.
import { describe, expect, it } from 'vitest';

import { highlightCookedCode } from './highlightCode';

const wrap = (lang: string, code: string, preAttrs = '') =>
  `<pre${preAttrs}><code class="${lang}">${code}</code></pre>`;

describe('highlightCookedCode', () => {
  describe('blocks that get highlighted', () => {
    it('wraps tokens in hljs spans and adds the hljs class for lang-* blocks', () => {
      const out = highlightCookedCode(wrap('lang-javascript', 'const a = 1;'));
      expect(out).toBe(
        '<pre><code class="lang-javascript hljs"><span class="hljs-keyword">const</span> a = <span class="hljs-number">1</span>;</code></pre>'
      );
    });

    it('also accepts the language-* class prefix', () => {
      const out = highlightCookedCode(wrap('language-python', 'x = 1'));
      expect(out).toBe(
        '<pre><code class="language-python hljs">x = <span class="hljs-number">1</span></code></pre>'
      );
    });

    it('matches language names case-insensitively and preserves the original class casing', () => {
      const out = highlightCookedCode(wrap('lang-JavaScript', 'let x'));
      expect(out).toContain('class="lang-JavaScript hljs"');
      expect(out).toContain('<span class="hljs-keyword">let</span>');
    });

    it('supports language names containing + (lang-c++)', () => {
      const out = highlightCookedCode(wrap('lang-c++', 'int x;'));
      expect(out).toContain('class="lang-c++ hljs"');
      expect(out).toContain('hljs-type');
    });

    it('preserves attributes on <pre> (Discourse emits data-code-wrap)', () => {
      const out = highlightCookedCode(
        wrap('lang-rust', 'fn main() {}', ' data-code-wrap="rust"')
      );
      expect(
        out.startsWith(
          '<pre data-code-wrap="rust"><code class="lang-rust hljs">'
        )
      ).toBe(true);
      expect(out).toContain('<span class="hljs-keyword">fn</span>');
    });

    it('does not duplicate the hljs class when it is present but the code is not yet highlighted', () => {
      const out = highlightCookedCode(wrap('language-python hljs', 'x = 1'));
      expect(out).toContain('class="language-python hljs"');
      expect(out).not.toContain('hljs hljs');
      expect(out).toContain('hljs-number');
    });

    it('highlights every block in a document and leaves surrounding HTML untouched', () => {
      const input = `<p>before</p>\n${wrap('lang-javascript', 'let a')}\n<p>middle</p>\n${wrap('lang-python', 'x = 1')}\n<p>after</p>`;
      const out = highlightCookedCode(input);
      expect(out.startsWith('<p>before</p>\n<pre>')).toBe(true);
      expect(out).toContain('</pre>\n<p>middle</p>\n<pre>');
      expect(out.endsWith('</pre>\n<p>after</p>')).toBe(true);
      expect(out.match(/class="[^"]*hljs"/g)).toHaveLength(2);
    });
  });

  describe('HTML entity handling', () => {
    it('decodes Discourse-escaped source before highlighting and re-escapes it exactly once', () => {
      const out = highlightCookedCode(
        wrap('lang-javascript', 'a &lt; b &amp;&amp; c &gt; d')
      );
      expect(out).toContain('a &lt; b &amp;&amp; c &gt; d');
      expect(out).not.toContain('&amp;lt;');
      expect(out).not.toContain('&amp;amp;');
    });

    it('does not double-decode: &amp;quot; in the source is the literal text "&quot;" (decodes &amp; last)', () => {
      const out = highlightCookedCode(
        wrap('lang-javascript', 'x = "&amp;quot;"')
      );
      // literal text &quot; re-escaped by hljs => &amp;quot; (inside a quoted string => &quot; around it)
      expect(out).toContain('&amp;quot;');
      expect(out).not.toMatch(/&quot;&quot;&quot;/);
    });

    it('decodes &quot; and &#39; (rendered by hljs as &quot; / &#x27;)', () => {
      const out = highlightCookedCode(
        wrap('lang-html', '&lt;a href=&quot;x&quot;&gt;it&#39;s&lt;/a&gt;')
      );
      expect(out).toContain('hljs-tag');
      expect(out).toContain('it&#x27;s');
      expect(out).not.toContain('&amp;quot;');
      expect(out).not.toContain('&amp;#39;');
    });
  });

  describe('blocks left byte-for-byte unchanged', () => {
    const unchanged: Array<[string, string]> = [
      ['no class on <code>', '<pre><code>let x</code></pre>'],
      [
        'class without a lang-/language- token',
        '<pre><code class="foo">let x</code></pre>'
      ],
      ['unknown language', wrap('lang-nope', 'let x')],
      [
        'already highlighted (hljs- spans present, e.g. by a Discourse plugin)',
        '<pre><code class="lang-rust hljs"><span class="hljs-comment">// x</span></code></pre>'
      ],
      [
        '<code> not inside <pre> (inline code)',
        '<p>use <code class="lang-javascript">let x</code> here</p>'
      ],
      ['no code at all', '<p>hello <b>world</b></p>'],
      ['empty string', '']
    ];
    it.each(unchanged)('%s', (_name, input) => {
      expect(highlightCookedCode(input)).toBe(input);
    });
  });

  describe('known quirks (documented current behaviour, not endorsements)', () => {
    it('adds the hljs class to blocks whose language resolves to plaintext (lang-text) without adding spans', () => {
      expect(highlightCookedCode(wrap('lang-text', 'let x'))).toBe(
        '<pre><code class="lang-text hljs">let x</code></pre>'
      );
    });

    it('does not decode numeric entities other than &#39; (e.g. &#x27; stays double-escaped)', () => {
      const out = highlightCookedCode(wrap('lang-javascript', "'&#x27;'"));
      expect(out).toContain('&amp;#x27;');
    });
  });

  it('is idempotent: running it on its own output changes nothing', () => {
    const once = highlightCookedCode(
      wrap('lang-javascript', 'const a = 1 &lt; 2;')
    );
    expect(highlightCookedCode(once)).toBe(once);
  });
});
