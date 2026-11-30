import { axiosInstance } from './client';
import type { Activity, ActivityType } from '../models/activity';

/**
 * Profildeki "Son Aktiviteler". includePosts sunucuda VARSAYILAN KAPALI: 2.5.0 ve onceki
 * surumler bu listede gonderi satirini cizemiyor. Bu surum cizebildigi icin acikca istiyor.
 */
export const getUserActivityFeed = async (
  username: string,
): Promise<Activity[]> => {
  const response = await axiosInstance.get<Activity[]>(
    `/activities/user/${username}?includePosts=true`,
  );
  return response.data;
};

export const getPersonalizedFeed = (
  limit: number = 10,
  cursor?: string,
  type?: ActivityType,
): Promise<Activity[]> => {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set('cursor', cursor);
  if (type !== undefined) params.set('type', String(type));
  return axiosInstance
    .get<Activity[]>(`/activities/feed?${params.toString()}`)
    .then((response) => response.data);
};

/** Akis sekmeleri. Backend'deki FeedTab ile birebir. */
export type FeedTabKey = 'posts' | 'reviews' | 'discover';

/**
 * Sekme tabanli akis. Eski ?type= yolu (getPersonalizedFeed) magazadaki
 * surumler icin duruyor; guncel uygulama bunu kullaniyor.
 */
export const getFeedByTab = (
  tab: FeedTabKey,
  limit: number = 10,
  cursor?: string,
  humansOnly: boolean = false,
): Promise<Activity[]> => {
  const params = new URLSearchParams({ limit: String(limit), tab });
  if (cursor) params.set('cursor', cursor);
  // "Sadece insanlar": AI bot kartlari sunucuda suzulur.
  if (humansOnly) params.set('humansOnly', 'true');
  return axiosInstance
    .get<Activity[]>(`/activities/feed?${params.toString()}`)
    .then((response) => response.data);
};
