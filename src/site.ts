export const SITE_URL = 'https://samgqroberts.com';
export const SITE_TITLE = "Sam Roberts' personal website";
export const DISCOURSE_URL = 'https://discourse.samgqroberts.com';
// Public site token for Cloudflare Web Analytics (it appears in every page; not a secret).
export const WEB_ANALYTICS_TOKEN = 'a875587e36d84bb8974c73188cc11768';
// Post dates are shown in this zone, the day they were published for the author.
export const AUTHOR_TIME_ZONE = 'America/New_York';

export function postPath(slug: string): string {
  return `/posts/${slug}`;
}

export function postUrl(slug: string): string {
  return SITE_URL + postPath(slug);
}
