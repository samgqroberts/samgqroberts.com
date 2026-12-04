export const SITE_URL = 'https://samgqroberts.com';
export const SITE_TITLE = "Sam Roberts' personal website";

export function postPath(slug: string): string {
  return `/posts/${slug}`;
}

export function postUrl(slug: string): string {
  return SITE_URL + postPath(slug);
}
