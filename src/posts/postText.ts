import { defaultTreeAdapter, parseFragment } from 'parse5';
import type { DefaultTreeAdapterMap } from 'parse5';

import type { Post } from '../discourse/types';

type Node = DefaultTreeAdapterMap['node'];

/** The first line of a post's cooked HTML: its opening paragraph. */
export function getExcerpt(post: Post): string {
  return post.cooked.split('\n')[0];
}

function collectText(node: Node): string {
  if (defaultTreeAdapter.isTextNode(node)) {
    return defaultTreeAdapter.getTextNodeContent(node);
  }
  if (!defaultTreeAdapter.isElementNode(node)) return '';
  return defaultTreeAdapter.getChildNodes(node).map(collectText).join('');
}

/** Plain text of an HTML snippet: tags stripped and entities decoded. */
export function htmlToText(html: string): string {
  return defaultTreeAdapter.getChildNodes(parseFragment(html)).map(collectText).join('');
}
