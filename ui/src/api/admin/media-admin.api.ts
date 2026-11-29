import { axiosInstance } from "@core/lib/axios";
import type { MediaSettings } from "@/models/admin/media-admin.model";

/** Admin paneli "Medya" ekrani (backend MediaAdminController, /api/admin/media). */
export const mediaAdminApi = {
    get: () => axiosInstance.get<MediaSettings>("/admin/media/settings").then((r) => r.data),
    update: (data: MediaSettings) => axiosInstance.put<MediaSettings>("/admin/media/settings", data).then((r) => r.data),
    // Bucket listelenir; nesne sayisi buyudukce genel zaman asimi yetmez.
    measure: () => axiosInstance.post<MediaSettings>("/admin/media/measure", null, { timeout: 120_000 }).then((r) => r.data),
};
