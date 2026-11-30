import { axiosInstance } from './client';
import type { HashtagSuggestion, TopicKind, TopicPosts, TrendingTopic } from '../models/topic';

export const getTrendingTopics = (): Promise<TrendingTopic[]> =>
  axiosInstance.get<TrendingTopic[]>('/topics/trending').then((r) => r.data);

/** Konu gonderileri (yanitlar dahil). Cursor: eldeki en eski createdAt. */
export const getTopicPosts = (
  kind: TopicKind,
  key: string,
  limit = 20,
  cursor?: string,
): Promise<TopicPosts> =>
  axiosInstance
    .get<TopicPosts>(`/topics/${kind}/${encodeURIComponent(key)}/posts`, {
      params: cursor ? { limit, cursor } : { limit },
    })
    .then((r) => r.data);

export const suggestHashtags = (query: string): Promise<HashtagSuggestion[]> =>
  axiosInstance
    .get<HashtagSuggestion[]>('/topics/hashtags/suggest', { params: { q: query } })
    .then((r) => r.data);
