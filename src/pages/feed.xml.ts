import rss from '@astrojs/rss';

import { getPublishedPosts } from '../discourse/publishedPosts';
import type { TopicAndFirstPost } from '../discourse/types';
import { getExcerpt, htmlToText } from '../posts/postText';
import { postUrl, SITE_TITLE, SITE_URL } from '../site';

function latestUpdate(posts: TopicAndFirstPost[]): Date {
  if (posts.length === 0) {
    throw new Error('Cannot build feed.xml: there are no published posts');
  }
  return posts
    .map(({ post }) => new Date(post.updated_at))
    .reduce((latest, date) => (date > latest ? date : latest));
}

export async function GET() {
  const posts = await getPublishedPosts();
  return rss({
    title: SITE_TITLE,
    description: SITE_TITLE,
    site: SITE_URL,
    trailingSlash: false,
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData: [
      '<language>en</language>',
      `<lastBuildDate>${latestUpdate(posts).toUTCString()}</lastBuildDate>`,
      `<atom:link href="${SITE_URL}/feed.xml" rel="self" type="application/rss+xml"/>`
    ].join(''),
    items: posts.map((p) => ({
      link: postUrl(p.topic.slug),
      title: p.topic.title,
      description: htmlToText(getExcerpt(p.post)),
      pubDate: new Date(p.topic.created_at),
      // raw cooked HTML: feed readers get no highlighting or heading anchors
      content: p.post.cooked
    }))
  });
}
