import { axiosInstance } from "@/core/lib/axios";
import { HomeContent, SiteStats } from "@/models/home/home.model";

export const getHomeContent = (): Promise<HomeContent> => {
    return axiosInstance.get<HomeContent>("/home/content").then((response) => response.data);
};

export const getSiteStats = (): Promise<SiteStats> => {
    return axiosInstance.get<SiteStats>("/home/stats").then((response) => response.data);
};
