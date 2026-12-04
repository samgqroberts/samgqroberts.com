import { Maybe, maybe, none, some } from 'typescript-monads';

import { DISCOURSE_URL } from '../site';
import type {
  CategoriesResponse,
  CategoryResponse,
  Post,
  TopicItem,
  TopicPostsResponse
} from './types';

export default class BlogClient {
  readonly BLOG_CATEGORY_NAME = 'blog';

  readonly DISCOURSE_ONLY_TAG = 'discourse-only';

  // Anonymous on purpose: the blog is public, and an authenticated request
  // would also return unlisted drafts that admins can see.
  readonly REQUEST_HEADERS = { Accept: 'application/json' };

  async fetch<T>(path: string): Promise<T> {
    const url = `${DISCOURSE_URL}/${path}`;
    const response = await fetch(url, { headers: this.REQUEST_HEADERS });
    if (!response.ok) {
      throw new Error(`Discourse request failed: ${response.status} ${url}`);
    }
    return (await response.json()) as T;
  }

  async getBlogCategoryId(): Promise<Maybe<number>> {
    const categoriesResponse =
      await this.fetch<CategoriesResponse>('categories.json');
    const blogCategory = categoriesResponse.category_list.categories.find(
      (b) => b.name === this.BLOG_CATEGORY_NAME
    );
    return maybe(blogCategory?.id);
  }

  async getBlogTopics(): Promise<Maybe<TopicItem[]>> {
    const blogCategoryId = await this.getBlogCategoryId();
    if (blogCategoryId.isNone()) {
      return none<TopicItem[]>();
    }
    const { topic_list } = await this.fetch<CategoryResponse>(
      `c/${blogCategoryId.valueOrThrow()}.json`
    );
    // We don't paginate, so fail rather than silently drop posts.
    if (topic_list.more_topics_url) {
      throw new Error(
        `Discourse category has more topics than one page (${topic_list.more_topics_url}); pagination is not implemented`
      );
    }
    return some(
      topic_list.topics.filter(
        (t) => !t.tags?.includes(this.DISCOURSE_ONLY_TAG)
      )
    );
  }

  async getFirstPostForTopic(topicId: number): Promise<Post> {
    const response = await this.fetch<TopicPostsResponse>(
      `t/${topicId}/posts.json`
    );
    return response.post_stream.posts.find((p) => p.post_number === 1);
  }
}
