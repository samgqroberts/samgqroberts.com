import { describe, expect, it } from 'vitest';

import type { Post } from '../discourse/types';
import { getExcerpt, htmlToText } from './postText';

const postWithCooked = (cooked: string) => ({ cooked }) as Post;

describe('getExcerpt', () => {
  it('returns the first line of the cooked HTML', () => {
    expect(getExcerpt(postWithCooked('<p>First</p>\n<p>Second</p>'))).toBe(
      '<p>First</p>'
    );
  });

  it('returns the whole text when there is a single line', () => {
    expect(getExcerpt(postWithCooked('<p>Only</p>'))).toBe('<p>Only</p>');
  });

  it('returns the empty string for empty cooked HTML', () => {
    expect(getExcerpt(postWithCooked(''))).toBe('');
  });
});

describe('htmlToText', () => {
  it('strips tags', () => {
    expect(htmlToText('<p>Hello <b>big</b> world</p>')).toBe('Hello big world');
  });

  it('decodes named and numeric entities', () => {
    expect(
      htmlToText('<p>Tom &amp; Jerry &lt;3 &#39;quotes&#39; &hellip;</p>')
    ).toBe("Tom & Jerry <3 'quotes' …");
  });

  it('does not treat decoded markup as tags', () => {
    expect(htmlToText('<p>&lt;b&gt;not bold&lt;/b&gt;</p>')).toBe(
      '<b>not bold</b>'
    );
  });

  it('drops attributes and keeps link text', () => {
    expect(
      htmlToText('<p>See <a href="/x?a=1&amp;b=2" class="y">this</a>.</p>')
    ).toBe('See this.');
  });

  it('copes with an unclosed element, as in a truncated first line', () => {
    expect(htmlToText('<p>Start <em>of')).toBe('Start of');
  });

  it('returns the empty string for empty input', () => {
    expect(htmlToText('')).toBe('');
  });
});
