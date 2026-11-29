"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clapperboard, HardDrive, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { mediaAdminApi } from "@/api/admin/media-admin.api";
import type { MediaSettings } from "@/models/admin/media-admin.model";
import { useI18n } from "@/core/contexts/locale-context";
import { Badge } from "@/core/components/ui/badge";
import { Button } from "@/core/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/core/components/ui/card";
import { Input } from "@/core/components/ui/input";
import { Label } from "@/core/components/ui/label";
import { Progress } from "@/core/components/ui/progress";
import { Switch } from "@/core/components/ui/switch";

type NumberKey = "maxSeconds" | "maxMegabytes" | "dailyPerUser" | "totalMegabytesPerUser" | "storageLimitMegabytes";
type ApiError = Error & { response?: { data?: { message?: string } } };

const QUERY_KEY = ["media-settings"];

const fmtDate = (s: string) => new Date(s).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });
const fmtSize = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`);

/**
 * Gonderi videosu ayarlari. R2'nin ucretsiz 10 GB'i icin Cloudflare'de sert tavan yok; tavan buradaki
 * depolama sinirina yaklasinca sunucu yeni video kabul etmez.
 */
export default function MediaSettingsPage() {
    const t = useI18n();
    const queryClient = useQueryClient();

    const query = useQuery({ queryKey: QUERY_KEY, queryFn: mediaAdminApi.get });
    const [draft, setDraft] = useState<MediaSettings | null>(null);
    useEffect(() => {
        if (query.data) setDraft(query.data);
    }, [query.data]);

    const onSaved = (data: MediaSettings) => queryClient.setQueryData(QUERY_KEY, data);
    const onError = (error: ApiError) =>
        toast.error(t("mediaAdmin.saveError"), { description: error.response?.data?.message ?? error.message });

    const save = useMutation({
        mutationFn: mediaAdminApi.update,
        onSuccess: (data) => {
            toast.success(t("mediaAdmin.saved"));
            onSaved(data);
        },
        onError,
    });
    const measure = useMutation({ mutationFn: mediaAdminApi.measure, onSuccess: onSaved, onError });

    if (query.isLoading || !draft) {
        return (
            <div className="flex h-64 items-center justify-center">
                {query.isError ? (
                    <p className="text-sm text-muted-foreground">{t("mediaAdmin.loadError")}</p>
                ) : (
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                )}
            </div>
        );
    }

    const { usage } = draft;
    const percent = usage.limitBytes > 0 ? Math.min(100, (usage.estimatedBytes / usage.limitBytes) * 100) : 0;

    const numberField = (key: NumberKey, label: string) => (
        <div className="space-y-1.5">
            <Label htmlFor={`ms-${key}`} className="text-xs">{label}</Label>
            <Input
                id={`ms-${key}`}
                type="number"
                min={1}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })}
            />
        </div>
    );

    const stat = (label: string, value: string) => (
        <div className="rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-lg font-bold tabular-nums">{value}</p>
        </div>
    );

    return (
        <div className="container space-y-6 px-6 py-6 lg:px-8 lg:py-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="flex items-center gap-2 text-2xl font-bold">
                        <Clapperboard className="h-6 w-6 text-primary" /> {t("mediaAdmin.title")}
                    </h1>
                    <p className="text-sm text-muted-foreground">{t("mediaAdmin.subtitle")}</p>
                </div>
                {query.data?.videoEnabled ? (
                    <Badge variant="success">{t("mediaAdmin.on")}</Badge>
                ) : (
                    <Badge variant="destructive">{t("mediaAdmin.off")}</Badge>
                )}
            </div>

            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <HardDrive className="h-4 w-4" /> {t("mediaAdmin.storageTitle")}
                    </CardTitle>
                    <CardDescription>{t("mediaAdmin.storageDescription")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div>
                        <div className="mb-2 flex items-baseline justify-between text-sm">
                            <span className="font-semibold tabular-nums">
                                {fmtSize(usage.estimatedBytes)} / {fmtSize(usage.limitBytes)}
                            </span>
                            <span className="tabular-nums text-muted-foreground">%{percent.toFixed(1)}</span>
                        </div>
                        <Progress value={percent} />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                        {stat(t("mediaAdmin.videoCount"), String(usage.videoCount))}
                        {stat(t("mediaAdmin.videoBytes"), fmtSize(usage.videoBytes))}
                        {stat(t("mediaAdmin.uploads24h"), String(usage.uploadsLast24Hours))}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <Button variant="outline" size="sm" className="cursor-pointer" onClick={() => measure.mutate()} disabled={measure.isPending}>
                            <RefreshCw className={measure.isPending ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                            {t("mediaAdmin.measure")}
                        </Button>
                        <span className="text-xs text-muted-foreground">
                            {usage.bucketMeasuredAt
                                ? t("mediaAdmin.measuredAt", { date: fmtDate(usage.bucketMeasuredAt), size: fmtSize(usage.bucketBytes ?? 0) })
                                : t("mediaAdmin.notMeasured")}
                        </span>
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>{t("mediaAdmin.videoTitle")}</CardTitle>
                    <CardDescription>{t("mediaAdmin.videoDescription")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                    <div className="flex items-center justify-between rounded-lg border p-3">
                        <Label htmlFor="ms-enabled" className="font-semibold">{t("mediaAdmin.enabled")}</Label>
                        <Switch
                            id="ms-enabled"
                            checked={draft.videoEnabled}
                            onCheckedChange={(v) => setDraft({ ...draft, videoEnabled: v })}
                        />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {numberField("maxSeconds", t("mediaAdmin.maxSeconds"))}
                        {numberField("maxMegabytes", t("mediaAdmin.maxMegabytes"))}
                        {numberField("dailyPerUser", t("mediaAdmin.dailyPerUser"))}
                        {numberField("totalMegabytesPerUser", t("mediaAdmin.totalMegabytesPerUser"))}
                        {numberField("storageLimitMegabytes", t("mediaAdmin.storageLimitMegabytes"))}
                    </div>
                    {usage.storeConfigured ? null : <p className="text-sm text-destructive">{t("mediaAdmin.storeMissing")}</p>}
                    <Button onClick={() => save.mutate(draft)} disabled={save.isPending} className="cursor-pointer">
                        {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        {t("mediaAdmin.save")}
                    </Button>
                </CardContent>
            </Card>
        </div>
    );
}
