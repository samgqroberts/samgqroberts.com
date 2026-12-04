import { DISCOURSE_URL } from '../site';
import type {
  CategoriesResponse,
  CategoryResponse,
  Post,
  TopicAndFirstPost,
  TopicItem,
  TopicPostsResponse
} from './types';

const BLOG_CATEGORY_NAME = 'blog';
const DISCOURSE_ONLY_TAG = 'discourse-only';

// Anonymous on purpose: the blog is public, and an authenticated request
// would also return unlisted drafts that admins can see.
const REQUEST_HEADERS = { Accept: 'application/json' };

async function fetchJson<T>(path: string): Promise<T> {
  const url = `${DISCOURSE_URL}/${path}`;
  const response = await fetch(url, { headers: REQUEST_HEADERS });
  if (!response.ok) {
    throw new Error(`Discourse request failed: ${response.status} ${url}`);
  }
  return (await response.json()) as T;
}

async function fetchBlogCategoryId(): Promise<number> {
  const { category_list } =
    await fetchJson<CategoriesResponse>('categories.json');
  const blogCategory = category_list.categories.find(
    (c) => c.name === BLOG_CATEGORY_NAME
  );
  if (!blogCategory) {
    throw new Error(`Discourse category "${BLOG_CATEGORY_NAME}" not found`);
  }
  return blogCategory.id;
}

async function fetchBlogTopics(): Promise<TopicItem[]> {
  const categoryId = await fetchBlogCategoryId();
  const { topic_list } = await fetchJson<CategoryResponse>(
    `c/${categoryId}.json`
  );
  // We don't paginate, so fail rather than silently drop posts.
  if (topic_list.more_topics_url) {
    throw new Error(
      `Discourse category has more topics than one page (${topic_list.more_topics_url}); pagination is not implemented`
    );
  }
  return topic_list.topics.filter((t) => !t.tags?.includes(DISCOURSE_ONLY_TAG));
}

async function fetchFirstPost(topicId: number): Promise<Post> {
  const { post_stream } = await fetchJson<TopicPostsResponse>(
    `t/${topicId}/posts.json`
  );
  return post_stream.posts.find((p) => p.post_number === 1);
}

async function fetchPublishedPosts(): Promise<TopicAndFirstPost[]> {
  const topics = await fetchBlogTopics();
  const topicsAndPosts = await Promise.all(
    topics.map(async (topic) => ({
      topic,
      post: await fetchFirstPost(topic.id)
    }))
  );
  return topicsAndPosts.sort((a, b) =>
    b.topic.created_at.localeCompare(a.topic.created_at)
  );
}

// Memoized so the home page, every post page and the feed endpoints share one
// round of Discourse requests per build.
let publishedPosts: Promise<TopicAndFirstPost[]> | undefined;

/** Published blog posts, newest first. Treat the result as read-only. */
export function getPublishedPosts(): Promise<TopicAndFirstPost[]> {
  publishedPosts ??= fetchPublishedPosts();
  return publishedPosts;
}
