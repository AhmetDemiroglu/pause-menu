import { axiosInstance } from "@core/lib/axios";
import type { Game } from "@/models/gaming/game.model";
import type {
    StoryAdmin,
    StoryAdminList,
    StoryImageUpload,
    StoryPublish,
    StorySave,
    StorySettings,
    StoryState,
    StoryViewerList,
} from "@/models/story/story.model";

/** Admin paneli "Hikayeler" ekrani (backend StoriesAdminController, /api/admin/stories). */
export const storyAdminApi = {
    list: (state: StoryState, page = 1, pageSize = 24) =>
        axiosInstance.get<StoryAdminList>("/admin/stories", { params: { state, page, pageSize } }).then((r) => r.data),
    get: (id: number) => axiosInstance.get<StoryAdmin>(`/admin/stories/${id}`).then((r) => r.data),
    create: (data: StorySave) => axiosInstance.post<StoryAdmin>("/admin/stories", data).then((r) => r.data),
    update: (id: number, data: StorySave) => axiosInstance.put<StoryAdmin>(`/admin/stories/${id}`, data).then((r) => r.data),
    publish: (id: number, data: StoryPublish) => axiosInstance.post<StoryAdmin>(`/admin/stories/${id}/publish`, data).then((r) => r.data),
    unpublish: (id: number) => axiosInstance.post<StoryAdmin>(`/admin/stories/${id}/unpublish`).then((r) => r.data),
    remove: (id: number) => axiosInstance.delete(`/admin/stories/${id}`).then(() => undefined),
    viewers: (id: number, page = 1, pageSize = 50) =>
        axiosInstance.get<StoryViewerList>(`/admin/stories/${id}/viewers`, { params: { page, pageSize } }).then((r) => r.data),
    getSettings: () => axiosInstance.get<StorySettings>("/admin/stories/settings").then((r) => r.data),
    updateSettings: (data: StorySettings) => axiosInstance.put<StorySettings>("/admin/stories/settings", data).then((r) => r.data),

    /** Basilmis sahne, ozgun arka plan ya da daire gorseli. */
    uploadImage: (file: Blob, maxEdge: number) => {
        const form = new FormData();
        form.append("file", file, "story.webp");
        return axiosInstance
            .post<StoryImageUpload>("/admin/stories/images", form, { params: { maxEdge }, timeout: 60_000 })
            .then((r) => r.data);
    },

    /**
     * Gorseli API uzerinden alir. Canvas baska kokenden gelen gorselle "kirlenir" ve disa aktarim
     * hata verir; buradan gelen blob ayni koken sayilir.
     */
    imageSource: (url: string) =>
        axiosInstance.get<Blob>("/admin/stories/image-source", { params: { url }, responseType: "blob", timeout: 30_000 }).then((r) => r.data),

    /** Geri sayim icin oyun arama: cikmamis ve yeni cikan oyunlar, tarihiyle. */
    searchGames: (query: string) => axiosInstance.get<Game[]>("/games/agenda/search", { params: { q: query } }).then((r) => r.data),
};
