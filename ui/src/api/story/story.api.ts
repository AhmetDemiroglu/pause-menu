import { axiosInstance } from "@core/lib/axios";
import type { StoryFeed } from "@/models/story/story.model";

/** Hikaye sirasi. Giris yapmis kullanicida izlenenler (seenIds) de gelir. */
export const getStoryFeed = (): Promise<StoryFeed> => axiosInstance.get<StoryFeed>("/stories").then((r) => r.data);

/** Izlenen hikayeler. Hata yutulur: sayim suslemedir, izleyiciyi bozmamali. */
export const recordStoryViews = (ids: number[]): Promise<void> =>
    axiosInstance
        .post("/stories/views", { ids })
        .then(() => undefined)
        .catch(() => undefined);
