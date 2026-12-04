import { blogClientFromEnvOrThrow } from './BlogClient.factory';
import type { TopicAndFirstPost } from './types';

async function fetchPublishedPosts(): Promise<TopicAndFirstPost[]> {
  const blogClient = blogClientFromEnvOrThrow();
  const topics = (await blogClient.getBlogTopics()).valueOrThrow(
    'Unable to get blog topics'
  );
  const topicsAndPosts = await Promise.all(
    topics.map(async (topic) => ({
      topic,
      post: await blogClient.getFirstPostForTopic(topic.id)
    }))
  );
  // sort a copy: callers share this array, so it must never be mutated
  return [...topicsAndPosts].sort((a, b) =>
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
