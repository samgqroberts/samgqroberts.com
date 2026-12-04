import type { DefaultTreeAdapterMap } from 'parse5';
import { defaultTreeAdapter, parseFragment } from 'parse5';

import { postPath } from '../site';
import { nodeText } from './postText';

type Element = DefaultTreeAdapterMap['element'];

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/** A replacement of source[start, end) with text. An insertion has start === end. */
interface Edit {
  start: number;
  end: number;
  text: string;
}

/**
 * Lowercase ASCII letters of the heading text, with each space turned into a
 * hyphen. Everything else is dropped, so slugs are deliberately not de-duplicated
 * or trimmed: this matches the ids the site has always served.
 */
export function getHeadingSlug(text: string): string {
  let slug = '';
  const lowerCase = text.toLowerCase();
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

function isHeading(node: unknown): node is Element {
  return (
    defaultTreeAdapter.isElementNode(node as never) &&
    HEADING_TAGS.has((node as Element).tagName)
  );
}

function anchorHtml(topicSlug: string, headingSlug: string): string {
  const hash = headingSlug ? '#' + headingSlug : '';
  return `<a href="${postPath(topicSlug)}${hash}" class="heading-anchor">#</a>`;
}

function editsForHeading(heading: Element, topicSlug: string): Edit[] {
  const location = heading.sourceCodeLocation;
  const slug = getHeadingSlug(nodeText(heading));
  const idAttribute = location.attrs?.id;
  const idEdit: Edit = idAttribute
    ? {
        start: idAttribute.startOffset,
        end: idAttribute.endOffset,
        text: `id="${slug}"`
      }
    : {
        start: location.startTag.endOffset - 1,
        end: location.startTag.endOffset - 1,
        text: ` id="${slug}"`
      };
  const anchorOffset = location.endTag?.startOffset ?? location.endOffset;
  const anchorEdit: Edit = {
    start: anchorOffset,
    end: anchorOffset,
    text: anchorHtml(topicSlug, slug)
  };
  return [idEdit, anchorEdit];
}

/**
 * Gives every top-level heading (h1-h6 directly in the content, not nested in
 * a blockquote, list, etc.) an id and a trailing "#" link to it. Edits are
 * spliced into the original source at parse5's recorded offsets, so every
 * other byte of the HTML is left exactly as it was.
 */
export function addHeadingAnchors(html: string, topicSlug: string): string {
  const fragment = parseFragment(html, { sourceCodeLocationInfo: true });
  const edits = defaultTreeAdapter
    .getChildNodes(fragment)
    .filter(isHeading)
    .flatMap((heading) => editsForHeading(heading, topicSlug));
  // apply back to front so earlier offsets stay valid
  return edits
    .sort((a, b) => b.start - a.start)
    .reduce(
      (source, { start, end, text }) =>
        source.slice(0, start) + text + source.slice(end),
      html
    );
}
