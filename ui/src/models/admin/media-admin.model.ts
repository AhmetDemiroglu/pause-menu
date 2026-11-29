/** Backend aynasi: GGHub.Application/Dtos/PostVideoDtos.cs (MediaSettingsDto). */
export interface MediaUsage {
    storeConfigured: boolean;
    videoCount: number;
    videoBytes: number;
    uploadsLast24Hours: number;
    bucketBytes: number | null;
    bucketMeasuredAt: string | null;
    estimatedBytes: number;
    limitBytes: number;
}

export interface MediaSettings {
    videoEnabled: boolean;
    maxSeconds: number;
    maxMegabytes: number;
    dailyPerUser: number;
    totalMegabytesPerUser: number;
    storageLimitMegabytes: number;
    usage: MediaUsage;
}
