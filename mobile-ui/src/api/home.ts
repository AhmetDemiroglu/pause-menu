import { axiosInstance } from './client';
import type { HomeContent, SiteStats } from '../models/home';

export const getHomeContent = (): Promise<HomeContent> => {
  return axiosInstance
    .get<HomeContent>('/home/content')
    .then((response) => response.data);
};

/** Yalniz sayaclar (giris ekrani): tum ana sayfa icerigi istenmeden canli sayi. */
export const getSiteStats = (): Promise<SiteStats> => {
  return axiosInstance.get<SiteStats>('/home/stats').then((response) => response.data);
};
