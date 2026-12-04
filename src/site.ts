export const SITE_URL = 'https://samgqroberts.com';
export const SITE_TITLE = "Sam Roberts' personal website";
export const DISCOURSE_URL = 'https://discourse.samgqroberts.com';
// Post dates are shown in this zone, the day they were published for the author.
export const AUTHOR_TIME_ZONE = 'America/New_York';

export function postPath(slug: string): string {
  return `/posts/${slug}`;
}

export function postUrl(slug: string): string {
  return SITE_URL + postPath(slug);
}
