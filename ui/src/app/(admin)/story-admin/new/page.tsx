"use client";

import { useSearchParams } from "next/navigation";
import { StoryEditor } from "@/core/components/admin/stories/story-editor";

/** Yeni hikaye. Tur adres satirindan gelir: ?kind=countdown | free. */
export default function NewStoryPage() {
    const kind = useSearchParams().get("kind") === "countdown" ? "countdown" : "free";
    return <StoryEditor key={kind} initialKind={kind} />;
}
