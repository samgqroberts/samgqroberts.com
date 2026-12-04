import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TopicItem } from './types';

// Stubbing global fetch keeps the module's public surface to
// getPublishedPosts alone while still exercising every code path.
const DISCOURSE = 'https://discourse.samgqroberts.com';

const topic = (id: number, created_at: string, tags?: string[]): TopicItem => ({
  id,
  title: `Topic ${id}`,
  slug: `topic-${id}`,
  created_at,
  tags
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

interface FakeDiscourse {
  topics: TopicItem[];
  moreTopicsUrl?: string;
  failingPath?: string;
}

function stubDiscourse(fake: FakeDiscourse) {
  const fetchMock = vi.fn(async (url: string) => {
    const path = url.replace(`${DISCOURSE}/`, '');
    if (path === fake.failingPath) return jsonResponse({}, 403);
    if (path === 'categories.json') {
      return jsonResponse({
        category_list: { categories: [{ id: 7, name: 'blog', slug: 'blog' }] }
      });
    }
    if (path === 'c/7.json') {
      return jsonResponse({
        topic_list: {
          topics: fake.topics,
          more_topics_url: fake.moreTopicsUrl
        }
      });
    }
    const topicId = Number(/^t\/(\d+)\/posts\.json$/.exec(path)?.[1]);
    return jsonResponse({
      post_stream: {
        posts: [
          { id: 1, post_number: 2, cooked: 'reply' },
          { id: 2, post_number: 1, cooked: `first post of ${topicId}` }
        ]
      }
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

// The module memoizes at load time, so each test needs a fresh copy.
async function loadGetPublishedPosts() {
  vi.resetModules();
  return (await import('./publishedPosts')).getPublishedPosts;
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getPublishedPosts', () => {
  it('excludes topics tagged discourse-only', async () => {
    stubDiscourse({
      topics: [
        topic(1, '2020-01-01T00:00:00Z'),
        topic(2, '2021-01-01T00:00:00Z', ['discourse-only']),
        topic(3, '2022-01-01T00:00:00Z', ['other'])
      ]
    });
    const posts = await (await loadGetPublishedPosts())();
    expect(posts.map((p) => p.topic.id)).toEqual([3, 1]);
  });

  it('orders posts newest first and pairs each topic with its first post', async () => {
    stubDiscourse({
      topics: [
        topic(1, '2020-01-01T00:00:00Z'),
        topic(3, '2022-01-01T00:00:00Z'),
        topic(2, '2021-01-01T00:00:00Z')
      ]
    });
    const posts = await (await loadGetPublishedPosts())();
    expect(posts.map((p) => p.topic.id)).toEqual([3, 2, 1]);
    expect(posts.map((p) => p.post.cooked)).toEqual([
      'first post of 3',
      'first post of 2',
      'first post of 1'
    ]);
  });

  it('does not mutate the topics it was given', async () => {
    const topics = [
      topic(1, '2020-01-01T00:00:00Z'),
      topic(2, '2021-01-01T00:00:00Z')
    ];
    const original = [...topics];
    stubDiscourse({ topics });
    await (
      await loadGetPublishedPosts()
    )();
    expect(topics).toEqual(original);
  });

  it('sends only an Accept header, with no credentials', async () => {
    const fetchMock = stubDiscourse({ topics: [] });
    await (
      await loadGetPublishedPosts()
    )();
    for (const [, init] of fetchMock.mock.calls as unknown as [
      string,
      RequestInit
    ][]) {
      expect(init.headers).toEqual({ Accept: 'application/json' });
    }
  });

  it('throws instead of dropping posts when the category has more pages', async () => {
    stubDiscourse({
      topics: [topic(1, '2020-01-01T00:00:00Z')],
      moreTopicsUrl: '/c/blog/7?page=1'
    });
    await expect((await loadGetPublishedPosts())()).rejects.toThrow(
      '/c/blog/7?page=1'
    );
  });

  it('throws naming the status and URL on a non-ok response', async () => {
    stubDiscourse({ topics: [], failingPath: 'categories.json' });
    await expect((await loadGetPublishedPosts())()).rejects.toThrow(
      `403 ${DISCOURSE}/categories.json`
    );
  });

  it('fetches once per build, however many times it is called', async () => {
    const fetchMock = stubDiscourse({
      topics: [topic(1, '2020-01-01T00:00:00Z')]
    });
    const getPublishedPosts = await loadGetPublishedPosts();
    const [first, second] = await Promise.all([
      getPublishedPosts(),
      getPublishedPosts()
    ]);
    await getPublishedPosts();
    expect(second).toBe(first);
    // categories.json, the category, and one topic's posts
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
