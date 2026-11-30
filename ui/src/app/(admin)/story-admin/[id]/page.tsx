"use client";

import { useParams } from "next/navigation";
import { StoryEditor } from "@/core/components/admin/stories/story-editor";
import { useI18n } from "@/core/contexts/locale-context";

export default function EditStoryPage() {
    const t = useI18n();
    const id = Number(useParams<{ id: string }>().id);

    if (!Number.isInteger(id) || id <= 0) {
        return <p className="text-muted-foreground p-6 text-sm">{t("storyAdmin.errors.load")}</p>;
    }

    return <StoryEditor key={id} storyId={id} />;
}
