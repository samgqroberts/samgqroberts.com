import type { DefaultTreeAdapterMap } from 'parse5';
import { defaultTreeAdapter, parseFragment } from 'parse5';

import type { Post } from '../discourse/types';

type Node = DefaultTreeAdapterMap['node'];

/** The first line of a post's cooked HTML: its opening paragraph. */
export function getExcerpt(post: Post): string {
  return post.cooked.split('\n')[0];
}

/** The DOM textContent of a parse5 node: all descendant text, entities decoded. */
export function nodeText(node: Node): string {
  if (defaultTreeAdapter.isTextNode(node)) {
    return defaultTreeAdapter.getTextNodeContent(node);
  }
  if (!defaultTreeAdapter.isElementNode(node)) return '';
  return defaultTreeAdapter.getChildNodes(node).map(nodeText).join('');
}

/** Plain text of an HTML snippet: tags stripped and entities decoded. */
export function htmlToText(html: string): string {
  return defaultTreeAdapter
    .getChildNodes(parseFragment(html))
    .map(nodeText)
    .join('');
}
