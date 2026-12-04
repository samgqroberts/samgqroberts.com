import { getPublishedPosts } from '../discourse/publishedPosts';
import { postUrl, SITE_URL } from '../site';

function urlEntry(loc: string, lastmod?: string): string {
  const lastmodTag = lastmod ? `<lastmod>${lastmod}</lastmod>` : '';
  return `<url><loc>${loc}</loc>${lastmodTag}</url>`;
}

export async function GET() {
  const posts = await getPublishedPosts();
  const entries = [
    urlEntry(SITE_URL),
    ...posts.map(({ topic, post }) =>
      urlEntry(postUrl(topic.slug), post.updated_at)
    )
  ];
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } }
  );
}
