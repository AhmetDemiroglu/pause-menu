"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { exportMyData, deleteMyAccount } from "@/api/profile/profile.api";
import { useAuth } from "@core/hooks/use-auth";
import { useRouter } from "next/navigation";
import { Button } from "@/core/components/ui/button";
import { Download, Trash2, Loader2 } from "lucide-react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/core/components/ui/alert-dialog";
import { buildLocalizedPathname } from "@/i18n/config";
import { useCurrentLocale, useI18n } from "@/core/contexts/locale-context";

export function DangerZone() {
    const t = useI18n();
    const locale = useCurrentLocale();
    const [isAlertOpen, setIsAlertOpen] = useState(false);
    const { logout } = useAuth();
    const router = useRouter();

    const { mutate: exportData, isPending: isExporting } = useMutation({
        mutationFn: exportMyData,
        onSuccess: (response) => {
            const url = window.URL.createObjectURL(new Blob([response.data]));

            const link = document.createElement("a");
            link.href = url;

            const contentDisposition = response.headers["content-disposition"];
            let fileName = t("profile.dangerZone.exportFileName");
            if (contentDisposition) {
                const fileNameMatch = contentDisposition.match(/filename="(.+)"/);
                if (fileNameMatch && fileNameMatch.length > 1) {
                    fileName = fileNameMatch[1];
                }
            }
            link.setAttribute("download", fileName);

            document.body.appendChild(link);
            link.click();

            link.remove();
            window.URL.revokeObjectURL(url);

            toast.success(t("profile.dangerZone.exportSuccess"));
        },
        onError: (error) => {
            toast.error(t("profile.dangerZone.exportError"), {
                description: error.message,
            });
        },
    });

    const { mutate: deleteAccount, isPending: isDeleting } = useMutation({
        mutationFn: deleteMyAccount,
        onSuccess: () => {
            toast.success(t("profile.dangerZone.deleteSuccess"));
            logout();
            router.push(buildLocalizedPathname("/", locale));
        },
        onError: (error) => {
            toast.error(t("profile.dangerZone.deleteError"), {
                description: error.message,
            });
        },
    });

    return (
        <div className="max-w-4xl space-y-4">
            <div className="flex flex-col gap-3 rounded-xl border p-4 md:flex-row md:items-center md:justify-between md:gap-6 md:p-5">
                <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold">{t("profile.dangerZone.exportTitle")}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{t("profile.dangerZone.exportDescription")}</p>
                </div>
                <Button className="w-full cursor-pointer md:w-auto" variant="outline" onClick={() => exportData()} disabled={isExporting}>
                    {isExporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                    {isExporting ? t("profile.dangerZone.exporting") : t("profile.dangerZone.exportButton")}
                </Button>
            </div>
            <div className="flex flex-col gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 md:flex-row md:items-center md:justify-between md:gap-6 md:p-5">
                <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-destructive">{t("profile.dangerZone.deleteTitle")}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{t("profile.dangerZone.deleteDescription")}</p>
                </div>
                <Button className="w-full cursor-pointer md:w-auto" variant="destructive" onClick={() => setIsAlertOpen(true)} disabled={isDeleting}>
                    <Trash2 className="mr-2 h-4 w-4" />
                    {t("profile.dangerZone.deleteButton")}
                </Button>
            </div>
            <AlertDialog open={isAlertOpen} onOpenChange={setIsAlertOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("profile.dangerZone.confirmTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>{t("profile.dangerZone.confirmDescription")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="cursor-pointer">{t("profile.dangerZone.cancelButton")}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => deleteAccount()} className="bg-destructive text-destructive-foreground hover:bg-destructive/90 cursor-pointer">
                            {t("profile.dangerZone.confirmDelete")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
